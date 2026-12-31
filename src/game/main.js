import { $, el, link, short, sol, b64, provider, post } from '../ui.js';
import { N, BOXES, RELICS, SCAN_WAIT, IDLE } from '../../shared/sim.js';
import { makeScene, heat, colorOf } from './scene.js';
import { makeField, makeShow, makeGround, lay } from './field.js';
import { makeInput } from './input.js';
import { sound } from './sound.js';

const touch = matchMedia('(pointer: coarse)').matches, canvas = $('view'), scene = makeScene(canvas, touch); if (touch) document.body.classList.add('touch');
let phase = 'lobby', lobby = null, round = null, over = null, seat = -1, queued = false, pot = null, wallet = '', leaders = [], live = false, cluster = 'devnet', ends = 0;
let field = null, folk = new Map(), scans = [], hints = null, found = new Map(), learnt = { scan: 0, dig: 0, dump: 0 }, lastEcho = null, minute = false;
const digging = () => phase === 'live' && seat >= 0 && !!round && !!field && !field.show, input = makeInput(canvas, scene, digging), nameOf = (i) => (i === seat ? 'You' : round.people[i] ? round.people[i].name : 'Somebody');
const say = (t, bad) => { $('note').textContent = t || ''; $('note').classList.toggle('bad', !!bad); }, count = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's'), boxName = (k) => BOXES[k][0].toLowerCase(), tonnes = (m) => (m * 1.6 < 100 ? (m * 1.6).toFixed(1) : Math.round(m * 1.6)) + ' tonnes';

/* ---------- what is on the screen ---------- */
function toShow() { if (field) field.close(); const f = makeShow({ on: (e, r) => { if (field === f) happen(e, r); } }); field = f; folk = new Map(); scene.load(f.ground, f.people, -1); drawMap(null); }
async function toRound(r) {
  round = r; found = new Map(); scans = []; hints = r.hints; lastEcho = null; minute = false; learnt = { scan: 0, dig: 0, dump: 0 }; const ground = makeGround(r.land); if (r.ground) { try { await lay(ground, r.ground); } catch (e) { /* the first scoop will ask again */ } } if (round !== r) return;
  if (field) field.close(); input.reset(); $('feed').replaceChildren(); scene.load(ground, r.people, seat); r.found.forEach((f) => { found.set(f.id, f); scene.find(f); }); scene.hints(hints); drawMap(null);
  const f = field = makeField({ n: r.n, ground, seat: () => seat, input, on: (e, res) => { if (field === f) happen(e, res); }, again: (v) => { if (field !== f) return; scene.touched([0, 0, N - 1, N - 1]); drawMap(null); v.found.forEach((x) => { if (!found.has(x.id)) { found.set(x.id, x); scene.find(x); } }); if (v.hints && !hints) { hints = v.hints; scene.hints(hints); } render(); } });
  ends = performance.now() + (r.left - (performance.now() - r.got) / 1000) * 1000; render(); chips();
}
// Something happened on the site, on the server's word. res says which ground changed.
function happen(e, res) {
  const show = !!field.show, me = show ? null : folk.get(seat), x = e.k === 'dig' || e.k === 'dump' ? e.x / 100 : e.x, z = e.k === 'dig' || e.k === 'dump' ? e.z / 100 : e.z, far = me ? Math.hypot(x - me.x, z - me.z) : 99, pan = me ? Math.sin(Math.atan2(z - me.z, x - me.x) - scene.yaw) * Math.min(1, far / 12) : 0, own = !show && e.p === seat;
  if (e.k === 'dig') { scene.dug(e, scene.deep(x, z)); scene.touched(res.box); drawMap(res.box); if (me) sound.dig(far, pan); if (own) learnt.dig++; }
  else if (e.k === 'dump') { scene.tipped(e, folk.get(e.p) || null); scene.touched(res.box); drawMap(res.box); if (me) sound.dump(far, pan); if (own) learnt.dump++; }
  else if (e.k === 'scan') { if (!show) scene.wave(e.x, e.z, own); if (own) sound.scan(); }
  else if (e.k === 'echo') { if (show) return; lastEcho = e; learnt.scan++; scans.push([e.x, e.z, e.v]); sound.echo(e.v); setTimeout(() => scene.flag(e.x, e.z, e.v), 450); }
  else if (e.k === 'hint') { if (show) return; hints = e.list; scene.hints(hints); if (hints.length) { shout('The last boxes are inside the orange rings', 3500); sound.horn(); } }
  else if (e.k === 'find') {
    scene.find(e, true); if (show) return; found.set(e.id, { ...e, paid: e.paid || 0 }); const li = el('li', e.box ? 'big' : '', nameOf(e.p) + ' dug up ' + (e.box ? 'the ' + boxName(e.kind) + (e.paid ? ', worth ' + sol(e.paid) + ' SOL' : '') : (/^[AEIOU]/.test(RELICS[e.kind][0]) ? 'an ' : 'a ') + RELICS[e.kind][0].replace(/^./, (c) => c.toLowerCase()) + (own ? ', ' + RELICS[e.kind][1] + ' points' : ''))); $('feed').prepend(li); while ($('feed').children.length > 5) $('feed').lastChild.remove(); setTimeout(() => li.remove(), e.box ? 14000 : 7000);
    if (e.box) { lastEcho = null; if (own) { li.remove(); shout(e.paid ? 'You found the ' + boxName(e.kind) + '. ' + sol(e.paid) + ' SOL is yours.' : 'You found the ' + boxName(e.kind) + '!', 6000); if (e.note) say(e.note); sound.box(); scans.splice(0); } else { shout(nameOf(e.p) + ' found the ' + boxName(e.kind), 3000); sound.other(); } chips(); } else if (own) sound.relic();
  }
}
let shoutTimer = 0; function shout(t, ms = 1500) { $('shout').textContent = t; document.body.classList.add('shouting'); clearTimeout(shoutTimer); shoutTimer = setTimeout(() => { $('shout').textContent = ''; document.body.classList.remove('shouting'); }, ms); }

/* ---------- words ---------- */
function status() {
  if (!live) return ['Opening the site\u2026', ''];
  if (phase === 'lobby') {
    if (lobby.shut) return ['The site is closed', 'The owner has paused the game. Come back soon.'];
    if (!lobby.people.length) return ['Three boxes are buried here', 'Scan the ground, work out where they are, and dig them up before anybody else does. ' + (lobby.least > 1 ? 'Join, and it starts when somebody else does too.' : 'Join, and it starts in a few seconds.')];
    if (lobby.left == null) return ['Waiting for one more', lobby.people.length + ' of ' + lobby.least + ' needed to start.'];
    return ['Round ' + lobby.n + ' is next', count(lobby.people.length, 'player') + ' in.' + (lobby.people.length < lobby.fill && lobby.least < 2 ? ' Bots take the empty machines.' : '')];
  }
  if (phase === 'over') {
    const mine = over.boxes.filter((b) => b.p === seat && seat >= 0), won = mine.reduce((a, b) => a + b.paid, 0), n = over.boxes.filter((b) => b.p >= 0).length, me = seat >= 0 ? over.people[seat] : null, own = me ? 'You shifted ' + tonnes(me.moved) + (me.finds ? ' and dug up ' + count(me.finds, 'relic') : '') + '.' : '';
    return [won ? 'You won ' + sol(won) + ' SOL' : mine.length ? 'You found ' + (mine.length > 1 ? count(mine.length, 'box', 'boxes') : 'the ' + boxName(mine[0].kind)) : n === 3 ? 'All three boxes found' : n ? n + ' of 3 boxes found' : 'Nobody found a box', own + (over.prize.pot > 0 && !over.boxes.some((b) => b.paid) ? (over.prize.lamports && over.prize.wallets < over.prize.need ? ' Nothing was paid: it needed ' + over.prize.need + ' signed-in wallets and had ' + over.prize.wallets + '.' : ' The prize stays in the pot.') : '')];
  }
  return ['Round ' + round.n + ' is on', count(round.people.filter((p) => !p.bot).length, 'player') + ' digging, ' + left() + ' of 3 boxes still buried.' + (queued ? ' You\u2019re in the next round.' : canDrop() ? ' You can still join this one.' : '')];
}
const left = () => 3 - [...found.values()].filter((f) => f.box).length, canDrop = () => ends - performance.now() > 48000;
function render() {
  const [a, b] = status(); if ($('head').textContent !== a) $('head').textContent = a; if ($('sub').textContent !== b) $('sub').textContent = b;
  document.body.classList.toggle('playing', digging()); document.body.classList.toggle('live', phase === 'live'); $('enter').hidden = !live || !!(lobby && lobby.shut); $('join').textContent = queued ? 'Leave the queue' : phase === 'lobby' ? 'Start digging' : phase === 'live' && canDrop() ? 'Join this round' : 'Join the next round'; $('join').classList.toggle('main', !queued); $('namebox').hidden = queued; $('keysbox').hidden = phase === 'over';
}
function drawPot() {
  const p = pot; if (!p) return; const cur = phase === 'live' && round ? round.prize : null, amount = cur ? cur.lamports : p.prize, big = amount > 0 ? sol(amount) + ' SOL' : p.pot > 0 ? sol(p.pot) + ' SOL' : p.address ? '0 SOL' : 'Just for fun'; $('prize').textContent = big; scene.sign(big, amount > 0 ? 'buried on this site' : p.address ? 'in the pot so far' : 'three boxes are buried here');
  $('prizesub').textContent = (amount > 0 ? (cur ? 'buried in three boxes. ' + (cur.wallets < cur.need ? 'It pays once ' + cur.need + ' signed-in wallets are digging; ' + (cur.wallets === 1 ? '1 is' : cur.wallets + ' are') + ' so far.' : 'It pays whoever digs one up.') : 'will be buried in three boxes next round.' + (p.need > 1 ? ' It pays when ' + p.need + ' signed-in wallets dig.' : '')) : p.address ? 'in the pot. It gets buried once there\u2019s ' + sol(p.min / p.share) + ' SOL.' : 'There\u2019s no prize wallet yet, so nothing is paid.') + (cluster !== 'mainnet' && p.address ? ' Test SOL only.' : '');
  const c = p.coin; $('buy').hidden = !c; if (c) { $('buy').href = c.url; $('buy').textContent = c.symbol ? 'Trade $' + c.symbol : 'Trade the coin'; }
  const paid = p.payouts.filter((x) => x.sig).slice(0, 4); $('paidbox').hidden = !paid.length; $('paidsum').textContent = sol(p.paid) + ' SOL paid so far'; $('payouts').replaceChildren(...paid.map((x) => el('li', '', el('span', '', short(x.wallet) + ', ' + BOXES[x.box][0].toLowerCase() + ' in round ' + x.round), link(sol(x.lamports) + ' SOL', 'https://explorer.solana.com/tx/' + x.sig + (cluster === 'mainnet' ? '' : '?cluster=devnet')))));
}
function chips() { if (!round) return; $('chips').replaceChildren(...BOXES.map(([name], k) => { const f = [...found.values()].find((x) => x.box && x.kind === k), v = round.prize.shares[k]; return el('li', f ? (f.p === seat ? 'mine' : 'gone') : '', el('b', '', name), f ? (f.p === seat ? 'Yours' : nameOf(f.p)) : v ? sol(v) + ' SOL' : 'Buried'); })); }
function drawPeople() {
  const rows = phase === 'over' ? over.order.slice(0, 8).map((i) => ({ ...over.people[i], me: i === seat })) : phase === 'lobby' && lobby ? lobby.people : []; $('peoplebox').hidden = !rows.length; $('peoplehead').textContent = phase === 'over' ? 'How everybody did' : 'Who\u2019s in';
  $('people').replaceChildren(...rows.map((p) => el('li', p.me ? 'me' : '', el('span', '', p.name + (p.bot ? ', bot' : '')), el('b', '', phase === 'over' ? (p.boxes ? count(p.boxes, 'box', 'boxes') + ', ' : '') + p.points + ' points' : p.wallet ? 'playing for SOL' : ''))));
  $('boxbox').hidden = phase !== 'over'; if (phase === 'over') $('boxes').replaceChildren(...over.boxes.map((b) => el('li', b.p === seat && seat >= 0 ? 'me' : '', el('span', '', BOXES[b.kind][0] + ', ' + (b.deep / 100).toFixed(1) + ' m down'), el('b', '', b.p < 0 ? 'never found' : over.people[b.p].name + (b.paid ? ', ' + sol(b.paid) + ' SOL' : '')))));
}
function drawLeaders() { $('leadbox').hidden = !leaders.length || phase === 'over'; $('leaders').replaceChildren(...leaders.slice(0, 5).map((p) => el('li', '', el('span', '', p.name), el('b', '', count(p.boxes, 'box', 'boxes') + (p.won ? ', ' + sol(p.won) + ' SOL' : ''))))); }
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
    const again = queued; wallet = w; queued = false; if (again) { const j = await join(); say(j.ok ? j.note || 'Signed in, and you\u2019re playing for SOL.' : j.error, !j.ok); } else say('Signed in. Any box you dig up now can pay you.'); render();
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
  on('round', (r) => { r.got = performance.now(); phase = 'live'; over = null; toRound(r); say(''); if (seat >= 0) shout('Find the boxes', 2200); all(); });
  on('over', (o) => { phase = 'over'; over = o; clock(null); input.release(); scene.reticle(null); scene.hints(null); sound.horn(); o.boxes.forEach((b, i) => { if (b.p < 0) scene.find({ id: 900 + i, box: true, kind: b.kind, x: b.x, z: b.z, y: scene.h(b.x, b.z) * 100 }, true); }); if (seat >= 0 && o.boxes.some((b) => b.p === seat)) share(); leadersAgain(); all(); });
  on('left', (l) => { queued = false; say(l.why); render(); }); on('pot', (p) => { pot = p; drawPot(); }); on('beat', (n) => { $('watching').textContent = n > 1 ? n + ' here now' : ''; });
  es.onerror = () => { if (es.readyState === 2) { live = false; render(); setTimeout(connect, 3000); } };
}
const leadersAgain = () => fetch('/api/state').then((r) => r.json()).then((h) => { leaders = h.leaders; drawLeaders(); }).catch(() => {});
function share() { const mine = over.boxes.filter((b) => b.p === seat), won = mine.reduce((a, b) => a + b.paid, 0); $('note').replaceChildren(link('Post it on X', 'https://x.com/intent/tweet?text=' + encodeURIComponent('I dug up the ' + boxName(mine[0].kind) + (won ? ' and won ' + sol(won) + ' SOL' : '') + '.') + '&url=' + encodeURIComponent(location.origin))); $('note').classList.remove('bad'); }

/* ---------- the map, the scanner, the clock ---------- */
const mini = $('mini').getContext('2d'), land = document.createElement('canvas'); land.width = land.height = N; const lg = land.getContext('2d'), pix = lg.createImageData(N, N);
function drawMap(box) {
  const g = field && field.ground; if (!g && !box) return; const q = g || field.ground, [i0, j0, i1, j1] = box || [0, 0, N - 1, N - 1];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i, d = (q.first[k] - q.h[k]) / 100, u = q.h[Math.max(0, k - N - 1)] - q.h[k], s = Math.max(-34, Math.min(34, -u * 0.9)); let c = [151, 139, 112]; if (q.loose[k] > 4) c = [128, 84, 50]; if (d > 0.12) c = [130 - d * 26, 84 - d * 15, 52 - d * 6]; pix.data.set([c[0] + s, c[1] + s, c[2] + s, 255], k * 4); } lg.putImageData(pix, 0, 0, i0, j0, i1 - i0 + 1, j1 - j0 + 1);
}
function drawMini(me) {
  const s = N, at = (v) => (v + 50) * 2; mini.drawImage(land, 0, 0); mini.lineWidth = 3; if (hints) for (const h of hints) if (!found.has(h.id)) { mini.strokeStyle = '#ff7a1f'; mini.beginPath(); mini.arc(at(h.x), at(h.z), h.r * 2, 0, 7); mini.stroke(); }
  for (const [x, z, v] of scans) { mini.fillStyle = heat(v); mini.beginPath(); mini.arc(at(x), at(z), 4.5, 0, 7); mini.fill(); mini.lineWidth = 1; mini.strokeStyle = '#fff'; mini.stroke(); }
  for (const f of found.values()) if (f.box) { mini.fillStyle = '#ffd23c'; mini.fillRect(at(f.x) - 4, at(f.z) - 4, 8, 8); mini.lineWidth = 1.5; mini.strokeStyle = '#132c47'; mini.strokeRect(at(f.x) - 4, at(f.z) - 4, 8, 8); }
  for (const [i, p] of folk) if (i !== seat) { mini.fillStyle = colorOf(i, round.people[i] && round.people[i].bot); mini.beginPath(); mini.arc(at(p.x), at(p.z), 3.4, 0, 7); mini.fill(); mini.lineWidth = 1; mini.strokeStyle = '#132c47'; mini.stroke(); }
  if (me) { mini.save(); mini.translate(at(me.x), at(me.z)); mini.rotate(me.h); mini.fillStyle = '#fff'; mini.strokeStyle = '#132c47'; mini.lineWidth = 1.5; mini.beginPath(); mini.moveTo(9, 0); mini.lineTo(-6, 6); mini.lineTo(-3, 0); mini.lineTo(-6, -6); mini.closePath(); mini.fill(); mini.stroke(); mini.restore(); }
}
const set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; }, warmth = (v) => (v === 0 ? 'Nothing within 20 m' : v < 30 ? 'Faint. A box is a way off' : v < 60 ? 'Getting warmer' : v < 85 ? 'Close by' : v < 94 ? 'Very close' : 'Right here. Dig!');
// What to do next, until you have got the hang of it.
function tip(b) {
  const t = document.body.classList.contains('touch'); if (lastEcho && lastEcho.v >= 85 && Math.hypot(lastEcho.x - b.x, lastEcho.z - b.z) < 9 && !b.load) return learnt.dump > 5 ? '' : 'It\u2019s within a few metres. ' + (t ? 'Aim with your right thumb and press Dig.' : 'Point at the ground and click to dig.');
  if (b.load > 0) return learnt.dump > 2 ? '' : 'Bucket full. Swing it off to the side and ' + (t ? 'press Tip.' : 'click to tip it out.'); if (!learnt.scan) return t ? 'Press Scan. A higher number means a box is closer.' : 'Press E to scan. A higher number means a box is closer.'; if (learnt.scan < 5 && !learnt.dig) return lastEcho.v ? 'Drive a few metres and scan again. Follow the higher numbers.' : 'Nothing near here. Drive further and scan again.'; return '';
}
let slow = 0, second = -1;
function hud(dt) {
  const me = folk.get(seat), b = field.me && field.me.body, s = Math.max(0, field.view ? field.view.left : (ends - performance.now()) / 1000), t = Math.ceil(s); set('clock', Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')); $('clock').classList.toggle('hurry', t <= 60); if (t !== second) { second = t; if (t <= 10 && t > 0 && me) sound.beep(); if (!digging() && t === 47) render(); }
  if (b) { set('echo', lastEcho ? String(lastEcho.v) : '\u2013'); $('needle').style.left = (lastEcho ? lastEcho.v : 0) + '%'; const w = b.wait / SCAN_WAIT, touchy = document.body.classList.contains('touch'); set('echosay', w > 0.02 ? 'Charging\u2026' : lastEcho ? warmth(lastEcho.v) : touchy ? 'Ready' : 'Press E to scan'); $('scanw').style.transform = 'scaleY(' + Math.max(0, w) + ')'; set('digb', b.load > 0 ? 'Tip' : 'Dig'); set('tip', tip(b)); }
  if ((slow += dt) > 0.06) { slow = 0; drawMini(me); }
}
let was = performance.now(), arm = [0, 5], showGone = 0, panelSide = 0, panelLow = innerWidth > 860 ? 0 : 0.24;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, Math.max(0.001, (now - was) / 1000)); was = now; if (!field) return;
  folk = field.frame(dt, phase === 'live'); const n = field.show ? field.people.length : round ? round.people.length : 0; for (let i = 0; i < n; i++) scene.pose(i, folk.get(i) || null, dt);
  const mine = digging(), me = mine ? folk.get(seat) : null; if (me) { scene.reticle(me, input.aim.a, input.aim.r, me.phase === IDLE); const v = Math.min(1, (Math.abs(me.s - arm[0]) + Math.abs(me.r - arm[1]) * 0.5) / dt / 2.4); arm = [me.s, me.r]; sound.engine(me.phase !== IDLE ? 1 : Math.min(0.8, Math.abs(me.v) / 6 + v * 0.35), me.phase !== IDLE ? 0.8 : v); } else { scene.reticle(null); sound.engine(null, 0); }
  if (field.show && field.done && (showGone += dt) > 4) { showGone = 0; toShow(); } if (phase === 'live' && !field.show) hud(dt); const want = mine || innerWidth <= 860 ? 0 : 0.15; panelSide += (want - panelSide) * Math.min(1, dt * 5); const low = mine || innerWidth > 860 ? 0 : 0.24; panelLow += (low - panelLow) * Math.min(1, dt * 5); scene.draw(dt, me, input.look, input.zoom, panelSide, panelLow);
  set('count', phase === 'lobby' && ends ? String(Math.ceil(Math.max(0, ends - now) / 1000)) : '');
}
toShow(); render(); connect(); requestAnimationFrame(frame); document.fonts.load('800 40px Archivo').then(() => { drawPot(); if (field && field.show) toShow(); }).catch(() => {});
window.DIG = { get stats() { return { ping: Math.round(field.ping || 0), off: field.me ? field.me.off : null, phase, seat, me: folk.get(seat), seen: folk.size, ops: field.ground.ops, ...scene.info }; }, get ground() { return field.ground; } }; // for checking lag from the browser's console
