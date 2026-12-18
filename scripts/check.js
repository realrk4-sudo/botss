'use strict';
// Consistency check: loads every plugin and validates the command registry. Run: npm run check
const { loadPlugins, list, commands, hooks, events, CATEGORIES } = require('../command');
const fs = require('fs');
const path = require('path');

const { loaded, failed } = loadPlugins();
let problems = failed.length;
failed.forEach((f) => console.error(`✗ ${f.file}: ${f.error}`));

const required = ['menu', 'general', 'group', 'sticker', 'ai', 'away', 'tools', 'owner-tools'];
for (const r of required) {
  if (!loaded.find((p) => p.file === `${r}.js`)) { console.error(`✗ missing plugin ${r}.js`); problems++; }
}
for (const c of list) {
  if (!c.desc || !CATEGORIES[c.category] || typeof c.run !== 'function') { console.error(`✗ bad command ${c.name}`); problems++; }
}
const wanted = 'ping alive runtime info owner help menu profile repo kick add promote demote mute unmute tagall hidetag groupinfo link resetlink welcome goodbye antilink antispam sticker s toimg take emojimix ai ask chatgpt translate imagine weather trt shorturl qr ss calc time country tts shutdown restart broadcast block unblock setprefix setname setbio mode eval'.split(' ');
for (const w of wanted) if (!commands.has(w)) { console.error(`✗ required command missing: ${w}`); problems++; }

for (const f of fs.readdirSync(path.join(__dirname, '..', 'media'))) void f;
console.log(`Plugins: ${loaded.length} · Commands: ${list.length} · Hooks: ${hooks.length} · Event listeners: ${[...events.values()].flat().length}`);
console.log(problems ? `\n${problems} problem(s) found` : '\n✔ All checks passed');
process.exit(problems ? 1 : 0);