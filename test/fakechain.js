'use strict';
// A pretend Solana node: it keeps balances, moves SOL for the transactions it is sent, and can be told to misbehave.
const http = require('http');
const { VersionedTransaction, SystemProgram, Keypair } = require('@solana/web3.js'), { b58encode } = require('../server/core');
module.exports = function fakeChain() {
  const s = { balances: {}, landed: new Map(), height: 1000, sent: [], transfers: [], drop: false, loseReply: false, hide: false, reject: false, accounts: {}, simGain: 0, down: false, history: 50 };
  const blockhash = () => b58encode(Keypair.generate().publicKey.toBytes()), ctx = (value) => ({ context: { slot: 1 }, value });
  function land(raw) {
    const tx = VersionedTransaction.deserialize(raw), sig = b58encode(tx.signatures[0]); s.sent.push(sig); if (s.drop || s.landed.has(sig)) return sig;
    const k = tx.message.staticAccountKeys.map(String); s.landed.set(sig, s.reject ? { InstructionError: [0, 'x'] } : null); if (s.reject) return sig;
    let transfer = false; for (const ix of tx.message.compiledInstructions) if (k[ix.programIdIndex] === SystemProgram.programId.toBase58()) { transfer = true; const n = Number(Buffer.from(ix.data).readBigUInt64LE(4)), [a, b] = ix.accountKeyIndexes.map((i) => k[i]); s.balances[a] -= n; s.balances[b] = (s.balances[b] || 0) + n; s.transfers.push({ from: a, to: b, n, sig }); }
    if (!transfer) { s.balances[k[0]] += s.simGain; s.claims = (s.claims || 0) + 1; s.lastClaim = tx; s.simGain = 0; } return sig;
  }
  const M = {
    getBalance: ([a]) => ctx(s.balances[a] || 0), getLatestBlockhash: () => ctx({ blockhash: blockhash(), lastValidBlockHeight: s.height + 150 }), getBlockHeight: () => s.height,
    getSignatureStatuses: ([l]) => ctx(l.map((x) => (s.landed.has(x) && !s.hide ? { slot: 1, confirmations: null, err: s.landed.get(x), confirmationStatus: 'finalized' } : null))),
    getTransaction: ([x]) => (s.landed.has(x) && !s.hideAll ? { slot: 1, blockTime: 1, meta: { err: s.landed.get(x), fee: 5000, preBalances: [], postBalances: [], innerInstructions: [], logMessages: [] }, version: 0, transaction: { signatures: [x], message: { header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, accountKeys: [SystemProgram.programId.toBase58()], instructions: [], recentBlockhash: blockhash() } } } : null),
    sendTransaction: ([t]) => { const sig = land(Buffer.from(t, 'base64')); if (s.loseReply) throw new Error('timeout'); return sig; },
    simulateTransaction: ([t, o]) => ctx({ err: null, logs: [], unitsConsumed: 1, accounts: o.accounts ? o.accounts.addresses.map((a) => ({ lamports: (s.balances[a] || 0) + s.simGain, owner: SystemProgram.programId.toBase58(), data: ['', 'base64'], executable: false, rentEpoch: 0 })) : null }),
    getMultipleAccounts: ([l]) => ctx(l.map((a) => s.accounts[a] || null)), getAccountInfo: ([a]) => ctx(s.accounts[a] || null),
    getSignaturesForAddress: ([, o]) => Array.from({ length: Math.min(s.history, (o && o.limit) || 1000) }, () => ({ signature: b58encode(Buffer.concat([Keypair.generate().publicKey.toBytes(), Keypair.generate().publicKey.toBytes()])), slot: 1, err: null, memo: null })),
  };
  const server = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { const j = JSON.parse(b); let o; try { if (s.down) throw new Error('down'); if (!M[j.method]) throw new Error('no ' + j.method); o = { result: M[j.method](j.params || []) }; } catch (e) { o = { error: { code: -32000, message: e.message } }; } r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, ...o })); }); });
  return { s, listen: () => new Promise((ok) => server.listen(0, () => ok('http://127.0.0.1:' + server.address().port))), close: () => { server.closeAllConnections(); server.close(); } };
};
