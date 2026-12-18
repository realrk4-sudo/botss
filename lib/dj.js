'use strict';

/**
 * Local JSON storage. No external database is used anywhere in this project.
 *
 *  - JsonStore : one JSON file, atomic writes (tmp file + rename), debounced saves,
 *                rolling .bak copy and automatic recovery from a corrupt file.
 *  - SessionDB : the set of JSON files that belong to ONE WhatsApp session
 *                (settings, groups, users, blocked, away). Every session gets its own folder,
 *                so data can never leak between connected accounts.
 */

const fs = require('fs');
const path = require('path');
const logger = require('./logger');

const stores = new Set();

const clone = (o) => JSON.parse(JSON.stringify(o));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Return a copy of `defaults` overlaid with `data` (recursively for plain objects). */
function withDefaults(defaults, data) {
  const out = clone(defaults);
  if (!isObj(data)) return out;
  for (const [k, v] of Object.entries(data)) {
    out[k] = isObj(v) && isObj(out[k]) ? withDefaults(out[k], v) : v;
  }
  return out;
}

class JsonStore {
  constructor(file, defaults = {}, { delay = 1000 } = {}) {
    this.file = file;
    this.defaults = defaults;
    this.delay = delay;
    this.timer = null;
    this.dirty = false;
    this.closed = false;
    this.lastBackup = 0;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.data = this._load();
    stores.add(this);
  }

  _load() {
    for (const f of [this.file, `${this.file}.bak`]) {
      if (!fs.existsSync(f)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (f !== this.file) logger.warn({ file: this.file }, 'JSON file was corrupt - restored from backup');
        return withDefaults(this.defaults, parsed);
      } catch (err) {
        logger.error({ file: f, err: err.message }, 'Corrupt JSON file moved aside');
        try {
          fs.renameSync(f, `${f}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
      }
    }
    return clone(this.defaults);
  }

  /** Schedule a write (debounced). */
  save() {
    if (this.closed) return;
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delay);
    if (this.timer.unref) this.timer.unref();
  }

  /** Write to disk right now (atomic). */
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = `${this.file}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      if (fs.existsSync(this.file) && Date.now() - this.lastBackup > 60_000) {
        fs.copyFileSync(this.file, `${this.file}.bak`);
        this.lastBackup = Date.now();
      }
      fs.renameSync(tmp, this.file);
    } catch (err) {
      this.dirty = true;
      logger.error({ file: this.file, err: err.message }, 'Failed to write JSON file');
    }
  }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flush();
    this.closed = true;
    stores.delete(this);
  }
}

/** Flush every open store (used on shutdown). */
function flushAll() {
  for (const s of stores) s.flush();
}

/* ───────────────────────── per-session database ───────────────────────── */

const DEFAULT_GROUP = {
  welcome: { enabled: false, message: '👋 Welcome @user to *{group}*!\nYou are member #{count}.' },
  goodbye: { enabled: false, message: '👋 @user has left *{group}*.' },
  antilink: { enabled: false, mode: 'delete' },
  antispam: { enabled: false },
};

const DEFAULT_AWAY = {
  enabled: false,
  message: '💤 I am currently away and will reply as soon as I can.',
  since: 0,
  cooldownMinutes: 60,
  replied: {},
};

const MAX_USERS = 5000;

class SessionDB {
  /**
   * @param {string} dir  folder that holds this session's JSON files
   * @param {object} defaults default settings (prefix, mode, botName, ...)
   */
  constructor(dir, defaults) {
    this.dir = dir;
    this._settings = new JsonStore(path.join(dir, 'settings.json'), defaults);
    this._groups = new JsonStore(path.join(dir, 'groups.json'), {});
    this._users = new JsonStore(path.join(dir, 'users.json'), {});
    this._blocked = new JsonStore(path.join(dir, 'blocked.json'), {});
    this._away = new JsonStore(path.join(dir, 'away.json'), DEFAULT_AWAY);
  }

  /* settings (bot settings, custom prefix, mode, names) */
  get settings() {
    return this._settings.data;
  }
  setSetting(key, value) {
    this._settings.data[key] = value;
    this._settings.save();
  }

  /* group settings (welcome, goodbye, antilink, antispam) */
  getGroup(jid) {
    const current = this._groups.data[jid];
    const group = withDefaults(DEFAULT_GROUP, current);
    if (!current) {
      this._groups.data[jid] = group;
      this._groups.save();
    } else {
      this._groups.data[jid] = group;
    }
    return group;
  }
  /** Mutate a group's settings: db.updateGroup(jid, (g) => { g.antilink.enabled = true; }) */
  updateGroup(jid, mutator) {
    const group = this.getGroup(jid);
    mutator(group);
    this._groups.data[jid] = group;
    this._groups.save();
    return group;
  }

  /* user information */
  touchUser(jid, name = '') {
    const key = String(jid).split('@')[0].split(':')[0];
    const now = Date.now();
    const u = this._users.data[key] || { jid, name: '', firstSeen: now, messages: 0 };
    u.jid = jid;
    if (name) u.name = name;
    u.lastSeen = now;
    u.messages += 1;
    this._users.data[key] = u;

    const keys = Object.keys(this._users.data);
    if (keys.length > MAX_USERS) {
      keys
        .sort((a, b) => this._users.data[a].lastSeen - this._users.data[b].lastSeen)
        .slice(0, keys.length - MAX_USERS)
        .forEach((k) => delete this._users.data[k]);
    }
    this._users.save();
    return u;
  }
  getUser(jid) {
    return this._users.data[String(jid).split('@')[0].split(':')[0]] || null;
  }
  listUsers() {
    return Object.values(this._users.data);
  }

  /* blocked users */
  isBlocked(numbers) {
    const list = Array.isArray(numbers) ? numbers : [numbers];
    return list.some((n) => Object.prototype.hasOwnProperty.call(this._blocked.data, String(n)));
  }
  block(number, reason = '') {
    this._blocked.data[String(number)] = { at: Date.now(), reason };
    this._blocked.save();
  }
  unblock(number) {
    const had = this.isBlocked(number);
    delete this._blocked.data[String(number)];
    this._blocked.save();
    return had;
  }
  listBlocked() {
    return Object.keys(this._blocked.data);
  }

  /* away messages */
  get away() {
    return this._away.data;
  }
  updateAway(mutator) {
    mutator(this._away.data);
    this._away.save();
    return this._away.data;
  }

  flush() {
    [this._settings, this._groups, this._users, this._blocked, this._away].forEach((s) => s.flush());
  }
  close() {
    [this._settings, this._groups, this._users, this._blocked, this._away].forEach((s) => s.close());
  }
}

module.exports = { JsonStore, SessionDB, flushAll, withDefaults, DEFAULT_GROUP };
