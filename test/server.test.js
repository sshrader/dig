'use strict';
// The whole server with real wallets signing in, digging up boxes and being paid by the pretend chain.
const assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dig-')); // before anything of ours loads, so a test never touches real records
const fakeChain = require('./fakechain'), W = require('../shared/wire'), S = require('../shared/sim'), WebSocket = require('ws'), { Keypair } = require('@solana/web3.js');
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, what) => { for (let i = 0; i < 1500; i++) { const v = await f(); if (v) return v; await nap(10); } throw new Error('Timed out: ' + what); };
(async () => {
  const chain = fakeChain(), s = chain.s, k = Keypair.generate(), core0 = Keypair.generate();
  Object.assign(process.env, { NODE_ENV: 'test', PORT: '0', DEVNET_RPC_URL: await chain.listen(), POLL_MS: '5', ADMIN_TOKEN: 'secret-for-test', LOBBY_SECONDS: '0.6', SIM_RATE: '20', ROUND_SECONDS: '260', OVER_SECONDS: '0.4', PER_IP: '6', MIN_WALLETS: '4', MIN_WALLET_TX: '5', CLAIM: 'off', PRIZE_WALLET_KEY: JSON.stringify([...k.secretKey]) });
  s.balances[k.publicKey.toBase58()] = 1.02e9; const { server, arena } = require('../server/index'), core = require('../server/core'); assert.equal(core.DATA_DIR, process.env.DATA_DIR); if (!server.listening) await new Promise((ok) => server.on('listening', ok)); const base = 'http://127.0.0.1:' + server.address().port;

  function person(keys) {
    const me = { cookie: '', events: [], last: null, seat: -1, round: null, wallet: keys ? keys.publicKey.toBase58() : '' };
    me.post = async (p, b, h) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: me.cookie, ...h }, body: JSON.stringify(b || {}) }), c = r.headers.get('set-cookie'); if (c) me.cookie = c.split(';')[0]; return { status: r.status, ...(await r.json()) }; };
    me.open = async () => {
      if (!me.cookie) { const r = await fetch(base + '/'); me.cookie = r.headers.get('set-cookie').split(';')[0]; } me.ac = new AbortController(); const r = await fetch(base + '/api/stream', { headers: { cookie: me.cookie }, signal: me.ac.signal }), dec = new TextDecoder(); let buf = '';
      (async () => { for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = /event: (\w+)\ndata: (.*)/.exec(buf.slice(0, i)); buf = buf.slice(i + 2); if (m) me.on(m[1], JSON.parse(m[2])); } } })().catch(() => {});
      await until(() => me.events.some((e) => e[0] === 'hello'), 'hello');
    };
    me.on = (k2, d) => { me.events.push([k2, d]); if (k2 === 'seat') me.seat = d.seat; if (k2 === 'round') me.round = d; if (k2 === 'over') me.over = d; };
    me.views = 0; me.news = []; me.press = 0; me.play = () => new Promise((ok, no) => { const ws = me.ws = new WebSocket(base.replace('http', 'ws') + '/play', { headers: { cookie: me.cookie, origin: base } }); let seq = 0; ws.binaryType = 'arraybuffer'; ws.on('open', ok); ws.on('error', no); ws.on('message', (d, bin) => {
      if (!bin) { me.news.push(...JSON.parse(d.toString())); return; } const v = new DataView(d); if (v.getUint8(0) === 1) { me.views++; return; } const m = me.body = W.readMe(v); seq = Math.max(seq, m.ack); for (let i = 0; i < 2; i++) { me.press ^= 1; if (seq - m.ack < 6 || Math.random() < 0.2) ws.send(W.packInput(++seq, W.tidy({ go: me.go || 0, spin: 0, a: m.load ? m.h + 1.4 : m.h, r: 5, b: me.digs ? me.press : 0 }))); }
    }); });
    // Puts this player's machine beside a box, as if they had worked out where it is, and lets them dig.
    me.dig = async (k) => { const g = arena.round.g, f = g.finds[k], p = g.players[me.seat]; p.h = p.s = 0; p.off = false; me.digs = true; await until(() => { p.x = f.x - 5; p.z = f.z; return f.by >= 0; }, 'box ' + k); me.digs = false; assert.equal(f.by, me.seat); };
    me.signin = async () => { const n = await me.post('/api/nonce', { wallet: me.wallet }), key = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(keys.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' }); return me.post('/api/signin', { wallet: me.wallet, nonce: n.nonce, signature: crypto.sign(null, Buffer.from(n.message), key).toString('base64') }); };
    return me;
  }
  const guest = person(); await guest.open();
  // who can do what
  assert.equal((await fetch(base + '/api/health')).status, 200); assert.equal((await fetch(base + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401); assert.equal((await fetch(base + '/api/leave', { method: 'POST', headers: { cookie: guest.cookie }, body: '{}' })).status, 415, 'plain forms are refused');
  for (const p of ['state', 'claim', 'payout', 'coin', 'metadata']) assert.equal((await guest.post('/api/admin/' + p)).status, 401); assert.equal((await guest.post('/api/rpc/devnet', { method: 'getBalance' })).status, 401); assert.equal((await fetch(base + '/fonts/..%2f..%2fserver/core.js')).status, 404);
  const forged = person(); forged.cookie = guest.cookie.replace(/\.-\./, '.' + core0.publicKey.toBase58() + '.'); assert.equal((await forged.post('/api/join')).status, 401, 'a wallet cannot be written into the cookie');
  const thief = person(core0); await thief.open(); const n = await thief.post('/api/nonce', { wallet: thief.wallet }); assert.equal((await thief.post('/api/signin', { wallet: thief.wallet, nonce: n.nonce, signature: Buffer.alloc(64).toString('base64') })).status, 400); thief.ac.abort();
  for (const [cookie, origin, url] of [['', base, '/play'], [guest.cookie, 'https://evil.example', '/play'], [guest.cookie, base, '/other']]) await assert.rejects(new Promise((ok, no) => { const w = new WebSocket(base.replace('http', 'ws') + url, { headers: { cookie, origin } }); w.on('open', ok); w.on('error', no); }), /40[34]/, 'strangers are kept out');
  await guest.play();

  // Round 1: a guest and some bots. Nobody can be paid, and nothing says where the boxes are.
  assert.equal((await guest.post('/api/join', { name: '<b>Moth</b>' })).ok, true); await until(() => guest.round && guest.seat >= 0, 'round 1'); assert.equal(guest.round.people.length, 5); assert.ok(guest.round.people.some((p) => p.name === 'bMothb')); await guest.dig(1); await until(() => guest.over, 'the end of round 1');
  { const g = guest.over, told = JSON.stringify([guest.round, guest.news.filter((e) => !['hint', 'find'].includes(e.k))]); for (const b of g.boxes) assert.ok(!told.includes('"x":' + b.x + ',"z":' + b.z)); assert.ok(!told.includes(g.secret) && !told.includes('"ip"') && !told.includes('deep'), 'nothing given away'); assert.equal(crypto.createHash('sha256').update(g.secret).digest('hex'), guest.round.commit, 'the secret matches what was promised'); const again = S.bury(g.secret, guest.round.land).filter((f) => f.box); g.boxes.forEach((b, i) => { assert.equal(b.x, again[i].x); assert.equal(b.deep, again[i].deep); }); assert.equal(g.prize.wallets, 0); assert.equal(g.boxes[1].paid, 0); assert.equal(g.people[g.boxes[1].p].name, 'bMothb'); assert.ok(guest.news.some((e) => e.k === 'find' && e.box && /signed in/.test(e.note))); assert.ok(guest.news.some((e) => e.k === 'hint') && guest.views > 20); assert.ok(g.people.every((p) => !p.bot || !p.boxes)); assert.equal(s.transfers.length, 0); }
  // The page's ground, from the scoops alone, is the server's ground.
  { const mine = S.makeGround(guest.round.land); for (const e of guest.news) if (e.i) { assert.equal(e.i, mine.ops + 1, 'no scoop goes missing'); S.play(mine, e); } assert.ok(mine.ops > 5); }
  await until(() => arena.phase === 'lobby', 'lobby');

  // Round 2: four signed-in wallets and a guest. Two wallets each find a box and are paid while the round goes on. The guest finds the third.
  const four = Array.from({ length: 4 }, () => person(Keypair.generate())); for (const p of four) { await p.open(); assert.equal((await p.signin()).ok, true); p.ac.abort(); await nap(20); p.events = []; await p.open(); assert.equal(p.events[0][1].wallet, p.wallet); }
  for (const p of [guest, ...four]) { p.over = null; p.news = []; p.seat = -1; } for (const p of four) await p.play(); for (const p of [guest, four[0], four[1], four[2]]) assert.equal((await p.post('/api/join')).ok, true); await until(() => four[0].seat >= 0 && arena.phase === 'live', 'round 2');
  // Three wallets are too few, but the fourth can still drop in, and then it pays.
  assert.equal(four[0].round ? four[0].round.prize.wallets : 3, 3); const late = await four[3].post('/api/join'); assert.equal(late.ok, true); assert.ok(late.seat >= 0, 'joined a round already running'); assert.equal((await four[3].post('/api/join')).status, 409); await until(() => four[3].seat >= 0, 'a seat');
  { const twin = person(); await twin.open(); assert.equal((await twin.post('/api/join')).ok, true); const more = person(); await more.open(); assert.equal((await more.post('/api/join')).status, 409, 'a limit for each connection'); }
  await four[1].dig(0); await until(() => s.transfers.length === 1, 'the safe'); assert.equal(arena.phase, 'live', 'paid before the round is over'); await four[3].dig(2); await guest.dig(1); await until(() => guest.over, 'the end of round 2'); const o = guest.over; assert.ok(o.seconds < 260, 'ends when all three are out'); assert.equal(o.prize.lamports, 8e8); assert.deepEqual(o.boxes.map((b) => b.paid), [4e8, 0, 1.6e8]);
  await until(() => s.transfers.length === 2, 'the cash tin'); await nap(150); assert.deepEqual(s.transfers.map((t) => [t.to, t.n]), [[four[1].wallet, 4e8], [four[3].wallet, 1.6e8]], 'each box is paid once, to whoever dug it up');
  const kept = await (await fetch(base + '/api/round/2')).json(); assert.deepEqual(kept.order, o.order); assert.ok(kept.secret); const st = await (await fetch(base + '/api/state')).json(); assert.ok(st.pot.payouts.every((p) => p.state === 'paid')); assert.equal(st.pot.pot, 4.4e8, 'what the guest found stays in the pot'); assert.ok(st.leaders.some((p) => p.won === 4e8 && p.boxes === 1));
  const pub = JSON.stringify([st, kept]); assert.ok(!pub.includes(core.b58encode(k.secretKey)) && !pub.includes('"ip"')); await until(() => arena.phase === 'lobby', 'lobby');
  const seventh = four[0];

  // A wallet nobody has used may play, but not for the prize.
  s.history = 1; const fresh = person(Keypair.generate()); await fresh.open(); await guest.post('/api/leave'); for (const p of [...four, seventh]) await p.post('/api/leave'); await fresh.signin(); assert.match((await fresh.post('/api/join')).note, /too new/); await fresh.post('/api/leave');
  // The office
  const H = { 'X-Admin-Token': 'secret-for-test' }, off = await guest.post('/api/admin/state', {}, H); assert.equal(off.pump.wallet, k.publicKey.toBase58()); assert.equal(off.pump.bps, 10000); assert.ok(!JSON.stringify(off).includes(core.b58encode(k.secretKey)));
  const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200)]).toString('base64'), md = await guest.post('/api/admin/metadata', { logo: png, name: 'Dig', symbol: 'DIG', twitter: '@dig' }, H); assert.equal(md.status, 201); const j = await (await fetch(base + new URL(md.uri).pathname)).json(); assert.equal(j.twitter, 'https://x.com/dig');
  const mint = Keypair.generate().publicKey.toBase58(); assert.equal((await guest.post('/api/admin/coin', { mint, symbol: 'DIG', venue: 'pump' }, H)).ok, true); assert.equal((await (await fetch(base + '/api/state')).json()).pot.coin.symbol, 'DIG'); const c = await guest.post('/api/admin/claim', {}, H); assert.ok(c.rows.some((r) => r.name === '$DIG on pump.fun' && r.note && !r.note.includes('127.0.0.1')));
  assert.equal((await guest.post('/api/rpc/devnet', { method: 'getBalance', params: [mint] }, H)).status, 200); assert.equal((await guest.post('/api/rpc/devnet', { method: 'requestAirdrop' }, H)).status, 400);
  await guest.post('/api/admin/shut', { on: true }, H); assert.equal((await guest.post('/api/join')).status, 409);
  console.log('Server tests passed'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
