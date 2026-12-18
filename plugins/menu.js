'use strict';

const fs = require('fs');
const { cmd, list, CATEGORIES } = require('../command');
const fn = require('../lib/functions');
const config = require('../config');

let imageBuffer;
function menuImage() {
  if (imageBuffer === undefined) {
    try {
      imageBuffer = fs.readFileSync(config.menuImage);
    } catch {
      imageBuffer = null; // no image: send the menu as text
    }
  }
  return imageBuffer;
}

function buildMenu(ctx) {
  const s = ctx.db.settings;
  const now = fn.formatDateTime();
  const lines = [
    `╭━━━〔 *${s.botName || config.botName}* 〕━━━⬣`,
    `┃ 👑 Owner    : ${s.ownerName || config.ownerName}`,
    `┃ 🤖 Version  : v${config.version}`,
    `┃ ⏱️ Uptime   : ${fn.formatUptime(ctx.session.uptime())}`,
    `┃ 📅 Date     : ${now.date}`,
    `┃ 🕒 Time     : ${now.time} (${now.zone})`,
    `┃ 📌 Prefix   : ${ctx.prefix}`,
    `┃ 🔓 Mode     : ${s.mode}`,
    `┃ 📦 Commands : ${list.length}`,
    '╰━━━━━━━━━━━━━━━━━━⬣',
  ];
  for (const [key, cat] of Object.entries(CATEGORIES)) {
    const cmds = list.filter((c) => c.category === key);
    if (!cmds.length) continue;
    lines.push('', `╭─❮ ${cat.emoji} *${cat.label}* ❯`);
    for (const c of cmds) lines.push(`│ ◦ ${[c.name, ...c.aliases].map((n) => ctx.prefix + n).join(' | ')}`);
    lines.push('╰───────────────');
  }
  lines.push('', `💡 Use *${ctx.prefix}help <command>* for details.`);
  return lines.join('\n');
}

cmd({ pattern: 'menu', alias: ['list'], desc: 'Show all commands', category: 'general' }, async (m, ctx) => {
  const text = buildMenu(ctx);
  const img = menuImage();
  if (img) return m.send({ image: img, caption: text });
  return m.reply(text);
});