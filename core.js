/* Dates, storage + sync, and all programme rules. No drawing happens in this file. */

/* ---------- small helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const dow = s => (parse(s).getDay() + 6) % 7;
const monday = s => addDays(s, -dow(s));
const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const nice = (s, o) => parse(s).toLocaleDateString('en-ZA', o || { weekday: 'short', day: 'numeric', month: 'short' });
const num = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const kgs = n => (Math.round(n * 100) / 100).toString();
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const uidNew = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = o => JSON.parse(JSON.stringify(o));
const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/* ---------- storage ----------
   Every record is one document: settings, day_<date>, ses_<id>, plan_<monday>, body_<date>, photo_<id>, shop_<monday>, week_<monday>.
   The phone keeps a full copy, so the app opens instantly and works offline. Inside Claude it also syncs to a private database. */
const Store = {
  docs: {}, dirty: {}, ver: {}, status: 'local', ready: false, col: null, onchange: null, emptyBoot: false, busy: false, db: null, assets: null, sample: null, downloads: null,
  loadLocal() {
    try { this.docs = JSON.parse(localStorage.getItem('fit80.docs')) || {}; this.dirty = JSON.parse(localStorage.getItem('fit80.dirty')) || {}; } catch (e) { this.docs = {}; this.dirty = {}; }
    this.emptyBoot = !this.docs.settings;
  },
  saveLocal() { try { localStorage.setItem('fit80.docs', JSON.stringify(this.docs)); localStorage.setItem('fit80.dirty', JSON.stringify(this.dirty)); return true; } catch (e) { return false; } },
  get(k) { return this.docs[k]; },
  put(k, v) { this.docs[k] = clone(v); this.mark(k, 'set'); },
  patch(k, v) { this.put(k, Object.assign({}, this.docs[k], v)); },
  del(k) { delete this.docs[k]; this.mark(k, 'del'); },
  mark(k, op) { this.dirty[k] = op; this.ver[k] = (this.ver[k] || 0) + 1; this.saveLocal(); clearTimeout(this.t); this.t = setTimeout(() => this.push(), 500); },
  all(prefix) { return Object.keys(this.docs).filter(k => k.startsWith(prefix)).map(k => this.docs[k]); },
  async push() {
    if (!this.col || !this.ready || this.busy) return;
    this.busy = true;
    try {
      for (const k of Object.keys(this.dirty)) {
        const v = this.ver[k];
        if (this.dirty[k] === 'del') await this.col.doc(k).delete(); else if (this.docs[k]) await this.col.doc(k).set(clone(this.docs[k]));
        if (this.ver[k] === v) delete this.dirty[k];
      }
      this.set('synced');
    } catch (e) { this.set(e && (e.code === 'revoked' || e.code === 'not_granted') ? 'local' : 'waiting'); clearTimeout(this.r); this.r = setTimeout(() => this.push(), 15000); }
    this.busy = false; this.saveLocal();
    if (this.status === 'synced' && Object.keys(this.dirty).length) this.push();
  },
  set(s) { if (this.status !== s) { this.status = s; this.onchange && this.onchange('status'); } },
  /* Resolves once we know whether saved data exists elsewhere (or that there is nowhere else to look). */
  connect() {
    if (!window.claude || !window.claude.use) { this.ready = true; if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); return Promise.resolve(); }
    this.set('connecting');
    const use = n => window.claude.use(n).catch(() => null);
    use('assets').then(a => { this.assets = a; }); use('sample').then(a => { this.sample = a; this.onchange && this.onchange('caps'); }); use('downloads').then(a => { this.downloads = a; });
    return new Promise(async done => {
      const timer = setTimeout(() => { this.set('waiting'); done(); }, 10000);
      const [db, user] = await Promise.all([use('db'), use('user')]);
      const id = db && user ? await user.id().catch(() => null) : null;
      if (!id) { clearTimeout(timer); this.ready = true; this.set('local'); return done(); }
      this.col = db.collection('data/users/' + id);
      let first = true;
      this.col.onSnapshot(snap => {
        if (snap.metadata.fromCache) return;
        let changed = false; const seen = {};
        for (const d of snap.docs) {
          seen[d.id] = 1;
          if (this.dirty[d.id] && !(first && this.emptyBoot)) continue;
          const body = JSON.stringify(d.data());
          if (first && this.emptyBoot) delete this.dirty[d.id];
          if (JSON.stringify(this.docs[d.id]) !== body) { this.docs[d.id] = JSON.parse(body); changed = true; }
        }
        for (const k of Object.keys(this.docs)) if (!seen[k] && !this.dirty[k]) { delete this.docs[k]; changed = true; }
        this.saveLocal(); this.ready = true;
        if (first) { first = false; clearTimeout(timer); this.set('synced'); this.push(); done(); }
        if (changed && this.onchange) this.onchange('data');
      }, () => { clearTimeout(timer); this.set('local'); done(); });
    });
  }
};
addEventListener('online', () => Store.push());

/* Progress photos: Claude's asset store when available, otherwise this phone's IndexedDB. */
const Photos = {
  idb() { return new Promise((ok, no) => { const r = indexedDB.open('fit80', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async op(mode, fn) { const d = await this.idb(); return new Promise((ok, no) => { const r = fn(d.transaction('photos', mode).objectStore('photos')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async save(blob, meta) {
    const id = uidNew();
    if (Store.assets) { const a = await Store.assets.upload(blob); Store.put('photo_' + id, { id, asset: a.id, ...meta }); }
    else { await this.op('readwrite', s => s.put(blob, id)); Store.put('photo_' + id, { id, local: 1, ...meta }); }
  },
  async url(p) { if (p.asset) return '/_blob/' + p.asset; const b = await this.op('readonly', s => s.get(p.id)).catch(() => null); return b ? URL.createObjectURL(b) : ''; },
  async remove(p) { if (p.asset && Store.assets) await Store.assets.delete(p.asset); if (p.local) await this.op('readwrite', s => s.delete(p.id)).catch(() => { }); Store.del('photo_' + p.id); }
};

/* ---------- settings ---------- */
const DEFAULTS = { start: null, kg0: 85, goal: 80, waist0: null, hand: 'right', wrist: 'weak', am: '07:00', pm: '18:00', pool: 25, theme: 'dark', sound: true, adj: 0, mode: 'normal' };
const cfg = () => Object.assign({}, DEFAULTS, Store.get('settings'));
const setCfg = o => Store.put('settings', Object.assign(cfg(), o));

const weekNo = date => { const s = cfg().start; return s ? Math.floor(diff(s, date) / 7) + 1 : 1; };
const progWeek = date => clamp(weekNo(date), 1, 12);
const phase = w => PHASES.find(p => w >= p.from && w <= p.to) || PHASES[3];

/* ---------- sessions and planner ---------- */
const sessions = () => Store.all('ses_').sort((a, b) => a.date === b.date ? (a.at || 0) - (b.at || 0) : a.date < b.date ? -1 : 1);
const sessionsOn = d => sessions().filter(s => s.date === d);
const kindOf = t => (ACT[t] || ACT.rest).k;
const TRAIN = ['strength', 'padel', 'swim', 'yoga'];
const isTrain = t => TRAIN.includes(kindOf(t));
const weekSessions = (mon, kind) => sessions().filter(s => s.date >= mon && s.date <= addDays(mon, 6) && (!kind || kindOf(s.t) === kind));

function planFrom(mode, mon) {
  const wk = progWeek(mon);
  return { mode, w: TEMPLATES[mode].w.map(d => d.map(s => { const opt = s.endsWith('?'), t = s.replace('?', ''); const early = t === 'C' && wk < 5; return { t, on: !opt && !early, opt: opt || early }; })) };
}
const planKey = mon => 'plan_' + mon;
const getPlan = mon => clone(Store.get(planKey(mon)) || planFrom(cfg().mode, mon));
const savePlan = (mon, p) => Store.put(planKey(mon), p);
const slotsOn = date => getPlan(monday(date)).w[dow(date)];
const slotTime = (s, i) => s.time || (i ? cfg().pm : cfg().am);

/* Things the plan says to watch for when a week gets moved around. */
function planWarnings(mon) {
  const p = getPlan(mon), wk = progWeek(mon), out = [];
  const act = p.w.map(d => d.filter(s => s.on && isTrain(s.t)));
  const count = k => act.flat().filter(s => kindOf(s.t) === k).length;
  const padel = count('padel'), strength = count('strength');
  if (padel >= 4 && act.flat().some(s => s.t === 'C')) out.push('Four padel games this week. Drop Workout C.');
  if (padel >= 4 && count('swim') > 1) out.push('Four padel games this week. Make one swim easy or skip it.');
  if (!act.some(d => !d.length)) out.push('No full rest day. Free up one day.');
  if (wk < 5 && act.flat().some(s => s.t === 'C')) out.push('Workout C is meant to start in week five.');
  if (strength < 2) out.push('Only ' + (strength || 'no') + ' strength session' + (strength === 1 ? '' : 's') + '. Two are the priority.');
  for (let i = 0; i < 6; i++) if (act[i].some(s => 'AB'.includes(s.t)) && act[i + 1].some(s => 'AB'.includes(s.t))) out.push(`Workouts A and B are back to back on ${DAY3[i]} and ${DAY3[i + 1]}. Leave a day between them.`);
  act.forEach((d, i) => { if (d.length === 2 && kindOf(d[0].t) === 'strength' && kindOf(d[1].t) === 'strength') out.push(`Two strength sessions on ${DAYS[i]}.`); });
  return out;
}

/* ---------- nutrition ---------- */
const TARGET = [2200, 2400, 2600];
function trainCount(date) {
  const done = sessionsOn(date).filter(s => isTrain(s.t)).length;
  if (date < today()) return done;
  return Math.max(done, slotsOn(date).filter(s => s.on && isTrain(s.t) && !s.skip).length);
}
function targets(date) {
  const n = Math.min(2, trainCount(date)), k = TARGET[n] + cfg().adj;
  return { n, k, p: 170, f: 75, c: Math.round((k - 680 - 675) / 4), label: ['Rest day', 'Single training day', 'Double training day'][n] };
}
function foodVals(id, q) { const f = FOOD[id], m = f.u ? q : q / 100; return { k: f.k * m, p: f.p * m, c: f.c * m, f: f.f * m }; }
const sumVals = list => list.reduce((a, v) => ({ k: a.k + v.k, p: a.p + v.p, c: a.c + v.c, f: a.f + v.f }), { k: 0, p: 0, c: 0, f: 0 });
const mealVals = items => sumVals(items.map(([id, q]) => foodVals(id, q)));
const qty = (id, q) => { const f = FOOD[id]; if (!f.u) return `${num(q)} ${f.ml ? 'ml' : 'g'}`; const fr = { .25: '¼', .5: '½', .75: '¾' }, w = Math.floor(q), r = fr[q - w] || ''; return (w || !r ? w : '') + r; };
const itemText = (id, q) => { const f = FOOD[id]; if (!f.u) return `${qty(id, q)} ${f.n.toLowerCase()}`; if (f.u === 'tbsp') return `${qty(id, q)} tbsp ${f.n.toLowerCase()}`; if (f.u === 'slice') return `${qty(id, q)} slice${q > 1 ? 's' : ''} ${f.n.toLowerCase()}`; if (f.u === 'cob') return `${qty(id, q)} ${f.n.toLowerCase()}`; const w = f.u === 'avo' ? 'avocado' : f.u; return `${qty(id, q)} ${w}${q > 1 ? 's' : ''}`; };

/* The day's menu, with lunch and dinner starch scaled so the whole day lands near the calorie target. */
function menuFor(date) {
  const base = clone(MENU[dow(date)]), over = (Store.get('day_' + date) || {}).menu || {}, t = targets(date).k;
  const total = sumVals(base.map(mealVals)).k;
  let carb = 0; [1, 3].forEach(i => base[i].forEach(([id, q]) => { if (FOOD[id].grp === 'carb' && !FOOD[id].u) carb += foodVals(id, q).k; }));
  const fac = carb ? clamp((carb + t - total) / carb, .5, 1.6) : 1;
  [1, 3].forEach(i => { base[i] = base[i].map(([id, q]) => FOOD[id].grp === 'carb' && !FOOD[id].u ? [id, Math.round(q * fac / 10) * 10] : [id, q]); });
  return base.map((m, i) => over[i] ? over[i] : m);
}
function eaten(date) { const d = Store.get('day_' + date) || {}; return sumVals([...Object.values(d.eaten || {}), ...(d.extras || [])]); }
/* Same-group swaps, resized to match protein (protein foods) or calories (everything else). */
function swapsFor(id, q) {
  const f = FOOD[id], v = foodVals(id, q), key = f.grp === 'protein' ? 'p' : 'k';
  return Object.keys(FOOD).filter(x => x !== id && FOOD[x].grp === f.grp).map(x => { const g = FOOD[x], one = g.u ? g[key] : g[key] / 100; let n = f.grp === 'veg' ? g.std : v[key] / one; n = g.u ? Math.max(.5, Math.round(n * 2) / 2) : Math.max(5, Math.round(n / (n < 60 ? 5 : 10)) * (n < 60 ? 5 : 10)); return [x, n]; });
}
function shopping(mon, from) {
  const sum = {};
  for (let i = 0; i < 7; i++) { const d = addDays(mon, i); if (d < from) continue; menuFor(d).flat().forEach(([id, q]) => { sum[id] = (sum[id] || 0) + q; }); }
  const cats = {};
  Object.entries(sum).forEach(([id, q]) => {
    const f = FOOD[id]; let t;
    if (f.u === 'tbsp') t = `${num(q * 15)} ml`; else if (f.u === 'slice') t = `${Math.ceil(q)} slices`; else if (f.u === 'avo') t = `${Math.ceil(q)}`; else if (f.u) t = `${Math.ceil(q)}`;
    else { const g = q * (f.raw || 1), r = g < 200 ? Math.ceil(g / 10) * 10 : Math.ceil(g / 50) * 50; t = r >= 1000 ? `${kgs(r / 1000)} ${f.ml ? 'litres' : 'kg'}` : `${r} ${f.ml ? 'ml' : 'g'}`; if (f.raw) t += f.cat === 'Pantry' ? ' dry' : f.cat === 'Meat and fish' ? ' raw' : ''; }
    (cats[f.cat] = cats[f.cat] || []).push({ id, n: f.n, t });
  });
  return ['Fruit and veg', 'Meat and fish', 'Dairy and eggs', 'Bakery', 'Pantry'].filter(c => cats[c]).map(c => ({ c, items: cats[c].sort((a, b) => a.n < b.n ? -1 : 1) }));
}

/* ---------- strength progression ---------- */
const setsFor = (ex, wk) => wk <= 2 ? Math.min(2, EX[ex].sets) : EX[ex].sets;
const liftLog = ex => sessions().filter(s => s.sets && s.sets[ex] && s.sets[ex].length);
const topSet = (s, ex) => Math.max(...s.sets[ex].map(x => x.w || 0));
function suggest(ex) {
  const e = EX[ex], h = liftLog(ex), last = h[h.length - 1];
  if (!last) return { w: e.kg, why: e.range ? `Trial start: ${e.range.toLowerCase()}. Finish each set with about three reps left.` : 'Focus on clean technique.' };
  const w = topSet(last, ex), sets = last.sets[ex], all = sets.every(x => x.r >= e.hi), short = sets.filter(x => x.r < e.lo).length > sets.length / 2;
  if (!e.step) return { w: 0, why: `Last time: ${sets.map(x => x.r).join(', ')}.` };
  if (last.wrist === 'painful' && e.wrist !== 'none') return { w: Math.max(0, w - e.step), why: 'Your wrist hurt last time, so go lighter or swap this one.' };
  if (short) return { w: Math.max(0, w - e.step), why: `Reps fell short at ${kgs(w)} kg. Drop one step and rebuild.` };
  if (all && last.rir >= 2 && !(last.wrist === 'weak' && e.wrist !== 'none')) {
    if (e.load === 'body' && w === 0 && h.length < 4) return { w: 0, why: 'Comfortable. Stay with bodyweight for a few more sessions first.' };
    return { w: w + e.step, up: 1, why: `You hit every rep at ${kgs(w)} kg with reps to spare. Up one step.` };
  }
  if (all && last.wrist === 'weak') return { w, why: 'All reps done, but your wrist felt weak. Hold this weight.' };
  return { w, why: `Last time: ${sets.map(x => x.r).join(', ')} at ${kgs(w)} kg. Aim for ${e.hi} on every set.` };
}
function records() { const r = {}; sessions().forEach(s => Object.keys(s.sets || {}).forEach(x => { if (!s.sets[x].length || !EX[x]) return; const w = topSet(s, x); if (w > 0) { if (!r[x]) r[x] = { first: w, best: w, date: s.date }; else if (w > r[x].best) { r[x].best = w; r[x].date = s.date; } } })); return r; }

/* ---------- smart coach ---------- */
function coachCtx(date) {
  const mon = monday(date), before = sessions().filter(s => s.date < date), wkS = sessions().filter(s => s.date >= mon && s.date <= date), n = k => wkS.filter(s => kindOf(s.t) === k).length;
  const str = before.filter(s => 'ABC'.includes(s.t)), lastStr = str[str.length - 1], ab = before.filter(s => s.t === 'A' || s.t === 'B');
  let streak = 0; for (let d = addDays(date, -1); before.some(s => s.date === d && isTrain(s.t)); d = addDays(d, -1)) streak++;
  const load = before.filter(s => s.date >= addDays(date, -3)).reduce((a, s) => a + ACT[s.t].load * (s.int === 'hard' ? 1.3 : s.int === 'easy' ? .7 : 1), 0);
  const tm = slotsOn(addDays(date, 1));
  const padelLeft = getPlan(mon).w.reduce((a, d, i) => a + (addDays(mon, i) >= date ? d.filter(s => s.on && s.t === 'padel').length : 0), 0);
  return { week: progWeek(date), strength: n('strength'), swims: n('swim'), padel: Math.max(n('padel'), n('padel') + padelLeft - (sessionsOn(date).some(s => s.t === 'padel') ? 1 : 0)), sinceStrength: lastStr ? diff(lastStr.date, date) : 99, next: ab.length && ab[ab.length - 1].t === 'A' ? 'B' : 'A', streak, load, padelTomorrow: tm.some(s => s.on && s.t === 'padel'), hand: cfg().hand, dow: dow(date) };
}
function coach(q, c) {
  const why = [], tweaks = []; const out = (t, title, text) => ({ t, title, text, why, tweaks });
  if (q.sleep < 6) why.push(`${q.sleep} hours of sleep`); if (q.energy === 'low') why.push('Low energy'); if (q.sore === 'high') why.push('High soreness');
  if (c.streak >= 5) why.push(`${c.streak} training days in a row`); if (c.load >= 10) why.push('Heavy last three days');
  if (q.wrist === 'painful') tweaks.push('Stop any movement that causes sharp pain, swelling, numbness or worsening weakness. If the pain persists, see a physiotherapist or hand therapist.');
  const drained = (q.energy === 'low') + (q.sleep < 6) + (q.sore === 'high') + (c.load >= 10);

  if (c.streak >= 6) return out('rest', 'Full rest day', 'You need at least one full rest day a week and you have earned this one. An easy walk is fine.');
  if (q.padel) {
    if (q.wrist === 'painful') { why.push('Painful wrist'); return out('mobility', 'Skip padel, protect the wrist', c.hand === 'left' ? 'You play with your left hand, so padel would load it directly. Do mobility or an easy walk.' : 'Two-handed backhands and falls load your left wrist. Do mobility or an easy walk instead.'); }
    if (drained >= 2) return out('padel', 'Keep padel social', 'Play at an easy intensity, or cancel if you still feel flat this evening. No weights today.');
    if (c.strength < 2 && c.sinceStrength >= 2 && q.energy !== 'low' && q.sore !== 'high') { why.push('Padel tonight', `${c.strength} of 2 strength sessions done`); tweaks.push('Keep the leg exercises moderate.'); if (q.wrist === 'weak') tweaks.push('Go one step lighter on anything you grip.'); return out('A', 'Kettlebells this morning, padel tonight', 'Workout A is short enough to do both. Leave three reps in reserve on every set.'); }
    why.push('Padel today'); return out('padel', 'Padel is today’s training', 'Save your legs for the match. Warm up well and rehydrate after.');
  }
  if (drained >= 2) return out('walk', 'Recovery day', 'Take an easy walk or some gentle mobility. You will get more from tomorrow’s session.');
  if (q.sore === 'high') return out('mobility', 'Mobility, not weights', 'Your muscles are still repairing. Move gently and come back to strength tomorrow.');
  if (q.wrist === 'painful') { why.push('Painful wrist'); if (c.strength < 2 && c.sinceStrength >= 2) return out('W', 'Wrist-free strength', 'Legs and core only. Nothing in this session needs a grip.'); return out('walk', 'Easy walk', 'Give your wrist a quiet day.'); }
  const tired = q.energy === 'low' || q.sleep < 6;
  if (c.strength < 2 && c.sinceStrength >= 2 && !tired) {
    why.push(`${c.strength} of 2 strength sessions done`, c.sinceStrength > 30 ? 'No strength session logged yet' : `${c.sinceStrength} days since your last strength session`);
    if (q.wrist === 'weak') tweaks.push('Your wrist feels weak: go one step lighter on anything you grip.'); if (c.padelTomorrow) tweaks.push('Padel tomorrow: keep the leg exercises moderate.');
    return out(c.next, c.next === 'A' ? 'Full-body strength: Workout A' : 'Full-body strength: Workout B', c.next === 'A' ? '20 to 30 minutes with kettlebells, at home or at the gym.' : 'Your main muscle-building session, 40 to 50 minutes on the machines.');
  }
  if (c.sinceStrength <= 1) why.push('Strength session within the last day');
  if (c.swims < 2) { why.push(`${c.swims} of 2 swims done`); if (tired) tweaks.push('Cut it to 40 lengths and leave out the intervals.'); return out(c.swims ? 'swimB' : 'swimA', c.swims ? 'Conditioning swim' : 'Endurance swim', tired ? 'Keep it easy from start to finish.' : c.swims ? 'Swim B: 60 lengths with moderate intervals, or the 40-length version.' : 'Swim A: 50 lengths at a comfortable, steady pace.'); }
  if (q.energy === 'high' && c.week >= 5 && c.strength === 2 && c.sinceStrength >= 2 && c.padel < 4) { why.push('High energy', 'Both main strength sessions done'); return out('C', 'Bonus: Workout C', 'A short physique and core session. Stop while you still feel fresh.'); }
  if (c.dow === 5) return out('yoga', 'Heated yoga', 'Rehydrate thoroughly and go easy on extra sauna afterwards.');
  why.push('Main sessions are covered'); return out('mobility', 'Mobility and recovery', 'You are on track. Loosen up, do your wrist work, and enjoy an easy day.');
}

/* ---------- progress ---------- */
const bodyLog = () => Store.all('body_').sort((a, b) => a.date < b.date ? -1 : 1);
function currentKg(date = today()) { const l = bodyLog().filter(b => b.kg && b.date <= date), w = l.filter(b => b.date > addDays(date, -7)); return w.length ? avg(w.map(b => b.kg)) : l.length ? l[l.length - 1].kg : cfg().kg0; }
const currentWaist = () => { const l = bodyLog().filter(b => b.waist); return l.length ? l[l.length - 1].waist : cfg().waist0; };
const trajectory = w => cfg().kg0 + (cfg().goal - cfg().kg0) * clamp(w, 0, 12) / 12;
function weekAverages() { const m = {}; bodyLog().filter(b => b.kg).forEach(b => { const w = weekNo(b.date); (m[w] = m[w] || []).push(b.kg); }); return Object.keys(m).map(Number).sort((a, b) => a - b).map(w => ({ w, kg: avg(m[w]) })); }
function advice() {
  const wk = weekNo(today()), wa = weekAverages(); if (!cfg().start || wk < 1) return { s: 'wait', title: 'Not started yet', text: 'Weigh yourself on the morning you start, then two or three times a week.' };
  if (wk <= 3 || wa.length < 3) return { s: 'wait', title: 'Gathering data', text: 'Log your weight two or three times a week and your waist once a week. After the first three weeks the app checks whether your calories are right.' };
  const last = wa[wa.length - 1], pool = wa.filter(x => last.w - x.w <= 3), first = pool[0], span = Math.max(1, last.w - first.w), rate = (first.kg - last.kg) / span;
  if (pool.length < 2) return { s: 'wait', title: 'A few more weigh-ins needed', text: 'There is a gap in your recent weight log. Weigh in this week and next.' };
  const ws = bodyLog().filter(b => b.waist && weekNo(b.date) >= first.w), waist = ws.length > 1 ? ws[0].waist - ws[ws.length - 1].waist : null;
  const cut = addDays(today(), -28), up = Object.values(records()).filter(r => r.best > r.first && r.date >= cut).length, r1 = Math.abs(rate).toFixed(1);
  const cis = Store.all('day_').filter(d => d.checkin && d.date > addDays(today(), -14)), low = cis.length >= 4 && cis.filter(d => d.checkin.energy === 'low').length / cis.length >= .5;
  if (rate > .6 || (rate > .1 && low)) return { s: 'up', adj: 150, title: low ? 'You look under-fuelled' : 'Losing too fast', text: `You are losing about ${r1} kg a week${low ? ' and reporting low energy often' : ''}. Eat more to protect muscle and padel.` };
  if (rate >= .25) return { s: 'ok', title: 'Right on pace', text: `You are losing about ${r1} kg a week. Keep everything unchanged.` };
  if (waist >= 1 && up) return { s: 'ok', title: 'Recomposition is working', text: `Your weight is steady, but your waist is down ${waist.toFixed(1)} cm and your lifts are up. Continue.` };
  if (rate > .1) return { s: 'ok', title: 'Slow but moving', text: `You are losing about ${r1} kg a week, just under the 0.3 kg target. Tighten up logging before you cut calories.` };
  return { s: 'down', adj: -150, title: rate < -.1 ? 'Weight is creeping up' : 'Weight has stalled', text: 'Your weight has not come down over the last few weeks. The plan suggests trimming your daily average by 150 to 200 kcal.' };
}
const GOALS = [['strength', 'Completed two strength workouts'], ['swim', 'Completed two swimming sessions'], ['padel', 'Played padel'], ['yoga', 'Attended heated yoga'], ['protein', 'Maintained adequate protein intake'], ['rest', 'Had at least one full rest day'], ['sleep', 'Averaged at least seven hours of sleep']];
function weekGoals(mon) {
  const n = k => weekSessions(mon, k).length, days = [...Array(7)].map((_, i) => addDays(mon, i)), rec = days.map(d => Store.get('day_' + d)).filter(Boolean);
  const pr = days.map(d => eaten(d).p).filter(p => p > 40), sl = rec.filter(d => d.checkin && d.checkin.sleep).map(d => d.checkin.sleep), man = (Store.get('week_' + mon) || {}).goals || {};
  const past = days.filter(d => d < today()), any = weekSessions(mon).length > 0;
  const auto = { strength: n('strength') >= 2, swim: n('swim') >= 2, padel: n('padel') >= 1, yoga: n('yoga') >= 1, protein: pr.length >= 3 && avg(pr) >= 155, rest: any && past.some(d => !sessionsOn(d).some(s => isTrain(s.t))), sleep: sl.length >= 3 && avg(sl) >= 7 };
  const note = { strength: `${n('strength')} of 2`, swim: `${n('swim')} of 2`, padel: `${n('padel')} played`, yoga: `${n('yoga')} of 1`, protein: pr.length ? `${Math.round(avg(pr))} g average` : 'Log meals', rest: '', sleep: sl.length ? `${avg(sl).toFixed(1)} h average` : 'Check in daily' };
  return GOALS.map(([id, t]) => ({ id, t, done: id in man ? man[id] : auto[id], note: note[id] }));
}

/* ---------- calendar export ---------- */
function makeICS(fromMon, weeks) {
  const z = s => s.replace(/[-:]/g, ''), e = s => s.replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n'), out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FIT80//EN', 'CALSCALE:GREGORIAN'], stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const ev = (id, date, time, mins, title, desc) => { const d = parse(date), [h, m] = time.split(':').map(Number); d.setHours(h, m + mins, 0, 0); const end = z(iso(d)) + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00'; out.push('BEGIN:VEVENT', `UID:${id}@fit80`, `DTSTAMP:${stamp}`, `DTSTART:${z(date)}T${z(time)}00`, `DTEND:${end}`, `SUMMARY:${e(title)}`, `DESCRIPTION:${e(desc)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${e(title)}`, 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT'); };
  for (let w = 0; w < weeks; w++) { const mon = addDays(fromMon, w * 7); getPlan(mon).w.forEach((d, i) => d.forEach((s, j) => { if (!s.on || s.t === 'rest') return; const a = ACT[s.t], W = WORKOUTS[s.t]; ev(`${mon}-${i}-${j}`, addDays(mon, i), slotTime(s, j), a.est, 'FIT80: ' + a.n, W ? W.long + '\n' + W.ex.map(x => EX[x].n).join('\n') : a.n); })); ev(`${mon}-checkin`, addDays(mon, 6), '09:00', 10, 'FIT80: weekly check-in', 'Weight, waist and weekly goals'); }
  out.push('END:VCALENDAR'); return out.map(l => l.replace(/(.{70})(?=.)/gu, '$1\r\n ')).join('\r\n');
}
