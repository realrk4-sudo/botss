'use strict';

const { cmd } = require('../command');
const fn = require('../lib/functions');
const sticker = require('../lib/sticker');
const config = require('../config');

const { UserError } = fn;

function splitMeta(text, defaults) {
  if (!text.includes('|')) return text ? { pack: text, author: defaults.author } : defaults;
  const [pack, author] = text.split('|').map((s) => s.trim());
  return { pack: pack || defaults.pack, author: author ?? defaults.author };
}

cmd({ pattern: 'sticker', alias: ['s'], desc: 'Turn an image, GIF or short video into a sticker', usage: '[pack | author] (send or reply to media)', category: 'sticker', cooldown: 5 }, async (m, ctx) => {
  const src = fn.mediaSource(m);
  if (!src || !['imageMessage', 'videoMessage', 'stickerMessage'].includes(src.type)) {
    throw new UserError(`Send or reply to an image/video with *${ctx.prefix}sticker*.`);
  }
  if (src.type === 'videoMessage' && src.seconds > 15) throw new UserError('Videos must be 15 seconds or shorter.');

  const s = ctx.db.settings;
  const meta = splitMeta(ctx.text, { pack: s.stickerPack || config.botName, author: s.stickerAuthor || s.ownerName || '' });
  const input = await fn.downloadMedia(ctx.sock, src.holder);
  const webp = src.type === 'videoMessage' ? await sticker.videoToWebp(input) : src.type === 'stickerMessage' ? input : await sticker.imageToWebp(input);
  await m.send({ sticker: await sticker.addExif(webp, meta.pack, meta.author) });
});

cmd({ pattern: 'toimg', alias: ['toimage'], desc: 'Convert a sticker to an image', usage: '(reply to a sticker)', category: 'sticker', cooldown: 5 }, async (m, ctx) => {
  if (m.quoted?.type !== 'stickerMessage') throw new UserError(`Reply to a sticker with *${ctx.prefix}toimg*.`);
  const input = await fn.downloadMedia(ctx.sock, m.quoted.holder);
  await m.send({ image: await sticker.webpToPng(input), caption: '🖼️ Here is your image (animated stickers keep their first frame).' });
});

cmd({ pattern: 'take', alias: ['steal'], desc: 'Re-send a sticker with your own pack name and author', usage: '[pack | author] (reply to a sticker)', category: 'sticker', cooldown: 5 }, async (m, ctx) => {
  if (m.quoted?.type !== 'stickerMessage') throw new UserError(`Reply to a sticker with *${ctx.prefix}take <pack | author>*.`);
  const meta = splitMeta(ctx.text, { pack: m.pushName || config.botName, author: ctx.db.settings.ownerName || '' });
  const input = await fn.downloadMedia(ctx.sock, m.quoted.holder);
  await m.send({ sticker: await sticker.addExif(input, meta.pack, meta.author) });
});

cmd({ pattern: 'emojimix', alias: ['emix'], desc: 'Combine two emojis into one sticker', usage: '😀+😎', category: 'sticker', cooldown: 5 }, async (m, ctx) => {
  if (!config.tenorKey) throw new UserError('Emoji mix is not configured on this server (TENOR_API_KEY is missing).');
  const emojis = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(ctx.text)]
    .map((s) => s.segment)
    .filter((s) => /\p{Extended_Pictographic}/u.test(s));
  if (emojis.length < 2) throw new UserError(`Usage: ${ctx.prefix}emojimix 😀+😎`);

  const url =
    'https://tenor.googleapis.com/v2/featured?' +
    new URLSearchParams({ key: config.tenorKey, contentfilter: 'high', media_filter: 'png_transparent', component: 'proactive', collection: 'emoji_kitchen_v5', q: `${emojis[0]}_${emojis[1]}` });
  const data = await fn.fetchJson(url);
  const png = data.results?.[0]?.media_formats?.png_transparent?.url;
  if (!png) throw new UserError('Those two emojis cannot be mixed. Try another pair.');

  const { buffer } = await fn.fetchBuffer(png);
  const s = ctx.db.settings;
  const webp = await sticker.imageToWebp(buffer);
  await m.send({ sticker: await sticker.addExif(webp, s.stickerPack || config.botName, s.stickerAuthor || s.ownerName || '') });
});