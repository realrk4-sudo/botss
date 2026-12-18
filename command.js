'use strict';

/**
 * Command / plugin registry.
 *
 * A plugin is any .js file in /plugins. It registers itself by calling:
 *   cmd({...info}, async (m, ctx) => {})   a prefix command
 *   hook(name, async (m, ctx) => bool)     runs on every message before commands (return true to stop)
 *   event(name, async (ctx, payload) => {}) listens to a Baileys event (e.g. group-participants.update)
 *
 * The registry is process-wide; every WhatsApp session shares the same command definitions but receives
 * its own `ctx` (its own socket and its own database) when a command runs - sessions never share state.
 */

const fs = require('fs');
const path = require('path');
const logger = require('./lib/logger');

const CATEGORIES = Object.freeze({
  general: { label: 'GENERAL', emoji: '🧭' },
  group: { label: 'GROUP MANAGEMENT', emoji: '👥' },
  sticker: { label: 'STICKER', emoji: '🎨' },
  ai: { label: 'AI', emoji: '🤖' },
  tools: { label: 'TOOLS', emoji: '🛠️' },
  away: { label: 'AWAY MODE', emoji: '💤' },
  owner: { label: 'OWNER', emoji: '👑' },
});

const commands = new Map(); // name or alias -> definition
const list = []; // unique command definitions, in registration order
const hooks = [];
const events = new Map(); // event name -> handlers[]

/**
 * Register a command.
 * info: { pattern, alias[], desc, usage, category, owner, platformAdmin, admin, botAdmin, group, private, cooldown }
 *  - owner         only the account that is linked to this session
 *  - platformAdmin only numbers listed in OWNER_NUMBER (server operator)
 *  - admin         group admins (implies group-only)
 *  - botAdmin      bot must be a group admin (implies group-only)
 *  - group/private restrict the chat type
 *  - cooldown      seconds between uses per user
 */
function cmd(info, run) {
  if (!info || typeof info !== 'object') throw new TypeError('cmd(): info object required');
  const name = String(info.pattern || '').toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error(`Invalid command name "${info.pattern}"`);
  if (typeof run !== 'function') throw new TypeError(`cmd(${name}): handler must be a function`);
  if (!info.desc) throw new Error(`Command "${name}" needs a description`);

  const category = info.category || 'general';
  if (!CATEGORIES[category]) throw new Error(`Command "${name}" has unknown category "${category}"`);
  if ((info.admin || info.botAdmin || info.group) && info.private) {
    throw new Error(`Command "${name}" cannot be both group-only and private-only`);
  }

  const aliases = [...new Set((info.alias || []).map((a) => String(a).toLowerCase()))];
  const def = Object.freeze({
    name,
    aliases,
    desc: String(info.desc),
    usage: info.usage ? String(info.usage) : '',
    category,
    owner: !!info.owner,
    platformAdmin: !!info.platformAdmin,
    admin: !!info.admin,
    botAdmin: !!info.botAdmin,
    group: !!(info.group || info.admin || info.botAdmin),
    private: !!info.private,
    cooldown: Number(info.cooldown) || 0,
    run,
  });

  for (const key of [name, ...aliases]) {
    if (commands.has(key)) throw new Error(`Duplicate command or alias "${key}"`);
    commands.set(key, def);
  }
  list.push(def);
  return def;
}

/** Register a pre-command hook. Lower priority number runs first. */
function hook(name, fn, priority = 50) {
  if (typeof fn !== 'function') throw new TypeError(`hook(${name}): fn must be a function`);
  hooks.push({ name, fn, priority });
  hooks.sort((a, b) => a.priority - b.priority);
}

/** Register a Baileys event handler. */
function event(name, fn) {
  if (typeof fn !== 'function') throw new TypeError(`event(${name}): fn must be a function`);
  if (!events.has(name)) events.set(name, []);
  events.get(name).push(fn);
}

const getCommand = (name) => commands.get(String(name).toLowerCase());

/** Load every .js file from the plugins folder. A broken plugin is reported but never stops the bot. */
function loadPlugins(dir = path.join(__dirname, 'plugins')) {
  const loaded = [];
  const failed = [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .sort();
  for (const file of files) {
    const before = list.length;
    try {
      require(path.join(dir, file));
      loaded.push({ file, commands: list.length - before });
    } catch (err) {
      failed.push({ file, error: err.message });
      logger.error({ plugin: file, err: err.message }, 'Plugin failed to load');
    }
  }
  return { loaded, failed };
}

module.exports = { cmd, hook, event, getCommand, loadPlugins, commands, list, hooks, events, CATEGORIES };