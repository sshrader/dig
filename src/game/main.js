import { $, el, link, short, sol, b64, provider, post } from '../ui.js';
import { N, SCAN_WAIT, IDLE, WAIT, HAUL, BACK, TIP, COME, HOLDS, LEAST, plantAt } from '../../shared/sim.js';
import { makeScene, heat, colorOf } from './scene.js';
import { makeField, makeShow, makeGround, lay } from './field.js';
import { makeInput } from './input.js';
import { sound } from './sound.js';

const touch = matchMedia('(pointer: coarse)').matches, canvas = $('view'), scene = makeScene(canvas, touch); if (touch) document.body.classList.add('touch');
let phase = 'lobby', lobby = null, round = null, over = null, seat = -1, queued = false, pot = null, wallet = '', leaders = [], live = false, cluster = 'devnet', ends = 0;
let field = null, folk = new Map(), scans = [], learnt = {}, lastTest = null, warned = false, leader = -1, carried = 0;
const digging = () => phase === 'live' && seat >= 0 && !!round && !!field && !field.show, input = makeInput(canvas, scene, digging), nameOf = (i) => (i === seat ? 'You' : round.people[i] ? round.people[i].name : 'Somebody');
const say = (t, bad) => { $('note').textContent = t || ''; $('note').classList.toggle('bad', !!bad); }, count = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's'), oz = (v) => (v < 100 ? v.toFixed(1) : Math.round(v)) + ' oz', PLACE = ['1st', '2nd', '3rd'], place = (i) => PLACE[i] || i + 1 + 'th', tonnes = (m) => (m * 1.6 < 100 ? (m * 1.6).toFixed(1) : Math.round(m * 1.6)) + ' tonnes';

/* ---------- what is on the screen ---------- */
function toShow() { if (field) field.close(); const f = makeShow({ on: (e, r) => { if (field === f) happen(e, r); } }); field = f; folk = new Map(); scene.load(f.ground, f.people, -1); drawMap(null); }
const fresh = () => ({ scan: 0, dig: 0, waste: 0, load: 0, trip: 0 });
async function toRound(r) {
  round = r; scans = []; lastTest = null; warned = false; leader = -1; carried = 0; learnt = fresh(); const ground = makeGround(r.land); if (r.ground) { try { await lay(ground, r.ground); } catch (e) { /* the first scoop will ask again */ } } if (round !== r) return;
  if (field) field.close(); input.reset(); $('feed').replaceChildren(); $('chips').replaceChildren(); scene.load(ground, r.people, seat); drawMap(null);
  const f = field = makeField({ n: r.n, ground, seat: () => seat, input, on: (e, res) => { if (field === f) happen(e, res); }, again: () => { if (field !== f) return; scene.touched([0, 0, N - 1, N - 1]); drawMap(null); render(); } });
  ends = performance.now() + (r.left - (performance.now() - r.got) / 1000) * 1000; render();
}
function news(t, big, ms = 6000) { const li = el('li', big ? 'big' : '', t); $('feed').prepend(li); while ($('feed').children.length > 4) $('feed').lastChild.remove(); setTimeout(() => li.remove(), ms); }
// Something happened on the site, on the server's word. res says which ground changed.
function happen(e, res) {
  const show = !!field.show, me = show ? null : folk.get(seat), cm = e.k === 'dig' || e.k === 'dump', own = !show && e.p === seat, at = e.k === 'tip' ? plantAt(e.p).hopper : [cm ? e.x / 100 : e.x, cm ? e.z / 100 : e.z], [x, z] = at, far = me ? Math.hypot(x - me.x, z - me.z) : 99, pan = me ? Math.sin(Math.atan2(z - me.z, x - me.x) - scene.yaw) * Math.min(1, far / 12) : 0;
  if (e.k === 'dig') { const d = scene.deep(x, z); scene.dug(e, d); scene.touched(res.box); drawMap(res.box); if (me) sound.dig(far, pan); if (folk.get(e.p)) from.set(e.p, d); if (own) learnt.dig++; }
  else if (e.k === 'dump') { scene.tipped(e, folk.get(e.p) || null, -99, from.get(e.p)); scene.touched(res.box); drawMap(res.box); if (me) sound.dump(far, pan); if (own) learnt.waste++; }
  else if (e.k === 'load') { scene.loaded(e, folk.get(e.p) || null, from.get(e.p)); if (me) sound.clank(far, pan); if (own) learnt.load++; }
  else if (e.k === 'tip') { scene.emptied(e.p); if (me) sound.pour(far, pan); if (own) { learnt.trip++; news(oz(carried) + ' of gold into your sluice', true, 7000); sound.relic(); } }
  else if (e.k === 'scan') { if (!show) scene.wave(e.x, e.z, own); if (own) sound.scan(); }
  else if (e.k === 'echo') { if (show) return; lastTest = e; learnt.scan++; learnt.best = Math.max(learnt.best || 0, e.v); scans.push([e.x, e.z, e.v]); sound.echo(e.v * 9); setTimeout(() => scene.flag(e.x, e.z, e.v), 350); }
}
const from = new Map(); // how deep each machine's last scoop came from, for the colour of what it tips
let shoutTimer = 0; function shout(t, ms = 1500) { $('shout').textContent = t; document.body.classList.add('shouting'); clearTimeout(shoutTimer); shoutTimer = setTimeout(() => { $('shout').textContent = ''; document.body.classList.remove('shouting'); }, ms); }

/* ---------- words ---------- */
function status() {
  if (!live) return ['Opening the site\u2026', ''];
  if (phase === 'lobby') {
    if (lobby.shut) return ['The site is closed', 'The owner has paused the game. Come back soon.'];
    if (!lobby.people.length) return ['There\u2019s gold in this ground', 'Find the rich spots, strip off the topsoil, and truck the gravel to your sluice. The most gold at the weigh-in wins. ' + (lobby.least > 1 ? 'Join, and it starts when somebody else does too.' : 'Join, and it starts in a few seconds.')];
    if (lobby.left == null) return ['Waiting for one more', lobby.people.length + ' of ' + lobby.least + ' needed to start.'];
    return ['Round ' + lobby.n + ' is next', count(lobby.people.length, 'player') + ' in.' + (lobby.people.length < lobby.fill && lobby.least < 2 ? ' Bots take the empty machines.' : '')];
  }
  if (phase === 'over') {
    const i = over.order.indexOf(seat), me = seat >= 0 ? over.people[seat] : null, win = over.wins.find((w) => w.p === seat && seat >= 0), paid = over.wins.some((w) => w.paid), top = over.people[over.order[0]];
    const own = me ? oz(me.gold) + ' from ' + count(me.trucks, 'truck') + ', ' + tonnes(me.moved) + ' moved.' + (me.left >= 0.5 ? ' Another ' + oz(me.left) + ' never made it to the sluice.' : '') : top.name + ' washed ' + oz(top.gold) + '.', why = !(over.prize.pot > 0) || paid ? '' : over.prize.lamports && over.prize.wallets < over.prize.need ? ' Nothing was paid: it needed ' + over.prize.need + ' signed-in wallets and had ' + over.prize.wallets + '.' : ' Nobody who can win washed ' + LEAST + ' oz, so the prize stays in the pot.';
    return [win && win.paid ? 'You won ' + sol(win.paid) + ' SOL' : me ? (me.gold < 0.05 ? 'No gold this time' : 'You came ' + place(i)) : top.gold > 0.05 ? top.name + ' struck the most' : 'Nobody struck gold', own + (win && win.note ? ' ' + win.note : '') + why];
  }
  return ['Round ' + round.n + ' is on', count(round.people.filter((p) => !p.bot).length, 'player') + ' digging.' + (queued ? ' You\u2019re in the next round.' : canDrop() ? ' You can still join this one.' : '')];
}
const canDrop = () => ends - performance.now() > 48000;
function render() {
  const [a, b] = status(); if ($('head').textContent !== a) $('head').textContent = a; if ($('sub').textContent !== b) $('sub').textContent = b;
  document.body.classList.toggle('playing', digging()); document.body.classList.toggle('live', phase === 'live'); $('enter').hidden = !live || !!(lobby && lobby.shut); $('join').textContent = queued ? 'Leave the queue' : phase === 'lobby' ? 'Start digging' : phase === 'live' && canDrop() ? 'Join this round' : 'Join the next round'; $('join').classList.toggle('main', !queued); $('namebox').hidden = queued; $('keysbox').hidden = phase === 'over';
}
function drawPot() {
  const p = pot; if (!p) return; const cur = phase === 'live' && round ? round.prize : null, amount = cur ? cur.lamports : p.prize, big = amount > 0 ? sol(amount) + ' SOL' : p.pot > 0 ? sol(p.pot) + ' SOL' : p.address ? '0 SOL' : 'Just for fun'; $('prize').textContent = big; scene.sign(big, amount > 0 ? 'for the most gold' : p.address ? 'in the pot so far' : 'who can find the most gold?');
  $('prizesub').textContent = (amount > 0 ? 'for the three who wash the most gold' + (cur ? ' this round, split 50/30/20. ' + (cur.wallets < cur.need ? 'It pays once ' + cur.need + ' signed-in wallets are digging; ' + (cur.wallets === 1 ? '1 is' : cur.wallets + ' are') + ' so far.' : '') : ' next round, split 50/30/20.' + (p.need > 1 ? ' It pays when ' + p.need + ' signed-in wallets dig.' : '')) : p.address ? 'in the pot. Rounds start paying once there\u2019s ' + sol(p.min / p.share) + ' SOL.' : 'There\u2019s no prize wallet yet, so nothing is paid.') + (cluster !== 'mainnet' && p.address ? ' Test SOL only.' : '');
  const c = p.coin; $('buy').hidden = !c; if (c) { $('buy').href = c.url; $('buy').textContent = c.symbol ? 'Trade $' + c.symbol : 'Trade the coin'; }
  const paid = p.payouts.filter((x) => x.sig).slice(0, 4); $('paidbox').hidden = !paid.length; $('paidsum').textContent = sol(p.paid) + ' SOL paid so far'; $('payouts').replaceChildren(...paid.map((x) => el('li', '', el('span', '', short(x.wallet) + ', ' + place(x.box) + ' in round ' + x.round), link(sol(x.lamports) + ' SOL', 'https://explorer.solana.com/tx/' + x.sig + (cluster === 'mainnet' ? '' : '?cluster=devnet')))));
}
function drawPeople() {
  const rows = phase === 'over' ? over.order.slice(0, 8).map((i) => ({ ...over.people[i], i, me: i === seat })) : phase === 'lobby' && lobby ? lobby.people : []; $('peoplebox').hidden = !rows.length; $('peoplehead').textContent = phase === 'over' ? 'The weigh-in' : 'Who\u2019s in';
  if (phase === 'over' && seat >= 0 && !rows.some((p) => p.me)) rows.push({ ...over.people[seat], i: seat, me: true });
  const most = phase === 'over' ? Math.max(0.1, over.people[over.order[0]].gold) : 1, key = phase === 'over' ? 'over' + over.n : ''; if (key && key === weighed) return; weighed = key;
  $('people').classList.toggle('weigh', phase === 'over'); $('people').replaceChildren(...rows.map((p, k) => { const w = phase === 'over' ? over.wins.find((x) => x.p === p.i) : null, li = el('li', p.me ? 'me' : '', el('span', '', p.name + (p.bot ? ', bot' : '')), el('b', '', phase === 'over' ? oz(p.gold) + (w && w.paid ? ', ' + sol(w.paid) + ' SOL' : '') : p.wallet ? 'playing for SOL' : '')); if (phase === 'over') { const u = el('u'); li.append(u); setTimeout(() => { u.style.width = Math.max(0.5, (p.gold / most) * 100) + '%'; }, 200 + k * 160); } return li; }));
}
let weighed = '';
function drawLeaders() { $('leadbox').hidden = !leaders.length || phase === 'over'; $('leaders').replaceChildren(...leaders.slice(0, 5).map((p) => el('li', '', el('span', '', p.name), el('b', '', oz(p.gold) + (p.won ? ', ' + sol(p.won) + ' SOL' : ''))))); }
const drawWallet = () => { $('wallet').textContent = wallet ? short(wallet) + ', sign out' : 'Sign in with a wallet'; $('why').hidden = !!wallet; }, all = () => { render(); drawPot(); drawPeople(); drawLeaders(); drawWallet(); };

/* ---------- joining and signing in ---------- */
try { $('name').value = localStorage.getItem('dig:name') || ''; } catch (e) { /* fine */ }
let seats = 0; async function join() { const n = seats, r = await post('/api/join', { name: $('name').value.trim() }); if (r.ok) queued = r.seat == null && seats === n; return r; }
$('enter').addEventListener('submit', async (e) => {
  e.preventDefault(); $('join').disabled = true; try { localStorage.setItem('dig:name', $('name').value.trim()); } catch (e2) { /* fine */ } if ($('join').blur) $('join').blur();
  if (queued) { const r = await post('/api/leave'); if (r.ok) queued = false; else say(r.error, true); } else { const r = await join(); say(r.ok ? r.note : r.error, !r.ok); } $('join').disabled = false; render();
});
$('wallet').addEventListener('click', async () => {
  $('wallet').disabled = true;
  try {
    if (wallet) { await post('/api/signout'); wallet = ''; queued = false; connect(); return; }
    const p = provider(); if (!p) throw new Error('No Solana wallet in this browser. Install Phantom, or open this page inside the Phantom app.');
    const c = await p.connect(), w = (c && c.publicKey ? c.publicKey : p.publicKey).toString(), n = await post('/api/nonce', { wallet: w }); if (!n.ok) throw new Error(n.error);
    const s = await p.signMessage(new TextEncoder().encode(n.message), 'utf8'), r = await post('/api/signin', { wallet: w, nonce: n.nonce, signature: b64(s.signature || s) }); if (!r.ok) throw new Error(r.error);
    const again = queued; wallet = w; queued = false; if (again) { const j = await join(); say(j.ok ? j.note || 'Signed in, and you\u2019re playing for SOL.' : j.error, !j.ok); } else say('Signed in. Your gold counts for the prize now.'); render();
  } catch (e) { say(e.code === 4001 ? 'You declined to sign in.' : e.message, true); } finally { $('wallet').disabled = false; drawWallet(); }
});
const drawSound = () => { $('sound').textContent = sound.on ? 'Sound on' : 'Sound off'; }; $('sound').addEventListener('click', () => { sound.toggle(); drawSound(); }); drawSound();
const LOOKS = ['auto', 'sharp', 'fast']; let look = 'auto'; try { look = LOOKS.find((l) => l === localStorage.getItem('dig:picture')) || 'auto'; } catch (e) { /* fine */ }
const setLook = () => { $('look').textContent = 'Picture: ' + look; scene.picture(look); }; $('look').addEventListener('click', () => { look = LOOKS[(LOOKS.indexOf(look) + 1) % 3]; try { localStorage.setItem('dig:picture', look); } catch (e) { /* fine */ } setLook(); }); setLook();
if (scene.weak) say('Your browser isn\u2019t using your graphics card, so this will be slow. Turn on graphics acceleration in its settings, then restart it.', true);

/* ---------- what the server says ---------- */
let es = null; const clock = (l) => { ends = l == null ? 0 : performance.now() + l; };
function connect() {
  if (es) es.close(); es = new EventSource('/api/stream'); const on = (k, f) => es.addEventListener(k, (e) => { f(JSON.parse(e.data)); });
  on('hello', (h) => {
    const same = live && round && h.round && round.n === h.round.n && field && !field.show; live = true; phase = h.phase; lobby = h.lobby; over = h.over; const was = seat; seat = h.me.seat; queued = h.me.queued; pot = h.pot; wallet = h.wallet; leaders = h.leaders; cluster = h.cluster; if (phase !== 'live') clock(phase === 'lobby' ? lobby.left : null);
    if (h.round) h.round.got = performance.now(); if (phase === 'lobby') { round = null; if (!field || !field.show) toShow(); } else if (!same) toRound(h.round).then(all); else { if (seat !== was) scene.people(round.people, seat); round.prize = h.round.prize; } $('watching').textContent = h.watching > 1 ? h.watching + ' here now' : ''; all();
  });
  on('lobby', (l) => { lobby = l; phase = 'lobby'; clock(l.left); if (round) { round = null; over = null; seat = -1; say(''); if (!field.show) toShow(); } all(); });
  on('seat', (s) => { seats++; seat = s.seat; queued = false; input.reset(); });
  on('people', (r) => { if (!round) return; round.people = r.people; round.prize = r.prize; scene.people(r.people, seat); all(); });
  on('round', (r) => { r.got = performance.now(); phase = 'live'; over = null; scene.look(null); toRound(r); say(''); if (seat >= 0) shout('Find the gold', 2200); all(); });
  on('over', (o) => { phase = 'over'; over = o; clock(null); input.release(); scene.reticle(null); sound.horn(); const best = o.wins.length ? o.wins[0].p : o.order[0]; scene.look(seat >= 0 && o.people[seat].gold > 0.05 ? seat : best); if (seat >= 0 && o.people[seat].gold >= 0.05) { share(); if (o.wins.some((w) => w.p === seat && w.paid)) sound.box(); } leadersAgain(); all(); });
  on('left', (l) => { queued = false; say(l.why); render(); }); on('pot', (p) => { pot = p; drawPot(); }); on('beat', (n) => { $('watching').textContent = n > 1 ? n + ' here now' : ''; });
  es.onerror = () => { if (es.readyState === 2) { live = false; render(); setTimeout(connect, 3000); } };
}
const leadersAgain = () => fetch('/api/state').then((r) => r.json()).then((h) => { leaders = h.leaders; drawLeaders(); }).catch(() => {});
function share() { const w = over.wins.find((x) => x.p === seat && x.paid), i = over.order.indexOf(seat); $('note').replaceChildren(link('Post it on X', 'https://x.com/intent/tweet?text=' + encodeURIComponent('I washed ' + oz(over.people[seat].gold) + ' of gold and ' + (w ? 'won ' + sol(w.paid) + ' SOL.' : 'came ' + place(i) + '.')) + '&url=' + encodeURIComponent(location.origin))); $('note').classList.remove('bad'); }

/* ---------- the map, the gauge, the clock ---------- */
const mini = $('mini').getContext('2d'), land = document.createElement('canvas'); land.width = land.height = N; const lg = land.getContext('2d'), pix = lg.createImageData(N, N);
function drawMap(box) {
  const g = field && field.ground; if (!g && !box) return; const q = g || field.ground, [i0, j0, i1, j1] = box || [0, 0, N - 1, N - 1];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i, d = (q.first[k] - q.h[k]) / 100, u = q.h[Math.max(0, k - N - 1)] - q.h[k], s = Math.max(-34, Math.min(34, -u * 0.9)); let c = [151, 139, 112]; if (q.loose[k] > 4) c = [128, 84, 50]; if (d > 0.12) c = d < 1.1 ? [134 - d * 20, 86 - d * 12, 54] : d < 2.3 ? [118, 117, 106] : [62, 68, 74]; pix.data.set([c[0] + s, c[1] + s, c[2] + s, 255], k * 4); } lg.putImageData(pix, 0, 0, i0, j0, i1 - i0 + 1, j1 - j0 + 1);
}
function drawMini(me) {
  const s = N, at = (v) => (v + 50) * 2; mini.drawImage(land, 0, 0); const edge = (v) => Math.max(5, Math.min(196, at(v)));
  for (const [x, z, v] of scans) { mini.fillStyle = heat(v); mini.beginPath(); mini.arc(at(x), at(z), 4.5, 0, 7); mini.fill(); mini.lineWidth = 1; mini.strokeStyle = '#fff'; mini.stroke(); }
  const mark = (i, x, z, r) => { mini.fillStyle = colorOf(i, round.people[i] && round.people[i].bot); mini.strokeStyle = i === seat ? '#fff' : '#132c47'; mini.lineWidth = i === seat ? 2 : 1; mini.beginPath(); mini.rect(edge(x) - r, edge(z) - r, r * 2, r * 2); mini.fill(); mini.stroke(); };
  for (let i = 0; i < round.people.length; i++) mark(i, ...plantAt(i).mid, i === seat ? 5 : 3.5); for (const [i, p] of folk) mark(i, p.truck.x, p.truck.z, i === seat ? 3.2 : 2);
  for (const [i, p] of folk) if (i !== seat) { mini.fillStyle = colorOf(i, round.people[i] && round.people[i].bot); mini.beginPath(); mini.arc(at(p.x), at(p.z), 3.4, 0, 7); mini.fill(); mini.lineWidth = 1; mini.strokeStyle = '#132c47'; mini.stroke(); }
  if (me) { mini.save(); mini.translate(at(me.x), at(me.z)); mini.rotate(me.h); mini.fillStyle = '#fff'; mini.strokeStyle = '#132c47'; mini.lineWidth = 1.5; mini.beginPath(); mini.moveTo(9, 0); mini.lineTo(-6, 6); mini.lineTo(-3, 0); mini.lineTo(-6, -6); mini.closePath(); mini.fill(); mini.stroke(); mini.restore(); }
}
const set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; }, good = (v) => (v < 1 ? 'Next to nothing' : v < 3 ? 'Poor ground' : v < 6 ? 'Fair ground' : v < 10 ? 'Good ground' : 'Rich ground');
// What to do next, until you have got the hang of it. b is your machine, w your truck, m what the server last said is in the bucket and the truck.
function tip(b, w, m, left) {
  const t = document.body.classList.contains('touch'), key = (k, name) => (t ? 'press ' + name : 'press ' + k); if (left < 45 && w.st === WAIT && m.truckGold > 0.3) return 'Time is short: ' + key('Q', 'Truck') + ' to send your truck, or its gold won\u2019t count.';
  if (b.load > 0) return m.pay >= 0.25 ? (learnt.load > 3 ? '' : w.st === WAIT ? 'That\u2019s pay dirt, ' + oz(m.pay) + ' of it. Tip it into your truck.' : 'That\u2019s pay dirt. Hold on to it until your truck is back.') : learnt.waste > 3 ? '' : 'Nothing in that one. Tip it off to the side, away from where you\u2019re digging.';
  if (!learnt.scan) return 'First find some gold: ' + key('E', 'Test') + ' to test the ground under your bucket.'; if (learnt.scan < 8 && learnt.best < 4 && !learnt.dig) return lastTest.v < 1 ? 'Almost nothing here. Drive on and test again.' : 'Some gold. Test around it and follow the higher numbers.';
  if (!learnt.dig) return (lastTest.v >= 4 ? 'Good spot. ' : '') + (t ? 'Aim with your right thumb and press Dig.' : 'Point at the ground and click to dig.') + ' The top metre is waste; the gold is in the grey gravel below.'; if (w.st === HAUL && learnt.trip < 1) return 'Your truck is on its way to the sluice. Keep stripping while it\u2019s gone.'; return '';
}
let slow = 0, second = -1, chipped = -1, truckWas = 0;
function hud(dt) {
  const me = folk.get(seat), b = field.me && field.me.body, s = Math.max(0, field.view ? field.view.left : (ends - performance.now()) / 1000), t = Math.ceil(s); set('clock', Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')); $('clock').classList.toggle('hurry', t <= 60); if (t !== second) { second = t; if (t <= 10 && t > 0 && me) sound.beep(); if (!digging() && t === 47) render(); }
  const rank = [...folk].filter(([i]) => round.people[i]).sort((x, y) => y[1].gold - x[1].gold), mine = rank.findIndex(([i]) => i === seat), top = rank.slice(0, 3); if (mine >= 3) top[2] = rank[mine]; if (t !== chipped) { chipped = t; $('chips').replaceChildren(...top.map(([i, p]) => el('li', i === seat ? 'mine' : '', el('b', '', rank.findIndex((q) => q[0] === i) + 1 + '. ' + nameOf(i)), oz(p.gold)))); if (rank.length && rank[0][1].gold >= 1 && rank[0][0] !== leader) { if (leader >= 0 || rank[0][0] !== seat) news(nameOf(rank[0][0]) + (rank[0][0] === seat ? ' take the lead' : ' takes the lead')); leader = rank[0][0]; } }
  if (b && me) { const m = field.me, w = me.truck, n = Math.min(5, Math.round((w.st === WAIT || w.st === COME ? m.truckLoad : w.load) / (HOLDS / 5)) || (m.truckLoad > 0 ? 1 : 0)), touchy = document.body.classList.contains('touch'); if (m.truckGold > 0) carried = m.truckGold; input.truck = { ...w, hopper: plantAt(seat).hopper };
    if (w.st !== truckWas) { if (w.st === HAUL && truckWas === WAIT) sound.honk(); truckWas = w.st; }
    set('gold', oz(me.gold)); $('truckbar').style.width = Math.min(100, (m.truckLoad / HOLDS) * 100) + '%'; set('truckline', w.st === HAUL || w.st === BACK ? 'Truck: ' + oz(m.truckGold) + ', on its way' : w.st === TIP ? 'Truck: tipping' : w.st === COME ? 'Truck: coming to you' : m.truckLoad ? 'Truck: ' + n + ' of 5, ' + oz(m.truckGold) : 'Truck: empty'); set('bucketline', b.load > 0 ? 'Bucket: ' + (m.pay >= 0.05 ? oz(m.pay) : 'waste') : 'Bucket: empty'); $('bucketline').classList.toggle('rich', b.load > 0 && m.pay >= 0.25);
    $('needle').style.left = Math.min(100, (lastTest ? lastTest.v : 0) * 8) + '%'; const wait = b.wait / SCAN_WAIT; set('echosay', lastTest ? (touchy ? 'Test: ' : 'Last test: ') + oz(lastTest.v) + ' a truck. ' + good(lastTest.v) : touchy ? 'No tests yet' : 'Press E to test the ground'); $('scanw').style.transform = 'scaleY(' + Math.max(0, wait) + ')'; set('digb', b.load > 0 ? 'Tip' : 'Dig'); set('tip', tip(b, w, m, s));
    if (t <= 60 && !warned) { warned = true; if (t > 50) { shout('One minute left', 2200); sound.horn(); } } }
  if ((slow += dt) > 0.06) { slow = 0; drawMini(me); }
}
let was = performance.now(), arm = [0, 5], showGone = 0, panelSide = 0, panelLow = innerWidth > 860 ? 0 : 0.24;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, Math.max(0.001, (now - was) / 1000)); was = now; if (!field) return;
  folk = field.frame(dt, phase === 'live'); const n = field.show ? field.people.length : round ? round.people.length : 0; for (let i = 0; i < n; i++) { const p = folk.get(i); scene.pose(i, p && phase === 'over' && over && over.people[i] ? { ...p, gold: over.people[i].gold, hop: 0 } : p || null, dt); }
  const mine = digging(), me = mine ? folk.get(seat) : null; if (me) { if (input.aim.on && me.load > 0) scene.reticle(null); else scene.reticle(me, input.aim.a, input.aim.r, me.phase === IDLE); const v = Math.min(1, (Math.abs(me.s - arm[0]) + Math.abs(me.r - arm[1]) * 0.5) / dt / 2.4); arm = [me.s, me.r]; sound.engine(me.phase !== IDLE ? 1 : Math.min(0.8, Math.abs(me.v) / 6 + v * 0.35), me.phase !== IDLE ? 0.8 : v); } else { scene.reticle(null); sound.engine(null, 0); }
  if (field.show && field.done && (showGone += dt) > 4) { showGone = 0; toShow(); } if (phase === 'live' && round && !field.show) hud(dt); const want = mine || innerWidth <= 860 ? 0 : 0.15; panelSide += (want - panelSide) * Math.min(1, dt * 5); const low = mine || innerWidth > 860 ? 0 : 0.24; panelLow += (low - panelLow) * Math.min(1, dt * 5); scene.draw(dt, me, input.look, input.zoom, panelSide, panelLow);
  set('count', phase === 'lobby' && ends ? String(Math.ceil(Math.max(0, ends - now) / 1000)) : '');
}
toShow(); render(); connect(); requestAnimationFrame(frame); document.fonts.load('800 40px Archivo').then(() => { drawPot(); if (field && field.show) toShow(); }).catch(() => {});
window.DIG = { get stats() { return { ping: Math.round(field.ping || 0), off: field.me ? field.me.off : null, phase, seat, me: folk.get(seat), seen: folk.size, ops: field.ground.ops, ...scene.info }; }, get ground() { return field.ground; }, where() { const w = folk.get(seat).truck; return scene.onScreen(w.x, 1.5, w.z); } }; // for checking lag from the browser's console
