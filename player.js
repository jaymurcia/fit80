/* Full-screen modes: workout logger, guided timers and the swim length counter. */

const A = {}; /* every button action: data-a="name:arg:arg" */
const $ = s => document.querySelector(s);
const PATHS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', bell: 'M7 7v10M4 9v6M17 7v10M20 9v6M7 12h10', fork: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 21v-7c-2 0-3-2-3-5s1-6 3-6z', stats: 'M4 20h16M6 16l4-5 4 3 5-8', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20a7.500 7.500 0 0 1 15 0',
  check: 'm5 12.500 4.500 4.500L19 7.500', x: 'M6 6l12 12M18 6 6 18', left: 'm14 6-6 6 6 6', right: 'm10 6 6 6-6 6', plus: 'M12 5v14M5 12h14', swap: 'M4 8h14l-3-3M20 16H6l3 3', down: 'm6 10 6 6 6-6', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', chat: 'M4 5h16v11H11l-4 4v-4H4z', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01', camera: 'M4 8h4l1.500-3h5L16 8h4v11H4zM12 16.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', swim: 'M3 17c2 0 2-1.500 4.500-1.500S10 17 12 17s2-1.500 4.500-1.500S19 17 21 17M3 12c2 0 2-1.500 4.500-1.500S10 12 12 12s2-1.500 4.500-1.500S19 12 21 12M3 7c2 0 2-1.500 4.500-1.500S10 7 12 7s2-1.500 4.500-1.500S19 7 21 7', undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H9'
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;

/* ---------- sound, buzz, screen awake ---------- */
let audio, wake;
function unlock() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { } }
function beep(hz = 880, ms = 140) { if (!cfg().sound || !audio) return; try { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.frequency.value = hz; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + ms / 1000); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + ms / 1000); } catch (e) { } }
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { } };
async function stayAwake(on) { try { if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } if (!on && wake) { wake.release(); wake = null; } } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && P && !$('#player').hidden) stayAwake(true); });

/* ---------- state ---------- */
let P = null, tick = null;
try { P = JSON.parse(localStorage.getItem('fit80.active')); } catch (e) { }
const keep = () => { try { P ? localStorage.setItem('fit80.active', JSON.stringify(P)) : localStorage.removeItem('fit80.active'); } catch (e) { } };
function openPlayer() { $('#player').hidden = false; stayAwake(true); clearInterval(tick); tick = setInterval(onTick, 250); drawPlayer(); }
function closePlayer(drop) { $('#player').hidden = true; clearInterval(tick); stayAwake(false); if (drop) { P = null; keep(); } render(); }
A.min = () => closePlayer(false);
A.resume = () => { unlock(); openPlayer(); };
A.quit = () => confirmSheet(P.kind === 'timer' ? 'End this session?' : 'Discard this session?', P.kind === 'timer' ? 'It will not be logged.' : 'Everything logged in it will be lost.', 'Discard', () => closePlayer(true));
const logDate = d => d && d < today() ? d : today();

/* ---------- step timer (warm-up, cool-down, mobility, planks) ---------- */
const mkTimer = steps => ({ steps, idx: 0, until: Date.now() + steps[0][1] * 1000, left: null });
function onTick() {
  if (!P) return;
  const now = Date.now(), el = $('#player [data-el]'); if (el) el.textContent = mmss((now - P.start) / 1000);
  const c = $('#player [data-clock]');
  if (P.rest) {
    const s = Math.ceil((P.rest.until - now) / 1000);
    if (s <= 0) { P.rest = null; beep(1040, 350); buzz([200, 80, 200]); keep(); drawPlayer(); return; }
    if (s <= 3 && s !== P.beeped) { P.beeped = s; beep(660, 90); } if (c) c.textContent = mmss(s);
  } else if (P.tm && P.tm.left == null) {
    const T = P.tm; let moved = false;
    while (T.idx < T.steps.length && now >= T.until) { T.idx++; moved = true; if (T.idx < T.steps.length) T.until += T.steps[T.idx][1] * 1000; }
    if (T.idx >= T.steps.length) { beep(1040, 350); buzz([200, 80, 200]); timerDone(); return; }
    const s = Math.ceil((T.until - now) / 1000);
    if (moved) { beep(1040, 250); buzz(180); keep(); drawPlayer(); return; }
    if (s <= 3 && s !== P.beeped) { P.beeped = s; beep(660, 90); } if (s > 3) P.beeped = 0; if (c) c.textContent = mmss(s);
  }
}
A.tpause = () => { const T = P.tm; if (T.left == null) T.left = T.until - Date.now(); else { T.until = Date.now() + T.left; T.left = null; } keep(); drawPlayer(); };
A.tskip = () => { const T = P.tm; T.idx++; T.left = null; if (T.idx >= T.steps.length) return timerDone(); T.until = Date.now() + T.steps[T.idx][1] * 1000; keep(); drawPlayer(); };
A.tback = () => { const T = P.tm; T.idx = Math.max(0, T.idx - 1); T.left = null; T.until = Date.now() + T.steps[T.idx][1] * 1000; keep(); drawPlayer(); };
A.tdone = () => timerDone();
function timerDone() {
  P.tm = null;
  if (P.kind === 'timer') { const s = { id: uidNew(), t: P.t, date: P.date, at: Date.now(), dur: Math.max(1, Math.round((Date.now() - P.start) / 60000)) }; Store.put('ses_' + s.id, s); closePlayer(true); toast(ACT[s.t].n + ' logged'); return; }
  if (P.stage === 'warm') P.stage = 'work'; else if (P.stage === 'cool') P.stage = 'finish'; else if (P.stage === 'hold') { P.stage = 'work'; logSet(); return; }
  keep(); drawPlayer();
}
const timerView = (title, skipAll) => { const T = P.tm, s = T.steps[T.idx], nx = T.steps[T.idx + 1], left = T.left != null ? T.left : T.until - Date.now(); return `
  <div class="segs">${T.steps.map((_, i) => `<i class="${i < T.idx ? 'd' : i === T.idx ? 'n' : ''}"></i>`).join('')}</div>
  <div class="mid"><p class="mut">${title}</p><h2>${esc(s[0])}</h2><div class="clock" data-clock>${mmss(Math.ceil(left / 1000))}</div>${s[2] ? `<p class="mut">${esc(s[2])}</p>` : ''}<p class="mut sm">${nx ? 'Next: ' + esc(nx[0]) : 'Last one'}</p></div>
  <div class="btns"><button class="btn alt" data-a="tpause">${T.left != null ? 'Resume' : 'Pause'}</button><button class="btn alt" data-a="tskip">Skip</button></div>${skipAll ? `<button class="btn line" data-a="tdone">${skipAll}</button>` : ''}`; };

A.mobility = d => { unlock(); P = { kind: 'timer', t: 'mobility', date: logDate(d), start: Date.now(), tm: mkTimer(MOBILITY) }; keep(); shut(); openPlayer(); };

/* ---------- workout ---------- */
A.start = (t, d) => {
  if (P && P.kind === 'workout' && P.t === t) return A.resume();
  if (P) return confirmSheet('You have a session in progress', 'Starting a new one discards it.', 'Discard and start', () => { P = null; A.start(t, d); });
  unlock(); const light = t === 'wrist';
  P = { kind: 'workout', t, date: logDate(d), start: Date.now(), stage: light ? 'work' : 'warm', ex: WORKOUTS[t].ex.slice(), i: 0, sets: {}, rest: null, tm: light ? null : mkTimer(WARMUP) };
  loadEx(); keep(); shut(); openPlayer();
};
function loadEx() { const id = P.ex[P.i], done = P.sets[id] || [], e = EX[id]; P.w = done.length ? done[done.length - 1].w : suggest(id).w; P.r = e.hi; }
const target = e => e.secs ? `${e.hi} sec` : e.lo === e.hi ? `${e.hi} reps` : `${e.lo}–${e.hi} reps`;
A.w = s => { const e = EX[P.ex[P.i]], st = e.step || 1; P.w = Math.max(0, Math.round((P.w + s * st) * 100) / 100); keep(); drawPlayer(); };
A.r = s => { P.r = Math.max(0, P.r + s * (EX[P.ex[P.i]].secs ? 5 : 1)); keep(); drawPlayer(); };
A.logset = () => { unlock(); logSet(); };
function logSet() {
  const id = P.ex[P.i], e = EX[id]; (P.sets[id] = P.sets[id] || []).push({ w: P.w, r: P.r }); buzz(40);
  const n = P.sets[id].length, need = setsFor(id, progWeek(P.date)), last = P.i === P.ex.length - 1 && n >= need;
  if (!last) P.rest = { until: Date.now() + e.rest * 1000 }; P.beeped = 0;
  if (n === need && P.i < P.ex.length - 1) { P.i++; loadEx(); }
  keep(); drawPlayer();
}
A.unset = i => { const id = P.ex[P.i], s = P.sets[id].splice(i, 1)[0]; P.w = s.w; P.r = s.r; keep(); drawPlayer(); toast('Set removed. Log it again with the right numbers.'); };
A.restskip = () => { P.rest = null; keep(); drawPlayer(); };
A.restadd = () => { P.rest.until += 15000; keep(); onTick(); };
A.goex = i => { P.i = clamp(+i, 0, P.ex.length - 1); P.rest = null; loadEx(); keep(); shut(); drawPlayer(); $('#player').scrollTop = 0; };
A.hold = () => { unlock(); const e = EX[P.ex[P.i]]; P.stage = 'hold'; P.tm = mkTimer([['Get into position', 5], ['Left side', P.r], ['Switch sides', 6], ['Right side', P.r]]); keep(); drawPlayer(); };
A.tofinish = () => { shut(); P.rest = null; if (P.t === 'wrist') P.stage = 'finish'; else { P.stage = 'cool'; P.tm = mkTimer(COOLDOWN); } keep(); drawPlayer(); };
A.swapex = () => { const id = P.ex[P.i], e = EX[id]; sheet('Swap ' + e.n.toLowerCase(), `<p class="mut">Swap when the machine is busy or your wrist complains.</p><div class="list">${(e.alt || []).filter(x => !P.ex.includes(x)).map(x => `<button class="tap" data-a="doswap:${x}">${thumb(EX[x])}<span class="grow"><b>${EX[x].n}</b><small>${EX[x].m}${EX[x].wrist === 'none' ? '. No grip needed' : ''}</small></span></button>`).join('') || '<p>Every alternative is already in this workout. Skip this exercise instead.</p>'}</div><button class="btn line" data-a="skipex">Skip this exercise</button>`); };
A.doswap = x => { P.ex[P.i] = x; P.rest = null; loadEx(); keep(); shut(); drawPlayer(); };
A.skipex = () => { shut(); if (P.i < P.ex.length - 1) A.goex(P.i + 1); else A.tofinish(); };
A.exlist = () => sheet('This workout', `<div class="list">${P.ex.map((x, i) => `<button class="tap" data-a="goex:${i}">${thumb(EX[x])}<span class="grow"><b>${EX[x].n}</b><small>${(P.sets[x] || []).length} of ${setsFor(x, progWeek(P.date))} sets done</small></span></button>`).join('')}</div><button class="btn alt" data-a="tofinish">Finish workout now</button><button class="btn bad" data-a="quit">Discard workout</button>`);
A.fin = (k, v) => { P[k] = isNaN(v) ? v : +v; keep(); drawPlayer(); };
A.savework = () => {
  const n = Object.values(P.sets).flat().length; if (!n) return toast('Log at least one set first, or discard the workout.');
  const old = records(), dur = +$('#wdur').value || WORKOUTS[P.t].est, sets = {}; Object.keys(P.sets).forEach(k => { if (P.sets[k].length) sets[k] = P.sets[k]; });
  const s = { id: uidNew(), t: P.t, date: P.date, at: Date.now(), dur, sets, rir: P.rir ?? 2, wrist: P.wr || 'comfortable', note: $('#wnote').value.trim() };
  Store.put('ses_' + s.id, s); const prs = Object.keys(sets).filter(x => old[x] && topSet(s, x) > old[x].best).map(x => EX[x].n);
  closePlayer(true); toast(prs.length ? `Saved. New best: ${prs.join(', ')}` : `${WORKOUTS[s.t].n} saved`); if (s.wrist === 'painful') sheet('Look after that wrist', '<p>Stop any movement that causes sharp pain, swelling, numbness or worsening weakness. A physiotherapist or hand therapist should check it before you add weight.</p><p>The app will suggest lighter weights and swaps next time.</p>');
};

function drawPlayer() {
  const el = $('#player'); if (!P || el.hidden) return;
  if (P.kind === 'swim') return drawSwim(el);
  const W = WORKOUTS[P.t], head = `<div class="row between"><button class="ico" data-a="min" aria-label="Minimise">${ic('down')}</button><p class="num"><b>${P.kind === 'timer' ? 'Mobility' : W.n}</b> <span class="mut" data-el>${mmss((Date.now() - P.start) / 1000)}</span></p><button class="ico" data-a="${P.kind === 'timer' || P.stage !== 'work' ? 'quit' : 'exlist'}" aria-label="${P.kind === 'timer' || P.stage !== 'work' ? 'Discard' : 'All exercises'}">${P.kind === 'timer' || P.stage !== 'work' ? ic('x') : '<svg class="i" viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>'}</button></div>`;
  let body = '';
  if (P.tm) body = timerView(P.kind === 'timer' ? 'Mobility' : { warm: 'Warm-up', cool: 'Cool-down', hold: EX[P.ex[P.i]].n }[P.stage], P.kind === 'timer' ? 'Finish and log' : { warm: 'Skip warm-up', cool: 'Skip cool-down' }[P.stage] || '');
  else if (P.stage === 'finish') {
    const all = Object.entries(P.sets).filter(x => x[1].length), vol = all.reduce((a, [x, s]) => a + s.reduce((b, y) => b + y.w * y.r * (EX[x].load === 'hand' ? 2 : 1), 0), 0), mins = Math.round((Date.now() - P.start) / 60000);
    body = `<h1>Nice work. How was it?</h1><div class="stats"><p><span class="big">${all.length}</span><small>exercises</small></p><p><span class="big">${all.reduce((a, x) => a + x[1].length, 0)}</span><small>sets</small></p><p><span class="big">${num(vol)}</span><small>kg lifted in total</small></p></div>
    <div class="stack"><h3>Reps left in reserve on most sets</h3>${opts('fin:rir', [[0, 'None'], [1, '1'], [2, '2'], [3, '3 or more']], P.rir ?? 2)}</div><div class="stack"><h3>Left wrist during the session</h3>${opts('fin:wr', [['comfortable', 'Comfortable'], ['weak', 'Weak'], ['painful', 'Painful']], P.wr || 'comfortable')}</div>
    <label class="f">Duration in minutes<input type="number" inputmode="numeric" id="wdur" value="${mins > 150 || mins < 1 ? W.est : mins}"></label><label class="f">Notes<textarea id="wnote" placeholder="Seat height, machine settings, how it felt"></textarea></label>
    <div class="push stack"><button class="btn" data-a="savework">Save workout</button><button class="btn line" data-a="fin:stage:work">Back to exercises</button></div>`;
  } else {
    const id = P.ex[P.i], e = EX[id], done = P.sets[id] || [], need = setsFor(id, progWeek(P.date)), sg = suggest(id), complete = done.length >= need, unit = e.load === 'hand' ? 'kg per hand' : 'kg';
    body = `<div class="segs">${P.ex.map((x, i) => `<i class="${i === P.i ? 'n' : (P.sets[x] || []).length ? 'd' : ''}"></i>`).join('')}</div>
    ${P.rest ? `<div class="card" style="text-align:center"><p class="mut">Rest, then ${e.n.toLowerCase()}, set ${Math.min(done.length + 1, need)}</p><div class="clock" data-clock style="font-size:76px">${mmss(Math.ceil((P.rest.until - Date.now()) / 1000))}</div><div class="btns" style="margin-top:10px"><button class="btn alt" data-a="restadd">Add 15 sec</button><button class="btn alt" data-a="restskip">Skip rest</button></div></div>` : e.img ? `<button class="pic" data-a="exinfo:${id}" aria-label="How to do ${e.n}"><img src="img/${e.img}.jpg" alt=""></button>` : ''}
    <div><h2 style="font-size:26px">${e.n}</h2><p class="mut">${need} × ${target(e)}${e.per ? ' per ' + e.per : ''} <button class="link sm" data-a="exinfo:${id}" style="margin-left:8px">How to</button> <button class="link sm" data-a="swapex" style="margin-left:14px">Swap</button></p><p class="sm" style="margin-top:2px">${esc(sg.why)}</p></div>
    <div class="sets">${done.map((s, i) => `<button data-a="unset:${i}" aria-label="Remove set ${i + 1}">${e.load === 'body' && !s.w ? '' : kgs(s.w) + ' kg × '}${s.r}${e.secs ? ' sec' : ''}</button>`).join('')}${[...Array(Math.max(0, need - done.length))].map((_, i) => `<span class="${i ? '' : 'n'}">Set ${done.length + i + 1}</span>`).join('')}</div>
    <div class="step" style="${e.step ? '' : 'grid-template-columns:1fr'}">${e.step ? `<div><small class="mut">${unit}</small><div class="row"><button data-a="w:-1" aria-label="Less weight">−</button><span class="big">${kgs(P.w)}</span><button data-a="w:1" aria-label="More weight">+</button></div></div>` : ''}<div><small class="mut">${e.secs ? 'seconds' : 'reps'}${e.per ? ' per ' + e.per : ''}</small><div class="row"><button data-a="r:-1" aria-label="Fewer">−</button><span class="big">${P.r}</span><button data-a="r:1" aria-label="More">+</button></div></div></div>
    <div class="push stack">${complete ? `<button class="btn" data-a="${P.i < P.ex.length - 1 ? 'goex:' + (P.i + 1) : 'tofinish'}">${P.i < P.ex.length - 1 ? 'Next: ' + EX[P.ex[P.i + 1]].n : P.t === 'wrist' ? 'Finish' : 'Cool down'}</button><button class="btn line" data-a="logset">Log an extra set</button>` : e.secs ? `<button class="btn" data-a="hold">Start ${P.r}-second holds</button><button class="btn line" data-a="logset">Log without the timer</button>` : `<button class="btn" data-a="logset">Log set ${done.length + 1} of ${need}</button>`}</div>`;
  }
  el.innerHTML = `<div class="pl">${head}${body}</div>`;
}

/* ---------- swim ---------- */
A.swim = (t, v, d) => { if (P) return confirmSheet('You have a session in progress', 'Starting a new one discards it.', 'Discard and start', () => { P = null; A.swim(t, v, d); }); unlock(); P = { kind: 'swim', t, v: +v, date: logDate(d), start: Date.now(), n: 0 }; keep(); shut(); openPlayer(); };
A.lap = () => { P.n++; buzz(50); beep(700, 80); keep(); drawPlayer(); };
A.unlap = () => { P.n = Math.max(0, P.n - 1); keep(); drawPlayer(); };
A.swimdone = () => { const p = P; closePlayer(true); logSheet(p.t, p.date, null, { lengths: p.n, dur: Math.max(1, Math.round((Date.now() - p.start) / 60000)) }); };
function drawSwim(el) {
  const sw = SWIMS[P.t], st = sw.v[P.v]; let acc = 0, i = 0; while (i < st.length - 1 && P.n >= acc + st[i][1]) { acc += st[i][1]; i++; }
  const inS = P.n - acc, over = P.n >= P.v;
  el.innerHTML = `<div class="pl"><div class="row between"><button class="ico" data-a="min" aria-label="Minimise">${ic('down')}</button><p class="num"><b>${sw.long}</b> <span class="mut" data-el>${mmss((Date.now() - P.start) / 1000)}</span></p><button class="ico" data-a="quit" aria-label="Discard">${ic('x')}</button></div>
  <div class="segs">${st.map((s, j) => `<i style="flex:${s[1]}" class="${j < i || over ? 'd' : j === i ? 'n' : ''}"></i>`).join('')}</div><div><h2 style="font-size:26px">${over ? 'All lengths done' : st[i][0]}</h2><p class="mut">${over ? 'Finish when you are ready.' : `${inS} of ${st[i][1]} lengths in this section`}</p></div>
  <button class="lap" data-a="lap" aria-label="Add one length"><span class="clock">${P.n}</span><b>of ${P.v} lengths, ${num(P.n * cfg().pool)} m</b><span style="margin-top:14px">Tap anywhere here for each length</span></button>
  <div class="btns"><button class="btn alt" data-a="unlap">${ic('undo')}Undo</button><button class="btn" data-a="swimdone">Finish</button></div></div>`;
}
