// Checks the pre-signing guards. Needs the installed packages (npm install). Run with: npm run test:guard
import assert from 'node:assert';
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage } from '@solana/web3.js';
import { NATIVE_MINT, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PUMP_SDK } from '@pump-fun/pump-sdk';
import { inspect } from '../src/launch/guard.js';
import { inspectPump } from '../src/launch/guard-pump.js';
import BN from 'bn.js';
import { roundTrip } from '../src/launch/trade.js';
import { shareholdersFor } from '../src/launch/pump.js';

const user = Keypair.generate().publicKey, mint = Keypair.generate().publicKey, platform = Keypair.generate().publicKey;
const program = new PublicKey('DRay6fNdQ5J82H7xV6uq2aV3mNrUZ1J4PgSKsWgptcm6');
const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, user);
const key = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const launch = new TransactionInstruction({ programId: program, keys: [key(user, true), key(mint, true), key(platform)], data: Buffer.from([1]) });
const pay = (to, lamports) => SystemProgram.transfer({ fromPubkey: user, toPubkey: to, lamports });
function run(instructions) {
  const msg = new TransactionMessage({ payerKey: user, recentBlockhash: '11111111111111111111111111111111', instructions }).compileToV0Message();
  inspect(msg, msg.getAccountKeys(), { user, mint, program, platform, lamports: 1000, first: true });
}
run([launch, pay(wsol, 1000)]);
assert.throws(() => run([launch, pay(wsol, 1001)]), /more SOL/);
assert.throws(() => run([launch, pay(Keypair.generate().publicKey, 1)]), /SOL transfer/);
assert.throws(() => run([pay(wsol, 1000)]), /no launch/);
assert.throws(() => run([launch, new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.alloc(0) })]), /unknown program/);

// pump.fun: built with the real SDK, no network needed.
const platformWallet = Keypair.generate().publicKey;
const coin = { name: 'Block Party', symbol: 'BLOCK', uri: 'https://example.test/m.json' };
const shares = (bps) => [{ address: user, shareBps: 10000 - bps }, { address: platformWallet, shareBps: bps }];
const want = { user, mint, ...coin, lamports: 0, shareholders: shares(100).map((s) => ({ address: s.address.toBase58(), shareBps: s.shareBps })) };
async function pumpIxs({ uri = coin.uri, creator = user, bps = 100 } = {}) {
  return [
    await PUMP_SDK.createV2Instruction({ mint, ...coin, uri, creator, user, mayhemMode: false }),
    await PUMP_SDK.createFeeSharingConfig({ creator: user, mint, pool: null }),
    await PUMP_SDK.updateFeeSharesV2({ authority: user, mint, currentShareholders: [user], newShareholders: shares(bps), quoteMint: NATIVE_MINT, quoteTokenProgram: TOKEN_PROGRAM_ID, bondingCurveComplete: false }),
  ];
}
function runPump(instructions) {
  const msg = new TransactionMessage({ payerKey: user, recentBlockhash: '11111111111111111111111111111111', instructions }).compileToV0Message();
  inspectPump(msg, msg.getAccountKeys(), want);
}
(async () => {
const good = await pumpIxs();
runPump(good);
assert.throws(() => runPump(good.slice(0, 1)), /expected steps/);
assert.throws(() => runPump([...good, pay(Keypair.generate().publicKey, 1)]), /unknown instruction/);
const bigger = await pumpIxs({ bps: 500 }), elsewhere = await pumpIxs({ uri: 'https://example.test/other.json' }), notMine = await pumpIxs({ creator: Keypair.generate().publicKey });
assert.throws(() => runPump(bigger), /fee split/);
assert.throws(() => runPump(elsewhere), /coin details/);
assert.throws(() => runPump(notMine), /creator/);
// The whole creator fee to the prize wallet: one shareholder, built with the real SDK and accepted by the guard.
const prize = platformWallet.toBase58(), all = shareholdersFor(user.toBase58(), { wallet: prize, bps: 10000 });
assert.deepEqual(all, [{ address: prize, shareBps: 10000 }]); assert.equal(shareholdersFor(prize, { wallet: prize, bps: 10000 }), null);
assert.deepEqual(shareholdersFor(user.toBase58(), { wallet: prize, bps: 7000 }).map((s) => s.shareBps), [3000, 7000]);
const full = [good[0], good[1], await PUMP_SDK.updateFeeSharesV2({ authority: user, mint, currentShareholders: [user], newShareholders: [{ address: platformWallet, shareBps: 10000 }], quoteMint: NATIVE_MINT, quoteTokenProgram: TOKEN_PROGRAM_ID, bondingCurveComplete: false })];
assert.throws(() => runPump(full), /fee split/); want.shareholders = all; runPump(full); assert.throws(() => runPump(good), /fee split/);
// A test trade: a real buy and a sell of the same number of tokens, each small enough to send, both signed only by the user.
{ const some = () => Keypair.generate().publicKey, bn = (v) => new BN(v), rates = { initialVirtualTokenReserves: bn('1073000000000000'), initialVirtualSolReserves: bn('30000000000'), initialVirtualQuoteReserves: bn('30000000000'), initialRealTokenReserves: bn('793100000000000'), tokenTotalSupply: bn('1000000000000000'), feeBasisPoints: bn(95), creatorFeeBasisPoints: bn(30), buybackBasisPoints: bn(0), maxConfigurableCreatorFeeBps: bn(0), poolMigrationFee: bn(0), feeRecipient: some(), feeRecipients: [some()], reservedFeeRecipient: some(), reservedFeeRecipients: [some()], buybackFeeRecipients: [some(), some()], whitelistedQuoteMints: [], mayhemModeEnabled: false, creatorFeeConfigurable: false, maxCurveDepth: 0 };
  const { newBondingCurve } = await import('@pump-fun/pump-sdk'), { TOKEN_2022_PROGRAM_ID } = await import('@solana/spl-token'), { Transaction } = await import('@solana/web3.js'), curve = { ...newBondingCurve(rates), creator: Keypair.generate().publicKey };
  const r = await roundTrip({ global: rates, feeConfig: null, state: { bondingCurve: curve, bondingCurveAccountInfo: { data: Buffer.alloc(300) }, associatedUserAccountInfo: null }, mint, user, tokenProgram: TOKEN_2022_PROGRAM_ID, lamports: new BN(200000000) }); assert.ok(r.amount.gtn(0)); const sizes = [];
  for (const ixs of [r.buy, r.sell]) { const t = new Transaction().add(...ixs); t.feePayer = user; t.recentBlockhash = mint.toBase58(); const size = t.serialize({ requireAllSignatures: false, verifySignatures: false }).length; assert.ok(size < 1180, 'fits: ' + size); sizes.push(size); assert.deepEqual([...new Set(ixs.flatMap((x) => x.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())))], [user.toBase58()]); } console.log('Test trade: buys ' + r.amount.toString() + ' units, transactions of ' + sizes.join(' and ') + ' bytes'); }
console.log('Guard tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
