'use strict';
// The prize wallet against a node that misbehaves. The question each time: was the winner paid exactly once?
const assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dig-')); process.env.NODE_ENV = 'test'; process.env.POLL_MS = '5'; delete process.env.CLUSTER;
const { Keypair, PublicKey } = require('@solana/web3.js'), { NATIVE_MINT } = require('@solana/spl-token'), core = require('../server/core'), fakeChain = require('./fakechain');
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, what) => { for (let i = 0; i < 400; i++) { if (f()) return; await nap(10); } throw new Error('Timed out: ' + what); };
(async () => {
  const chain = fakeChain(), s = chain.s; process.env.DEVNET_RPC_URL = await chain.listen();
  const { makeTreasury } = require('../server/treasury'), file = path.join(process.env.DATA_DIR, 'payouts-devnet.json'), SOL = 1e9;
  const none = makeTreasury({ coins: () => [] }); assert.equal(none.prize().lamports, 0); assert.equal(none.award(1, 0, 'x', 5), null); assert.ok((await none.claim()).error);
  process.env.PRIZE_WALLET_KEY = 'nonsense'; assert.ok(makeTreasury({ coins: () => [] }).keyError);
  const k = Keypair.generate(), me = k.publicKey.toBase58(); process.env.PRIZE_WALLET_KEY = core.b58encode(k.secretKey); s.balances[me] = 2.02 * SOL;
  const make = () => makeTreasury({ coins: () => [] }), one = (w) => s.transfers.filter((t) => t.to === w), winner = () => Keypair.generate().publicKey.toBase58(), state = (t, r) => t.view().payouts.find((p) => p.round === r).state;
  let t = make(); assert.equal(t.address, me); assert.equal(t.prize().lamports, 0, 'nothing until the balance is known');
  await t.refresh(); assert.equal(t.pot(), 2 * SOL); assert.equal(t.prize().lamports, 1.6 * SOL, '80% of the pot');
  process.env.MAX_PRIZE_SOL = '0.5'; assert.equal(t.prize().lamports, 0.5 * SOL, 'the cap holds'); assert.equal(t.award(1, 0, winner(), SOL), null, 'and is checked again when paying'); delete process.env.MAX_PRIZE_SOL;
  process.env.MIN_PRIZE_SOL = '3'; assert.equal(t.prize().lamports, 0, 'a small pot rolls over'); delete process.env.MIN_PRIZE_SOL;

  let w = winner(); t.award(1, 0, w, 1e8); assert.equal(t.award(1, 0, w, 1e8), null, 'one prize a place'); assert.equal(t.pot(), 1.9 * SOL, 'money owed leaves the pot at once');
  await until(() => state(t, 1) === 'paid', 'a normal payment'); assert.equal(one(w).length, 1); assert.equal(one(w)[0].n, 1e8); assert.ok(!fs.readFileSync(file, 'utf8').includes('"raw"'));

  // Three places in one round are three prizes, each paid once.
  { const l = [winner(), winner(), winner()]; l.forEach((x, i) => t.award(50, i, x, 1e7 * (i + 1))); await until(() => t.view().payouts.filter((p) => p.round === 50 && p.state === 'paid').length === 3, 'three places'); l.forEach((x, i) => { assert.equal(one(x).length, 1); assert.equal(one(x)[0].n, 1e7 * (i + 1)); }); }

  // Dropped by the network: nothing new is made until the first can no longer land.
  w = winner(); s.drop = true; t.award(2, 0, w, 1e8); await nap(80); const first = new Set(s.sent.slice(-3)); assert.equal(first.size, 1, 'only the same transaction is sent again'); assert.equal(one(w).length, 0);
  s.height += 200; s.drop = false; await until(() => state(t, 2) === 'paid', 'a dropped payment'); assert.equal(one(w).length, 1);

  // It landed, but the reply was lost and the status is blank for a while.
  w = winner(); s.loseReply = true; s.hide = true; t.award(3, 0, w, 1e8); await nap(60); assert.equal(one(w).length, 1); s.height += 200; await until(() => state(t, 3) === 'paid', 'a lost reply'); assert.equal(one(w).length, 1, 'not paid twice'); s.loseReply = s.hide = false;

  // The server dies right after sending. A new one reads the file and finds the payment.
  w = winner(); s.hide = s.hideAll = true; t.award(4, 0, w, 1e8); await until(() => one(w).length === 1, 'sent'); assert.equal(JSON.parse(fs.readFileSync(file)).find((p) => p.round === 4).state, 'sending'); { const before = t.pot(); await t.refresh(); assert.ok(before > 0 && t.pot() === before, 'a prize on its way is not taken off twice'); }
  s.down = true; await nap(60); t = make(); s.down = s.hide = s.hideAll = false; await t.refresh(); await t.pay(); assert.equal(state(t, 4), 'paid'); assert.equal(one(w).length, 1, 'not paid again after a restart');

  // Rejected by the network, then paid from the office.
  w = winner(); s.reject = true; t.award(5, 0, w, 1e8); await until(() => state(t, 5) === 'failed', 'a rejection'); s.reject = false; t.decide(5, 0, 'pay'); await until(() => state(t, 5) === 'paid', 'a retry'); assert.equal(one(w).length, 1); assert.ok(t.decide(5, 0, 'pay').error); assert.ok(t.decide(5, 0, 'cancel').error);

  // Review: waits for the owner.
  process.env.PAYOUT = 'review'; w = winner(); t.award(6, 0, w, 1e8); await nap(50); assert.equal(one(w).length, 0); t.decide(6, 0, 'cancel'); assert.ok(t.decide(6, 0, 'pay').error); t.award(7, 0, w, 1e8); t.decide(7, 0, 'pay'); await until(() => state(t, 7) === 'paid', 'an approval'); assert.equal(one(w).length, 1); delete process.env.PAYOUT;

  // An unreadable payout book stops the server instead of forgetting who was paid.
  const good = fs.readFileSync(file); fs.writeFileSync(file, '{oops'); assert.throws(make); fs.writeFileSync(file, good);

  // Claiming LaunchLab fees: signed by the prize wallet, only when it gains.
  const plat = Keypair.generate().publicKey, program = new PublicKey(core.PROGRAMS.devnet); process.env.PLATFORM_ID = plat.toBase58();
  const vault = PublicKey.findProgramAddressSync([Buffer.from('platform_fee_vault_seed'), plat.toBuffer(), NATIVE_MINT.toBuffer()], program)[0].toBase58();
  const row = (r) => r.rows.find((x) => x.name === 'LaunchLab platform'); assert.equal(row(await t.claim()).note, 'nothing yet');
  s.accounts[vault] = { lamports: 1, owner: program.toBase58(), data: ['', 'base64'], executable: false, rentEpoch: 0 }; s.simGain = 1000; assert.match(row(await t.claim()).note, /too little/); assert.ok(!s.claims);
  s.simGain = 3e8; const r = row(await t.claim()); assert.equal(r.note, 'claimed'); assert.equal(r.lamports, 3e8); assert.equal(s.claims, 1); const keys = s.lastClaim.message.staticAccountKeys.map(String); assert.ok(keys.includes(vault) && keys.includes(plat.toBase58()) && keys[0] === me);
  chain.close(); console.log('Prize wallet tests passed'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
