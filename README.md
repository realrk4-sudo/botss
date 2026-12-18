# 5B BOT

Multi-session WhatsApp Multi-Device bot (Baileys). Users link their own number with a **pairing code** on a web panel.
**Storage is 100% local**: Baileys auth files + JSON files. No MongoDB, Supabase, Firebase, PostgreSQL or any external database.

## How it works
- `index.js` loads plugins, restores saved sessions, starts the web panel (`/`) and a health check (`/health`).
- Every linked number is a **session** with its own folder: `DATA_DIR/sessions/<number>/auth` (credentials, mode 0700) and `.../db` (settings, groups, users, blocked, away JSON). Commands only ever receive their own session's socket and database, so users are isolated.
- Sessions auto-reconnect (exponential backoff), restart on 515, and are never auto-reconnected when "replaced" (same account online elsewhere). Logging out from the phone deletes that session's data.
- JSON files use atomic writes + `.bak` recovery; `creds.json` is backed up and auto-restored if corrupted. On SIGTERM (Render deploy) data is flushed and sockets close **without** logging out.
- Each user gets an **access token** once at pairing (stored only as a SHA-256 hash) to restart/unlink from the panel.

## Run locally (Windows / VS Code)
1. Install **Node.js 20+** and **Git** (Baileys downloads one dependency from GitHub).
2. `npm install`
3. Copy `.env.example` to `.env` (optional for local use), then `npm start`
4. Open http://localhost:3000 → enter your number → enter the code in WhatsApp → *Linked devices → Link with phone number*.
5. Send `.menu` to yourself. `npm run check` validates plugins/commands.

## Deploy on Render
1. Push to GitHub (`.env` and `data/` are git-ignored).
2. New **Blueprint** from the repo (uses `render.yaml`) or a Docker Web Service with a **Disk mounted at `/var/data`** and `DATA_DIR=/var/data`.
3. Set `OWNER_NUMBER`, `ADMIN_KEY`, optionally `ACCESS_KEY`, `AI_API_KEY`, `TENOR_API_KEY`.
4. Open the service URL and link numbers.

### Persistence limits (important)
- **A persistent Disk needs a paid Render plan.** Free services have no disk and sleep after inactivity, which disconnects WhatsApp. Use Starter or higher.
- On Render the bot **refuses to start** if `DATA_DIR` is not on a mounted disk (override: `ALLOW_EPHEMERAL_STORAGE=true`, sessions then vanish on restart).
- A disk limits the service to **one instance**; never run two instances (the same account would fight with "connection replaced").
- Deploys restart the service; sessions reconnect automatically from the disk.
- Back up the disk (Render snapshots) – losing it means every user must pair again.
- Respect WhatsApp's terms: unofficial clients carry a ban risk, especially with bulk messaging. `.broadcast` is throttled and capped.

## Security
- Owner = the linked account only. Platform admins (`OWNER_NUMBER`) are **not** owners of other users' sessions.
- `.eval` needs `ENABLE_EVAL=true` **and** a platform admin; keep it off in multi-user hosting.
- Pairing endpoint is rate-limited; optional `ACCESS_KEY`; `/api/admin/*` needs `ADMIN_KEY`. Numbers are masked in logs.
- Never commit `.env`, `data/` or any `creds.json`.

## Commands (default prefix `.`)
General: ping alive runtime info owner help menu profile repo · Group: kick add promote demote mute unmute tagall hidetag groupinfo link resetlink welcome goodbye antilink antispam · Sticker: sticker(s) toimg take emojimix · AI: ai(ask, chatgpt) translate imagine · Tools: weather trt shorturl qr ss calc time country tts vv define · Away: away · Owner: shutdown restart broadcast block unblock setprefix setname setbio mode autoread eval

External services used (no keys needed unless noted): wttr.in, is.gd, thum.io, restcountries.com, Google Translate endpoints, dictionaryapi.dev, Pollinations (images). AI needs `AI_API_KEY` (OpenAI-compatible); `.emojimix` needs `TENOR_API_KEY`.

## Add a plugin
Create `plugins/my.js`:
```js
const { cmd } = require('../command');
cmd({ pattern: 'hello', desc: 'Say hello', category: 'general' }, async (m, ctx) => m.reply('Hi!'));
```
Restart the bot; it is loaded and listed in the menu automatically.