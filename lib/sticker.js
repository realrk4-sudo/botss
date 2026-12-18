'use strict';

/** Sticker conversion (image/video -> WebP) and WhatsApp sticker metadata (pack name / author). */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function buildExif(pack, author) {
  const json = {
    'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
    'sticker-pack-name': String(pack || '').slice(0, 60),
    'sticker-pack-publisher': String(author || '').slice(0, 60),
    emojis: [],
  };
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const body = Buffer.from(JSON.stringify(json), 'utf8');
  const exif = Buffer.concat([header, body]);
  exif.writeUIntLE(body.length, 14, 4);
  return exif;
}

/** Write pack/author metadata into a WebP buffer (keeps animation). */
async function addExif(webpBuffer, pack, author) {
  const { Image } = require('node-webpmux');
  const img = new Image();
  await img.load(webpBuffer);
  img.exif = buildExif(pack, author);
  return img.save(null);
}

/** Any still image -> 512x512 transparent WebP. */
async function imageToWebp(buffer) {
  const sharp = require('sharp');
  return sharp(buffer)
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 75 })
    .toBuffer();
}

/** Short video/GIF -> animated WebP (kept under WhatsApp's ~1 MB sticker limit). */
async function videoToWebp(buffer) {
  const ffmpeg = require('fluent-ffmpeg');
  ffmpeg.setFfmpegPath(require('ffmpeg-static') || 'ffmpeg');

  const id = crypto.randomBytes(6).toString('hex');
  const input = path.join(os.tmpdir(), `5b-${id}.mp4`);
  const output = path.join(os.tmpdir(), `5b-${id}.webp`);
  fs.writeFileSync(input, buffer);

  const presets = [
    { size: 384, fps: 12, quality: 40 },
    { size: 256, fps: 10, quality: 30 },
  ];
  try {
    let result;
    for (const p of presets) {
      await new Promise((resolve, reject) => {
        ffmpeg(input)
          .inputOptions(['-t', '8'])
          .outputOptions([
            '-vcodec', 'libwebp',
            '-vf', `scale='min(${p.size},iw)':'min(${p.size},ih)':force_original_aspect_ratio=decrease,fps=${p.fps},pad=${p.size}:${p.size}:-1:-1:color=0x00000000,setsar=1`,
            '-loop', '0',
            '-an',
            '-vsync', '0',
            '-q:v', String(p.quality),
            '-compression_level', '6',
          ])
          .toFormat('webp')
          .on('end', resolve)
          .on('error', reject)
          .save(output);
      });
      result = fs.readFileSync(output);
      if (result.length <= 1_000_000) break;
    }
    return result;
  } finally {
    for (const f of [input, output]) fs.rm(f, { force: true }, () => {});
  }
}

/** WebP sticker -> PNG (animated stickers keep their first frame). */
async function webpToPng(buffer) {
  const sharp = require('sharp');
  return sharp(buffer).png().toBuffer();
}

module.exports = { buildExif, addExif, imageToWebp, videoToWebp, webpToPng };