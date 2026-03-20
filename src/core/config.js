const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

function loadEnvironment(baseDir) {
  const envFiles = [
    path.join(baseDir, '.env'),
    path.join(baseDir, '.env.local'),
    path.join(baseDir, '.env.dev'),
    path.join(baseDir, '.env.dev.local'),
  ];

  for (const filePath of envFiles) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

function readConfig() {
  const workspaceRoot = path.resolve(__dirname, '..', '..', '..');
  loadEnvironment(workspaceRoot);

  const backendApiBaseUrl = (process.env.BACKEND_API_BASE_URL || process.env.APP_PUBLIC_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');

  return {
    host: process.env.WS_HOST || '0.0.0.0',
    port: Number(process.env.WS_PORT || 8081),
    heartbeatMs: Number(process.env.WS_HEARTBEAT_MS || 30000),
    maxPayloadBytes: Number(process.env.WS_MAX_PAYLOAD_BYTES || 256 * 1024),
    maxCommandsPerMinute: Number(process.env.WS_MAX_COMMANDS_PER_MINUTE || 600),
    wsToBackendApiKey: process.env.WS_TO_BACKEND_API_KEY || '',
    backendToWsApiKey: process.env.BACKEND_TO_WS_API_KEY || '',
    backendApiBaseUrl,
    backendVerifyAccessPath: process.env.WS_BACKEND_VERIFY_ACCESS_PATH || '/api/auth/token/verify-access',
    backendRequestTimeoutMs: Number(process.env.WS_BACKEND_TIMEOUT_MS || 4000),
  };
}

module.exports = {
  readConfig,
};
