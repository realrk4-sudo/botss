'use strict';

/**
 * One WhatsApp connection (Baileys socket) for one linked account.
 *
 * Isolation: every session owns
 *   <DATA_DIR>/sessions/<number>/auth/   Baileys credentials (mode 0700)
 *   <DATA_DIR>/sessions/<number>/db/     its own JSON database
 * and receives its own socket / database in every command context.
 */

const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const config = require('../config');
const logger = require('./logger');
const { baileysLogger, mask } = logger;
const { SessionDB } = require('./db');
const { events } = require('../command');
const handler = require('./handler');

const baileys = require('@whiskeysockets/baileys');
const makeWASocket = baileys.default || baileys.makeWASocket;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, makeCacheableSignalKeyStore } = baileys;

let versionCache = null;
async function getWaVersion() {
  if (versionCache && Date.now() - versionCache.at < 6 * 3600_000) return versionCache.version;
  try {
    const { version } = await fetchLatestBaileysVersion();
    if (version) versionCache = { version, at: Date.now() };
  } catch {
    /* fall back to the version bundled with Baileys */
  }
  return versionCache?.version;
}

class Session extends EventEmitter {
  constructor(id, manager) {
    super();
    this.id = id;
    this.number = id;
    this.manager = manager;
    this.dir = path.join(config.sessionsDir, id);
    this.authDir = path.join(this.dir, 'auth');
    this.credsFile = path.join(this.authDir, 'creds.json');
    this.credsBackup = path.join(this.dir, 'creds.backup.json');
    this.db = new SessionDB(path.join(this.dir, 'db'), {
      prefix: config.defaultPrefix,
      mode: 'public',
      botName: config.botName,
      ownerName: '',
      stickerPack: config.botName,
      stickerAuthor: '',
    });
    this.log = logger.child({ session: mask(id) });

    this.sock = null;
    this.status = 'stopped'; // stopped | connecting | pairing | open | replaced | logged_out
    this.registered = false;
    this.wantPairing = false;
    this.pairingCode = null;
    this.pairingError = null;
    this.retries = 0;
    this.starting = false;
    this.stopping = false;
    this.connectedAt = 0;
    this.sentIds = new Set();
    this.reconnectTimer = null;
    this.backupTimer = null;
    this.broadcasting = false;
  }

  /* ───────── lifecycle ───────── */

  async start() {
    if (this.sock || this.starting) return;
    this.starting = true;
    this.stopping = false;
    clearTimeout(this.reconnectTimer);
    try {
      fs.mkdirSync(this.authDir, { recursive: true, mode: 0o700 });
      this.restoreCredsIfCorrupt();
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      this.registered = !!state.creds.registered;
      const version = await getWaVersion();

      const sockConfig = {
        logger: baileysLogger,
        browser: Browsers.ubuntu('Chrome'),
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, baileysLogger) },
        markOnlineOnConnect: false,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
        keepAliveIntervalMs: 25_000,
        connectTimeoutMs: 60_000,
        getMessage: async () => undefined,
      };
      if (version) sockConfig.version = version;

      const sock = makeWASocket(sockConfig);
      this.sock = sock;
      this.status = this.wantPairing && !this.registered ? 'pairing' : 'connecting';
      this.trackSentIds(sock);

      sock.ev.on('creds.update', async () => {
        if (sock !== this.sock) return;
        try {
          await saveCreds();
          this.registered = !!state.creds.registered;
          this.scheduleCredsBackup();
        } catch (err) {
          this.log.error({ err: err.message }, 'Failed to save credentials');
        }
      });

      sock.ev.on('connection.update', (update) => this.onConnection(sock, update).catch((e) => this.log.error({ err: e.message }, 'connection.update failed')));

      sock.ev.on('messages.upsert', ({ messages, type }) => {
        if (sock !== this.sock) return;
        for (const raw of messages) {
          const ts = Number(String(raw.messageTimestamp || 0));
          if (ts && Date.now() / 1000 - ts > 120) continue; // never answer old, offline-queued commands
          if (type !== 'notify' && !raw.key.fromMe) continue;
          handler.handle(this, raw).catch((err) => this.log.error({ err: err.message }, 'Message handler error'));
        }
      });

      for (const [name, fns] of events) {
        sock.ev.on(name, (payload) => {
          if (sock !== this.sock) return;
          for (const f of fns) {
            Promise.resolve()
              .then(() => f(this.context(), payload))
              .catch((err) => this.log.error({ event: name, err: err.message }, 'Event handler error'));
          }
        });
      }
    } catch (err) {
      this.sock = null;
      this.status = 'stopped';
      this.log.error({ err: err.message }, 'Failed to start session');
      this.scheduleReconnect();
    } finally {
      this.starting = false;
    }
  }

  async onConnection(sock, update) {
    if (sock !== this.sock) return;
    const { connection, lastDisconnect, qr } = update;

    // A QR event means the socket is ready: this is when a pairing code can be requested.
    if (qr && !sock.authState.creds.registered && this.wantPairing && !this.pairingCode) {
      try {
        const code = await sock.requestPairingCode(this.number);
        this.pairingCode = String(code).match(/.{1,4}/g)?.join('-') || String(code);
        this.pairingError = null;
        this.status = 'pairing';
        this.log.info('Pairing code generated');
      } catch (err) {
        this.pairingError = err.message || 'Could not request a pairing code';
        this.log.error({ err: err.message }, 'Pairing code request failed');
      }
    }

    if (connection === 'open') {
      this.status = 'open';
      this.registered = true;
      this.retries = 0;
      this.pairingCode = null;
      this.wantPairing = false;
      this.connectedAt = Date.now();
      if (!this.db.settings.ownerName) this.db.setSetting('ownerName', sock.user?.name || config.ownerName);
      this.scheduleCredsBackup();
      this.log.info('Connected');
      this.emit('open');
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      this.sock = null;
      this.connectedAt = 0;
      if (!this.registered) this.pairingCode = null;
      if (this.stopping) return;

      this.log.warn({ code }, 'Connection closed');
      if (code === DisconnectReason.loggedOut) {
        this.status = 'logged_out';
        this.emit('loggedOut');
      } else if (code === DisconnectReason.connectionReplaced) {
        this.status = 'replaced';
        this.log.warn('Session replaced: the same account is connected somewhere else. Not reconnecting.');
        this.emit('replaced');
      } else if (code === DisconnectReason.restartRequired) {
        this.status = 'connecting';
        this.scheduleReconnect(500, false);
      } else {
        this.status = 'connecting';
        this.scheduleReconnect();
      }
    }
  }

  scheduleReconnect(delay, countRetry = true) {
    if (this.stopping) return;
    clearTimeout(this.reconnectTimer);
    const wait = delay ?? Math.min(60_000, 2000 * 2 ** this.retries) + Math.floor(Math.random() * 1000);
    if (countRetry) this.retries += 1;
    this.reconnectTimer = setTimeout(() => this.start().catch(() => {}), wait);
  }

  async stop() {
    this.stopping = true;
    clearTimeout(this.reconnectTimer);
    const sock = this.sock;
    this.sock = null;
    this.status = 'stopped';
    this.connectedAt = 0;
    this.pairingCode = null;
    if (sock) {
      try {
        sock.end(undefined);
      } catch {
        /* ignore */
      }
    }
    this.backupCredsNow();
    this.db.flush();
  }

  async restart() {
    await this.stop();
    await new Promise((r) => setTimeout(r, 800));
    this.wantPairing = false;
    this.retries = 0;
    await this.start();
  }

  /** Unlink from WhatsApp (best effort) and stop. Files are deleted by the manager. */
  async logout() {
    const sock = this.sock;
    this.stopping = true;
    if (sock && this.status === 'open') {
      try {
        await sock.logout();
      } catch {
        /* already logged out / offline */
      }
    }
    await this.stop();
  }

  /* ───────── helpers ───────── */

  context() {
    return { sock: this.sock, session: this, db: this.db, config };
  }

  uptime() {
    return this.connectedAt ? (Date.now() - this.connectedAt) / 1000 : 0;
  }

  async waitForPairingCode(timeoutMs = 30_000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (this.pairingCode) return this.pairingCode;
      if (this.pairingError) throw new Error(this.pairingError);
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Timed out waiting for WhatsApp');
  }

  /** Remember ids of messages we send so we never process our own replies as commands. */
  trackSentIds(sock) {
    const original = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options) => {
      const res = await original(jid, content, options);
      const id = res?.key?.id;
      if (id) {
        this.sentIds.add(id);
        if (this.sentIds.size > 500) this.sentIds.delete(this.sentIds.values().next().value);
      }
      return res;
    };
  }

  /* ───────── credential protection ───────── */

  scheduleCredsBackup() {
    clearTimeout(this.backupTimer);
    this.backupTimer = setTimeout(() => this.backupCredsNow(), 10_000);
    if (this.backupTimer.unref) this.backupTimer.unref();
  }

  backupCredsNow() {
    try {
      if (!fs.existsSync(this.credsFile)) return;
      const raw = fs.readFileSync(this.credsFile, 'utf8');
      JSON.parse(raw); // only back up valid files
      fs.writeFileSync(this.credsBackup, raw, { mode: 0o600 });
    } catch {
      /* the live file may be mid-write; the next backup will succeed */
    }
  }

  restoreCredsIfCorrupt() {
    try {
      if (!fs.existsSync(this.credsFile)) return;
      JSON.parse(fs.readFileSync(this.credsFile, 'utf8'));
    } catch {
      if (fs.existsSync(this.credsBackup)) {
        fs.copyFileSync(this.credsBackup, this.credsFile);
        this.log.warn('creds.json was corrupt - restored from backup');
      }
    }
  }

  info() {
    return {
      number: this.number,
      status: this.status,
      registered: this.registered,
      name: this.sock?.user?.name || this.db.settings.ownerName || '',
      uptimeSeconds: Math.floor(this.uptime()),
      pairingCode: this.status === 'pairing' ? this.pairingCode : null,
    };
  }
}

module.exports = Session;