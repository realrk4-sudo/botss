'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('./logger');

/** True when `dir` lives on its own mounted volume (e.g. a Render persistent disk). null = unknown. */
function isOnMountedVolume(dir) {
  try {
    const real = fs.realpathSync(dir);
    const mounts = fs
      .readFileSync('/proc/mounts', 'utf8')
      .split('\n')
      .map((line) => line.split(' ')[1])
      .filter(Boolean)
      .map((p) => p.replace(/\\040/g, ' '));
    return mounts.some((mp) => mp !== '/' && (real === mp || real.startsWith(mp.endsWith('/') ? mp : `${mp}/`)));
  } catch {
    return null;
  }
}

/** Create the data folders, verify they are writable and, on Render, that they are persistent. */
function ensureStorage() {
  for (const dir of [config.dataDir, config.sessionsDir, config.globalDir]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const probe = path.join(config.dataDir, '.write-test');
  try {
    fs.writeFileSync(probe, String(Date.now()));
    fs.unlinkSync(probe);
  } catch (err) {
    throw new Error(`DATA_DIR "${config.dataDir}" is not writable: ${err.message}`);
  }

  if (config.isRender) {
    const mounted = isOnMountedVolume(config.dataDir);
    if (mounted === false) {
      const msg =
        `DATA_DIR "${config.dataDir}" is NOT on a persistent disk. WhatsApp sessions and data would be ` +
        'erased on every restart or deploy. Attach a Render Disk and set DATA_DIR to its mount path ' +
        '(e.g. /var/data), or set ALLOW_EPHEMERAL_STORAGE=true to run without persistence.';
      if (!config.allowEphemeral) throw new Error(msg);
      logger.warn(msg);
    } else if (mounted === null) {
      logger.warn('Could not verify that DATA_DIR is on a persistent disk (/proc/mounts unreadable).');
    }
  }

  logger.info({ dataDir: config.dataDir }, 'Storage ready');
}

module.exports = { ensureStorage, isOnMountedVolume };