import http from 'node:http';
import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { closeFirebase, initFirebase } from './config/firebase.js';
import { getLogger } from './config/logger.js';
import { ensureStorageDirectory } from './config/storage.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// Initializes storage, Firebase Admin, HTTP server, and graceful shutdown hooks.
async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = getLogger();

  await ensureStorageDirectory(env);
  initFirebase(env);

  const app = createApp(env);
  const server = http.createServer(app);
  server.requestTimeout = env.REQUEST_TIMEOUT_MS;
  server.headersTimeout = Math.min(env.REQUEST_TIMEOUT_MS + 5_000, 60_000);
  server.keepAliveTimeout = 5_000;

  let isShuttingDown = false;

  const shutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown initiated');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr.message }, 'Error closing HTTP server');
      }
      await closeFirebase();
      clearTimeout(forceTimer);
      logger.info('Server shut down cleanly');
      process.exit(closeErr ? 1 : 0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.listen(env.PORT, env.HOST, () => {
    logger.info(
      {
        host: env.HOST,
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
      },
      `${env.APP_NAME} backend listening : ${env.APP_BASE_URL}`,
    );
  });
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Fatal startup error';
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
