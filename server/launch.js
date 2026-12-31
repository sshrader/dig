'use strict';
// What the office's launcher needs from the server: somewhere to keep the coin's picture and details, a private road to the RPC,
// and the list of coins. The launch itself is built in the page and approved in your own wallet. Nothing here can sign.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { META_DIR, IMG_DIR, env, cfg, rpcUrl, text, isKey, send, readBody, jsonBody, baseUrl, BASE_HEADERS, store } = require('./core');

const coinStore = () => store('coins-' + cfg().cluster + '.json'), saved = () => coinStore().read() || [];
// The coins whose fees feed the pot. TOKEN_CA counts too, for a coin launched somewhere else.
function coins() { const c = cfg(), l = saved(); return c.tokenCa && !l.some((x) => x.mint === c.tokenCa) ? [{ mint: c.tokenCa, symbol: c.tokenSymbol, venue: '' }, ...l] : l; }
const mainCoin = () => { const c = cfg(), l = coins(); return l.find((x) => x.mint === c.tokenCa) || l[0] || null; };

function link(v, host) {
  const t = text(v, 150); if (!t) return ''; if (host && /^@?[A-Za-z0-9_]{1,15}$/.test(t)) return host + t.replace(/^@/, '');
  try { const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); return u.protocol === 'https:' && !u.username && u.hostname.includes('.') ? u.href : null; } catch (e) { return null; }
}
// With PINATA_JWT set the picture and details are pinned to IPFS, so the coin never depends on this server.
async function pin(buf, name, type) {
  const fd = new FormData(); fd.append('network', 'public'); fd.append('name', name); fd.append('file', new Blob([buf], { type }), name);
  const r = await fetch('https://uploads.pinata.cloud/v3/files', { method: 'POST', headers: { Authorization: 'Bearer ' + env('PINATA_JWT') }, body: fd, signal: AbortSignal.timeout(30000) }), j = await r.json().catch(() => ({})), cid = j.data && j.data.cid;
  if (!r.ok || !/^[A-Za-z0-9]{40,100}$/.test(cid || '')) throw new Error('Pinata answered ' + r.status + '.');
  const g = env('PINATA_GATEWAY').replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return 'https://' + (/^[a-z0-9.-]+\.[a-z]+$/i.test(g) ? g : 'ipfs.io') + '/ipfs/' + cid;
}
async function metadata(req, res) {
  const b = await jsonBody(req, res, 1.8 * 1048576); if (!b) return;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.logo || '')), logo = m ? Buffer.from(m[1], 'base64') : null;
  if (!logo || logo.length < 100 || logo.length > 1.3 * 1048576 || logo.subarray(0, 4).toString('hex') !== '89504e47') return send(res, 400, { error: 'Add a coin picture under 1 MB.' });
  const name = text(b.name, 32), symbol = text(b.symbol, 10), twitter = link(b.twitter, 'https://x.com/'), website = link(b.website);
  if (!name || !/^[A-Za-z0-9._-]{1,10}$/.test(symbol)) return send(res, 400, { error: 'The coin needs a name, and a ticker of 1 to 10 letters or digits.' });
  if (twitter === null || website === null) return send(res, 400, { error: 'X must be a handle or a link, and the website must be a link.' });
  const id = crypto.randomBytes(8).toString('hex'), base = baseUrl(req), img = '/images/' + id + '.png'; fs.writeFileSync(path.join(IMG_DIR, id + '.png'), logo);
  const doc = { name, symbol, description: text(b.description, 500), image: base + img, external_url: base }; if (twitter) doc.twitter = twitter; doc.website = website || base;
  let uri = base + '/metadata/' + id + '.json';
  if (env('PINATA_JWT')) { try { doc.image = await pin(logo, symbol + '.png', 'image/png'); uri = await pin(Buffer.from(JSON.stringify(doc, null, 2)), symbol + '.json', 'application/json'); } catch (e) { return send(res, 502, { error: 'Could not save the coin to IPFS: ' + e.message }); } }
  fs.writeFileSync(path.join(META_DIR, id + '.json'), JSON.stringify(doc, null, 2)); send(res, 201, { id, uri, img });
}
function addCoin(b) {
  if (!isKey(b.mint)) return { error: 'That is not a coin address.' }; const l = saved(); if (l.some((x) => x.mint === b.mint)) return { error: 'That coin is already here.' };
  l.push({ mint: b.mint, name: text(b.name, 32), symbol: text(b.symbol, 10).replace(/^\$/, ''), venue: b.venue === 'launchlab' ? 'launchlab' : 'pump', img: /^\/images\/[a-f0-9]{16}\.png$/.test(b.img || '') ? b.img : '', signature: text(b.signature, 100), at: Date.now() }); coinStore().write(l); return { ok: true };
}
function removeCoin(b) { coinStore().write(saved().filter((x) => x.mint !== b.mint)); return { ok: true }; }

const RPC_METHODS = new Set(['getLatestBlockhash', 'getBlockHeight', 'getAccountInfo', 'getMultipleAccounts', 'getBalance', 'getSlot', 'simulateTransaction', 'sendTransaction', 'getSignatureStatuses', 'getTransaction', 'getGenesisHash', 'getFeeForMessage', 'getMinimumBalanceForRentExemption', 'getRecentPrioritizationFees', 'getTokenAccountBalance', 'getTokenAccountsByOwner', 'getEpochInfo', 'getVersion']);
async function rpcProxy(req, res) { // admin only; index.js checks
  let b; try { b = JSON.parse(await readBody(req, 200 * 1024)); } catch (e) { return send(res, 400, { error: 'Body must be JSON.' }); }
  if (!b || !RPC_METHODS.has(b.method)) return send(res, 400, { error: 'That call is not allowed.' });
  try {
    const r = await fetch(rpcUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: b.id == null ? 1 : b.id, method: b.method, params: Array.isArray(b.params) ? b.params : [] }), signal: AbortSignal.timeout(20000) }), out = await r.text();
    res.writeHead(r.status === 429 ? 429 : 200, { 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS }); res.end(out);
  } catch (e) { send(res, 502, { error: 'The RPC did not answer.' }); }
}
module.exports = { coins, mainCoin, metadata, addCoin, removeCoin, rpcProxy };
