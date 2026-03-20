const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');
const WebSocket = require('ws');

function loadEnvironment(projectRoot) {
  const envFiles = [
    path.join(projectRoot, '.env'),
    path.join(projectRoot, '.env.local'),
    path.join(projectRoot, '.env.dev'),
    path.join(projectRoot, '.env.dev.local'),
  ];

  for (const filePath of envFiles) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

function getWsUrl() {
  if (process.env.WS_INTERNAL_URL) {
    return String(process.env.WS_INTERNAL_URL).trim();
  }

  const host = String(process.env.WS_HOST || '127.0.0.1').trim();
  const normalizedHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const port = Number(process.env.WS_PORT || 8081);

  return `ws://${normalizedHost}:${port}`;
}

async function main() {
  const projectRoot = path.resolve(__dirname, '..', '..');
  loadEnvironment(projectRoot);

  const targetCommand = String(process.argv[2] || '').trim();
  const payloadJson = String(process.argv[3] || '').trim();

  if (!targetCommand || !payloadJson) {
    throw new Error('Usage: node ws/scripts/super_admin_emit.js <command> <payload-json>');
  }

  const payload = JSON.parse(payloadJson);
  const apiKey = String(process.env.WS_SUPER_ADMIN_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('WS_SUPER_ADMIN_API_KEY is not configured');
  }

  const wsUrl = getWsUrl();
  const timeoutMs = Number(process.env.WS_SUPER_ADMIN_PUSH_TIMEOUT_MS || 6000);

  const result = await new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    let registered = false;

    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error(`WebSocket publish timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const finish = (error, data = null) => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
      }

      if (error) {
        reject(error);
        return;
      }

      resolve(data);
    };

    socket.on('open', () => {
      socket.send(JSON.stringify({
        command: 'super_admin.register',
        payload: { apiKey },
      }));
    });

    socket.on('message', (buffer) => {
      let incoming;
      try {
        incoming = JSON.parse(buffer.toString('utf8'));
      } catch {
        return;
      }

      if (incoming.type === 'error') {
        const code = incoming?.error?.code || 'unknown_error';
        finish(new Error(`WebSocket server error: ${code}`));
        return;
      }

      if (incoming.type !== 'ack') {
        return;
      }

      if (incoming.command === 'super_admin.register' && !registered) {
        registered = true;
        socket.send(JSON.stringify({
          command: targetCommand,
          payload,
        }));
        return;
      }

      if (registered && incoming.command === targetCommand) {
        finish(null, incoming?.payload ?? null);
      }
    });

    socket.on('error', (error) => {
      finish(error instanceof Error ? error : new Error(String(error)));
    });

    socket.on('close', () => {
      if (!registered) {
        finish(new Error('WebSocket closed before super_admin registration completed'));
      }
    });
  });

  if (result !== null) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
