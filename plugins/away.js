'use strict';

const { cmd, hook } = require('../command');
const fn = require('../lib/functions');

const { UserError } = fn;

cmd({ pattern: 'away', desc: 'Auto-reply to private chats while you are away', usage: 'on [message] | off | set <message> | cooldown <minutes> | status', category: 'away', owner: true }, async (m, ctx) => {
  const sub = (ctx.args[0] || 'status').toLowerCase();
  const rest = ctx.text.slice(ctx.args[0]?.length || 0).trim();
  const away = ctx.db.away;

  if (sub === 'on') {
    ctx.db.updateAway((a) => {
      a.enabled = true;
      a.since = Date.now();
      a.replied = {};
      if (rest) a.message = fn.truncate(rest, 500);
    });
    return m.reply(`💤 Away mode *on*.\nAuto-reply: ${ctx.db.away.message}`);
  }
  if (sub === 'off') {
    ctx.db.updateAway((a) => {
      a.enabled = false;
      a.replied = {};
    });
    return m.reply('✅ Away mode *off*. Welcome back!');
  }
  if (sub === 'set') {
    if (!rest) throw new UserError(`Usage: ${ctx.prefix}away set <message>`);
    ctx.db.updateAway((a) => { a.message = fn.truncate(rest, 500); });
    return m.reply('✅ Away message saved.');
  }
  if (sub === 'cooldown') {
    const n = Number(ctx.args[1]);
    if (!Number.isFinite(n) || n < 1 || n > 1440) throw new UserError('Give a number of minutes between 1 and 1440.');
    ctx.db.updateAway((a) => { a.cooldownMinutes = Math.floor(n); });
    return m.reply(`✅ Each contact will get the auto-reply at most once every ${Math.floor(n)} minutes.`);
  }
  return m.reply(
    `💤 *Away mode:* ${away.enabled ? 'on' : 'off'}\n` +
      (away.enabled ? `Since: ${fn.formatDateTime(undefined, new Date(away.since)).time}\n` : '') +
      `Reply every: ${away.cooldownMinutes} min per contact\nMessage: ${away.message}\n\n` +
      `Usage: ${ctx.prefix}away on [message] | off | set <message> | cooldown <minutes>`,
  );
});

// Auto-reply to people who write to you privately while away mode is on.
hook('away', async (m, ctx) => {
  if (m.isGroup || m.fromMe || ctx.isOwner) return false;
  const away = ctx.db.away;
  if (!away.enabled) return false;
  if (m.body && m.body.startsWith(ctx.prefix)) return false; // let commands work normally

  const last = away.replied[m.senderNumber] || 0;
  if (Date.now() - last < away.cooldownMinutes * 60_000) return false;

  ctx.db.updateAway((a) => {
    a.replied[m.senderNumber] = Date.now();
    const cutoff = Date.now() - 7 * 86_400_000; // keep the record small
    for (const [k, t] of Object.entries(a.replied)) if (t < cutoff) delete a.replied[k];
  });
  await m.reply(away.message);
  return true;
}, 30);