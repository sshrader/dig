// Devnet only: buys a little of a coin and sells it straight back, a few times, so there are creator fees to test claiming with.
// pump.fun charges its fees on both sides, so each round trip costs a few percent of the amount in test SOL.
import { ComputeBudgetProgram, PublicKey, Transaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { PUMP_SDK, OnlinePumpSdk, getBuyTokenAmountFromSolAmount, getSellSolAmountFromTokenAmount } from '@pump-fun/pump-sdk';
import BN from 'bn.js';
import { open, phase, sendAndPoll, signInTime, explorerTx } from './common.js';

const SLIP = 5; // percent; the price moves a little from one round trip to the next

// The instructions for one buy and for selling exactly what it bought.
export async function roundTrip({ global, feeConfig, state, mint, user, tokenProgram, lamports }) {
  const { bondingCurve, bondingCurveAccountInfo, associatedUserAccountInfo } = state, supply = bondingCurve.tokenTotalSupply;
  const amount = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: supply, bondingCurve, amount: lamports, quoteMint: NATIVE_MINT }); if (amount.lten(0)) throw new Error('That amount buys no tokens. Try more.');
  const base = { global, bondingCurveAccountInfo, bondingCurve, mint, user, amount, slippage: SLIP, tokenProgram };
  const back = getSellSolAmountFromTokenAmount({ global, feeConfig, mintSupply: supply, bondingCurve, amount });
  return { amount, buy: await PUMP_SDK.buyV2Instructions({ ...base, associatedUserAccountInfo, quoteAmount: lamports }), sell: await PUMP_SDK.sellV2Instructions({ ...base, quoteAmount: back }) };
}

export async function testTrade({ cluster, wallet, user, mint, sol, times }, step) {
  if (cluster !== 'devnet') throw new Error('Test trades are for devnet only.');
  const userKey = new PublicKey(user), mintKey = new PublicKey(mint), lamports = new BN(Math.round(sol * LAMPORTS_PER_SOL));
  const { cfg, conn } = await open('devnet');
  const txs = await phase(step, 'Prepare the trades', async (done) => {
    const online = new OnlinePumpSdk(conn), info = await conn.getAccountInfo(mintKey); if (!info) throw new Error('That coin is not on devnet.');
    const [global, bal, state] = await Promise.all([online.fetchGlobal(), conn.getBalance(userKey), online.fetchBuyState(mintKey, userKey, info.owner)]); let feeConfig = null; try { feeConfig = await online.fetchFeeConfig(); } catch (e) { /* the quote also works without it */ }
    if (state.bondingCurve.complete) throw new Error('That coin has graduated, so it no longer trades on its curve.');
    const need = sol * (1 + SLIP / 100) + 0.01 + sol * 0.03 * times; if (bal / LAMPORTS_PER_SOL < need) throw new Error('This wallet has ' + (bal / LAMPORTS_PER_SOL).toFixed(3) + ' SOL and needs about ' + need.toFixed(3) + '. Use a smaller amount.');
    const r = await roundTrip({ global, feeConfig, state, mint: mintKey, user: userKey, tokenProgram: info.owner, lamports }), out = [];
    for (let i = 0; i < times; i++) for (const ixs of [r.buy, r.sell]) { // the unit price makes each one different, so none is mistaken for a repeat
      const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 + i }), ...ixs); tx.feePayer = userKey; out.push(tx);
    }
    out[0].recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash; const sim = await conn.simulateTransaction(out[0]); if (sim.value.err) throw new Error('The network rejected the first buy: ' + JSON.stringify(sim.value.err) + '. ' + (sim.value.logs || []).slice(-4).join(' | '));
    done('ok', times + (times === 1 ? ' buy and sell' : ' buys and sells') + ' of ' + sol + ' SOL'); return out;
  });
  const approved = await phase(step, 'Approve them all at once in your wallet', async (done) => { const a = await signInTime(conn, (blockhash) => { for (const t of txs) { t.recentBlockhash = blockhash; t.signatures = []; } return wallet.signAllTransactions(txs); }, (text) => done('run', text)); done('ok', 'Signed'); return a; });
  let n = 0; for (const t of approved.signed) { const what = (n % 2 ? 'Sell ' : 'Buy ') + (Math.floor(n / 2) + 1); await phase(step, what, async (done) => { done('ok', 'Confirmed', explorerTx(cfg, await sendAndPoll(conn, t.serialize(), approved.latest.lastValidBlockHeight))); }); n++; } // in turn: a sell needs its buy first
  return true;
}
