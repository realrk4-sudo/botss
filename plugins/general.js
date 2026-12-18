'use strict';

const os = require('os');
const { cmd, getCommand, list, CATEGORIES } = require('../command');
const fn = require('../lib/functions');
const config = require('../config');

const botName = (ctx) => ctx.db.settings.botName || config.botName;

cmd({ pattern: 'ping', desc: 'Check the bot response speed', category: 'general' }, async (m, ctx) => {
  const start = Date.now();
  const sent = await m.reply('🏓 Pinging...');
  const text = `🏓 *Pong!* ${Date.now() - start} ms`;
  try {
    await ctx.sock.sendMessage(m.chat, { text, edit: sent.key });
  } catch {
    await m.reply(text);
  }
});

cmd({ pattern: 'alive', desc: 'Check that the bot is online', category: 'general' }, async (m, ctx) => {
  await m.reply(
    `✅ *${botName(ctx)}* is alive!\n\n⏱️ Uptime: ${fn.formatUptime(ctx.session.uptime())}\n📌 Prefix: ${ctx.prefix}\n🔓 Mode: ${ctx.db.settings.mode}\n\nType *${ctx.prefix}menu* to see all commands.`,
  );
});

cmd({ pattern: 'runtime', alias: ['uptime'], desc: 'Show how long the bot has been running', category: 'general' }, async (m, ctx) => {
  await m.reply(`⏱️ *Runtime*\n\nThis session: ${fn.formatUptime(ctx.session.uptime())}\nServer process: ${fn.formatUptime(process.uptime())}`);
});

cmd({ pattern: 'info', alias: ['botinfo'], desc: 'Show bot information', category: 'general' }, async (m, ctx) => {
  const mem = process.memoryUsage();
  await m.reply(
    [
      `🤖 *${botName(ctx)}* v${config.version}`,
      '',
      `👑 Owner: ${ctx.db.settings.ownerName || config.ownerName}`,
      `📌 Prefix: ${ctx.prefix}`,
      `🔓 Mode: ${ctx.db.settings.mode}`,
      `📦 Commands: ${list.length}`,
      `⏱️ Uptime: ${fn.formatUptime(ctx.session.uptime())}`,
      `🧠 Memory: ${fn.formatBytes(mem.rss)}`,
      `🖥️ Platform: ${os.platform()} · Node ${process.version}`,
    ].join('\n'),
  );
});

cmd({ pattern: 'owner', alias: ['creator'], desc: 'Send the bot owner contact card', category: 'general' }, async (m, ctx) => {
  const name = ctx.db.settings.ownerName || config.ownerName;
  const number = ctx.session.number;
  const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nTEL;type=CELL;waid=${number}:+${number}\nEND:VCARD`;
  await m.send({ contacts: { displayName: name, contacts: [{ vcard }] } });
});

cmd({ pattern: 'help', desc: 'Show help for a command', usage: '[command]', category: 'general' }, async (m, ctx) => {
  const name = (ctx.args[0] || '').replace(ctx.prefix, '').toLowerCase();
  if (!name) {
    const counts = Object.entries(CATEGORIES)
      .map(([k, c]) => [c, list.filter((x) => x.category === k).length])
      .filter(([, n]) => n)
      .map(([c, n]) => `${c.emoji} ${c.label}: ${n}`);
    return m.reply(`📖 *Help*\n\n${counts.join('\n')}\n\nUse *${ctx.prefix}menu* for the full list or *${ctx.prefix}help <command>* for details.`);
  }
  const c = getCommand(name);
  if (!c) return m.reply(`❌ Unknown command "${name}".`);
  const perms = [c.owner && 'owner only', c.platformAdmin && 'platform admin only', c.admin && 'group admins', c.botAdmin && 'bot must be admin', c.group && !c.admin && 'groups only', c.private && 'private chat only'].filter(Boolean);
  return m.reply(
    [
      `📖 *${ctx.prefix}${c.name}*`,
      c.desc,
      '',
      `Usage: ${ctx.prefix}${c.name}${c.usage ? ` ${c.usage}` : ''}`,
      c.aliases.length ? `Aliases: ${c.aliases.map((a) => ctx.prefix + a).join(', ')}` : null,
      `Category: ${CATEGORIES[c.category].label}`,
      perms.length ? `Access: ${perms.join(', ')}` : null,
    ].filter((l) => l !== null).join('\n'),
  );
});

cmd({ pattern: 'profile', alias: ['whois'], desc: 'Show a profile (yours, a mention or a replied user)', usage: '[@user]', category: 'general' }, async (m, ctx) => {
  const target = fn.getTargets(m, ctx.args)[0] || m.sender;
  const number = fn.jidNumber(target);
  const user = ctx.db.getUser(target);
  const name = (target === m.sender && m.pushName) || user?.name || 'Unknown';

  let about = '';
  try {
    const res = await ctx.sock.fetchStatus(target);
    about = (Array.isArray(res) ? res[0]?.status?.status : res?.status) || '';
  } catch {
    /* hidden or unavailable */
  }

  let role = '';
  if (m.isGroup) {
    const g = await ctx.getGroup();
    const p = fn.matchParticipant(g.meta, target);
    role = p ? (p.admin ? 'Admin' : 'Member') : '';
  }

  const caption = [`👤 *Profile*`, '', `Name: ${name}`, `Number: +${number}`, about ? `About: ${fn.truncate(about, 200)}` : null, role ? `Group role: ${role}` : null]
    .filter(Boolean)
    .join('\n');

  try {
    const url = await ctx.sock.profilePictureUrl(target, 'image');
    return await m.send({ image: { url }, caption, mentions: [target] });
  } catch {
    return m.reply(caption, { mentions: [target] });
  }
});

cmd({ pattern: 'repo', alias: ['source'], desc: 'Show the project repository', category: 'general' }, async (m, ctx) => {
  if (!config.repoUrl) return m.reply('ℹ️ No repository link has been configured (REPO_URL).');
  await m.reply(`📦 *${botName(ctx)}* source code:\n${config.repoUrl}`);
});