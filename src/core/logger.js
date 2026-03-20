const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function createLogger(level = process.env.WS_LOG_LEVEL || 'info') {
  const appEnv = String(process.env.APP_ENV || '').trim().toLowerCase();
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  const wsSilent = String(process.env.WS_SILENT || '0').trim() === '1';
  const silentInProd = wsSilent || appEnv === 'prod' || nodeEnv === 'production';

  if (silentInProd) {
    const noop = () => {};
    return {
      debug: noop,
      info: noop,
      warn: noop,
      error: noop,
    };
  }

  const minLevel = LEVELS[level] ?? LEVELS.info;

  function log(currentLevel, message, extra) {
    if ((LEVELS[currentLevel] ?? LEVELS.info) < minLevel) {
      return;
    }

    const base = {
      ts: new Date().toISOString(),
      level: currentLevel,
      message,
    };

    const line = extra ? { ...base, ...extra } : base;
    const serialized = JSON.stringify(line);
    if (currentLevel === 'error' || currentLevel === 'warn') {
      console.error(serialized);
      return;
    }

    console.log(serialized);
  }

  return {
    debug: (message, extra) => log('debug', message, extra),
    info: (message, extra) => log('info', message, extra),
    warn: (message, extra) => log('warn', message, extra),
    error: (message, extra) => log('error', message, extra),
  };
}

module.exports = {
  createLogger,
};
