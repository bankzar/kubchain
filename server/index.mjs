// ไสยเวทย์ (SAIYAVET) — zero-dependency HTTP server (Node 22+).
//
//   node server/index.mjs            → http://localhost:4199  (PORT env overrides)
//
// Serves public/game/ and the /api/saiyavet/* JSON API. `createApp()` returns a plain
// (req, res) handler so tests can mount it on an ephemeral port, and Vercel can run it as a
// Node serverless function (api/saiyavet/[...path].mjs), where `req.body` arrives pre-parsed.

import { createServer as createHttpServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSaiyavetService, ServiceError } from './saiyavet-service.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PUBLIC_DIR = resolve(HERE, '../public/game');
const MAX_BODY_BYTES = 64 * 1024;

export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
});

const BASE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(self)',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...BASE_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { ok: false, error: code, message, ...extra });
}

function assertJsonObject(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ServiceError(400, 'INVALID_JSON', 'Request body must be a JSON object');
  }
  return parsed;
}

function parseJsonText(raw) {
  const text = String(raw).trim();
  if (!text) return {};
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new ServiceError(413, 'BODY_TOO_LARGE', 'Request body exceeds 64 KB');
  try {
    return JSON.parse(text);
  } catch {
    throw new ServiceError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

/**
 * Read a JSON object body. Vercel's Node runtime may already have parsed it into `req.body`
 * (object, string or Buffer) and drained the stream, so that is used first.
 */
export async function readJsonBody(req) {
  if ('body' in req) {
    let body;
    try {
      body = req.body; // Vercel's lazy getter throws on malformed JSON
    } catch {
      throw new ServiceError(400, 'INVALID_JSON', 'Request body must be valid JSON');
    }
    if (body !== undefined && body !== null) {
      if (Buffer.isBuffer(body) || body instanceof Uint8Array) return assertJsonObject(parseJsonText(Buffer.from(body).toString('utf8')));
      if (typeof body === 'string') return assertJsonObject(parseJsonText(body));
      if (typeof body === 'object') {
        const proto = Object.getPrototypeOf(body);
        if (proto === Object.prototype || proto === null) return body;
      }
      return assertJsonObject(body);
    }
    if (req.readableEnded || req.complete) return {};
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ServiceError(413, 'BODY_TOO_LARGE', 'Request body exceeds 64 KB');
    chunks.push(chunk);
  }
  return assertJsonObject(parseJsonText(Buffer.concat(chunks).toString('utf8')));
}

/**
 * Build the request URL. Vercel keeps the original path in `req.url`; if a rewrite hands us the
 * function path instead, rebuild it from the catch-all `req.query.path`.
 */
export function requestUrl(req) {
  const host = typeof req.headers?.host === 'string' && /^[A-Za-z0-9.\-:\[\]]{1,255}$/.test(req.headers.host) ? req.headers.host : 'localhost';
  const url = new URL(req.url ?? '/', `http://${host}`);
  const query = req.query && typeof req.query === 'object' ? req.query : null;
  const isFunctionPath = url.pathname === '/api/saiyavet' || /^\/api\/saiyavet\/(\[|%5B)/i.test(url.pathname);
  if (query && isFunctionPath) {
    const parts = [].concat(query.path ?? query['...path'] ?? []).map(String).filter(Boolean);
    if (parts.length) url.pathname = `/api/saiyavet/${parts.map(encodeURIComponent).join('/')}`;
  }
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (k === 'path' || k === '...path' || url.searchParams.has(k)) continue;
      if (typeof v === 'string') url.searchParams.set(k, v);
    }
  }
  return url;
}

/** Resolve a URL pathname inside `root`, or return null if it escapes it. */
export function resolveStaticPath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/').filter(Boolean);
  if (segments.some((s) => s === '..' || s.startsWith('.') || s.includes(':'))) return null;
  const target = resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

async function serveStatic(req, res, root, pathname) {
  let target = resolveStaticPath(root, pathname);
  if (!target) return sendError(res, 403, 'FORBIDDEN', 'Path not allowed');
  let info = await stat(target).catch(() => null);
  if (info?.isDirectory()) {
    target = resolve(target, 'index.html');
    info = await stat(target).catch(() => null);
  }
  if (!info?.isFile()) return sendError(res, 404, 'NOT_FOUND', 'File not found');
  const ext = extname(target).toLowerCase();
  res.writeHead(200, {
    ...BASE_HEADERS,
    'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css' ? 'no-cache' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(target)
    .on('error', () => res.destroy())
    .pipe(res);
}

/**
 * Create the request handler.
 * @param {object} [options] forwarded to createSaiyavetService ({ env, fetchImpl, now, deployConfig, stateFile })
 * @param {string} [options.publicDir]
 */
export function createApp(options = {}) {
  const publicDir = resolve(options.publicDir ?? DEFAULT_PUBLIC_DIR);
  const service = options.service ?? createSaiyavetService(options);

  const routes = {
    'GET /api/saiyavet/health': async () => ({ ok: true, service: 'saiyavet', mode: service.runtime.mode }),
    'GET /api/saiyavet/config': async () => service.getConfig(),
    'GET /api/saiyavet/relics': async (_req, url) => service.getRelics({ wallet: url.searchParams.get('wallet') }),
    'POST /api/saiyavet/mint-relic': async (req) => service.mintRelic(await readJsonBody(req)),
    'POST /api/saiyavet/inscribe': async (req) => service.inscribe(await readJsonBody(req)),
    'POST /api/saiyavet/record-proof': async (req) => service.recordProof(await readJsonBody(req)),
    'POST /api/saiyavet/boss-director': async (req) => service.bossDirector(await readJsonBody(req)),
    'POST /api/saiyavet/tts': async (req) => service.tts(await readJsonBody(req)),
  };

  async function handler(req, res) {
    let url;
    try {
      url = requestUrl(req);
    } catch {
      return sendError(res, 400, 'BAD_URL', 'Malformed URL');
    }
    const { pathname } = url;
    try {
      if (pathname.startsWith('/api/')) {
        if (pathname === '/api/saiyavet/yantra.svg' && req.method === 'GET') {
          const svg = service.yantra(url.searchParams.get('seed'), url.searchParams.get('path') ?? 0);
          res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' });
          return res.end(svg);
        }
        const route = routes[`${req.method} ${pathname}`];
        if (!route) {
          const known = Object.keys(routes).some((k) => k.endsWith(` ${pathname}`));
          return known
            ? sendError(res, 405, 'METHOD_NOT_ALLOWED', `${req.method} not allowed on ${pathname}`)
            : sendError(res, 404, 'NOT_FOUND', `Unknown API route ${pathname}`);
        }
        return sendJson(res, 200, await route(req, url));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Static files support GET/HEAD only');
      }
      return await serveStatic(req, res, publicDir, pathname);
    } catch (err) {
      if (err instanceof ServiceError) return sendError(res, err.status, err.code, err.message, err.extra);
      console.error('[saiyavet] unhandled error', err);
      if (!res.headersSent) return sendError(res, 500, 'INTERNAL_ERROR', 'Unexpected server error');
      res.destroy();
    }
  }

  handler.service = service;
  handler.publicDir = publicDir;
  return handler;
}

export function createServer(options = {}) {
  const handler = createApp(options);
  const server = createHttpServer(handler);
  server.app = handler;
  return server;
}

export function startServer({ port = Number(process.env.PORT) || 4199, host = process.env.HOST || '0.0.0.0', ...options } = {}) {
  const server = createServer(options);
  return new Promise((resolveListen) => {
    server.listen(port, host, () => {
      const cfg = server.app.service.getConfig();
      console.log(`ไสยเวทย์ (SAIYAVET) server → http://localhost:${server.address().port}`);
      console.log(`  mode=${cfg.mode} chainId=${cfg.chainId} contract=${cfg.contractAddress ?? '(not deployed: local-sim)'}`);
      console.log(`  attestor=${cfg.attestor}${server.app.service.runtime.attestorIsDevKey ? ' (dev key)' : ''} relayer=${cfg.relayer ?? '(none)'}`);
      console.log(`  sponsors: tencent=${cfg.sponsors.tencentConfigured} elevenlabs=${cfg.sponsors.elevenLabsConfigured}`);
      resolveListen(server);
    });
  });
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isEntry) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
