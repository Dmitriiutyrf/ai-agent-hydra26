const { ENV } = require('./config/env');
const KernelLogger = require('./agent/logger');

process.on('uncaughtException', (err) => {
  KernelLogger.log('ERROR', `[UNCAUGHT] ${err.message}`);
});
process.on('unhandledRejection', (reason) => {
  KernelLogger.log('ERROR', `[UNHANDLED] ${reason}`);
});

const { startServer } = require('./server');
startServer();

KernelLogger.log('INFO', `[BOOT] Hydra started on port ${ENV.PORT}`);
