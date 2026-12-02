#!/usr/bin/env node
/**
 * Long-lived browser driver for verify-ui-builder. `vub launch` starts it in its own process group;
 * `vub browser ...` sends it one command at a time over HTTP on 127.0.0.1.
 *
 * Why a server instead of reconnecting over CDP per command: this process owns the persistent
 * context for the whole run, so tab state and IndexedDB survive between commands, no tab is left
 * paused by a disconnecting client, and console errors are logged continuously.
 *
 * Env (set by vub): VUB_PLAYWRIGHT_MODULE, VUB_DRIVER_PORT, VUB_DRIVER_TOKEN, VUB_PROFILE_DIR,
 * VUB_EVIDENCE_DIR, VUB_CONSOLE_LOG, VUB_BROWSER_CHANNEL, VUB_APP_URL (optional), VUB_HEADED=1.
 *
 * Access control: the browser this driver controls visits arbitrary pages, and any page can send
 * requests to 127.0.0.1. Every request must carry Host 127.0.0.1:<port> (defeats DNS rebinding);
 * /command additionally needs Content-Type application/json (a cross-origin page cannot send that
 * without a CORS preflight, which this server never approves) and the per-run token in
 * X-VUB-Token. File outputs are confined to the run's evidence dir (see browser-commands.mjs).
 *
 * VUB_BROWSER_CHANNEL: 'chrome' (installed Google Chrome) or 'chromium' (Playwright's bundled
 * "Google Chrome for Testing"). vub picks chrome when it is installed, because per-app firewalls
 * (e.g. LuLu) often block the testing build, which then fails every external
 * request with net::ERR_NAME_NOT_RESOLVED while the page itself loads fine from localhost.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';

import { CommandError, runCommand } from './lib/browser-commands.mjs';

const require = createRequire(import.meta.url);
const env = process.env;
const { chromium } = require(env.VUB_PLAYWRIGHT_MODULE);
const consoleLog = fs.createWriteStream(env.VUB_CONSOLE_LOG, { flags: 'a' });

function logConsole(kind, page, text) {
  consoleLog.write(`${new Date().toISOString()} [${kind}] ${page.url()} :: ${text}\n`);
}

function watchPage(page) {
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') logConsole(msg.type(), page, msg.text());
  });
  page.on('pageerror', (error) => logConsole('pageerror', page, error.message));
}

const context = await chromium.launchPersistentContext(env.VUB_PROFILE_DIR, {
  headless: env.VUB_HEADED !== '1',
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
  ...(env.VUB_BROWSER_CHANNEL === 'chrome' ? { channel: 'chrome' } : {}),
});
context.on('page', watchPage);
context.pages().forEach(watchPage);
if (context.pages().length === 0) await context.newPage();

const activePage = () => context.pages().filter((page) => !page.isClosed()).at(-1);

const EXPECTED_HOST = `127.0.0.1:${env.VUB_DRIVER_PORT}`;
const TOKEN = Buffer.from(env.VUB_DRIVER_TOKEN ?? '');
const MAX_BODY_BYTES = 64 * 1024;
if (TOKEN.length < 32) throw new Error('VUB_DRIVER_TOKEN missing or too short; start the driver through vub launch');

function tokenMatches(header) {
  const given = Buffer.from(typeof header === 'string' ? header : '');
  return given.length === TOKEN.length && crypto.timingSafeEqual(given, TOKEN);
}

/** Returns an HTTP status to reject the request with, or 0 when it may proceed. */
function rejection(req) {
  if (req.headers.host !== EXPECTED_HOST) return 403;
  if (req.method === 'GET' && req.url === '/health') return 0;
  if (req.method !== 'POST' || req.url !== '/command') return 404;
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return 415;
  if (!tokenMatches(req.headers['x-vub-token'])) return 401;
  return 0;
}

function reply(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

// Commands run strictly one at a time, in arrival order.
let queue = Promise.resolve();

const server = http.createServer((req, res) => {
  const status = rejection(req);
  if (status) {
    console.log(`rejected ${req.method} ${req.url} host=${req.headers.host} -> ${status}`);
    req.resume();
    return reply(res, status, { ok: false, error: 'rejected' });
  }
  if (req.method === 'GET') return reply(res, 200, { ok: true });
  let body = '';
  let tooLarge = false;
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY_BYTES) tooLarge = true;
  });
  req.on('end', () => {
    if (tooLarge) return reply(res, 413, { ok: false, error: 'request body too large' });
    queue = queue.then(async () => {
      let status = 200;
      let payload;
      try {
        const page = activePage() ?? (await context.newPage());
        const output = await runCommand(page, JSON.parse(body), {
          appUrl: env.VUB_APP_URL,
          evidenceDir: env.VUB_EVIDENCE_DIR,
        });
        payload = { ok: true, output };
      } catch (error) {
        status = error instanceof CommandError ? 400 : 500;
        payload = { ok: false, error: error.message.split('\n').slice(0, 8).join('\n') };
      }
      reply(res, status, payload);
    });
  });
});
server.requestTimeout = 0; // a single wait/download may legitimately take minutes

async function shutdown() {
  server.close();
  await context.close().catch(() => {});
  consoleLog.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(Number(env.VUB_DRIVER_PORT), '127.0.0.1', () => {
  console.log(`browser driver ready on http://127.0.0.1:${env.VUB_DRIVER_PORT}`);
});
