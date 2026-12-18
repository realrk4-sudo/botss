'use strict';

/**
 * Owner commands. "Owner" = the WhatsApp account linked to this session.
 * A session owner can only affect THEIR OWN session; server-wide actions need a platform admin (OWNER_NUMBER).
 */

const util = require('util');
const { cmd } = require('../command');
const fn = require('../lib/functions');
const config = require('../config');

const { UserError } = fn;

cmd({ pattern: 'shutdown', alias: ['stop'], desc: 'Stop this bot session (start it again from the web panel). "all" = whole server (platform admin)', usage: '[all]', category: 'owner', owner: true }, async (m, ctx) => {
  if ((ctx.args[0] || '').toLowerCase() === 'all') {
    if (!ctx.isPlatformAdmin) throw new UserError('Only the platform administrator can shut down the whole server.');
    await m.reply('🛑 Server shutting down. Saved sessions will resume when it starts again.');
    setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1000);
    return;
  }
  await m.reply('🛑 This session is shutting down. Use the web panel ("Manage session" → Restart) to start it again.');
  setTimeout(() => ctx.session.manager.stopSession(ctx.session.id).catch(() => {}), 800);
});

cmd({ pattern: 'restart', alias: ['reboot'], desc: 'Restart this bot session. "all" = whole server (platform admin)', usage: '[all]', category: 'owner', owner: true }, async (m, ctx) => {
  if ((ctx.args[0] || '').toLowerCase() === 'all') {
    if (!ctx.isPlatformAdmin) throw new UserError('Only the platform administrator can restart the whole server.');
    await m.reply('🔄 Restarting the server... (a process manager such as Render or Docker must start it again)');
    setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1000);
    return;
  }
  await m.reply('🔄 Restarting this session...');
  setTimeout(() => ctx.session.restart().catch((e) => ctx.session.log.error({ err: e.message }, 'Restart failed')), 800);
});

cmd({ pattern: 'broadcast', alias: ['bc'], desc: 'Message people who wrote to the bot and/or your groups', usage: '[users|groups|all] <message>', category: 'owner', owner: true }, async (m, ctx) => {
  let target = 'users';
  let text = ctx.text;
  const first = (ctx.args[0] || '').toLowerCase();
  if (['users', 'groups', 'all'].includes(first)) {
    target = first;
    text = text.slice(first.length).trim();
  }
  if (!text) throw new UserError(`Usage: ${ctx.prefix}broadcast [users|groups|all] <message>`);
  if (ctx.session.broadcasting) throw new UserError('A broadcast is already running.');

  const jids = [];
  if (target !== 'groups') jids.push(...ctx.db.listUsers().map((u) => u.jid));
  if (target !== 'users') jids.push(...Object.keys(await ctx.sock.groupFetchAllParticipating()));
  let recipients = [...new Set(jids)].filter((j) => !ctx.db.isBlocked([fn.jidNumber(j)]));
  if (!recipients.length) throw new UserError('There is nobody to send to yet.');

  let note = '';
  if (recipients.length > config.broadcastMax) {
    recipients = recipients.slice(0, config.broadcastMax);
    note = ` (limited to ${config.broadcastMax} per run)`;
  }
  await m.reply(`📢 Sending to ${recipients.length} chat(s)${note}. Messages are spaced out to protect your account; I will report when finished.`);

  ctx.session.broadcasting = true;
  (async () => {
    let sent = 0;
    let failed = 0;
    for (const jid of recipients) {
      try {
        await ctx.sock.sendMessage(jid, { text: `📢 *Broadcast*\n\n${text}` });
        sent += 1;
      } catch {
        failed += 1;
      }
      await fn.sleep(3000 + Math.floor(Math.random() * 3000));
    }
    await m.reply(`✅ Broadcast finished.\nSent: ${sent}\nFailed: ${failed}`).catch(() => {});
  })()
    .catch((err) => ctx.session.log.error({ err: err.message }, 'Broadcast failed'))
    .finally(() => { ctx.session.broadcasting = false; });
});

async function blockTarget(m, ctx, action) {
  let target = fn.getTargets(m, ctx.args)[0];
  if (!target && !m.isGroup) target = m.chat;
  if (!target) throw new UserError(`Mention, reply to or type the number: ${ctx.prefix}${action} @user`);
  if (fn.intersects(fn.idSet([target]), ctx.botIds)) throw new UserError('You cannot do that to yourself.');
  await ctx.sock.updateBlockStatus(target, action);
  const number = fn.jidNumber(target);
  if (action === 'block') ctx.db.block(number);
  else ctx.db.unblock(number);
  await m.reply(`✅ +${number} ${action === 'block' ? 'blocked' : 'unblocked'}.`);
}

cmd({ pattern: 'block', desc: 'Block a user (WhatsApp block + ignored by the bot)', usage: '@user | reply | number', category: 'owner', owner: true }, (m, ctx) => blockTarget(m, ctx, 'block'));
cmd({ pattern: 'unblock', desc: 'Unblock a user', usage: '@user | reply | number', category: 'owner', owner: true }, (m, ctx) => blockTarget(m, ctx, 'unblock'));

cmd({ pattern: 'setprefix', desc: 'Change the command prefix of this bot', usage: '<prefix>', category: 'owner', owner: true }, async (m, ctx) => {
  const p = ctx.args[0];
  if (!p || p.length > 3 || /\s/.test(p)) throw new UserError(`Usage: ${ctx.prefix}setprefix <1-3 characters, e.g. ! or #>`);
  ctx.db.setSetting('prefix', p);
  await m.reply(`✅ Prefix changed to *${p}*. Commands now look like ${p}menu`);
});

cmd({ pattern: 'setname', desc: 'Change your WhatsApp profile name', usage: '<name>', category: 'owner', owner: true }, async (m, ctx) => {
  if (!ctx.text || ctx.text.length > 25) throw new UserError('Give a name of up to 25 characters.');
  await ctx.sock.updateProfileName(ctx.text);
  ctx.db.setSetting('ownerName', ctx.text);
  await m.reply('✅ Profile name updated.');
});

cmd({ pattern: 'setbio', alias: ['setstatus'], desc: 'Change your WhatsApp About text', usage: '<text>', category: 'owner', owner: true }, async (m, ctx) => {
  if (!ctx.text || ctx.text.length > 139) throw new UserError('Give a bio of up to 139 characters.');
  await ctx.sock.updateProfileStatus(ctx.text);
  await m.reply('✅ Bio updated.');
});

cmd({ pattern: 'mode', desc: 'Public: everyone can use commands. Private: only you', usage: 'public | private', category: 'owner', owner: true }, async (m, ctx) => {
  const mode = (ctx.args[0] || '').toLowerCase();
  if (!['public', 'private'].includes(mode)) return m.reply(`🔓 Current mode: *${ctx.db.settings.mode}*\nUsage: ${ctx.prefix}mode public | private`);
  ctx.db.setSetting('mode', mode);
  return m.reply(`✅ Bot mode set to *${mode}*.`);
});

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

cmd({ pattern: 'eval', alias: ['ev'], desc: 'Run JavaScript on the server (platform admin only, requires ENABLE_EVAL=true)', usage: '<code>', category: 'owner', owner: true, platformAdmin: true }, async (m, ctx) => {
  if (!config.enableEval) throw new UserError('eval is disabled. Set ENABLE_EVAL=true on the server to enable it.');
  if (!ctx.text) throw new UserError(`Usage: ${ctx.prefix}eval <code>`);
  try {
    const run = new AsyncFunction('m', 'ctx', 'require', `return (${ctx.text})`).bind(null);
    const result = await run(m, ctx, require);
    await m.reply(fn.truncate(typeof result === 'string' ? result : util.inspect(result, { depth: 2 }), 3000));
  } catch (err) {
    await m.reply(`⚠️ ${fn.truncate(err.message, 500)}`);
  }
});

cmd({ pattern: 'autoread', desc: 'Automatically mark incoming messages as read', usage: 'on | off', category: 'owner', owner: true }, async (m, ctx) => {
  const v = (ctx.args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(v)) return m.reply(`👀 Auto-read is *${ctx.db.settings.autoread ? 'on' : 'off'}*\nUsage: ${ctx.prefix}autoread on | off`);
  ctx.db.setSetting('autoread', v === 'on');
  return m.reply(`✅ Auto-read ${v === 'on' ? 'enabled' : 'disabled'}.`);
});

require('../command').hook('autoread', async (m, ctx) => {
  if (m.fromMe || !ctx.db.settings.autoread) return false;
  await ctx.sock.readMessages([m.key]).catch(() => {});
  return false;
}, 5);