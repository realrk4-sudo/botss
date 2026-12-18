'use strict';

const path = require('path');
require('dotenv').config();

const pkg = require('./package.json');

const str = (key, fallback = '') => {
  const v = process.env[key];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
};
const num = (key, fallback) => {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};
const bool = (key, fallback = false) => {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
};
const numbers = (key) =>
  str(key)
    .split(',')
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean);

const dataDir = path.resolve(str('DATA_DIR', path.join(__dirname, 'data')));
const prefix = str('PREFIX', '.');
const isRender = process.env.RENDER === 'true';

module.exports = Object.freeze({
  botName: str('BOT_NAME', '5B BOT'),
  version: pkg.version,
  ownerName: str('OWNER_NAME', '5B Team'),
  defaultPrefix: /\s/.test(prefix) || prefix.length > 3 ? '.' : prefix,
  timezone: str('TIMEZONE', 'UTC'),
  repoUrl: str('REPO_URL'),
  menuImage: path.join(__dirname, 'media', 'menu.jpg'),

  port: num('PORT', 3000),
  trustProxy: bool('TRUST_PROXY', isRender),
  isRender,

  dataDir,
  sessionsDir: path.join(dataDir, 'sessions'),
  globalDir: path.join(dataDir, 'global'),
  allowEphemeral: bool('ALLOW_EPHEMERAL_STORAGE', false),

  adminNumbers: numbers('OWNER_NUMBER'),
  accessKey: str('ACCESS_KEY'),
  adminKey: str('ADMIN_KEY'),
  maxSessions: Math.max(1, num('MAX_SESSIONS', 25)),
  pairingTimeoutMs: Math.max(60, num('PAIRING_TIMEOUT_SECONDS', 180)) * 1000,
  startStaggerMs: 1500,

  broadcastMax: Math.max(1, num('BROADCAST_MAX', 100)),
  enableEval: bool('ENABLE_EVAL', false),

  ai: {
    apiKey: str('AI_API_KEY'),
    baseUrl: str('AI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: str('AI_MODEL', 'gpt-4o-mini'),
    imageModel: str('AI_IMAGE_MODEL'),
  },
  tenorKey: str('TENOR_API_KEY'),

  logLevel: str('LOG_LEVEL', 'info'),
  baileysLogLevel: str('BAILEYS_LOG_LEVEL', 'silent'),
});