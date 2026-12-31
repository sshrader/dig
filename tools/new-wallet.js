'use strict';
// Makes a fresh wallet for the prize pot. Run it on your own computer, not on the server. It talks to nobody.
const fs = require('fs'), path = require('path');
const { Keypair } = require('@solana/web3.js'), { b58encode } = require('../server/core');
const f = path.join(process.cwd(), 'prize-wallet.json'); if (fs.existsSync(f)) { console.error('prize-wallet.json is already here. Move it somewhere safe first.'); process.exit(1); }
const k = Keypair.generate(); fs.writeFileSync(f, JSON.stringify({ address: k.publicKey.toBase58(), PRIZE_WALLET_KEY: b58encode(k.secretKey) }, null, 2), { mode: 0o600, flag: 'wx' });
console.log('Prize wallet: ' + k.publicKey.toBase58() + '\nThe key is in prize-wallet.json. Copy PRIZE_WALLET_KEY into Railway, back the file up somewhere safe, and never commit or share it.');
