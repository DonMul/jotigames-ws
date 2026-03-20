function nowIso() {
  return new Date().toISOString();
}

function validateIncomingMessage(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid_format' };
  }

  const { command, payload } = raw;
  if (typeof command !== 'string' || command.trim() === '') {
    return { ok: false, error: 'missing_command' };
  }

  if (payload !== undefined && (typeof payload !== 'object' || payload === null || Array.isArray(payload))) {
    return { ok: false, error: 'invalid_payload' };
  }

  return {
    ok: true,
    message: {
      command: command.trim(),
      payload: payload || {},
      ts: typeof raw.ts === 'string' ? raw.ts : nowIso(),
      meta: typeof raw.meta === 'object' && raw.meta !== null ? raw.meta : {},
      raw,
    },
  };
}

function createAck(_incoming, command, payload = {}) {
  return {
    type: 'ack',
    command,
    ts: nowIso(),
    payload,
  };
}

function createError(_incoming, command, code, details) {
  return {
    type: 'error',
    command,
    ts: nowIso(),
    error: {
      code,
      details: details || null,
    },
  };
}

function createEvent(command, payload = {}, channel = null) {
  return {
    type: 'event',
    event: command,
    channel,
    ts: nowIso(),
    payload,
  };
}

module.exports = {
  validateIncomingMessage,
  createAck,
  createError,
  createEvent,
};
