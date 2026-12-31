'use strict';
// Runs DIG on your own computer, on Windows, Mac or Linux. Never on mainnet, whatever is in your settings.
//   npm run dev    devnet, with settings from a file called .env and the wallet from prize-wallet.json, if they are there
//   npm run demo   no Solana at all: a pretend chain inside this program, with pretend SOL, fees that arrive by themselves and prizes that are "paid"
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), demo = process.argv[2] === 'demo', set = (k, v) => { if (!process.env[k]) process.env[k] = v; }; process.chdir(root);

if (!demo && fs.existsSync('.env')) for (const line of fs.readFileSync('.env', 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) { const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line); if (m) set(m[1], m[2].replace(/^(["'])(.*)\1$/, '$2')); }
if (process.env.CLUSTER === 'mainnet') console.log('CLUSTER=mainnet is ignored here. Local runs use test SOL only.');
process.env.CLUSTER = 'devnet'; process.env.ADMIN_OPEN = '1'; set('DATA_DIR', path.join(root, demo ? 'data-demo' : 'data')); set('MIN_WALLETS', '1'); set('MIN_CLAIM_SOL', '0.001'); set('PORT', '3000');
execFileSync(process.execPath, ['build.mjs'], { stdio: ['ignore', 'ignore', 'inherit'] });

(async () => {
  if (demo) {
    fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); // a pretend chain starts from nothing, so the records do too
    const { Keypair, PublicKey } = require('@solana/web3.js'), { NATIVE_MINT } = require('@solana/spl-token'), { PROGRAMS } = require('../server/core'), chain = require('../test/fakechain')(), k = Keypair.generate(), me = k.publicKey.toBase58(), program = new PublicKey(PROGRAMS.devnet);
    process.env.DEVNET_RPC_URL = await chain.listen(); process.env.PRIZE_WALLET_KEY = JSON.stringify([...k.secretKey]); process.env.CLAIM_MINUTES = '1'; for (const v of ['TOKEN_CA', 'PLATFORM_ID', 'DEVNET_PLATFORM_ID', 'PAYOUT']) delete process.env[v]; process.env.PAYOUT = 'auto';
    chain.s.balances[me] = 1e9; const vault = PublicKey.findProgramAddressSync([Buffer.from('creator_fee_vault_seed'), k.publicKey.toBuffer(), NATIVE_MINT.toBuffer()], program)[0].toBase58();
    // Pretend trading: a little more in the fee vault every ten seconds, for the claimer to find.
    chain.s.accounts[vault] = { lamports: 1, owner: program.toBase58(), data: ['', 'base64'], executable: false, rentEpoch: 0 }; setInterval(() => { chain.s.simGain += Math.round((0.01 + Math.random() * 0.03) * 1e9); chain.s.height += 25; }, 10000).unref();
  } else if (!process.env.PRIZE_WALLET_KEY && fs.existsSync('prize-wallet.json')) process.env.PRIZE_WALLET_KEY = JSON.parse(fs.readFileSync('prize-wallet.json', 'utf8')).PRIZE_WALLET_KEY;
  const { server, treasury } = require('../server/index'), say = () => console.log('\n  Game:    http://localhost:' + process.env.PORT + '\n  Office:  http://localhost:' + process.env.PORT + '/office  (any password)\n  ' + (demo ? 'Pretend SOL: nothing here touches Solana. Sign in with Phantom, wash the most gold, and watch the prize go out.' : treasury.address ? 'Devnet prize wallet: ' + treasury.address : 'No prize wallet yet. Run npm run wallet, then start this again.') + '\n  Stop with Ctrl+C.\n');
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? 'Something else is using port ' + process.env.PORT + '. Close it, or put PORT=3001 in .env.' : e.message); process.exit(1); }); if (server.listening) say(); else server.on('listening', say);
})().catch((e) => { console.error(e); process.exit(1); });
