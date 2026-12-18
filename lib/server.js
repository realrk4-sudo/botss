'use strict';

/** HTTP server: web panel for linking numbers (pairing code), session management API and Render health check. */

const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('./logger');
const { ApiError, safeEqual, sha256 } = require('./manager');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

const buckets = new Map();
function limited(ip, name, max, windowMs) {
  const key = `${name}:${ip}`;
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  buckets.set(key, arr);
  return arr.length > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of buckets) if (!arr.length || now - arr[arr.length - 1] > 3_600_000) buckets.delete(k);
}, 600_000).unref();

function clientIp(req) {
  if (config.trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || 'unknown';
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });

function readJson(req, max = 8 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new ApiError(413, 'Request too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new ApiError(400, 'Invalid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function startServer(manager) {
  const server = http.createServer(async (req, res) => {
    const ip = clientIp(req);
    const url = new URL(req.url, 'http://localhost');
    const route = `${req.method} ${url.pathname}`;

    try {
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        return send(res, 200, fs.readFileSync(path.join(PUBLIC_DIR, file)), { 'Content-Type': type });
      }

      if (route === 'GET /health') return json(res, 200, { status: 'ok', ...manager.summary() });

      if (route === 'GET /api/config') {
        return json(res, 200, { botName: config.botName, requiresAccessKey: !!config.accessKey });
      }

      if (route === 'POST /api/pair') {
        if (limited(ip, 'pair', 5, 10 * 60_000)) throw new ApiError(429, 'Too many attempts. Try again in a few minutes.');
        const body = await readJson(req);
        if (config.accessKey && !safeEqual(sha256(body.accessKey || ''), sha256(config.accessKey))) {
          throw new ApiError(403, 'Invalid access key.');
        }
        const result = await manager.createPairing(body.number);
        return json(res, 200, result);
      }

      if (req.method === 'POST' && url.pathname.startsWith('/api/session/')) {
        if (limited(ip, 'session', 60, 60_000)) throw new ApiError(429, 'Too many requests.');
        const body = await readJson(req);
        const session = manager.requireSession(body.number, body.token);
        const action = url.pathname.slice('/api/session/'.length);

        if (action === 'status') return json(res, 200, session.info());
        if (action === 'restart') {
          await manager.restart(session.id);
          return json(res, 200, { ok: true, ...session.info() });
        }
        if (action === 'logout') {
          await manager.destroy(session.id);
          return json(res, 200, { ok: true });
        }
        throw new ApiError(404, 'Unknown action.');
      }

      if (url.pathname.startsWith('/api/admin/')) {
        if (!config.adminKey) throw new ApiError(404, 'Not found.');
        if (limited(ip, 'admin', 30, 60_000)) throw new ApiError(429, 'Too many requests.');
        if (!safeEqual(sha256(req.headers['x-admin-key'] || ''), sha256(config.adminKey))) throw new ApiError(403, 'Invalid admin key.');

        if (route === 'GET /api/admin/sessions') return json(res, 200, { sessions: manager.adminList() });
        if (route === 'POST /api/admin/remove') {
          const body = await readJson(req);
          if (!manager.get(body.number)) throw new ApiError(404, 'Session not found.');
          await manager.destroy(String(body.number));
          return json(res, 200, { ok: true });
        }
      }

      return json(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (err instanceof ApiError) return json(res, err.status, { error: err.message });
      logger.error({ err: err.message, route }, 'Request failed');
      return json(res, 500, { error: 'Internal server error.' });
    }
  });

  server.requestTimeout = 60_000;
  server.listen(config.port, '0.0.0.0', () => logger.info({ port: config.port }, 'Web panel listening'));
  return server;
}

module.exports = { startServer };