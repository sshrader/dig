'use strict';
// Settings, small helpers, sessions and the admin check. Shared by every other server module. Mostly from Degen4.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/data') ? '/data' : path.join(ROOT, 'data'));
const META_DIR = path.join(DATA_DIR, 'meta'), IMG_DIR = path.join(DATA_DIR, 'images');
fs.mkdirSync(META_DIR, { recursive: true }); fs.mkdirSync(IMG_DIR, { recursive: true });
const PUBLIC = path.join(ROOT, 'public'), DIST = path.join(ROOT, 'dist');
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const PROGRAMS = { mainnet: 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj', devnet: 'DRay6fNdQ5J82H7xV6uq2aV3mNrUZ1J4PgSKsWgptcm6' }; // Raydium LaunchLab

const env = (k) => String(process.env[k] || '').trim();
const b58env = (k) => (B58_RE.test(env(k)) ? env(k) : '');
const num = (k, dflt, min, max) => { const v = parseFloat(env(k)); return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : dflt; };
const off = (k) => /^(0|off|false|no)$/i.test(env(k));
const on = (k) => /^(1|on|true|yes)$/i.test(env(k));
const isMain = () => env('CLUSTER') === 'mainnet';
// Read on each use, so a setting can change in Railway without a code edit. Devnet unless CLUSTER=mainnet.
const cfg = () => ({
  cluster: isMain() ? 'mainnet' : 'devnet',
  // LaunchLab platform account. Its fees go to the prize wallet when it was created in this site's office.
  platformId: isMain() ? b58env('PLATFORM_ID') : b58env('DEVNET_PLATFORM_ID') || b58env('PLATFORM_ID'),
  tokenCa: b58env('TOKEN_CA'), tokenSymbol: env('TOKEN_SYMBOL').replace(/[^A-Za-z0-9]/g, '').slice(0, 10),
  maxBuy: isMain() ? 10 : 5,
  prizeShareBps: Math.round(num('PRIZE_SHARE_BPS', 10000, 1, 10000)), // of the creator fees, for coins launched here on pump.fun
});
const http = (v) => (/^https?:\/\//.test(v) ? v : '');
const privateRpc = () => (isMain() ? http(env('RPC_URL')) : http(env('DEVNET_RPC_URL')));
const rpcUrl = () => privateRpc() || (isMain() ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com');
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function b58decode(str) {
  const bytes = [];
  for (const ch of str) {
    let carry = B58.indexOf(ch); if (carry < 0) throw new Error('Invalid base58.');
    for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 0xff; carry >>= 8; }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of str) { if (ch === '1') bytes.push(0); else break; }
  return Buffer.from(bytes.reverse());
}
function b58encode(buf) {
  let n = 0n, out = ''; for (const b of buf) n = n * 256n + BigInt(b);
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b === 0) out = '1' + out; else break; }
  return out;
}
const isKey = (v) => { try { return B58_RE.test(v) && b58decode(v).length === 32; } catch (e) { return false; } };
function verifySignature(wallet, message, sigB64) {
  try {
    const pub = b58decode(wallet), sig = Buffer.from(String(sigB64), 'base64');
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI, pub]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(message, 'utf8'), key, sig);
  } catch (e) { return false; }
}

// ---- requests ----
const hits = new Map();
function limited(key, max, peek) { // at most max an hour
  const now = Date.now(), recent = (hits.get(key) || []).filter((t) => now - t < 3600000);
  if (recent.length >= max || peek) { hits.set(key, recent); return recent.length >= max; }
  recent.push(now); hits.set(key, recent); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 3600000) hits.delete(k); }, 600000).unref();
// Railway puts the real client last in X-Forwarded-For; earlier entries can be forged.
function clientIp(req) { const p = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean); return p[p.length - 1] || req.socket.remoteAddress || 'unknown'; }
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
function send(res, status, body, headers) {
  const isStr = typeof body === 'string';
  res.writeHead(status, { 'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...BASE_HEADERS, ...headers }); res.end(isStr ? body : JSON.stringify(body));
}
function readBody(req, max = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Request is too large.'), { status: 413 })); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject);
  });
}
async function jsonBody(req, res, max) {
  // Requiring this type means another site cannot post here with a plain form.
  if (!/^application\/json/i.test(req.headers['content-type'] || '')) { send(res, 415, { error: 'Send JSON.' }); return undefined; }
  try { const j = JSON.parse(await readBody(req, max)); if (j && typeof j === 'object' && !Array.isArray(j)) return j; }
  catch (e) { if (e.status) { send(res, e.status, { error: e.message }); return undefined; } }
  send(res, 400, { error: 'Body must be a JSON object.' }); return undefined;
}
function baseUrl(req) {
  if (env('PUBLIC_URL')) return env('PUBLIC_URL').replace(/\/+$/, '');
  return (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http') + '://' + req.headers.host;
}

// ---- admin ----
// Sent as X-Admin-Token, compared as hashes in constant time. Twenty wrong tries in an hour lock that address out.
// ADMIN_OPEN=1 lets any password in, on devnet only: the office can approve payouts.
const adminOpen = () => on('ADMIN_OPEN') && !isMain();
function adminOk(req) {
  const given = String(req.headers['x-admin-token'] || '').trim(); if (adminOpen()) return given.length > 0;
  const token = env('ADMIN_TOKEN'), h = (v) => crypto.createHash('sha256').update(v).digest();
  return !!token && crypto.timingSafeEqual(h(given), h(token));
}
function guardAdmin(req, res) {
  if (!env('ADMIN_TOKEN') && !adminOpen()) { send(res, 503, { error: 'The office is locked. Set ADMIN_TOKEN on the server.' }); return false; }
  const key = 'adminfail:' + clientIp(req);
  if (limited(key, 20, true)) { send(res, 429, { error: 'Too many wrong tokens. Wait an hour.' }); return false; }
  if (!adminOk(req)) { limited(key, 20); send(res, 401, { error: 'Wrong admin token.' }); return false; }
  return true;
}

// JSON files in DATA_DIR, written whole and swapped in, so a crash never leaves half a file.
const store = (name) => ({
  // A file that is there but unreadable is an error, not "empty": the payout book must never be silently forgotten.
  read() { let raw; try { raw = fs.readFileSync(path.join(DATA_DIR, name), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } return JSON.parse(raw); },
  write(v) { const f = path.join(DATA_DIR, name), fd = fs.openSync(f + '.tmp', 'w'); try { fs.writeSync(fd, JSON.stringify(v)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(f + '.tmp', f); },
});
const SECRET = (() => { const f = path.join(DATA_DIR, 'session-secret'); try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { const s = crypto.randomBytes(32).toString('hex'); try { fs.writeFileSync(f, s, { mode: 0o600 }); } catch (e2) { /* memory only */ } return s; } })();

// ---- who is this ----
// Everybody gets a signed cookie. Signing a free message adds a wallet to it, which is what makes somebody eligible for prizes.
const DAY = 86400000, sign = (b) => crypto.createHmac('sha256', SECRET).update('who.' + b).digest('base64url');
const cookieFor = (req, who) => { const body = who.id + '.' + (who.wallet || '-') + '.' + (Date.now() + 30 * DAY); return 'who=' + body + '.' + sign(body) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + (/^https/.test(baseUrl(req)) ? '; Secure' : ''); };
function whoIs(req) {
  const m = /(?:^|;\s*)who=([^;]+)/.exec(req.headers.cookie || ''), p = m ? m[1].split('.') : [];
  if (p.length !== 4 || Number(p[2]) < Date.now()) return null;
  const a = Buffer.from(sign(p.slice(0, 3).join('.'))), b = Buffer.from(p[3]);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? { id: p[0], wallet: p[1] === '-' ? '' : p[1] } : null;
}
const nonces = new Map(), signInText = (host, wallet, nonce) => 'DIG\n\nSign in at ' + host + ' to play for the prize.\nThis costs nothing and sends no transaction.\n\nWallet: ' + wallet + '\nNonce: ' + nonce;
function newNonce(wallet) { const now = Date.now(); for (const [k, v] of nonces) if (now - v.at > 300000) nonces.delete(k); const n = crypto.randomBytes(12).toString('hex'); nonces.set(n, { wallet, at: now }); return n; }
function checkSignIn(host, wallet, nonce, sig) { const v = nonces.get(nonce); nonces.delete(nonce); return !!v && v.wallet === wallet && Date.now() - v.at < 300000 && verifySignature(wallet, signInText(host, wallet, nonce), sig); }

const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const hostOf = (req) => baseUrl(req).replace(/^https?:\/\//, '');
const BAD_NAME = /nigg[ae]|\bfag|hitler|\bnazi|\brap(e|ist)\b|\bkike|\bchink|\bcunt|\btrann/i;
const short = (a) => a.slice(0, 4) + '\u2026' + a.slice(-4);

module.exports = { DATA_DIR, META_DIR, IMG_DIR, PUBLIC, DIST, PROGRAMS, B58_RE, env, num, on, off, cfg, isMain, privateRpc, rpcUrl, text, b58decode, b58encode, isKey, verifySignature, limited, clientIp, BASE_HEADERS, send, readBody, jsonBody, baseUrl, hostOf, adminOpen, guardAdmin, store, cookieFor, whoIs, signInText, newNonce, checkSignIn, esc, BAD_NAME, short };
