'use strict';

const pino = require('pino');
const config = require('../config');

const logger = pino({
  level: config.logLevel,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

// Logger handed to Baileys (silent by default: it is very verbose)
const baileysLogger = pino({ level: config.baileysLogLevel });

/** Hide most digits of a phone number in logs: 252612345678 -> ******5678 */
const mask = (number) => {
  const s = String(number || '');
  return s.length <= 4 ? s : `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
};

module.exports = logger;
module.exports.baileysLogger = baileysLogger;
module.exports.mask = mask;