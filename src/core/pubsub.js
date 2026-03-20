class PubSub {
  constructor(options = {}) {
    this.channels = new Map();
    this.logger = options.logger || null;
    this.logTraffic = Boolean(options.logTraffic);
    this.dedupeWindowMs = Math.max(0, Number(options.dedupeWindowMs || 0));
    this.dedupeMaxEntries = Math.max(100, Number(options.dedupeMaxEntries || 5000));
    this.recentPublishes = new Map();
  }

  buildPublishSignature(channel, serializedEvent, excludeConnectionId = '') {
    return `${channel}|${excludeConnectionId}|${serializedEvent}`;
  }

  pruneRecentPublishes(nowMs) {
    if (this.recentPublishes.size === 0) {
      return;
    }

    const maxAge = Math.max(1, this.dedupeWindowMs * 2);
    for (const [key, timestamp] of this.recentPublishes) {
      if (nowMs - timestamp > maxAge) {
        this.recentPublishes.delete(key);
      }
    }

    if (this.recentPublishes.size > this.dedupeMaxEntries) {
      const overflow = this.recentPublishes.size - this.dedupeMaxEntries;
      let removed = 0;
      for (const key of this.recentPublishes.keys()) {
        this.recentPublishes.delete(key);
        removed += 1;
        if (removed >= overflow) {
          break;
        }
      }
    }
  }

  shouldSuppressDuplicate(signature, nowMs) {
    if (this.dedupeWindowMs <= 0) {
      return false;
    }

    const previousMs = this.recentPublishes.get(signature);
    if (typeof previousMs === 'number' && nowMs - previousMs <= this.dedupeWindowMs) {
      return true;
    }

    this.recentPublishes.set(signature, nowMs);
    return false;
  }

  subscribe(channel, connection) {
    if (!this.channels.has(channel)) {
      this.channels.set(channel, new Set());
    }

    this.channels.get(channel).add(connection);
    connection.channels.add(channel);
    return this.channels.get(channel).size;
  }

  unsubscribe(channel, connection) {
    const subscribers = this.channels.get(channel);
    if (!subscribers) {
      return 0;
    }

    subscribers.delete(connection);
    connection.channels.delete(channel);

    if (subscribers.size === 0) {
      this.channels.delete(channel);
      return 0;
    }

    return subscribers.size;
  }

  unsubscribeAll(connection) {
    for (const channel of connection.channels) {
      this.unsubscribe(channel, connection);
    }
  }

  publish(channel, event, { excludeConnectionId } = {}) {
    const subscribers = this.channels.get(channel);
    if (!subscribers || subscribers.size === 0) {
      return 0;
    }

    const serializedEvent = JSON.stringify(event);
    const nowMs = Date.now();
    const signature = this.buildPublishSignature(channel, serializedEvent, excludeConnectionId || '');
    if (this.shouldSuppressDuplicate(signature, nowMs)) {
      if (this.logTraffic && typeof this.logger?.debug === 'function') {
        this.logger.debug('ws_pubsub_dedup_suppressed', {
          channel,
          command: event?.command || null,
          excludeConnectionId: excludeConnectionId || null,
          dedupeWindowMs: this.dedupeWindowMs,
        });
      }
      return 0;
    }

    this.pruneRecentPublishes(nowMs);

    let sent = 0;
    for (const connection of subscribers) {
      if (excludeConnectionId && connection.id === excludeConnectionId) {
        continue;
      }

      if (connection.socket.readyState !== connection.socket.OPEN) {
        continue;
      }

      if (this.logTraffic && typeof this.logger?.debug === 'function') {
        this.logger.debug('ws_pubsub_out', {
          channel,
          connectionId: connection.id,
          command: event?.command || null,
          type: event?.type || 'event',
          payload: event,
        });
      }

      connection.socket.send(serializedEvent);
      sent += 1;
    }

    return sent;
  }
}

module.exports = {
  PubSub,
};
