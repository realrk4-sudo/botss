'use strict';

const { cmd } = require('../command');
const fn = require('../lib/functions');
const config = require('../config');

const { UserError } = fn;

cmd({ pattern: 'weather', desc: 'Current weather and 3-day forecast', usage: '<city>', category: 'tools', cooldown: 5 }, async (m, ctx) => {
  if (!ctx.text) throw new UserError(`Usage: ${ctx.prefix}weather <city>`);
  const data = await fn.fetchJson(`https://wttr.in/${encodeURIComponent(ctx.text)}?format=j1`);
  const cur = data.current_condition?.[0];
  if (!cur) throw new UserError('City not found.');
  const area = data.nearest_area?.[0];
  const place = [area?.areaName?.[0]?.value, area?.country?.[0]?.value].filter(Boolean).join(', ') || ctx.text;
  const days = (data.weather || []).slice(0, 3).map((d) => `• ${d.date}: ${d.mintempC}°C – ${d.maxtempC}°C`);
  await m.reply(
    [
      `🌦️ *Weather in ${place}*`,
      '',
      `${cur.weatherDesc?.[0]?.value || ''}`,
      `🌡️ ${cur.temp_C}°C (feels like ${cur.FeelsLikeC}°C)`,
      `💧 Humidity: ${cur.humidity}%`,
      `💨 Wind: ${cur.windspeedKmph} km/h`,
      `🔽 Pressure: ${cur.pressure} hPa`,
      `👁️ Visibility: ${cur.visibility} km`,
      days.length ? `\n📅 *Forecast*\n${days.join('\n')}` : null,
    ].filter((l) => l !== null).join('\n'),
  );
});

cmd({ pattern: 'trt', desc: 'Translate text into another language', usage: '<language code> <text>', category: 'tools', cooldown: 3 }, async (m, ctx) => fn.runTranslate(m, ctx));

cmd({ pattern: 'shorturl', alias: ['short'], desc: 'Shorten a link', usage: '<url>', category: 'tools', cooldown: 5 }, async (m, ctx) => {
  const url = ctx.args[0];
  if (!url || !/^https?:\/\/\S+$/i.test(url)) throw new UserError(`Usage: ${ctx.prefix}shorturl https://example.com/long/link`);
  const data = await fn.fetchJson(`https://is.gd/create.php?format=json&url=${encodeURIComponent(url)}`);
  if (!data.shorturl) throw new UserError(data.errormessage || 'Could not shorten that link.');
  await m.reply(`🔗 ${data.shorturl}`);
});

cmd({ pattern: 'qr', alias: ['qrcode'], desc: 'Create a QR code from text or a link', usage: '<text>', category: 'tools', cooldown: 5 }, async (m, ctx) => {
  const text = ctx.text || m.quoted?.body;
  if (!text) throw new UserError(`Usage: ${ctx.prefix}qr <text or link>`);
  if (text.length > 1000) throw new UserError('Text is too long for a QR code (max 1000 characters).');
  const QRCode = require('qrcode');
  const image = await QRCode.toBuffer(text, { width: 512, margin: 2 });
  await m.send({ image, caption: '🔳 Your QR code' });
});

cmd({ pattern: 'ss', alias: ['screenshot'], desc: 'Take a screenshot of a website', usage: '<url>', category: 'tools', cooldown: 15 }, async (m, ctx) => {
  let target = ctx.args[0];
  if (!target) throw new UserError(`Usage: ${ctx.prefix}ss https://example.com`);
  if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    throw new UserError('That is not a valid URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new UserError('Only http(s) links are supported.');
  await m.react('📸');
  const { buffer } = await fn.fetchBuffer(`https://image.thum.io/get/width/1280/crop/800/noanimate/${parsed.href}`, { timeout: 45_000 });
  await m.send({ image: buffer, caption: `📸 ${parsed.hostname}` });
});

cmd({ pattern: 'calc', alias: ['calculate'], desc: 'Calculate a math expression', usage: '<expression>', category: 'tools' }, async (m, ctx) => {
  if (!ctx.text) throw new UserError(`Usage: ${ctx.prefix}calc (12+8)*3/4\nSupports + - * / % ^ ( ), sqrt, abs, sin, cos, tan, log, ln, round, floor, ceil, pi, e`);
  const result = fn.calculate(ctx.text);
  await m.reply(`🧮 ${ctx.text} = *${Number.isInteger(result) ? result : Number(result.toPrecision(12))}*`);
});

cmd({ pattern: 'time', alias: ['date'], desc: 'Show the current time in any time zone', usage: '[Area/City]', category: 'tools' }, async (m, ctx) => {
  const tz = ctx.args[0] || config.timezone;
  if (!fn.isValidTimezone(tz)) throw new UserError('Unknown time zone. Use the form Area/City, e.g. Africa/Mogadishu or Europe/London.');
  const t = fn.formatDateTime(tz);
  await m.reply(`🕒 *${t.zone}*\n\n📅 ${t.date}\n⏰ ${t.time}`);
});

cmd({ pattern: 'country', desc: 'Information about a country', usage: '<country name>', category: 'tools', cooldown: 5 }, async (m, ctx) => {
  if (!ctx.text) throw new UserError(`Usage: ${ctx.prefix}country Kenya`);
  const fields = 'name,capital,region,population,area,languages,currencies,flags,idd,cca2';
  const base = `https://restcountries.com/v3.1/name/${encodeURIComponent(ctx.text)}`;
  let list;
  try {
    list = await fn.fetchJson(`${base}?fullText=true&fields=${fields}`);
  } catch {
    try {
      list = await fn.fetchJson(`${base}?fields=${fields}`);
    } catch {
      throw new UserError('Country not found.');
    }
  }
  const c = list[0];
  const currencies = Object.values(c.currencies || {}).map((x) => `${x.name} (${x.symbol || ''})`).join(', ');
  const caption = [
    `🌍 *${c.name.common}* (${c.cca2})`,
    c.name.official,
    '',
    `🏛️ Capital: ${(c.capital || []).join(', ') || '—'}`,
    `🗺️ Region: ${c.region}`,
    `👥 Population: ${c.population.toLocaleString('en-US')}`,
    `📐 Area: ${Math.round(c.area).toLocaleString('en-US')} km²`,
    `🗣️ Languages: ${Object.values(c.languages || {}).join(', ') || '—'}`,
    `💰 Currency: ${currencies || '—'}`,
    `📞 Dial code: ${c.idd?.root || ''}${(c.idd?.suffixes || [])[0] || ''}`,
  ].join('\n');
  if (c.flags?.png) return m.send({ image: { url: c.flags.png }, caption });
  return m.reply(caption);
});

cmd({ pattern: 'tts', alias: ['say'], desc: 'Convert text to speech', usage: '[language code] <text>', category: 'tools', cooldown: 8 }, async (m, ctx) => {
  const args = [...ctx.args];
  let lang = 'en';
  if (args.length > 1 && /^[a-z]{2}(-[a-z]{2})?$/i.test(args[0])) lang = args.shift().toLowerCase();
  const text = args.join(' ').trim() || m.quoted?.body || '';
  if (!text) throw new UserError(`Usage: ${ctx.prefix}tts [lang] <text>\nExample: ${ctx.prefix}tts so Subax wanaagsan`);
  if (text.length > 500) throw new UserError('Text is too long (max 500 characters).');

  const chunks = text.match(/[\s\S]{1,180}(?:\s|$)/g).map((c) => c.trim()).filter(Boolean);
  const parts = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk)}`;
    parts.push((await fn.fetchBuffer(url, { timeout: 20_000 })).buffer);
  }
  await m.send({ audio: Buffer.concat(parts), mimetype: 'audio/mpeg', ptt: false });
});

cmd({ pattern: 'vv', alias: ['viewonce'], desc: 'Reveal a view-once photo/video (reply to it)', usage: '(reply to a view-once message)', category: 'tools', cooldown: 5 }, async (m, ctx) => {
  const q = m.quoted;
  if (!q || !['imageMessage', 'videoMessage', 'audioMessage'].includes(q.type)) throw new UserError(`Reply to a view-once photo, video or voice note with *${ctx.prefix}vv*.`);
  const buffer = await fn.downloadMedia(ctx.sock, q.holder);
  const key = q.type.replace('Message', '');
  await m.send({ [key]: buffer, ...(q.type === 'audioMessage' ? { mimetype: q.mimetype || 'audio/ogg; codecs=opus' } : { caption: '👁️ View-once revealed' }) });
});

cmd({ pattern: 'define', alias: ['dict'], desc: 'English dictionary definition', usage: '<word>', category: 'tools', cooldown: 3 }, async (m, ctx) => {
  const word = ctx.args[0];
  if (!word) throw new UserError(`Usage: ${ctx.prefix}define serendipity`);
  let data;
  try {
    data = await fn.fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  } catch {
    throw new UserError('Word not found.');
  }
  const entry = data[0];
  const lines = (entry.meanings || []).slice(0, 3).map((mn) => `• _${mn.partOfSpeech}_: ${fn.truncate(mn.definitions?.[0]?.definition || '', 220)}`);
  await m.reply(`📚 *${entry.word}* ${entry.phonetic || ''}\n\n${lines.join('\n')}`);
});