'use strict';
// The prize wallet: claims the coin's fees into it, says how big the pot is, and pays winners.
//
// Its key is the only secret that can move money, so it is read from PRIZE_WALLET_KEY, used only in this file, and never logged,
// stored or sent anywhere. Keep nothing in that wallet but the pot.
//
// Paying somebody twice is the mistake that matters most here. Each prize is a line in a file. The signed transaction is written
// down before it is sent, and a new one is made only when the old one can no longer land. A crash or a restart at any point
// carries on from the file.
const { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } = require('@solana/web3.js');
const { NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, getAssociatedTokenAddressSync } = require('@solana/spl-token');
const { env, num, off, cfg, isMain, rpcUrl, b58decode, b58encode, store, PROGRAMS } = require('./core');

const SOL = 1e9, MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'), nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lamports = (k, dflt, min, max) => Math.round(num(k, dflt, min, max) * SOL);
const rules = () => ({
  mode: /^(auto|review|off)$/.test(env('PAYOUT')) ? env('PAYOUT') : isMain() ? 'review' : 'auto',
  share: num('PRIZE_PCT', 80, 1, 100) / 100,             // of the pot, shared between a round's top three. The rest starts the next pot
  min: lamports('MIN_PRIZE_SOL', 0.05, 0.002, 1000),     // smaller pots roll over
  max: lamports('MAX_PRIZE_SOL', 5, 0.002, 1000),        // whatever goes wrong, one round never pays more than this
  reserve: lamports('RESERVE_SOL', 0.02, 0.005, 100),    // stays in the wallet for network fees
  need: Math.round(num('MIN_WALLETS', 4, isMain() ? 2 : 1, 48)),        // signed-in wallets a round needs before it pays
  claimMin: lamports('MIN_CLAIM_SOL', 0.01, 0.001, 100), // not worth a transaction below this
});

function readKey() {
  const raw = env('PRIZE_WALLET_KEY'); if (!raw) return { key: null, error: '' };
  try { const b = raw[0] === '[' ? Uint8Array.from(JSON.parse(raw)) : Uint8Array.from(b58decode(raw)); if (b.length !== 64) throw new Error(); return { key: Keypair.fromSecretKey(b), error: '' }; }
  catch (e) { return { key: null, error: 'PRIZE_WALLET_KEY is not a Solana private key. Use the base58 text a wallet exports, or run npm run wallet.' }; }
}

// coins(): [{ mint, venue, symbol }]. onChange(): the pot or a payout changed.
function makeTreasury({ coins, onChange = () => {}, log = () => {} }) {
  const { key, error: keyError } = readKey(), book = store('payouts-' + cfg().cluster + '.json');
  const conn = new Connection(rpcUrl(), { commitment: 'confirmed', disableRetryOnRateLimit: true });
  let list = book.read() || [], balance = null, balanceAt = 0, lastClaim = null, claiming = false, paying = false, again = false;
  const save = () => book.write(list), DONE = new Set(['paid', 'cancelled']);
  const owed = () => list.reduce((s, p) => s + (DONE.has(p.state) ? 0 : p.lamports), 0);

  // ---------- the pot ----------
  async function refresh() {
    if (!key || list.some((p) => p.state === 'sending')) return; // a prize on its way may or may not have left yet, and must not be counted twice
    const before = balance, now = await conn.getBalance(key.publicKey); if (list.some((p) => p.state === 'sending')) return;
    balance = now; balanceAt = Date.now(); if (before !== balance) onChange();
  }
  const pot = () => (balance === null ? 0 : Math.max(0, balance - rules().reserve - owed()));
  // What the next round would pay. Zero when the pot is too small, the balance is not known, or paying is off.
  function prize() {
    const r = rules(), stale = Date.now() - balanceAt > 300000, p = Math.min(r.max, Math.floor(pot() * r.share));
    return { lamports: key && !stale && r.mode !== 'off' && p >= r.min ? p : 0, need: r.need };
  }

  // ---------- transactions ----------
  async function build(ixs, units) {
    const latest = await conn.getLatestBlockhash('confirmed');
    const instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: isMain() ? 200000 : 1000 }), ...ixs];
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: key.publicKey, recentBlockhash: latest.blockhash, instructions }).compileToV0Message());
    tx.sign([key]); return { raw: Buffer.from(tx.serialize()), tx, sig: b58encode(tx.signatures[0]), lastValid: latest.lastValidBlockHeight };
  }
  // 'landed', 'failed', 'waiting', or 'expired' when it can never land any more. The height is read before the status, so a
  // transaction that lands in between is seen. Two different questions must both come back empty before it counts as expired.
  async function fate(sig, lastValid) {
    const height = await conn.getBlockHeight('finalized');
    const st = (await conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
    if (st && st.err) return 'failed';
    if (st && /confirmed|finalized/.test(st.confirmationStatus || '')) return 'landed';
    if (st || height <= lastValid) return 'waiting';
    const t = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    return t ? (t.meta && t.meta.err ? 'failed' : 'landed') : 'expired';
  }

  // ---------- claiming the coin's fees ----------
  // Every way fees can reach the prize wallet. Each one gives instructions, or null when there is plainly nothing there.
  function sources() {
    const me = key.publicKey, c = cfg(), program = new PublicKey(PROGRAMS[c.cluster]), out = [];
    // pump.fun coins with a fee split. Anybody may trigger the payout, on the curve or after graduation; the split decides who is paid.
    for (const x of coins()) if (x.venue !== 'launchlab') out.push({ name: '$' + (x.symbol || x.mint.slice(0, 4)) + ' on pump.fun', ixs: async () => {
      const { OnlinePumpSdk } = require('@pump-fun/pump-sdk'); return (await new OnlinePumpSdk(conn).buildDistributeCreatorFeesInstructions(new PublicKey(x.mint), { payer: me })).instructions;
    } });
    // Coins the prize wallet launched itself.
    out.push({ name: 'pump.fun, as creator', ixs: async () => {
      const { OnlinePumpSdk } = require('@pump-fun/pump-sdk'), sdk = new OnlinePumpSdk(conn); return Number(await sdk.getCreatorVaultBalanceBothPrograms(me)) > 0 ? sdk.collectCoinCreatorFeeInstructions(me, me) : null;
    } });
    const lab = (seed, owner, pdaOf, claim) => async () => {
      const R = require('@raydium-io/raydium-sdk-v2'), known = pdaOf(R)(program, owner, NATIVE_MINT).publicKey;
      const newer = PublicKey.findProgramAddressSync([Buffer.from(seed), owner.toBuffer(), NATIVE_MINT.toBuffer()], program)[0]; // see src/launch/vaults.js
      const [a, b] = await conn.getMultipleAccountsInfo([newer, known]), vault = a ? newer : b ? known : null; if (!vault) return null;
      const ata = getAssociatedTokenAddressSync(NATIVE_MINT, me);
      // Fees arrive as wrapped SOL. Closing that account turns them into ordinary SOL.
      return [createAssociatedTokenAccountIdempotentInstruction(me, ata, me, NATIVE_MINT), claim(R, vault, ata), createCloseAccountInstruction(ata, me, me)];
    };
    if (c.platformId) { const plat = new PublicKey(c.platformId); out.push({ name: 'LaunchLab platform', ixs: lab('platform_fee_vault_seed', plat, (R) => R.getPdaPlatformVault, (R, v, ata) => R.claimPlatformFeeFromVault(program, plat, me, R.getPdaPlatformFeeVaultAuth(program).publicKey, v, ata, NATIVE_MINT, TOKEN_PROGRAM_ID)) }); }
    out.push({ name: 'LaunchLab, as creator', ixs: lab('creator_fee_vault_seed', me, (R) => R.getPdaCreatorVault, (R, v, ata) => R.claimCreatorFee(program, me, R.getPdaCreatorFeeVaultAuth(program).publicKey, v, ata, NATIVE_MINT, TOKEN_PROGRAM_ID)) });
    return out;
  }
  // Tries each claim on the network without sending it, and sends only those that really add to the wallet.
  async function claim() {
    if (!key) return { error: 'There is no prize wallet yet.' }; if (claiming) return { error: 'Already claiming.' };
    claiming = true; const rows = [], min = rules().claimMin;
    try {
      for (const src of sources()) {
        const row = { name: src.name, lamports: 0, note: '' }; rows.push(row);
        try {
          const ixs = await src.ixs(); if (!ixs || !ixs.length) { row.note = 'nothing yet'; continue; }
          const b = await build(ixs, 500000), before = await conn.getBalance(key.publicKey);
          const sim = (await conn.simulateTransaction(b.tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [key.publicKey.toBase58()] } })).value;
          if (sim.err) { row.note = 'nothing to pay out (' + JSON.stringify(sim.err).slice(0, 80) + ')'; continue; }
          const gain = sim.accounts && sim.accounts[0] ? sim.accounts[0].lamports - before : 0;
          if (gain < min) { row.note = gain > 0 ? (gain / SOL).toFixed(5) + ' SOL waiting, too little to claim yet' : 'nothing for the prize wallet'; continue; }
          await conn.sendRawTransaction(b.raw, { maxRetries: 3 }); row.signature = b.sig;
          let f = 'waiting'; for (let i = 0; i < 60 && f === 'waiting'; i++) { await nap(Number(env('POLL_MS')) || 2000); f = await fate(b.sig, b.lastValid).catch(() => 'waiting'); }
          if (f === 'landed') { row.lamports = gain; row.note = 'claimed'; log('Claimed ' + gain / SOL + ' SOL: ' + src.name); } else row.note = 'did not go through (' + f + '), will try again';
        } catch (e) { row.note = String((e && e.message) || e).replace(/https?:\/\/\S+/g, 'the RPC').slice(0, 160); }
      }
      lastClaim = { at: Date.now(), rows }; await refresh().catch(() => {}); onChange(); return lastClaim;
    } finally { claiming = false; }
  }

  // ---------- paying ----------
  // Writes the prize down. If that fails, this throws and the round pays nothing, so the money stays in the pot.
  // box: which of the round's prizes this is, counted from 0. First, second and third place now.
  function award(round, box, wallet, amount) {
    const r = rules(); if (!key || r.mode === 'off' || !(amount > 0) || amount > r.max || list.some((p) => p.round === round && p.box === box)) return null;
    const p = { round, box, wallet, lamports: amount, state: r.mode === 'auto' ? 'queued' : 'review', at: Date.now(), tries: 0 };
    list.push(p); try { save(); } catch (e) { list.pop(); throw e; } onChange(); pay(); return p;
  }
  async function advance(p) {
    if (p.state === 'queued') {
      const bal = await conn.getBalance(key.publicKey);
      if (bal < p.lamports + 900000 + 10000) { p.note = 'Waiting: the wallet holds less than this prize.'; return false; } // leaves the account its rent
      const b = await build([SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: new PublicKey(p.wallet), lamports: p.lamports }), new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from('DIG round ' + p.round + ', place ' + (p.box + 1)) })], 60000);
      Object.assign(p, { state: 'sending', sig: b.sig, raw: b.raw.toString('base64'), lastValid: b.lastValid, tries: p.tries + 1, note: '' });
      save(); // before it is sent, never after
      await conn.sendRawTransaction(b.raw, { maxRetries: 3 }).catch((e) => { p.note = String(e.message).slice(0, 160); }); return true;
    }
    if (p.state !== 'sending') return false;
    const f = await fate(p.sig, p.lastValid);
    if (f === 'landed') { p.state = 'paid'; p.paidAt = Date.now(); p.note = ''; delete p.raw; if (balance !== null) balance -= p.lamports; save(); log('Paid ' + p.lamports / SOL + ' SOL for round ' + p.round); onChange(); refresh().catch(() => {}); return false; }
    if (f === 'failed') { p.state = 'failed'; p.note = 'The network rejected it. Nothing was sent.'; delete p.raw; save(); onChange(); return false; }
    if (f === 'expired') { p.state = p.tries >= 8 ? 'failed' : 'queued'; p.note = p.tries >= 8 ? 'It expired eight times. Nothing was sent.' : ''; delete p.raw; save(); return p.state === 'queued'; }
    await conn.sendRawTransaction(Buffer.from(p.raw, 'base64'), { skipPreflight: true, maxRetries: 0 }).catch(() => {}); return true; // the same bytes, which can land only once
  }
  async function pay() {
    if (!key) return; if (paying) { again = true; return; } paying = true; again = false;
    try { for (const p of list.filter((x) => x.state === 'sending' || x.state === 'queued')) { for (let i = 0; i < 40; i++) { if (!(await advance(p))) break; await nap(Number(env('POLL_MS')) || 2000); } } }
    catch (e) { log('Paying: ' + String(e.message).replace(/https?:\/\/\S+/g, 'the RPC')); } finally { paying = false; if (again) pay(); } // another prize came in meanwhile
  }
  // From the office. A prize that is being sent cannot be stopped or doubled.
  function decide(round, box, what) {
    const p = list.find((x) => x.round === round && x.box === box); if (!p) return { error: 'No such prize.' };
    if (what === 'pay' && (p.state === 'review' || p.state === 'failed')) { p.state = 'queued'; p.tries = 0; p.note = ''; }
    else if (what === 'cancel' && (p.state === 'review' || p.state === 'failed')) p.state = 'cancelled';
    else return { error: 'That prize is already ' + p.state + '.' };
    save(); onChange(); pay(); return { ok: true };
  }

  const pub = (p) => ({ round: p.round, box: p.box, wallet: p.wallet, lamports: p.lamports, state: p.state, at: p.at, sig: p.state === 'paid' ? p.sig : undefined });
  return {
    address: key ? key.publicKey.toBase58() : '', keyError, refresh, pot, prize, claim, award, pay, decide, rules,
    lastRound: () => list.reduce((m, p) => Math.max(m, p.round), 0),
    // Everything here is on the chain anyway, so anybody can check the pot and the payments.
    view: () => ({ address: key ? key.publicKey.toBase58() : '', pot: pot(), prize: prize().lamports, need: rules().need, min: rules().min, share: rules().share, mode: rules().mode, paid: list.filter((p) => p.state === 'paid').reduce((s, p) => s + p.lamports, 0), payouts: list.filter((p) => p.state !== 'cancelled').slice(-12).reverse().map(pub) }),
    office: () => ({ balance, owed: owed(), lastClaim, claiming, payouts: list.slice(-60).reverse().map((p) => ({ ...pub(p), sig: p.sig, note: p.note, tries: p.tries })) }),
    // Has this wallet been used before? Keeps out armies of wallets made a minute ago. null when the network did not answer.
    async used(wallet, need) { try { return (await conn.getSignaturesForAddress(new PublicKey(wallet), { limit: need })).length >= need; } catch (e) { return null; } },
    start() {
      if (!key) return; refresh().catch(() => {}); pay();
      setInterval(() => { refresh().catch(() => {}); pay(); }, 20000).unref();
      if (!off('CLAIM')) { const every = num('CLAIM_MINUTES', 5, 1, 1440) * 60000; setTimeout(claim, 8000).unref(); setInterval(claim, every).unref(); }
    },
  };
}
module.exports = { makeTreasury };
