// The owner's page: the pot, prizes waiting for a yes, pausing the game, and launching the coin with its fees aimed at the prize wallet.
// The launch code is Degen4's, loaded from /launch.js when it is needed. Your own wallet approves every launch.
import { $, el, btn, link, short, sol, provider } from './ui.js';
let token = '', st = null, logo = null, busy = false, lib = null, user = '';
const call = (k, b) => fetch('/api/admin/' + k, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify(b || {}) }).then((r) => r.json().catch(() => ({})).then((j) => ({ ok: r.ok, ...j })), () => ({ ok: false, error: 'The server did not answer.' }));
const steps = (box) => (label) => { const d = el('div', '', label + '\u2026'); box.append(d); return (s, detail, href) => { d.className = s; d.textContent = label + (detail ? ': ' + detail : ''); if (href) d.append(link('view', href)); }; };
const code = () => lib || (lib = new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/launch.js'; s.onload = () => ok(window.DigLaunch); s.onerror = () => { lib = null; no(new Error('The launch code is missing. The server needs npm run build.')); }; document.head.append(s); }));
async function connect() { const p = provider(); if (!p) throw new Error('No Solana wallet in this browser. Install Phantom first.'); const r = await p.connect(); user = (r && r.publicKey ? r.publicKey : p.publicKey).toString(); return p; }
const ex = (kind, id) => 'https://explorer.solana.com/' + kind + '/' + id + (st.cluster === 'mainnet' ? '' : '?cluster=devnet');
// Money and removals ask once more.
const sure = (text, fn, cls) => { const b = btn(text, () => { if (b.dataset.s) { b.disabled = true; return fn(); } b.dataset.s = 1; b.textContent = 'Press again to confirm'; b.classList.add('bad'); setTimeout(() => { delete b.dataset.s; b.textContent = text; b.classList.remove('bad'); }, 4000); }, cls); return b; };
const STATE = { review: 'waiting for you', queued: 'about to be sent', sending: 'being sent', paid: 'paid', failed: 'failed, nothing was sent', cancelled: 'cancelled, stayed in the pot' };

// How the winner played, to help spot a program. People scan several times and need a few scoops; a box found with hardly any of either is worth a look.
const how = (a) => (a ? el('div', 'small', a.name + ' found it after ' + a.at + ' s. In the whole round they made ' + a.scans + (a.scans === 1 ? ' scan' : ' scans') + ' and ' + a.scoops + (a.scoops === 1 ? ' scoop' : ' scoops') + '.') : null), BOX = ['safe', 'strongbox', 'cash tin'];
// Devnet: trades back and forth with yourself so that there are fees to claim.
async function trade(c) {
  if (busy) return; const v = prompt('Buy and sell this much test SOL, three times over. It costs a few percent in fees.', '0.2'); if (v === null) return; const box = $('tradelog'), step = steps(box), sol = Number(v.replace(',', '.')); box.replaceChildren(); if (!(sol >= 0.01 && sol <= 5)) return step('Not yet')('err', 'Use an amount from 0.01 to 5 SOL.'); busy = true;
  try { const L = await code(), wallet = await connect(); await L.testTrade({ cluster: st.cluster, wallet, user, mint: c.mint, sol, times: 3 }, step); step('Finished')('ok', 'now press Claim fees now, further up'); } catch (e) { step('Stopped')('err', e.code === 4001 ? 'You declined.' : e.message || String(e)); } finally { busy = false; fees(); }
}
async function load() {
  const r = await call('state'); if (!r.ok) { $('msg').textContent = r.error; return false; } st = r; window.DIG_ADMIN_TOKEN = token; window.DIG_DEVNET_PROXY = true;
  $('warnbox').hidden = !st.warn.length; $('warn').replaceChildren(...st.warn.map((w) => el('li', '', w)));
  $('gameNow').textContent = (st.shut ? 'Paused. Nobody can join.' : 'Open.') + ' ' + st.watching + (st.watching === 1 ? ' page' : ' pages') + ' open, round ' + st.round + (st.phase === 'live' ? ' is being played.' : ' is next.') + (st.cluster === 'mainnet' ? ' Mainnet, real SOL.' : ' Devnet, test SOL.'); $('shut').textContent = st.shut ? 'Open the game' : 'Pause after this round';
  const R = st.rules; $('potNow').replaceChildren(...(st.pot.address ? [sol(st.pot.pot) + ' SOL in the pot. The next round buries ' + (st.pot.prize ? sol(st.pot.prize) + ' SOL. ' : 'nothing yet. '), st.balance == null ? 'The balance could not be read. ' : '', link('See the prize wallet', ex('address', st.pot.address))] : ['No prize wallet yet.']));
  $('potRules').textContent = 'Payouts: ' + ({ auto: 'sent by themselves as soon as a box is found', review: 'wait for your yes (PAYOUT=review)', off: 'switched off' })[R.mode] + '. Each round buries ' + Math.round(R.share * 100) + '% of the pot, from ' + sol(R.min) + ' to ' + sol(R.max) + ' SOL, when at least ' + R.need + ' signed-in wallets play. It is split 50, 30 and 20% between the three boxes.'; $('claim').disabled = !st.pot.address || st.claiming;
  $('claims').replaceChildren(...(st.lastClaim ? [el('li', '', 'Last looked ' + new Date(st.lastClaim.at).toLocaleTimeString() + ':'), ...st.lastClaim.rows.map((x) => el('li', '', x.name + ': ' + (x.lamports ? sol(x.lamports) + ' SOL claimed' : x.note), x.signature ? link('view', ex('tx', x.signature)) : ''))] : []));
  $('payouts').replaceChildren(...(st.payouts.length ? st.payouts.map((p) => el('li', '', el('strong', '', sol(p.lamports) + ' SOL, the ' + BOX[p.box] + ' in round ' + p.round), el('div', '', p.wallet), el('div', 'small', STATE[p.state] + (p.note ? '. ' + p.note : '')), how(st.finds[p.round + ':' + p.box]), el('div', 'acts', link('Look at the round', '/api/round/' + p.round), p.sig ? link('Transaction', ex('tx', p.sig)) : '', ...(/review|failed/.test(p.state) ? [sure('Send ' + sol(p.lamports) + ' SOL', () => call('payout', { round: p.round, box: p.box, what: 'pay' }).then(load), 'b main'), sure('Don\u2019t pay', () => call('payout', { round: p.round, box: p.box, what: 'cancel' }).then(load))] : [])))) : [el('li', '', 'No prizes yet.')]));
  $('coins').replaceChildren(...(st.coins.length ? st.coins.map((c) => el('li', '', el('strong', '', (c.symbol ? '$' + c.symbol : 'Coin') + (c.venue ? ', ' + (c.venue === 'pump' ? 'pump.fun' : 'LaunchLab') : ', from TOKEN_CA')), el('div', '', c.mint), el('div', 'acts', link('Explorer', ex('address', c.mint)), st.cluster === 'devnet' && c.venue !== 'launchlab' ? btn('Test trade', () => trade(c)) : '', c.at ? sure('Take it off this list', () => call('coin', { mint: c.mint, remove: true }).then(load)) : ''))) : [el('li', '', 'None yet.')]));
  $('plat').textContent = st.platformId ? 'Platform account: ' + st.platformId : 'Needed only for LaunchLab. Its platform fee goes to the prize wallet. Create it once, then set ' + (st.cluster === 'mainnet' ? 'PLATFORM_ID' : 'DEVNET_PLATFORM_ID') + ' in Railway. LaunchLab fees reach the pot until the coin graduates to a Raydium pool. pump.fun fees carry on after that.';
  fees(); return true;
}
function fees() {
  const v = $('venue').value, ok = st.pump && (v === 'pump' || st.platformId); $('go').disabled = busy || !ok;
  $('net').textContent = st.cluster === 'mainnet' ? 'Solana mainnet, with real SOL. Your own wallet launches it and approves everything.' : 'Solana devnet, with test SOL. Your own wallet launches it and approves everything.';
  $('vfee').textContent = !st.pump ? 'Set PRIZE_WALLET_KEY first, so the coin\u2019s fees have somewhere to go.' : v === 'pump' ? st.pump.bps / 100 + '% of the creator fees go to the prize wallet, ' + short(st.pump.wallet) + '. ' + (st.pump.bps < 10000 ? 'You keep the rest. ' : '') + 'This is written into the launch, so choose carefully. The first launch also approves a one-time lookup table.' : st.platformId ? 'The platform fee goes to the prize wallet. The creator fee, if the platform sets one, goes to the wallet that launches.' : 'Create the platform account below first.';
}
$('signin').addEventListener('submit', async (e) => { e.preventDefault(); token = $('tok').value.trim(); if (token && await load()) { $('signin').hidden = true; $('office').hidden = false; setInterval(() => { if (!document.hidden && !busy && !document.querySelector('[data-s]')) load(); }, 15000); } });
$('shut').addEventListener('click', () => call('shut', { on: !st.shut }).then(load)); $('venue').addEventListener('change', fees);
$('claim').addEventListener('click', async () => { $('claim').disabled = true; $('claims').replaceChildren(el('li', '', 'Looking for fees\u2026')); const r = await call('claim'); await load(); if (!r.ok) $('claims').prepend(el('li', 'err', r.error)); });
$('add').addEventListener('click', async () => { const r = await call('coin', { mint: $('amint').value.trim(), symbol: $('asym').value.trim(), venue: 'pump' }); $('amsg').textContent = r.ok ? 'Added.' : r.error; if (r.ok) load(); });
$('img').addEventListener('change', () => {
  const f = $('img').files[0]; if (!f) return; const u = URL.createObjectURL(f), im = new Image();
  im.onload = () => { URL.revokeObjectURL(u); for (const px of [512, 384, 256]) { const c = document.createElement('canvas'), s = Math.min(im.width, im.height); c.width = c.height = px; c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, px, px); logo = c.toDataURL('image/png'); if (logo.length < 1.4 * 1048576) break; } $('photo').style.backgroundImage = 'url(' + logo + ')'; $('photo').firstChild.textContent = ''; }; im.onerror = () => URL.revokeObjectURL(u); im.src = u;
});
$('form').addEventListener('submit', (e) => e.preventDefault());
$('go').addEventListener('click', async () => {
  if (busy) return; const box = $('log'), step = steps(box), venue = $('venue').value, name = $('nm').value.trim(), symbol = $('tk').value.trim().toUpperCase().replace(/^\$/, ''), buy = Number($('buy').value.replace(',', '.')); box.replaceChildren();
  const bad = !logo ? 'Choose a picture.' : !name ? 'Give it a name.' : !/^[A-Z0-9._-]{1,10}$/.test(symbol) ? 'The ticker needs 1 to 10 letters or digits.' : !(buy >= 0 && buy <= st.maxBuy) ? 'The first buy must be from 0 to ' + st.maxBuy + ' SOL.' : ''; if (bad) return step('Not yet')('err', bad);
  busy = true; $('go').disabled = true;
  try {
    const L = await code(), wallet = await connect(); step('Wallet')('ok', short(user)); const m = await call('metadata', { logo, name, symbol, description: $('ds').value, twitter: $('tw').value, website: $('ws').value }); if (!m.ok) throw new Error(m.error);
    const [r] = await L.launchBatch({ venue, platform: st.pump, cluster: st.cluster, wallet, user, programId: st.program, platformId: st.platformId, coins: [{ id: m.id, name, symbol, uri: m.uri, buySol: buy }] }, step);
    if (!r.ok) { if (r.unknown) step('Not confirmed yet')('err', 'Look up ' + r.mint + ' on Solana Explorer before launching it again. If it is there, add it below.'); return; }
    const add = async () => { const s = step('Add $' + symbol + ' to the pot'), a = await call('coin', { mint: r.mint, name, symbol, venue, img: m.img, signature: r.signature }); s(a.ok ? 'ok' : 'err', a.ok ? r.mint : a.error + ' Add ' + r.mint + ' by hand below.'); load(); }; await add();
    if (r.splitError) { const b = btn('Send the fee split again', async () => { b.disabled = true; try { await L.addPumpSplit({ cluster: st.cluster, wallet, user, platform: st.pump, mint: r.mint }, step); b.remove(); } catch (e) { b.disabled = false; } }, 'b main'); box.append(el('div', 'err', 'The coin exists, but its fees do not go to the prize wallet yet.'), b); }
  } catch (e) { step('Stopped')('err', e.code === 4001 ? 'You declined.' : e.message || String(e)); } finally { busy = false; fees(); }
});
$('mkplat').addEventListener('click', async () => {
  const step = steps($('platlog')); if (busy) return; busy = true;
  try { if (!st.pump) throw new Error('Set PRIZE_WALLET_KEY first.'); const L = await code(), wallet = await connect(), id = await L.createPlatform({ cluster: st.cluster, programId: st.program, wallet, user, prizeWallet: st.pot.address, web: location.origin, img: location.origin + '/favicon.svg', feeBps: Math.round(parseFloat($('pfee').value) * 100), creatorFeeBps: Math.round(parseFloat($('cfee').value) * 100) }, step); step('Platform account')('ok', id + '. Set ' + (st.cluster === 'mainnet' ? 'PLATFORM_ID' : 'DEVNET_PLATFORM_ID') + ' to this in Railway.'); }
  catch (e) { step('Stopped')('err', e.code === 4001 ? 'You declined.' : e.message || String(e)); } finally { busy = false; }
});
