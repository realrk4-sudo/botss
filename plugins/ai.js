'use strict';

const { cmd } = require('../command');
const fn = require('../lib/functions');
const config = require('../config');

const { UserError } = fn;

const memory = new Map(); // short per-user conversation memory
const MEMORY_TTL = 30 * 60_000;
const MAX_TURNS = 8;

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memory) if (now - v.at > MEMORY_TTL) memory.delete(k);
}, 600_000).unref();

const needKey = () => {
  if (!config.ai.apiKey) throw new UserError('AI is not configured on this server (AI_API_KEY is missing).');
};

async function chat(messages) {
  const data = await fn.fetchJson(`${config.ai.baseUrl}/chat/completions`, {
    method: 'POST',
    timeout: 60_000,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.ai.apiKey}` },
    body: JSON.stringify({ model: config.ai.model, messages, max_tokens: 800 }),
  });
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new UserError('The AI returned an empty answer.');
  return text;
}

cmd({ pattern: 'ai', alias: ['ask', 'chatgpt'], desc: 'Ask the AI assistant', usage: '<question> | reset', category: 'ai', cooldown: 5 }, async (m, ctx) => {
  needKey();
  const key = `${ctx.session.id}:${m.chat}:${m.sender}`;
  if (ctx.args[0]?.toLowerCase() === 'reset') {
    memory.delete(key);
    return m.reply('🧹 Conversation memory cleared.');
  }
  const question = [ctx.text, m.quoted?.body].filter(Boolean).join('\n\n');
  if (!question) throw new UserError(`Usage: ${ctx.prefix}${ctx.command} <your question>`);
  if (question.length > 4000) throw new UserError('Your message is too long.');

  const mem = memory.get(key) || { turns: [], at: 0 };
  const system = { role: 'system', content: `You are ${ctx.db.settings.botName || config.botName}, a helpful WhatsApp assistant. Answer clearly and concisely, in the user's language.` };
  const answer = await chat([system, ...mem.turns, { role: 'user', content: question }]);

  mem.turns.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
  mem.turns = mem.turns.slice(-MAX_TURNS * 2);
  mem.at = Date.now();
  memory.set(key, mem);
  await m.reply(`🤖 ${answer}`);
});

cmd({ pattern: 'translate', alias: ['tr'], desc: 'Translate text into another language', usage: '<language code> <text>', category: 'ai', cooldown: 3 }, async (m, ctx) => fn.runTranslate(m, ctx));

cmd({ pattern: 'imagine', alias: ['img', 'aiimage'], desc: 'Generate an image from a description', usage: '<description>', category: 'ai', cooldown: 20 }, async (m, ctx) => {
  const prompt = ctx.text || m.quoted?.body;
  if (!prompt) throw new UserError(`Usage: ${ctx.prefix}imagine a lighthouse at sunset, oil painting`);
  if (prompt.length > 500) throw new UserError('Description is too long (max 500 characters).');
  await m.react('🎨');

  let image;
  if (config.ai.apiKey && config.ai.imageModel) {
    const data = await fn.fetchJson(`${config.ai.baseUrl}/images/generations`, {
      method: 'POST',
      timeout: 90_000,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.ai.apiKey}` },
      body: JSON.stringify({ model: config.ai.imageModel, prompt, n: 1, size: '1024x1024' }),
    });
    const item = data.data?.[0];
    if (item?.b64_json) image = Buffer.from(item.b64_json, 'base64');
    else if (item?.url) image = (await fn.fetchBuffer(item.url, { timeout: 60_000 })).buffer;
  } else {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;
    image = (await fn.fetchBuffer(url, { timeout: 90_000 })).buffer;
  }
  if (!image) throw new UserError('Image generation failed.');
  await m.send({ image, caption: `🎨 ${fn.truncate(prompt, 200)}` });
});