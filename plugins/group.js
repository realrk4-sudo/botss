'use strict';

const { cmd, hook, event } = require('../command');
const fn = require('../lib/functions');

const { UserError } = fn;
const toggle = (v) => ['on', 'enable', 'true', '1'].includes(v) ? true : ['off', 'disable', 'false', '0'].includes(v) ? false : null;

/* ───────────── participant management ───────────── */

cmd({ pattern: 'kick', alias: ['remove'], desc: 'Remove members from the group', usage: '@user | reply', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  const g = await ctx.getGroup();
  const targets = fn.getTargets(m, ctx.args).map((j) => fn.matchParticipant(g.meta, j)).filter((p) => p && !fn.intersects(fn.participantIds(p), g.botIds));
  if (!targets.length) throw new UserError(`Mention or reply to the member(s) to remove.\nExample: ${ctx.prefix}kick @user`);
  await ctx.sock.groupParticipantsUpdate(m.chat, targets.map((p) => p.id), 'remove');
  fn.invalidateGroupMeta(ctx.sock, m.chat);
  await m.reply(`✅ Removed ${targets.length} member(s).`);
});

cmd({ pattern: 'add', desc: 'Add members by phone number', usage: '<number> [number...]', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  const numbers = ctx.args.map(fn.normalizeNumber).filter(Boolean);
  if (!numbers.length) throw new UserError(`Usage: ${ctx.prefix}add <number with country code>`);
  const results = await ctx.sock.groupParticipantsUpdate(m.chat, numbers.map(fn.toJid), 'add');
  fn.invalidateGroupMeta(ctx.sock, m.chat);
  const reasons = { 200: 'added', 403: 'privacy settings - send them the invite link', 408: 'recently left', 409: 'already in the group' };
  const lines = (results || []).map((r) => `• +${fn.jidNumber(r.jid || r.content?.attrs?.jid || '')}: ${reasons[r.status] || `failed (${r.status})`}`);
  await m.reply(`👥 *Add result*\n${lines.join('\n') || 'Done.'}`);
});

for (const [name, action, desc, done] of [
  ['promote', 'promote', 'Make members group admins', 'promoted to admin'],
  ['demote', 'demote', 'Remove admin rights from members', 'demoted to member'],
]) {
  cmd({ pattern: name, desc, usage: '@user | reply', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
    const g = await ctx.getGroup();
    const targets = fn.getTargets(m, ctx.args).map((j) => fn.matchParticipant(g.meta, j)).filter(Boolean);
    if (!targets.length) throw new UserError(`Mention or reply to a member.\nExample: ${ctx.prefix}${name} @user`);
    await ctx.sock.groupParticipantsUpdate(m.chat, targets.map((p) => p.id), action);
    fn.invalidateGroupMeta(ctx.sock, m.chat);
    await m.reply(`✅ ${targets.length} member(s) ${done}.`);
  });
}

/* ───────────── group settings ───────────── */

cmd({ pattern: 'mute', alias: ['close'], desc: 'Only admins can send messages', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  await ctx.sock.groupSettingUpdate(m.chat, 'announcement');
  await m.reply('🔇 Group muted. Only admins can send messages.');
});

cmd({ pattern: 'unmute', alias: ['open'], desc: 'Allow everyone to send messages', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  await ctx.sock.groupSettingUpdate(m.chat, 'not_announcement');
  await m.reply('🔊 Group unmuted. Everyone can send messages.');
});

cmd({ pattern: 'tagall', alias: ['everyone'], desc: 'Mention every member', usage: '[message]', category: 'group', admin: true, cooldown: 30 }, async (m, ctx) => {
  const g = await ctx.getGroup();
  const ids = g.participants.map((p) => p.id);
  const lines = ids.map((id) => `• @${fn.jidNumber(id)}`);
  await m.send({ text: `📢 *${ctx.text || 'Attention everyone'}*\n\n${lines.join('\n')}`, mentions: ids });
});

cmd({ pattern: 'hidetag', alias: ['notify'], desc: 'Send a message that silently mentions everyone', usage: '<message> | reply', category: 'group', admin: true, cooldown: 15 }, async (m, ctx) => {
  const text = ctx.text || m.quoted?.body;
  if (!text) throw new UserError(`Usage: ${ctx.prefix}hidetag <message>`);
  const g = await ctx.getGroup();
  await ctx.sock.sendMessage(m.chat, { text, mentions: g.participants.map((p) => p.id) });
});

cmd({ pattern: 'groupinfo', alias: ['ginfo'], desc: 'Show information about this group', category: 'group', group: true }, async (m, ctx) => {
  const g = await ctx.getGroup();
  const meta = g.meta;
  const admins = meta.participants.filter((p) => p.admin).length;
  const settings = ctx.db.getGroup(m.chat);
  const created = meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('en-GB') : 'unknown';
  await m.reply(
    [
      `👥 *${meta.subject}*`,
      '',
      `🆔 ${meta.id}`,
      `👤 Members: ${meta.participants.length} (${admins} admins)`,
      `📅 Created: ${created}`,
      `🔒 Messages: ${meta.announce ? 'admins only' : 'everyone'}`,
      `⚙️ Edit info: ${meta.restrict ? 'admins only' : 'everyone'}`,
      `🔗 Anti-link: ${settings.antilink.enabled ? `on (${settings.antilink.mode})` : 'off'}`,
      `🚫 Anti-spam: ${settings.antispam.enabled ? 'on' : 'off'}`,
      `👋 Welcome: ${settings.welcome.enabled ? 'on' : 'off'} · Goodbye: ${settings.goodbye.enabled ? 'on' : 'off'}`,
      meta.desc ? `\n📝 ${fn.truncate(meta.desc, 400)}` : null,
    ].filter((l) => l !== null).join('\n'),
  );
});

cmd({ pattern: 'link', alias: ['invite'], desc: 'Get the group invite link', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  const code = await ctx.sock.groupInviteCode(m.chat);
  await m.reply(`🔗 https://chat.whatsapp.com/${code}`);
});

cmd({ pattern: 'resetlink', alias: ['revoke'], desc: 'Revoke the old invite link and create a new one', category: 'group', admin: true, botAdmin: true }, async (m, ctx) => {
  const code = await ctx.sock.groupRevokeInvite(m.chat);
  await m.reply(`✅ Link reset.\n🔗 https://chat.whatsapp.com/${code}`);
});

/* ───────────── welcome / goodbye ───────────── */

for (const kind of ['welcome', 'goodbye']) {
  cmd({
    pattern: kind,
    desc: `Configure the ${kind} message`,
    usage: 'on | off | set <message> | reset',
    category: 'group',
    admin: true,
  }, async (m, ctx) => {
    const sub = (ctx.args[0] || '').toLowerCase();
    const { DEFAULT_GROUP } = require('../lib/db');
    const current = ctx.db.getGroup(m.chat)[kind];
    if (toggle(sub) !== null) {
      ctx.db.updateGroup(m.chat, (g) => { g[kind].enabled = toggle(sub); });
      return m.reply(`✅ ${kind} message ${toggle(sub) ? 'enabled' : 'disabled'}.`);
    }
    if (sub === 'set') {
      const message = ctx.text.slice(3).trim();
      if (!message) throw new UserError('Write the message after "set". Placeholders: @user {group} {count}');
      ctx.db.updateGroup(m.chat, (g) => { g[kind].message = fn.truncate(message, 800); });
      return m.reply(`✅ ${kind} message saved.`);
    }
    if (sub === 'reset') {
      ctx.db.updateGroup(m.chat, (g) => { g[kind].message = DEFAULT_GROUP[kind].message; });
      return m.reply(`✅ ${kind} message reset to default.`);
    }
    return m.reply(`👋 *${kind}* is ${current.enabled ? 'on' : 'off'}\n\n${current.message}\n\nUsage: ${ctx.prefix}${kind} on | off | set <message> | reset\nPlaceholders: @user {group} {count}`);
  });
}

event('group-participants.update', async (ctx, { id, participants, action }) => {
  fn.invalidateGroupMeta(ctx.sock, id);
  if (action !== 'add' && action !== 'remove') return;
  const kind = action === 'add' ? 'welcome' : 'goodbye';
  const settings = ctx.db.getGroup(id)[kind];
  if (!settings.enabled) return;

  const jids = participants.map((p) => (typeof p === 'string' ? p : p.phoneNumber || p.id)).filter(Boolean);
  const self = fn.idSet([ctx.sock.user?.id, ctx.sock.user?.lid]);
  const meta = await fn.getGroupMeta(ctx.sock, id, true);

  for (const jid of jids) {
    if (self.has(fn.jidNumber(jid))) continue;
    const text = settings.message
      .replace(/@user/g, `@${fn.jidNumber(jid)}`)
      .replace(/\{group\}/g, meta.subject)
      .replace(/\{count\}/g, String(meta.participants.length));
    await ctx.sock.sendMessage(id, { text, mentions: [jid] });
  }
});

/* ───────────── anti-link ───────────── */

cmd({ pattern: 'antilink', desc: 'Delete links sent by non-admins', usage: 'on | off | mode delete|warn|kick', category: 'group', admin: true }, async (m, ctx) => {
  const sub = (ctx.args[0] || '').toLowerCase();
  if (toggle(sub) !== null) {
    ctx.db.updateGroup(m.chat, (g) => { g.antilink.enabled = toggle(sub); });
    const g = await ctx.getGroup();
    return m.reply(`🔗 Anti-link ${toggle(sub) ? 'enabled' : 'disabled'}.${toggle(sub) && !g.isBotAdmin ? '\n⚠️ I need to be a group admin to delete messages.' : ''}`);
  }
  if (sub === 'mode') {
    const mode = (ctx.args[1] || '').toLowerCase();
    if (!['delete', 'warn', 'kick'].includes(mode)) throw new UserError('Modes: delete (remove the message), warn (3 warnings then kick), kick (remove the sender).');
    ctx.db.updateGroup(m.chat, (g) => { g.antilink.mode = mode; });
    return m.reply(`🔗 Anti-link mode set to *${mode}*.`);
  }
  const s = ctx.db.getGroup(m.chat).antilink;
  return m.reply(`🔗 Anti-link is ${s.enabled ? 'on' : 'off'} (mode: ${s.mode})\nUsage: ${ctx.prefix}antilink on | off | mode delete|warn|kick`);
});

const LINK_RE = /(?:https?:\/\/|www\.)\S+|chat\.whatsapp\.com\/\S+|\b(?:wa\.me|t\.me)\/\S+/i;
const warnings = new Map();

hook('antilink', async (m, ctx) => {
  if (!m.isGroup || m.fromMe || !m.body || !LINK_RE.test(m.body)) return false;
  const settings = ctx.db.getGroup(m.chat).antilink;
  if (!settings.enabled) return false;
  const g = await ctx.getGroup();
  if (!g.isBotAdmin || g.isAdmin || ctx.isOwner) return false;

  await ctx.sock.sendMessage(m.chat, { delete: m.key });
  const tag = { mentions: [m.sender] };
  if (settings.mode === 'kick') {
    const p = fn.matchParticipant(g.meta, m.sender);
    if (p) await ctx.sock.groupParticipantsUpdate(m.chat, [p.id], 'remove');
    await ctx.sock.sendMessage(m.chat, { text: `🚫 @${m.senderNumber} was removed for sending a link.`, ...tag });
  } else if (settings.mode === 'warn') {
    const key = `${ctx.session.id}:${m.chat}:${m.senderNumber}`;
    const n = (warnings.get(key) || 0) + 1;
    warnings.set(key, n);
    if (n >= 3) {
      warnings.delete(key);
      const p = fn.matchParticipant(g.meta, m.sender);
      if (p) await ctx.sock.groupParticipantsUpdate(m.chat, [p.id], 'remove');
      await ctx.sock.sendMessage(m.chat, { text: `🚫 @${m.senderNumber} was removed after 3 link warnings.`, ...tag });
    } else {
      await ctx.sock.sendMessage(m.chat, { text: `⚠️ @${m.senderNumber}, links are not allowed here. Warning ${n}/3.`, ...tag });
    }
  }
  return true;
}, 10);

/* ───────────── anti-spam ───────────── */

cmd({ pattern: 'antispam', desc: 'Stop members from flooding the group', usage: 'on | off', category: 'group', admin: true }, async (m, ctx) => {
  const sub = (ctx.args[0] || '').toLowerCase();
  if (toggle(sub) === null) {
    const s = ctx.db.getGroup(m.chat).antispam;
    return m.reply(`🚫 Anti-spam is ${s.enabled ? 'on' : 'off'}\nUsage: ${ctx.prefix}antispam on | off\nMembers sending 6+ messages in 8 seconds are warned; after 3 strikes they are removed.`);
  }
  ctx.db.updateGroup(m.chat, (g) => { g.antispam.enabled = toggle(sub); });
  const g = await ctx.getGroup();
  return m.reply(`🚫 Anti-spam ${toggle(sub) ? 'enabled' : 'disabled'}.${toggle(sub) && !g.isBotAdmin ? '\n⚠️ I need to be a group admin to act on spammers.' : ''}`);
});

const floods = new Map();
const strikes = new Map();

hook('antispam', async (m, ctx) => {
  if (!m.isGroup || m.fromMe) return false;
  if (!ctx.db.getGroup(m.chat).antispam.enabled) return false;
  const key = `${ctx.session.id}:${m.chat}:${m.senderNumber}`;
  const now = Date.now();
  const recent = (floods.get(key) || []).filter((t) => now - t < 8000);
  recent.push(now);
  floods.set(key, recent);
  if (recent.length <= 6) return false;

  const g = await ctx.getGroup();
  if (!g.isBotAdmin || g.isAdmin || ctx.isOwner) return false;

  floods.set(key, []);
  const s = strikes.get(key) || { n: 0, at: 0 };
  s.n = now - s.at > 600_000 ? 1 : s.n + 1;
  s.at = now;
  strikes.set(key, s);

  if (s.n >= 3) {
    strikes.delete(key);
    const p = fn.matchParticipant(g.meta, m.sender);
    if (p) await ctx.sock.groupParticipantsUpdate(m.chat, [p.id], 'remove');
    await ctx.sock.sendMessage(m.chat, { text: `🚫 @${m.senderNumber} was removed for spamming.`, mentions: [m.sender] });
  } else {
    await ctx.sock.sendMessage(m.chat, { text: `⚠️ @${m.senderNumber}, please stop spamming. Strike ${s.n}/3.`, mentions: [m.sender] });
  }
  return false;
}, 20);