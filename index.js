'use strict';

const config = require('./config');
const logger = require('./lib/logger');
const { ensureStorage } = require('./lib/storage');
const { flushAll } = require('./lib/db');
const { loadPlugins, list } = require('./command');
const { SessionManager } = require('./lib/manager');
const { startServer } = require('./lib/server');

process.on('unhandledRejection', (err) => logger.error({ err: err?.message || String(err) }, 'Unhandled rejection'));
process.on('uncaughtException', (err) => logger.error({ err: err?.message || String(err) }, 'Uncaught exception'));

async function main() {
  logger.info(`${config.botName} v${config.version} starting`);
  ensureStorage();

  const { loaded, failed } = loadPlugins();
  logger.info({ plugins: loaded.length, commands: list.length, failed: failed.length }, 'Plugins loaded');
  if (failed.length) logger.warn({ failed }, 'Some plugins failed to load');

  const manager = new SessionManager();
  await manager.init();
  const server = startServer(manager);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down: saving data and closing sessions');
    server.close();
    try {
      await manager.stopAll(); // sockets are closed WITHOUT logging out, so sessions survive the restart
    } finally {
      flushAll();
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err: err.message }, 'Failed to start');
  process.exit(1);
});