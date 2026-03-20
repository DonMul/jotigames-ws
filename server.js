const path = require('node:path');
const dotenv = require('dotenv');
const { readConfig } = require('./src/core/config');
const { createLogger } = require('./src/core/logger');
const { createRealtimeServer } = require('./src/core/realtimeServer');

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '.env.local') });

process.env.TZ = process.env.APP_TIMEZONE || process.env.TZ || 'Europe/Amsterdam';

async function main() {
	const logger = createLogger();

	let app;
	let shuttingDown = false;
	try {
		const config = readConfig();
		app = createRealtimeServer(config, logger);
		await app.start();

		const shutdown = async (signal) => {
			if (shuttingDown) {
				logger.warn('wss_shutdown_already_in_progress', { signal });
				return;
			}

			shuttingDown = true;
			const forceExitMs = Math.max(1000, Number(process.env.WS_FORCE_EXIT_TIMEOUT_MS || 8000));
			const forcedExitTimer = setTimeout(() => {
				logger.error('wss_shutdown_forced_exit', { signal, timeoutMs: forceExitMs });
				process.exit(1);
			}, forceExitMs);
			if (typeof forcedExitTimer.unref === 'function') {
				forcedExitTimer.unref();
			}

			logger.info('wss_shutdown_signal', { signal });
			if (!app) {
				clearTimeout(forcedExitTimer);
				process.exit(0);
				return;
			}

			try {
				await app.stop();
				clearTimeout(forcedExitTimer);
				process.exit(0);
			} catch (error) {
				logger.error('wss_shutdown_failed', {
					signal,
					error: error?.message || String(error),
				});
				clearTimeout(forcedExitTimer);
				process.exit(1);
			}
		};

		process.once('SIGTERM', shutdown);
		process.once('SIGINT', shutdown);
	} catch (error) {
		logger.error('wss_start_failed', {
			error: error?.message || String(error),
		});

		if (app) {
			await app.stop();
		}

		process.exit(1);
	}
}

main();
