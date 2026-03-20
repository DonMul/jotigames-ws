const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const { CommandRouter } = require('./router');
const { PubSub } = require('./pubsub');
const { validateIncomingMessage, createError, createEvent } = require('./message');
const { registerCommonCommands } = require('./commonCommands');

function createRateLimiter(limitPerMinute) {
  const timestamps = [];

  return {
    allows() {
      const now = Date.now();
      const windowStart = now - 60000;

      while (timestamps.length > 0 && timestamps[0] < windowStart) {
        timestamps.shift();
      }

      if (timestamps.length >= limitPerMinute) {
        return false;
      }

      timestamps.push(now);
      return true;
    },
  };
}

function createRealtimeServer(config, logger) {
  const appEnv = String(process.env.APP_ENV || '').trim().toLowerCase();
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  const wsSilent = String(process.env.WS_SILENT || '0').trim() === '1';
  const isProdLike = appEnv === 'prod' || nodeEnv === 'production';
  const shouldLogTraffic = !wsSilent && !isProdLike && String(process.env.WS_LOG_TRAFFIC || '0').trim() === '1';
  const pubsubDedupeWindowMs = Math.max(0, Number(process.env.WS_PUBSUB_DEDUPE_WINDOW_MS || 120));
  const pubsubDedupeMaxEntries = Math.max(100, Number(process.env.WS_PUBSUB_DEDUPE_MAX_ENTRIES || 5000));
  const router = new CommandRouter();
  const pubsub = new PubSub({
    logger,
    logTraffic: shouldLogTraffic,
    dedupeWindowMs: pubsubDedupeWindowMs,
    dedupeMaxEntries: pubsubDedupeMaxEntries,
  });
  registerCommonCommands(router);

  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'not_found' }));
  });

  const wss = new WebSocketServer({
    server,
    maxPayload: config.maxPayloadBytes,
  });

  function send(socket, payload, context = {}) {
    if (socket.readyState !== socket.OPEN) {
      return;
    }

    socket.send(JSON.stringify(payload));
  }

  wss.on('connection', (socket, req) => {
    const connection = {
      id: crypto.randomUUID(),
      socket,
      channels: new Set(),
      session: {
        role: null,
        gameId: null,
        principalType: null,
        principalId: null,
        accessLevel: null,
        teamId: null,
      },
      rateLimiter: createRateLimiter(config.maxCommandsPerMinute),
      remoteAddress: req.socket.remoteAddress || null,
      userAgent: req.headers['user-agent'] || null,
    };

    logger.info('ws_connected', {
      connectionId: connection.id,
      remoteAddress: connection.remoteAddress,
    });

    socket.isAlive = true;

    send(socket, createEvent('core.connected', {
      connectionId: connection.id,
      protocol: 'jotigames-wss.v1',
      now: new Date().toISOString(),
    }), {
      connectionId: connection.id,
      command: 'core.connected',
      type: 'event',
    });

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    socket.on('message', async (rawBuffer, isBinary) => {
      if (isBinary) {
        send(socket, createError(null, 'core.message', 'binary_not_supported'), {
          connectionId: connection.id,
          command: 'core.message',
          type: 'error',
        });
        return;
      }

      if (!connection.rateLimiter.allows()) {
        send(socket, createError(null, 'core.message', 'rate_limited'), {
          connectionId: connection.id,
          command: 'core.message',
          type: 'error',
        });
        return;
      }

      let raw;
      try {
        raw = JSON.parse(rawBuffer.toString('utf8'));
      } catch {
        send(socket, createError(null, 'core.message', 'invalid_json'), {
          connectionId: connection.id,
          command: 'core.message',
          type: 'error',
        });
        return;
      }

      const parsed = validateIncomingMessage(raw);
      if (!parsed.ok) {
        send(socket, createError(raw, raw?.command || 'core.message', parsed.error), {
          connectionId: connection.id,
          command: raw?.command || 'core.message',
          type: 'error',
        });
        return;
      }

      const incoming = parsed.message;
      try {
        const isAuthenticationCommand = incoming.command === 'core.subscribe' || incoming.command === 'core.publish';
        const isPublicCommand = incoming.command === 'core.ping' || isAuthenticationCommand;

        if (!isPublicCommand && !connection.session.role) {
          send(socket, createError(incoming, incoming.command, 'unauthenticated'), {
            connectionId: connection.id,
            command: incoming.command,
            type: 'error',
          });
          return;
        }

        const result = await router.dispatch(incoming.command, {
          incoming,
          connection,
          config,
          pubsub,
          logger,
        });

        if (!result.ok) {
          send(socket, createError(incoming, incoming.command, result.code, result.details), {
            connectionId: connection.id,
            command: incoming.command,
            type: 'error',
          });
          return;
        }

        if (result.payload) {
          send(socket, result.payload, {
            connectionId: connection.id,
            command: incoming.command,
            type: result.payload?.type || 'ack',
          });
        }
      } catch (error) {
        logger.error('command_failed', {
          connectionId: connection.id,
          command: incoming.command,
          error: error?.message || String(error),
        });

        send(socket, createError(incoming, incoming.command, 'internal_error'), {
          connectionId: connection.id,
          command: incoming.command,
          type: 'error',
        });
      }
    });

    socket.on('close', () => {
      pubsub.unsubscribeAll(connection);
      logger.info('ws_disconnected', { connectionId: connection.id });
    });

    socket.on('error', (error) => {
      logger.warn('ws_socket_error', {
        connectionId: connection.id,
        error: error?.message || String(error),
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }

      socket.isAlive = false;
      socket.ping();
    }
  }, config.heartbeatMs);

  async function start() {
    return new Promise((resolve) => {
      server.listen(config.port, config.host, () => {
        logger.info('wss_started', {
          host: config.host,
          port: config.port,
        });
        resolve();
      });
    });
  }

  async function stop() {
    clearInterval(heartbeat);

    for (const socket of wss.clients) {
      try {
        if (socket.readyState === socket.OPEN) {
          socket.close(1001, 'server_shutdown');
        }
      } catch {
      }
    }

    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }

        settled = true;
        resolve();
      };

      const hardCloseTimer = setTimeout(() => {
        for (const socket of wss.clients) {
          try {
            socket.terminate();
          } catch {
          }
        }
        finish();
      }, Math.max(500, Number(process.env.WS_SHUTDOWN_WS_TIMEOUT_MS || 2500)));

      wss.close(() => {
        clearTimeout(hardCloseTimer);
        finish();
      });
    });

    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }

        settled = true;
        resolve();
      };

      const httpCloseTimer = setTimeout(() => {
        try {
          server.closeAllConnections?.();
        } catch {
        }
        finish();
      }, Math.max(500, Number(process.env.WS_SHUTDOWN_HTTP_TIMEOUT_MS || 2500)));

      server.close(() => {
        clearTimeout(httpCloseTimer);
        finish();
      });
    });

  }

  return {
    start,
    stop,
  };
}

module.exports = {
  createRealtimeServer,
};
