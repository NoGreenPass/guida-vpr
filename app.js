// Guida progetto VPR: the shared guide of the four-person AML project.
// The site is static. Accounts and working data live in Firebase (Authentication + Cloud Firestore);
// the catalog (roles, 80 tasks, 12 candidates, contracts, gates) lives in catalog.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, query, orderBy, limit, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './config.js?v=2';
import * as K from './catalog.js?v=2';

const dict = o => Object.assign(Object.create(null), o || {});
const byId = list => dict(Object.fromEntries(list.map(x => [x.id, x])));

/* ------------------------------------------------------------ catalog */
const ROLES = K.ROLES, R = byId(ROLES);
const TASKS = K.TASKS, EXT = K.EXT, ALL = TASKS.concat(EXT), TD = byId(ALL);
const MSL = K.MILESTONES, MSD = byId(MSL), GATES = MSL.filter(m => m.kind === 'gate'), STATIONS = MSL.filter(m => m.station);
const CL = byId(K.CHECKLISTS), CD = byId(K.CONTRACTS), MD = byId(K.MODELS), BD = byId(K.BENCHES);
const FINAL_TESTS = ['P1.17', 'P2.22', 'P3.16', 'P4.18'];
const MS_ORDER = ['g0', 'int', 'pilot', 'g1', 'g2', 'g3'];
const KINDS = dict({ confronto: 'Confronto', controllo: 'Controllo', blocco: 'Mi blocca' });
const ST = dict({ not_started: 'Not Started', in_progress: 'In Progress', blocked: 'Blocked', in_review: 'In Review', done: 'Done' });
const LEG = dict(Object.fromEntries(K.LEGACY.map(([id, r, t]) => [id, { id, r, t }])));
const SURE_FROM = dict();
Object.entries(K.LEGACY_MAP).forEach(([old, m]) => { if (m.sure) SURE_FROM[m.sure] = old; });
const EXTRA_GATE = dict({ g0: 'g0', ic: 'int', g1: 'g1', g2: 'g2', g3: 'g3', sub: 'sub' });
const DEPS = dict();
ALL.forEach(t => t.prereq.forEach(p => { if (TD[p]) (DEPS[p] = DEPS[p] || []).push(t.id); }));
const ownersOf = t => t.owner ? [t.owner] : t.owners;

/* ------------------------------------------------------------ helpers */
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const str = v => typeof v === 'string' ? v : '';
const local = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* only a per-viewer convenience */ } },
};
const MON = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MONL = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
// Plan dates are calendar dates in Europe/Rome, whatever the device's time zone.
const romeISO = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const isoT = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const dayDiff = iso => Math.round((isoT(iso) - isoT(romeISO())) / 864e5);
const dS = iso => { const [, m, d] = iso.split('-').map(Number); return d + ' ' + MON[m - 1]; };
const dL = iso => { const [, m, d] = iso.split('-').map(Number); return d + ' ' + MONL[m - 1]; };
const hm = t => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: 'numeric', minute: '2-digit' }).format(new Date(t));
const rel = n => n === 0 ? 'oggi' : n === 1 ? 'domani' : n === -1 ? 'ieri' : n > 1 ? 'tra ' + n + ' giorni' : (-n) + ' giorni fa';
function ago(t) {
  if (!(typeof t === 'number' && t > 0)) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'adesso';
  if (s < 3600) return Math.floor(s / 60) + ' min fa';
  const n = dayDiff(romeISO(t));
  if (n === 0) return 'oggi alle ' + hm(t);
  if (n === -1) return 'ieri alle ' + hm(t);
  return dL(romeISO(t));
}
const num = v => typeof v === 'number' && isFinite(v) ? v.toLocaleString('it-IT', { maximumFractionDigits: 2 }) : '—';
const roleColor = id => R[id] ? 'var(--' + id + ')' : 'var(--all)';
const who = rid => R[rid] ? 'Persona ' + R[rid].n : 'Qualcuno';
const safeUrl = u => /^https:\/\/[^\s"'<>]+$/i.test(str(u).trim()) ? str(u).trim() : '';
let toastTimer = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3600); }

/* ------------------------------------------------------------ state */
const S = { phase: 'loading', user: null, uid: null, email: '', myName: '', errMsg: '', roles: dict(), tasks: dict(), extra: [], reqs: [], cfg: dict(), got: new Set(), seen: new Set(), slow: false, busy: new Set() };
let myRole = null;
let browsing = local.get('vpr-browse') === '1';
const ui = { f: { role: 'all', phase: 'all', status: 'all', ready: false, contract: '' }, reqFilter: 'open',
  draft: { to: '', kind: 'confronto', text: '', task: '' }, extra: { t: '', r: '', g: 'g1' }, replies: dict(), work: dict(), msForm: dict(), fz: dict(),
  res: { model: 'zs', split: 'val', bench: 'sfxs' }, resDraft: dict(), extWhy: null, extSplit: null, flags: dict(), pending: false, choosing: false, prevRole: null, confirm: '', scrollTo: '',
  auth: { mode: local.get('vpr-account') ? 'login' : 'register', email: '', name: '', code: '', err: '', info: '', busy: false }, reg: null, joinErr: '' };
const want = dict();
const unsubs = [];
let fb = null;

const cfg = id => S.cfg[id] || null;
const plan = () => cfg('plan') || {};
const extChoice = () => { const e = plan().ext; return K.EXT_OPTIONS.some(o => o.id === e) ? e : ''; };
const ext64Active = () => extChoice() === '6.4' && plan().extConfirmed === true;
const msRec = id => cfg('ms-' + id) || {};
const msClosed = id => msRec(id).closed === true;
const canWrite = () => S.phase === 'ready' && !!fb;
const holder = rid => { const d = S.roles[rid]; return d && typeof d.name === 'string' ? d.name.trim().slice(0, 40) : ''; };
const myRoleOf = () => S.uid ? Object.keys(R).find(k => S.roles[k] && S.roles[k].uid === S.uid) || null : null;
const isCand = t => !!t.candidate && !ext64Active();

/* A task's working record: its own document, or (read-only) the state of the old ID it surely replaces. */
const normStatus = d => d && typeof d.status === 'string' && ST[d.status] ? d.status : d && d.s === 2 ? 'done' : d && d.s === 1 ? 'in_progress' : 'not_started';
function rec(id) {
  if (S.tasks[id]) return S.tasks[id];
  const old = SURE_FROM[id];
  if (old && S.tasks[old] && normStatus(S.tasks[old]) !== 'not_started') { const l = S.tasks[old]; return { status: normStatus(l), by: l.by, at: l.at, derived: old }; }
  return null;
}
const status = id => normStatus(rec(id));
const isDone = id => status(id) === 'done';
const doneCount = list => list.filter(t => isDone(t.id)).length;
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const nDone = n => n === 1 ? '1 scheda Done' : n + ' schede Done';
const ofRole = rid => TASKS.filter(t => t.owner === rid);
const openFor = rid => S.reqs.filter(q => q.status !== 'done' && (q.to === rid || q.to === 'all') && q.from !== rid);
function openOnTask() { const m = dict(); S.reqs.forEach(q => { if (q.status !== 'done' && typeof q.task === 'string' && q.task) { const k = (K.LEGACY_MAP[q.task] || {}).sure || q.task; m[k] = (m[k] || 0) + 1; } }); return m; }

function prereqInfo(tok) {
  if (tok.startsWith('ms:')) { const m = MSD[tok.slice(3)]; return { ok: msClosed(m.id), label: m.name, href: '#roadmap' }; }
  if (tok === 'ext64') return { ok: ext64Active(), label: 'Conferma 6.4', href: '#estensione' };
  const t = TD[tok];
  return { ok: isDone(tok), label: tok, title: t ? t.title : '', href: '#scheda-' + tok, task: true };
}
function readiness(t) { const miss = t.prereq.map(prereqInfo).filter(p => !p.ok); return { ready: !miss.length, miss }; }
function pretest() { return { freeze: msClosed('freeze'), ext: !!extChoice() && isDone('P3.15') }; }
function doneBlockers(t) {
  const r = rec(t.id) || {}, crit = Array.isArray(r.crit) ? r.crit : [], out = [];
  const open = t.criteria.filter((_, i) => !crit[i]).length, w = ui.work[t.id] || {};
  if (open) out.push(open === 1 ? 'manca un criterio da spuntare' : 'mancano ' + open + ' criteri da spuntare');
  if (!str(w.ev != null ? w.ev : r.evidence).trim()) out.push('scrivi l’evidenza della verifica');
  const rd = readiness(t);
  if (!rd.ready) out.push('prerequisiti aperti: ' + rd.miss.map(m => m.label).join(', '));
  if (FINAL_TESTS.includes(t.id)) { const p = pretest(); if (!p.freeze) out.push('il Freeze baseline non è chiuso'); if (!p.ext) out.push('la scelta dell’estensione non è registrata (P3.15)'); }
  return out;
}

/* Gates: the PLAN's own requirements block the closure; other tasks aimed at the same date are shown, not required. */
function msNeeds(m) {
  const tasks = m.id === 'g3' ? (ext64Active() ? EXT.map(t => t.id) : []) : (m.requires || []).slice();
  const target = m.id === 'g3' ? [] : TASKS.filter(t => (t.ms === m.id || (m.id === 'g1' && t.ms === 'pilot')) && !tasks.includes(t.id)).map(t => t.id);
  const checks = (m.checklists || []).flatMap(c => CL[c].items.map(i => i.id));
  const models = m.id === 'freeze' ? K.MODELS.map(x => x.id) : [];
  return { tasks, target, prev: m.after || '', checks, models };
}
function msState(m) {
  const n = msNeeds(m);
  const openTasks = n.tasks.filter(id => !isDone(id));
  const openChecks = n.checks.filter(id => !(cfg('ck-' + id) || {}).done);
  const openModels = n.models.filter(id => !(cfg('fz-' + id) || {}).verified);
  const prevOk = !n.prev || msClosed(n.prev);
  const total = n.tasks.length + n.checks.length + n.models.length, open = openTasks.length + openChecks.length + openModels.length;
  return { n, openTasks, openChecks, openModels, prevOk, total, open, ready: !open && prevOk, closed: msClosed(m.id) };
}
const nextGate = () => GATES.find(g => !msClosed(g.id)) || GATES[GATES.length - 1];

/* Firestore, behind the small surface the views use */
const D = {
  doc(path) {
    const ref = doc(fb.fs, path);
    return {
      set: d => setDoc(ref, d), merge: d => setDoc(ref, d, { merge: true }), update: d => updateDoc(ref, d), delete: () => deleteDoc(ref),
      onSnapshot: (next, err) => onSnapshot(ref, s => next({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata }), err),
    };
  },
  collection(path) {
    const ref = collection(fb.fs, path);
    const wrap = q => ({ orderBy: (f, dir) => wrap(query(q, orderBy(f, dir))), limit: n => wrap(query(q, limit(n))), onSnapshot: (next, err) => onSnapshot(q, next, err) });
    return Object.assign(wrap(ref), { add: d => addDoc(ref, d) });
  },
};

/* ------------------------------------------------------------ routing and frame */
const route = () => { const h = (location.hash || '').slice(1) || 'mappa'; return h === 'checklist' ? 'schede' : h === 'piano' ? 'roadmap' : h; };
const pickShowing = () => S.phase === 'ready' && route() === 'mappa' && (ui.choosing || (!myRole && !browsing));
const TABS = [['mappa', 'Mappa'], ['schede', 'Schede'], ['roadmap', 'Roadmap'], ['contratti', 'Contratti'], ['esperimenti', 'Esperimenti'], ['estensione', 'Estensione'], ['richieste', 'Richieste']];
function tabOf(r) { if (r.startsWith('scheda-EXT')) return 'estensione'; if (r.startsWith('scheda-')) return 'schede'; if (r.startsWith('g-')) return 'roadmap'; return r; }
function renderFrame() {
  const ready = S.phase === 'ready', r = tabOf(route()), mine = ready && myRole ? openFor(myRole).length : 0;
  $('#nav').hidden = !ready;
  $('#nav').innerHTML = ready ? TABS.map(([id, label]) => '<a href="#' + id + '"' + (r === id ? ' aria-current="page"' : '') +
    (id === 'richieste' && mine ? ' aria-label="Richieste, ' + mine + ' aperte per te">' + label + '<span class="badge">' + mine + '</span>' : '>' + label) + '</a>').join('') : '';
  if (!ready) $('#me').innerHTML = '';
  else if (myRole) {
    const ro = R[myRole];
    $('#me').innerHTML = '<a href="#ruolo-' + ro.n + '" title="La tua pagina"><span class="dot" style="--c:var(--' + ro.id + ')">' + ro.n + '</span>' + esc(holder(myRole) || 'Persona ' + ro.n) + '</a>';
  } else $('#me').innerHTML = pickShowing() ? '' : '<button class="btn ghost" data-act="change-role">Scegli il tuo ruolo</button>';
  $('#notice').innerHTML = ready && S.slow ? '<div class="band" style="padding-block:10px 0"><p class="notice">I dati non arrivano: controlla la connessione. Quello che vedi potrebbe non essere aggiornato.</p></div>' : '';
  $('#foot').innerHTML = S.user ? '<div class="wrap"><p class="row"><span>Sei entrato come <b>' + esc(S.email) + '</b>.</span><button class="link inl" data-act="logout">Esci</button>' +
    (ready ? '<button class="link inl" data-act="export">Scarica una copia dei dati</button>' : '') + '</p><p style="margin-top:6px">Catalogo: ' + esc(K.CATALOG_VERSION) + '.</p></div>' : '';
  document.title = (mine ? '(' + mine + ') ' : '') + 'Guida progetto VPR';
  try {
    if (mine && navigator.setAppBadge) navigator.setAppBadge(mine).catch(() => {});
    else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (e) { /* the icon badge is a nicety */ }
}
function render(force) {
  if (!force && isTyping()) { ui.pending = true; return; }
  ui.pending = false;
  myRole = ui.choosing ? null : myRoleOf();
  const fk = focusKey();
  ui.flags = openOnTask();
  renderFrame();
  const r = route(), app = $('#app');
  if (S.phase === 'signedOut') app.innerHTML = viewAuth();
  else if (S.phase === 'joining') app.innerHTML = viewJoin();
  else if (S.phase === 'error') app.innerHTML = viewError();
  else if (S.phase === 'unconfigured') app.innerHTML = viewMessage('Il sito non è ancora collegato al database', 'Manca la configurazione di Firebase: chi gestisce il sito deve completarla.');
  else if (S.phase !== 'ready' || !S.seen.has('roles')) app.innerHTML = viewMessage('', 'Caricamento…');
  else if (pickShowing()) app.innerHTML = viewPick();
  else if (r === 'schede') app.innerHTML = viewCatalog();
  else if (r.startsWith('scheda-')) app.innerHTML = viewTask(TD[r.slice(7)] || TD[(K.LEGACY_MAP[r.slice(7)] || {}).sure]);
  else if (r === 'roadmap' || r.startsWith('g-')) app.innerHTML = viewRoadmap();
  else if (r === 'contratti') app.innerHTML = viewContracts();
  else if (r === 'esperimenti') app.innerHTML = viewExperiments();
  else if (r === 'estensione') app.innerHTML = viewExtension();
  else if (r === 'richieste') app.innerHTML = viewRequests();
  else if (/^ruolo-[1-4]$/.test(r)) app.innerHTML = viewRole(ROLES[+r.slice(6) - 1]);
  else app.innerHTML = viewHome();
  mountMap();
  if (fk) { const el = [...document.querySelectorAll('#app [data-act], #me [data-act]')].find(e => keyOf(e) === fk); if (el) el.focus({ preventScroll: true }); }
  if (ui.scrollTo) { const el = document.getElementById(ui.scrollTo); if (el) { ui.scrollTo = ''; el.scrollIntoView({ block: 'start' }); } }
}
function keyOf(e) { const d = e.dataset; return [d.act, d.id || d.role || d.f || d.to || d.kind || d.v || '', d.i || ''].join('|'); }
function focusKey() { const a = document.activeElement; return a && a !== document.body && a.dataset && a.dataset.act ? keyOf(a) : null; }
function isTyping() { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && !!a.closest('#app'); }
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pending && !isTyping()) render(); }, 250));
window.addEventListener('hashchange', () => {
  if (ui.choosing && route() !== 'mappa') { ui.choosing = false; ui.confirm = ''; ui.prevRole = null; }
  window.scrollTo(0, 0);
  ui.scrollTo = route().startsWith('g-') ? route() : '';
  render(true);
});

/* ------------------------------------------------------------ small pieces */
function sdot(t, s) { return '<span class="sdot s-' + (isCand(t) ? 'cand' : s) + '" style="--c:' + roleColor(ownersOf(t)[0]) + '"></span>'; }
function pill(t, s) { return isCand(t) ? '<span class="pill p-cand">Candidata</span>' : '<span class="pill p-' + s + '">' + ST[s] + '</span>'; }
function due(t) { return t.end || t.date; }
function isLate(t, s) { return s !== 'done' && !isCand(t) && dayDiff(due(t)) < 0; }
function taskLine(t) {
  const s = status(t.id), rd = readiness(t), late = isLate(t, s), open = ui.flags[t.id] || 0;
  return '<a class="trow" href="#scheda-' + t.id + '">' + sdot(t, s) + '<span class="tb"><span class="tt"><span class="tid">' + t.id + '</span>' + esc(t.title) + '</span><span class="tm">' +
    '<span>' + ownersOf(t).map(o => R[o].code).join(', ') + '</span><span' + (late ? ' class="late"' : '') + '>' + (late ? 'scaduta il ' : '') + (t.end ? dS(t.date) + '–' + dS(t.end) : dS(t.date)) + '</span>' +
    (t.contracts.length ? '<span>' + t.contracts.join(' ') + '</span>' : '') +
    (s !== 'done' && !isCand(t) ? (rd.ready ? '<span class="ready">pronta</span>' : '<span>in attesa di ' + esc(rd.miss.map(m => m.label).join(', ')) + '</span>') : '') +
    (open ? '<span class="late">' + (open === 1 ? '1 richiesta aperta' : open + ' richieste aperte') + '</span>' : '') +
    pill(t, s) + '</span></span></a>';
}
function idChip(id) { const t = TD[id]; if (!t) return ''; return '<a href="#scheda-' + id + '" title="' + esc(t.title + ': ' + (isCand(t) ? 'candidata' : ST[status(id)])) + '">' + sdot(t, status(id)) + id + '</a>'; }
function mini(s) {
  return '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/>' +
    (s === 2 ? '<circle cx="8" cy="8" r="6" fill="var(--ink)"/>' : s === 1 ? '<path d="M2 8a6 6 0 0 1 12 0z" fill="var(--ink)"/>' : '') + '</svg>';
}
function miniDashed() {
  return '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5" stroke-dasharray="3 3"/></svg>';
}
function taskName(id) {
  if (TD[id]) return id + ' ' + TD[id].title;
  const sure = (K.LEGACY_MAP[id] || {}).sure;
  if (sure) return sure + ' ' + TD[sure].title;
  if (LEG[id]) return LEG[id].t + ' (catalogo precedente)';
  const x = S.extra.find(e => e.id === id);
  return x ? x.t : '';
}

/* ------------------------------------------------------------ home: the route map */
function viewHome() {
  const done = doneCount(TASKS), g = nextGate(), n = dayDiff(g.date);
  const lead = 'Prossima tappa: <b>' + esc(g.name) + '</b>, ' + (n >= 0 ? rel(n) + ' (' + dL(g.date) + ')' : 'prevista il ' + dL(g.date) + ', non ancora chiusa') + '.';
  const s1 = TASKS.filter(t => t.phase === 1), s2 = TASKS.filter(t => t.phase === 2);
  const roles = ROLES.map(r => {
    const list = ofRole(r.id), d = doneCount(list), p = pct(d, list.length), open = openFor(r.id).length, h = holder(r.id);
    return '<a class="rcard" href="#ruolo-' + r.n + '" style="--c:var(--' + r.id + ')">' + (open ? '<span class="badge" title="Richieste aperte">' + open + '</span>' : '') +
      '<span class="num">' + r.n + '</span><span class="rt">' + esc(r.title) + '</span><span class="rw">' + (h ? '<b>' + esc(h) + '</b>' : 'Ruolo libero') + (myRole === r.id ? ', sei tu' : '') + '</span>' +
      '<span class="bar"><i style="width:' + p + '%"></i></span><span class="rm">' + d + ' di ' + list.length + ' schede, ' + p + '%</span></a>';
  }).join('');
  const dueList = ALL.filter(t => !isCand(t) && !isDone(t.id) && dayDiff(due(t)) <= 2).sort((a, b) => due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : a.id < b.id ? -1 : 1);
  const late = dueList.filter(t => dayDiff(due(t)) < 0).length;
  const open = S.reqs.filter(q => q.status !== 'done');
  const gates = GATES.map(x => {
    const s = msState(x), nn = dayDiff(x.date);
    return '<a class="gate' + (x === g ? ' next' : '') + '" href="#g-' + x.id + '"><p><b>' + esc(x.name) + '</b><span class="gd">' + esc(x.dateLabel || dS(x.date)) + (nn >= 0 && nn <= 7 && !s.closed ? ', ' + rel(nn) : '') + '</span></p>' +
      '<span class="gp">' + (s.closed ? 'Chiuso' : s.total ? (s.total - s.open) + ' di ' + s.total : s.ready ? 'Pronto' : 'Aperto') + '</span><p class="ge">' + esc(x.out) + '</p></a>';
  }).join('');
  return '<section class="band"><div class="wrap"><h1>Guida al progetto VPR</h1>' +
    '<p class="lede">' + lead + ' Il progetto è al <b>' + pct(done, TASKS.length) + '%</b>: ' + nDone(done) + ' su ' + TASKS.length + '.</p>' +
    '<div class="stats"><div><b>' + doneCount(s1) + ' / ' + s1.length + '</b><span>Step 1, 2 – 9 dic</span></div><div><b>' + doneCount(s2) + ' / ' + s2.length + '</b><span>Step 2, 10 – 20 dic</span></div>' +
    '<div><b>' + (ext64Active() ? doneCount(EXT) + ' / ' + EXT.length : EXT.length) + '</b><span>' + (ext64Active() ? 'Estensione 6.4' : 'Candidate 6.4, fuori dal conteggio') + '</span></div>' +
    (late ? '<div><b class="late">' + late + '</b><span>schede scadute</span></div>' : '') + '</div>' +
    '<div class="fig" id="map" role="img" aria-label="Mappa del progetto: i quattro ruoli attraverso i gate del piano, fino alla consegna del 14 gennaio"></div>' +
    '<p class="legend"><span>' + mini(2) + 'tappa completata</span><span>' + mini(1) + 'in corso</span><span>' + mini(0) + 'da iniziare</span><span>' + miniDashed() + 'nessuna scheda con questo target</span><span>Tocca una linea per aprire il ruolo.</span></p></div></section>' +
    '<section class="band" style="padding-top:0"><div class="wrap"><h2>I quattro ruoli</h2><div class="roles">' + roles + '</div></div></section>' +
    '<section class="band" style="padding-top:0"><div class="cols"><div>' +
    '<h2>Scadenze vicine</h2>' + (dueList.length ? '<div class="trows">' + dueList.slice(0, 8).map(taskLine).join('') + '</div>' + (dueList.length > 8 ? '<p style="margin-top:8px"><a href="#schede">Tutte le schede</a></p>' : '') : '<p class="empty">Nessuna scheda in scadenza nei prossimi due giorni.</p>') +
    '<h2 style="margin-top:28px">Richieste aperte</h2>' +
    (open.length ? '<div class="list">' + open.slice(0, 4).map(q => reqCard(q, true)).join('') + '</div><p style="margin-top:10px"><a href="#richieste">' + (open.length > 4 ? 'Tutte le ' + open.length + ' richieste aperte' : 'Vai alle richieste') + '</a></p>'
      : '<p class="empty">Nessuna richiesta aperta. Se ti serve un confronto con un altro ruolo, scrivila in <a href="#richieste">Richieste</a>: arriva nella sua pagina.</p>') +
    '</div><div><h2>I gate</h2>' + gates + '<p class="note" style="margin-top:10px">Date del piano AML 2026-27. I gate si chiudono con evidenze sul lavoro svolto, nella <a href="#roadmap">Roadmap</a>.</p></div></div></section>';
}
let mapObs = null;
function mountMap() {
  if (mapObs) { mapObs.disconnect(); mapObs = null; }
  const box = $('#map');
  if (!box) return;
  let lastW = 0;
  const draw = () => {
    const W = Math.round(box.clientWidth);
    if (!W || W === lastW) return;
    lastW = W;
    const ST_ = STATIONS.map(m => Object.assign({ t: isoT(m.date) }, m));
    const vertical = W < 700, today = isoT(romeISO()), first = ST_[0].t - 3 * 864e5;
    const segPos = t => {
      if (t <= first) return 0;
      if (t < ST_[0].t) return (t - first) / (ST_[0].t - first);
      for (let i = 0; i < ST_.length - 1; i++) if (t < ST_[i + 1].t) return 1 + i + (t - ST_[i].t) / (ST_[i + 1].t - ST_[i].t);
      return ST_.length;
    };
    const stState = (rid, sid) => {
      const l = sid === 'g3' ? (ext64Active() ? EXT.filter(t => t.owners.includes(rid)) : []) : TASKS.filter(t => t.owner === rid && (t.ms === sid || (sid === 'g1' && t.ms === 'pilot')));
      if (!l.length) return -1;
      const d = doneCount(l);
      return d === l.length ? 2 : (d || l.some(t => status(t.id) !== 'not_started')) ? 1 : 0;
    };
    const station = (x, y, s, rid, r) => {
      const c = 'var(--' + rid + ')';
      return '<g class="stn" data-role="' + rid + '" style="cursor:pointer"><circle cx="' + x + '" cy="' + y + '" r="' + (r + 7) + '" fill="transparent"/><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="var(--bg)" stroke="' + c + '" stroke-width="4"' + (s < 0 ? ' stroke-dasharray="3 3"' : '') + '/>' +
        (s === 2 ? '<circle cx="' + x + '" cy="' + y + '" r="' + (r - 1) + '" fill="' + c + '"/>' : s === 1 ? '<path d="M' + (x - r + 2) + ' ' + y + 'a' + (r - 2) + ' ' + (r - 2) + ' 0 0 1 ' + (2 * r - 4) + ' 0z" fill="' + c + '"/>' : '') + '</g>';
    };
    let H, out = '';
    if (!vertical) {
      const L = 206, Rm = 34, top = 64, gap = 46, rad = 9;
      H = top + gap * 3 + 46;
      const step = (W - L - Rm - 40) / (ST_.length - 1), xAt = p => p <= 1 ? L + 40 * p : L + 40 + (p - 1) * step;
      ST_.forEach((g, i) => {
        const x = xAt(i + 1), last = i === ST_.length - 1, anchor = last ? 'end' : i === 0 ? 'start' : 'middle', lx = last ? x + 10 : i === 0 ? x - 10 : x;
        out += '<line x1="' + x + '" x2="' + x + '" y1="' + (top - 16) + '" y2="' + (top + gap * 3 + 14) + '" stroke="var(--line)" stroke-width="2"/>' +
          '<text x="' + lx + '" y="18" text-anchor="' + anchor + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(g.station) + '</text>' +
          '<text x="' + lx + '" y="36" text-anchor="' + anchor + '" font-size="13" fill="var(--ink2)">' + dS(g.date) + '</text>';
      });
      ROLES.forEach((r, j) => {
        const y = top + j * gap, c = 'var(--' + r.id + ')';
        out += '<g class="stn" data-role="' + r.id + '" style="cursor:pointer"><circle cx="16" cy="' + y + '" r="13" fill="' + c + '"/><text x="16" y="' + (y + 5) + '" text-anchor="middle" font-weight="800" font-size="14" fill="var(--on)">' + r.n + '</text>' +
          '<text x="38" y="' + (y - 2) + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(r.short) + '</text><text x="38" y="' + (y + 15) + '" font-size="13" fill="var(--ink2)">' + esc(trunc(holder(r.id) || 'ruolo libero', 20)) + '</text></g>' +
          '<line x1="' + L + '" x2="' + xAt(ST_.length) + '" y1="' + y + '" y2="' + y + '" stroke="' + c + '" stroke-width="7" stroke-linecap="round"/>';
        ST_.forEach((g, i) => { out += station(xAt(i + 1), y, stState(r.id, g.id), r.id, rad); });
      });
      const tx = xAt(segPos(today));
      out += '<line x1="' + tx + '" x2="' + tx + '" y1="' + (top - 18) + '" y2="' + (top + gap * 3 + 18) + '" stroke="var(--alert)" stroke-width="2.5"/>' +
        '<text x="' + tx + '" y="' + (top + gap * 3 + 36) + '" text-anchor="middle" font-weight="800" font-size="13" fill="var(--alert)">Oggi, ' + dS(romeISO()) + '</text>';
    } else {
      const L = 118, top = 52, rowGap = 62, rad = 9;
      H = top + 40 + rowGap * (ST_.length - 1) + 40;
      const colW = (W - L - 22) / 4, xOf = j => L + colW * (j + .5), yAt = p => p <= 1 ? top + 40 * p : top + 40 + (p - 1) * rowGap;
      ROLES.forEach((r, j) => {
        const x = xOf(j), c = 'var(--' + r.id + ')';
        out += '<g class="stn" data-role="' + r.id + '" style="cursor:pointer"><circle cx="' + x + '" cy="16" r="14" fill="' + c + '"/><text x="' + x + '" y="21" text-anchor="middle" font-weight="800" font-size="15" fill="var(--on)">' + r.n + '</text></g>' +
          '<line x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + yAt(ST_.length) + '" stroke="' + c + '" stroke-width="7" stroke-linecap="round"/>';
      });
      ST_.forEach((g, i) => {
        const y = yAt(i + 1);
        out += '<line x1="' + (L - 6) + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '" stroke="var(--line)" stroke-width="2"/>' +
          '<text x="0" y="' + (y - 3) + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(g.station) + '</text><text x="0" y="' + (y + 14) + '" font-size="13" fill="var(--ink2)">' + dS(g.date) + '</text>';
        ROLES.forEach((r, j) => { out += station(xOf(j), y, stState(r.id, g.id), r.id, rad); });
      });
      const ty = yAt(segPos(today));
      out += '<line x1="' + (L - 6) + '" x2="' + (W - 2) + '" y1="' + ty + '" y2="' + ty + '" stroke="var(--alert)" stroke-width="2.5"/>' +
        '<text x="' + (W - 2) + '" y="' + (ty - 6) + '" text-anchor="end" font-weight="800" font-size="13" fill="var(--alert)" stroke="var(--bg)" stroke-width="4" paint-order="stroke">Oggi</text>';
    }
    box.style.height = H + 'px';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="Overpass, system-ui, sans-serif">' + out + '</svg>';
  };
  mapObs = new ResizeObserver(draw);
  mapObs.observe(box);
  draw();
}

/* ------------------------------------------------------------ the catalog of tasks */
function viewCatalog() {
  const f = ui.f, done = doneCount(TASKS);
  const shown = TASKS.filter(t => (f.role === 'all' || t.owner === f.role) && (f.phase === 'all' || String(t.phase) === f.phase) &&
    (f.status === 'all' || status(t.id) === f.status) && (!f.ready || (status(t.id) !== 'done' && readiness(t).ready)) && (!f.contract || t.contracts.includes(f.contract)));
  const cells = MS_ORDER.map(ms => TASKS.filter(t => t.ms === ms).map(t => '<a class="s-' + status(t.id) + '" style="--c:' + roleColor(t.owner) + '" href="#scheda-' + t.id + '" title="' + esc(t.id + ' ' + t.title + ': ' + ST[status(t.id)]) + '"></a>').join('')).filter(Boolean).join('<i></i>');
  const chip = (key, v, label, dotRole) => '<button class="chip" data-act="filt" data-f="' + key + '" data-v="' + v + '" aria-pressed="' + (String(f[key]) === v) + '">' + (dotRole ? '<span class="dot sm" style="--c:var(--' + dotRole + ')">' + R[dotRole].n + '</span>' : '') + label + '</button>';
  const counts = dict(); TASKS.forEach(t => { const s = status(t.id); counts[s] = (counts[s] || 0) + 1; });
  const groups = MS_ORDER.map(ms => {
    const l = shown.filter(t => t.ms === ms);
    if (!l.length) return '';
    const m = MSD[ms];
    return '<div class="cg"><h2>' + esc(m.name) + ' <small>' + (m.end ? dS(m.date) + '–' + dS(m.end) : dL(m.date)) + ', target delle schede</small><em>' + doneCount(l) + ' di ' + l.length + '</em></h2><div class="trows">' + l.map(taskLine).join('') + '</div></div>';
  }).join('');
  return '<section class="band"><div class="wrap"><h1>Schede del progetto</h1>' +
    '<div class="total"><b>' + pct(done, TASKS.length) + '%</b><p>' + nDone(done) + ' su ' + TASKS.length + ' (50 di Step 1 e 30 di Step 2). ' + Object.keys(ST).filter(k => counts[k] && k !== 'done').map(k => counts[k] + ' ' + ST[k]).join(', ') + '. Le 12 candidate della 6.4 sono contate a parte, in <a href="#estensione">Estensione</a>.</p></div>' +
    '<div class="cells">' + cells + '</div>' +
    '<div class="filters">' +
    '<div class="chips">' + chip('role', 'all', 'Tutti i ruoli') + ROLES.map(r => chip('role', r.id, R[r.id].short, r.id)).join('') + '</div>' +
    '<div class="chips">' + chip('phase', 'all', 'Tutti gli step') + chip('phase', '1', 'Step 1') + chip('phase', '2', 'Step 2') + '<button class="chip" data-act="filt" data-f="ready" data-v="' + (!f.ready) + '" aria-pressed="' + f.ready + '">Solo pronte</button></div>' +
    '<div class="row"><label class="f" style="flex:1 1 200px">Stato<select class="inp" id="fStatus"><option value="all">Tutti</option>' + Object.keys(ST).map(k => '<option value="' + k + '"' + (f.status === k ? ' selected' : '') + '>' + ST[k] + '</option>').join('') + '</select></label>' +
    '<label class="f" style="flex:1 1 200px">Contratto<select class="inp" id="fContract"><option value="">Tutti</option>' + K.CONTRACTS.map(c => '<option value="' + c.id + '"' + (f.contract === c.id ? ' selected' : '') + '>' + c.id + ' ' + esc(c.name) + '</option>').join('') + '</select></label></div></div>' +
    (groups || '<p class="empty" style="margin-top:20px">Nessuna scheda con questi filtri.</p>') +
    '<p class="note" style="margin-top:18px">' + esc(K.NOTES.howto) + '</p>' +
    viewExtras() + viewLegacy() + '</div></section>';
}

/* ------------------------------------------------------------ one task */
function viewTask(t) {
  if (!t) return viewMessage('Scheda non trovata', 'Questa scheda non esiste nel catalogo: controlla il link.');
  const r = rec(t.id) || {}, s = status(t.id), rd = readiness(t), cand = isCand(t), owners = ownersOf(t), c0 = owners[0];
  const w = ui.work[t.id] || {}, crit = Array.isArray(r.crit) ? r.crit : [], ms = MSD[t.ms], late = isLate(t, s), mine = owners.includes(myRole);
  const field = (k, dflt) => w[k] != null ? w[k] : str(dflt);
  const pr = safeUrl(r.pr);
  const head = '<section class="band rhead" style="--c:' + roleColor(c0) + '"><div class="wrap"><a class="back" href="' + (t.candidate ? '#estensione' : '#schede') + '">' + (t.candidate ? 'Estensione' : 'Tutte le schede') + '</a>' +
    '<p class="who"><span class="mono">' + t.id + '</span>, ' + owners.map(o => R[o].code + (holder(o) ? ' ' + esc(holder(o)) : '')).join(', ') + (t.ownersLabel && t.ownersLabel.includes('responsabili') ? ' (' + esc(t.ownersLabel) + ')' : '') + '</p>' +
    '<h1 style="margin-top:4px">' + esc(t.title) + '</h1><p class="tm" style="font-size:15px;margin-top:10px"><span>Step ' + t.phase + '</span><span>' + esc(ms.name) + '</span><span' + (late ? ' class="late"' : '') + '>Target ' + (t.end ? dS(t.date) + '–' + dL(t.end) : dL(t.date)) + (late ? ', scaduta' : '') + '</span>' +
    (t.contracts.length ? '<span>' + t.contracts.map(c => '<a href="#contratti">' + c + '</a>').join(' ') + '</span>' : '') + pill(t, s) + '</p></div></section>';
  let work = '';
  if (cand) work = '<p class="box">Candidata della 6.4: si attiva quando il gruppo sceglie la 6.4 e conferma la ripartizione, in <a href="#estensione">Estensione</a>. Owner e target sono una proposta.</p>';
  else if (!canWrite()) work = '';
  else {
    const btn = (to, label, cls) => '<button class="btn' + (cls ? ' ' + cls : '') + '" data-act="st" data-id="' + t.id + '" data-v="' + to + '">' + label + '</button>';
    const acts = [];
    if (s === 'not_started') acts.push(btn('in_progress', 'Inizia'));
    if (s === 'in_progress') acts.push(btn('in_review', 'Invia in verifica'));
    if (s === 'in_review') { acts.push(btn('done', 'Verificata: Done')); acts.push(btn('in_progress', 'Torna in lavorazione', 'ghost')); }
    if (s === 'blocked') acts.push(btn(r.prev && ST[r.prev] && r.prev !== 'blocked' ? r.prev : 'in_progress', 'Riprendi'));
    if (s !== 'blocked' && s !== 'done') acts.push(btn('blocked', 'Segnala un blocco', 'ghost'));
    if (s === 'done') acts.push(btn('in_progress', 'Riapri', 'ghost'));
    const blockers = s === 'in_review' ? doneBlockers(t) : [];
    work = '<div class="acts">' + acts.join('') + '</div>' +
      (blockers.length ? '<p class="note" style="margin-top:8px">Per portarla a Done:</p><ul class="blockers">' + blockers.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul>' : '') +
      (s === 'blocked' && str(r.reason) ? '<p class="box warn" style="margin-top:10px"><b>Bloccata:</b> ' + esc(r.reason) + '</p>' : '') +
      '<label class="f" style="margin-top:12px">Motivo, per blocco o riapertura<input class="inp" id="wkWhy" data-id="' + t.id + '" maxlength="200" value="' + esc(field('why', '')) + '" placeholder="Es. GPU non disponibile fino a giovedì"></label>' +
      '<p class="err" id="wkErr" hidden></p>' +
      '<label class="f" style="margin-top:12px">Evidenza della verifica<textarea class="inp" id="wkEv" data-id="' + t.id + '" maxlength="1500" placeholder="Cosa dimostra che i criteri sono soddisfatti: test, log, run, commit">' + esc(field('ev', r.evidence)) + '</textarea></label>' +
      '<div class="grid2" style="margin-top:10px"><label class="f">Link alla PR/MR<input class="inp" id="wkPr" data-id="' + t.id + '" maxlength="300" inputmode="url" value="' + esc(field('pr', r.pr)) + '" placeholder="https://github.com/…"></label>' +
      '<label class="f">Note<input class="inp" id="wkNote" data-id="' + t.id + '" maxlength="500" value="' + esc(field('note', r.note)) + '"></label></div>' +
      '<div class="acts"><button class="btn ghost" data-act="save-work" data-id="' + t.id + '">Salva evidenza e note</button>' + (pr ? '<a href="' + esc(pr) + '" target="_blank" rel="noopener">Apri la PR/MR</a>' : '') + '</div>' +
      '<p class="note" style="margin-top:6px">Un link alla PR/MR non attesta il merge: scrivi l’esito nell’evidenza.</p>';
  }
  const legacyNote = r.derived ? '<p class="box" style="margin-top:12px">Stato ripreso dal catalogo precedente (' + esc(LEG[r.derived] ? LEG[r.derived].t : r.derived) + '). Diventa di questa scheda al primo cambio di stato.</p>' : '';
  const histWarn = s === 'done' && (r.derived || str(r.legacyFrom)) && !str(r.evidence).trim() ? '<p class="box warn" style="margin-top:12px">Done dal catalogo precedente: criteri ed evidenze da completare. Lo stato resta Done.</p>' : '';
  const log = Array.isArray(r.log) ? r.log.slice(-8).reverse() : [];
  const pre = t.prereq.length ? '<div class="pre">' + t.prereq.map(p => { const i = prereqInfo(p); return '<a class="' + (i.ok ? 'y' : 'w') + '" href="' + i.href + '"><i>' + (i.ok ? '✓' : '○') + '</i><span>' + esc(i.label) + (i.title ? ' ' + esc(i.title) : '') + '</span></a>'; }).join('') + '</div>' : '<p>Avvio libero.</p>';
  const deps = DEPS[t.id] || [];
  const reqs = S.reqs.filter(q => q.task === t.id || (K.LEGACY_MAP[q.task] || {}).sure === t.id);
  return head + '<section class="band"><div class="dl"><div>' +
    '<div class="sec"><h2>Cosa fare</h2><p>' + esc(t.desc) + '</p><p style="margin-top:8px"><b>Deliverable:</b> ' + esc(t.deliverable) + '</p></div>' +
    '<div class="sec"><h2>Completato quando</h2><div class="crit">' + t.criteria.map((c, i) => '<label class="' + (crit[i] ? 'on' : '') + '"><input type="checkbox" data-act="crit" data-id="' + t.id + '" data-i="' + i + '"' + (crit[i] ? ' checked' : '') + (cand || !canWrite() ? ' disabled' : '') + '><span>' + esc(c) + '</span></label>').join('') + '</div></div>' +
    '<div class="sec"><h2>Stato</h2>' + (rd.ready || s === 'done' || cand ? '' : '<p class="note">In attesa di ' + esc(rd.miss.map(m => m.label).join(', ')) + ': si può lavorare con mock, la chiusura richiede i prerequisiti.</p>') + work + legacyNote + histWarn + '</div>' +
    (log.length ? '<div class="sec"><h2>Storico</h2><ul class="log">' + log.map(e => '<li>' + esc(ST[e.st] || e.st) + ' da ' + esc(who(e.by)) + ', ' + esc(ago(e.at)) + (e.why ? ': ' + esc(e.why) : '') + '</li>').join('') + '</ul></div>' : '') +
    '</div><aside class="side">' +
    '<h2>Prerequisiti</h2>' + pre +
    (deps.length ? '<h2>Sblocca</h2><div class="idchips">' + deps.map(idChip).join('') + '</div>' : '') +
    (t.files.length ? '<h2>File</h2><p class="files">' + t.files.map(f => '<code>' + esc(f) + '</code>').join('') + '</p>' : '') +
    (t.contracts.length ? '<h2>Contratti</h2><ul>' + t.contracts.map(c => '<li><a href="#contratti">' + c + ' ' + esc(CD[c].name) + '</a>, ' + R[CD[c].provider].code + ' → ' + CD[c].consumers.map(x => R[x].code).join(', ') + '</li>').join('') + '</ul>' : '') +
    '<h2>Richieste</h2>' + (reqs.length ? '<div class="list">' + reqs.map(q => reqCard(q, true)).join('') + '</div>' : '<p class="note">Nessuna richiesta su questa scheda.</p>') +
    (canWrite() && !mine ? '<div style="margin-top:10px"><button class="btn ghost" data-act="ask-task" data-id="' + t.id + '">Chiedi un confronto su questa scheda</button></div>' : '') +
    '<h2>Provenienza</h2><p class="note">' + (t.candidate ? 'Candidata 6.4: ID e assegnazioni della proposta precedente, subordinati alla scelta e alla conferma del gruppo.' : 'Proposta sito: catalogo P1.01-P4.19. File ed evidenze sono riferimenti di lavoro.') + '</p>' +
    '</aside></div></section>';
}

/* ------------------------------------------------------------ roadmap and gates */
function gateCard(m) {
  if (m.kind === 'window') return '<div class="gcard win"><header><b>' + esc(m.name) + '</b><span>' + dS(m.date) + (m.end ? '–' + dL(m.end) : '') + '</span></header><p>' + esc(m.out) + '</p>' + (m.criteria ? '<p class="note">' + esc(m.criteria) + '</p>' : '') + '</div>';
  const s = msState(m), rr = msRec(m.id), f = ui.msForm[m.id] || {};
  const done = s.n.tasks.length - s.openTasks.length;
  let body = '<p>' + esc(m.out) + '</p><p class="note"><b>Criteri del PLAN:</b> ' + esc(m.criteria) + '</p>';
  if (m.id === 'g3' && !ext64Active()) body += '<p class="note">' + (extChoice() ? 'Estensione scelta: ' + extChoice() + '. Le sue schede si definiscono al kickoff dello Step 3.' : 'L’estensione non è ancora scelta.') + '</p>';
  if (s.n.tasks.length) body += '<p><b>' + done + ' di ' + s.n.tasks.length + '</b> schede richieste dal PLAN sono Done.</p>' + (s.openTasks.length && !s.closed ? '<div class="idchips">' + s.openTasks.map(idChip).join('') + '</div>' : '');
  if (s.n.target.length) body += '<p class="note">Altre schede con target ' + esc(m.name) + ': ' + doneCount(s.n.target.map(id => TD[id])) + ' di ' + s.n.target.length + ' Done. Non bloccano la chiusura.</p>';
  (m.checklists || []).forEach(cid => {
    const c = CL[cid];
    body += '<div class="ck"><b>' + esc(c.title) + '</b>' + c.items.map(it => { const on = !!(cfg('ck-' + it.id) || {}).done; return '<label><input type="checkbox" data-act="check" data-id="' + it.id + '"' + (on ? ' checked' : '') + (canWrite() && !s.closed ? '' : ' disabled') + '><span>' + esc(it.t) + '</span></label>'; }).join('') + '</div>';
  });
  if (s.n.models.length) body += '<p>' + (s.n.models.length - s.openModels.length) + ' di 4 record di freeze verificati, in <a href="#esperimenti">Esperimenti</a>.</p>';
  if (s.n.prev && !s.prevOk) body += '<p class="note">Prima va chiuso ' + esc(MSD[s.n.prev].name) + '.</p>';
  if (s.closed) {
    body += '<div class="box"><b>Chiuso</b> da ' + esc(who(rr.by)) + ', ' + esc(ago(rr.at)) + '.<br>' + esc(str(rr.evidence)) + (str(rr.decision) ? '<br><b>Decisione:</b> ' + esc(rr.decision) : '') + '</div>' +
      (canWrite() ? '<div class="row"><input class="inp" style="flex:1 1 200px" id="msWhy-' + m.id + '" data-ms="' + m.id + '" maxlength="200" placeholder="Motivo della riapertura" value="' + esc(f.why || '') + '"><button class="btn ghost" data-act="ms-reopen" data-id="' + m.id + '">Riapri</button></div>' : '');
  } else if (canWrite()) {
    body += '<label class="f">Evidenze della chiusura<textarea class="inp" id="msEv-' + m.id + '" data-ms="' + m.id + '" maxlength="1500" placeholder="Smoke run, log, link, draft: le prove che i criteri sono soddisfatti">' + esc(f.ev != null ? f.ev : str(rr.evidence)) + '</textarea></label>' +
      '<label class="f">Decisione, facoltativa<input class="inp" id="msDec-' + m.id + '" data-ms="' + m.id + '" maxlength="300" value="' + esc(f.dec != null ? f.dec : str(rr.decision)) + '" placeholder="Es. strategia crop_conv4_full congelata"></label>' +
      '<div class="row"><button class="btn" data-act="ms-close" data-id="' + m.id + '"' + (s.ready ? '' : ' disabled') + '>Chiudi ' + esc(m.name) + '</button>' + (s.ready ? '' : '<span class="note">Si chiude quando i requisiti qui sopra sono completi.</span>') + '</div>' +
      '<p class="err" id="msErr-' + m.id + '" hidden></p>';
  }
  return '<div class="gcard' + (s.closed ? ' closed' : '') + '" id="g-' + m.id + '"><header><b>' + esc(m.name) + '</b><span>' + esc(m.dateLabel || dL(m.date)) + '</span>' + (s.closed ? '<span class="pill p-done">Chiuso</span>' : s.ready ? '<span class="pill p-in_review">Pronto</span>' : '<span class="pill">Aperto</span>') + '</header>' + body + '</div>';
}
function viewRoadmap() {
  const steps = K.STEPS.map(st => {
    const ms = MSL.filter(m => m.step === st.n);
    return '<section><div class="stephead"><h2>' + esc(st.name) + '</h2><span>' + esc(st.window) + ', ' + esc(st.label) + '</span></div>' +
      '<div class="gates">' + ms.map(gateCard).join('') + '</div><p class="note" style="margin-top:10px"><b>Report e log:</b> ' + esc(st.report) + '</p></section>';
  }).join('');
  return '<section class="band"><div class="wrap"><h1>Roadmap e gate</h1><p class="lede">Le date sono quelle del piano AML 2026-27; Step 0 e Step 1 si sovrappongono il 2 e 3 dicembre. Un gate si chiude con le evidenze del lavoro svolto: una data che passa, da sola, non cambia lo stato.</p>' +
    '<div class="steps" style="margin-top:24px">' + steps + '</div>' +
    '<section style="margin-top:34px" class="narrow"><h2>Regole del piano</h2><p><b>Lavoro parallelo.</b> ' + esc(K.NOTES.parallel) + '</p><p style="margin-top:8px"><b>Risorse.</b> ' + esc(K.NOTES.resources) + '</p><p style="margin-top:8px"><b>Scope comune.</b> ' + esc(K.NOTES.scope) + '</p>' +
    '<h2 style="margin-top:22px">Correzioni recepite</h2><div class="scroll"><table><tbody>' + K.ALIGN.map(a => '<tr><th scope="row" style="white-space:nowrap">' + esc(a[0]) + '</th><td>' + esc(a[1]) + '</td></tr>').join('') + '</tbody></table></div></section></div></section>';
}

/* ------------------------------------------------------------ interface contracts */
function viewContracts() {
  return '<section class="band"><div class="wrap narrow"><h1>Interface Contracts</h1><p class="lede">C01-C06 indicizzano i sei contratti. Le frecce indicano le responsabilità esplicite nel PLAN; le schede collegate mostrano chi li usa nel lavoro.</p>' +
    K.CONTRACTS.map(c => {
      const tasks = ALL.filter(t => t.contracts.includes(c.id));
      return '<article class="ccard" id="c-' + c.id + '"><header><h2>' + c.id + ' ' + esc(c.name) + '</h2><span class="arrow"><span class="dot sm" style="--c:var(--' + c.provider + ')">' + R[c.provider].n + '</span>→' + c.consumers.map(x => '<span class="dot sm" style="--c:var(--' + x + ')">' + R[x].n + '</span>').join('') + '</span></header>' +
        '<p>' + esc(c.intro) + '</p><pre class="code">' + esc(c.schema) + '</pre><p>' + esc(c.notes) + '</p>' + (c.callout ? '<p class="box">' + esc(c.callout) + '</p>' : '') +
        '<p class="note">Schede collegate (' + tasks.length + ')</p><div class="idchips">' + tasks.map(t => idChip(t.id)).join('') + '</div></article>';
    }).join('') + '</div></section>';
}

/* ------------------------------------------------------------ experiments: freeze, validation, test */
function resId(model, split, bench) { return 'rs-' + model + '-' + split + '-' + bench; }
function cellText(r) { return r ? [r.r1, r.r5, r.r10].map(num).join(' / ') : '—'; }
function viewExperiments() {
  const p = pretest(), testOpen = p.freeze && p.ext;
  const cond = (ok, label, detail) => '<div class="cond"><i class="' + (ok ? 'y' : 'w') + '">' + (ok ? '✓' : '○') + '</i><div><b>' + label + '</b><p class="note">' + detail + '</p></div></div>';
  const freezeCards = K.MODELS.map(m => {
    const r = cfg('fz-' + m.id) || {}, d = ui.fz[m.id] || {}, v = (k, dflt) => esc(d[k] != null ? d[k] : str(r[k]) || (m.fixed && m.fixed[k]) || dflt || '');
    const ro = !canWrite() || r.verified;
    return '<div class="card" style="border-top:6px solid ' + roleColor(m.owner) + '"><header class="row" style="justify-content:space-between"><b>' + esc(m.name) + '</b>' + (r.verified ? '<span class="pill p-done">Verificato</span>' : '<span class="pill">Da registrare</span>') + '</header>' +
      '<p class="note">' + R[m.owner].code + ', scheda <a href="#scheda-' + m.freezeTask + '">' + m.freezeTask + '</a>, ' + ST[status(m.freezeTask)] + '</p>' +
      '<div class="grid2"><label class="f">ft_strategy<input class="inp mono" data-fz="' + m.id + '" data-k="ft_strategy" maxlength="60" value="' + v('ft_strategy') + '"' + (ro ? ' disabled' : '') + '></label>' +
      '<label class="f">output_dim<input class="inp mono" data-fz="' + m.id + '" data-k="output_dim" maxlength="12" inputmode="numeric" value="' + v('output_dim') + '"' + (ro ? ' disabled' : '') + '></label></div>' +
      '<label class="f">Checkpoint o config<input class="inp mono" data-fz="' + m.id + '" data-k="checkpoint" maxlength="200" value="' + v('checkpoint') + '" placeholder="' + (m.id === 'zs' ? 'nessun training: config zero-shot' : 'artifacts/…/best.pt') + '"' + (ro ? ' disabled' : '') + '></label>' +
      '<label class="f">training_split_hash<input class="inp mono" data-fz="' + m.id + '" data-k="split_hash" maxlength="100" value="' + v('split_hash') + '"' + (ro ? ' disabled' : '') + '></label>' +
      '<label class="f">Iperparametri e note<input class="inp" data-fz="' + m.id + '" data-k="note" maxlength="300" value="' + v('note') + '"' + (ro ? ' disabled' : '') + '></label>' +
      (canWrite() ? '<div class="row">' + (r.verified ? '<button class="btn ghost" data-act="fz-unverify" data-id="' + m.id + '">Riapri il record</button>' : '<button class="btn ghost" data-act="fz-save" data-id="' + m.id + '">Salva</button><button class="btn" data-act="fz-verify" data-id="' + m.id + '">Segna come verificato</button>') + '</div>' : '') +
      (r.verified && r.by ? '<p class="note">Verificato da ' + esc(who(r.by)) + ', ' + esc(ago(r.at)) + '.</p>' : '') + '</div>';
  }).join('');
  const testRows = K.MODELS.map(m => '<tr><th scope="row">' + esc(m.short) + '</th><td class="n">' + esc(str((cfg('fz-' + m.id) || {}).output_dim) || (m.fixed ? m.fixed.output_dim : '—')) + '</td>' +
    K.BENCHES.map(b => { const r = cfg(resId(m.id, 'test', b.id)); return '<td class="cell"><button class="cellb" data-act="pick-res" data-id="' + m.id + '" data-v="test" data-i="' + b.id + '" aria-label="' + esc(m.short + ', ' + b.name + ': ' + (r ? cellText(r) : 'nessun valore')) + '">' + cellText(r) + '</button></td>'; }).join('') + '</tr>').join('');
  const valRows = K.MODELS.map(m => { const r = cfg(resId(m.id, 'val', 'gsvxs')); return '<tr><th scope="row">' + esc(m.short) + '</th>' + ['r1', 'r5', 'r10', 'r20'].map(k => '<td class="n">' + (r ? num(r[k]) : '—') + '</td>').join('') + '<td class="n">' + (r ? num(r.queries) : '—') + '</td><td><button class="link inl" data-act="pick-res" data-id="' + m.id + '" data-v="val" data-i="gsvxs">' + (r ? 'Modifica' : 'Inserisci') + '</button></td></tr>'; }).join('');
  const sel = ui.res, isTest = sel.split === 'test', rid = resId(sel.model, sel.split, isTest ? sel.bench : 'gsvxs'), cur = cfg(rid) || {}, dr = ui.resDraft[rid] || {};
  const rv = k => esc(dr[k] != null ? dr[k] : cur[k] != null ? String(cur[k]).replace('.', ',') : '');
  const lockTest = isTest && !testOpen;
  const form = canWrite() ? '<form class="card" id="resForm" novalidate><h3>Inserisci o correggi un risultato</h3>' +
    '<div class="grid2"><label class="f">Modello<select class="inp" id="resModel">' + K.MODELS.map(m => '<option value="' + m.id + '"' + (sel.model === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label>' +
    '<label class="f">Split<select class="inp" id="resSplit"><option value="val"' + (!isTest ? ' selected' : '') + '>GSV-XS Validation</option><option value="test"' + (isTest ? ' selected' : '') + '>Test</option></select></label></div>' +
    (isTest ? '<label class="f">Test set<select class="inp" id="resBench">' + K.BENCHES.map(b => '<option value="' + b.id + '"' + (sel.bench === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select></label>' : '') +
    (lockTest ? '<p class="box warn">I test si aprono quando il Freeze baseline è chiuso e la scelta dell’estensione è registrata.</p>' :
      '<div class="grid4">' + [['r1', 'R@1 %'], ['r5', 'R@5 %'], ['r10', 'R@10 %'], ['r20', 'R@20 %']].map(([k, l]) => '<label class="f">' + l + '<input class="inp" data-res="' + rid + '" data-k="' + k + '" inputmode="decimal" maxlength="8" value="' + rv(k) + '"></label>').join('') + '</div>' +
      '<div class="grid2"><label class="f">Query<input class="inp" data-res="' + rid + '" data-k="queries" inputmode="numeric" maxlength="8" value="' + rv('queries') + '"></label><label class="f">Query senza positivi<input class="inp" data-res="' + rid + '" data-k="qwp" inputmode="numeric" maxlength="8" value="' + rv('qwp') + '"></label></div>' +
      '<label class="f">Run o checkpoint di provenienza<input class="inp mono" data-res="' + rid + '" data-k="source" maxlength="200" value="' + esc(dr.source != null ? dr.source : str(cur.source)) + '"></label>' +
      '<p class="note">Recall in percentuale, come lo starter. Un campo vuoto resta senza valore, diverso da zero.</p><p class="err" id="resErr" hidden></p>' +
      '<div class="row"><button class="btn" type="submit">Salva il risultato</button>' + (cfg(rid) ? '<button class="link" type="button" data-act="res-clear" data-id="' + rid + '">Togli il risultato</button>' : '') + '</div>') + '</form>' : '';
  return '<section class="band"><div class="wrap"><h1>Esperimenti</h1><p class="lede">Validation e test restano separati: la validation decide strategia, iperparametri e checkpoint; i sette test set si aprono solo dopo il freeze.</p>' +
    '<div class="card" style="margin-top:20px;max-width:900px"><h2 style="margin:0">Prima dei final test</h2>' +
    cond(p.freeze, 'Freeze baseline chiuso', 'Configurazione zero-shot (P3.10) e i tre checkpoint scelti su validation (P1.16, P2.21, P4.17), con i quattro record qui sotto verificati. Si chiude nella <a href="#g-freeze">Roadmap</a>.') +
    cond(p.ext, 'Scelta dell’estensione registrata', extChoice() ? 'Scelta: ' + extChoice() + '. Serve anche P3.15 Done.' : 'Si sceglie in <a href="#estensione">Estensione</a>, con P3.15 Done.') +
    '<p class="note">' + (testOpen ? 'I final test P1.17, P2.22, P3.16 e P4.18 sono abilitati.' : 'Finché manca una condizione, i final test restano in attesa e non si chiudono.') + '</p></div>' +
    '<h2 style="margin-top:30px">Freeze delle quattro baseline</h2><div class="gates">' + freezeCards + '</div>' +
    '<h2 style="margin-top:30px">Table 1, test</h2><p class="note">R@1 / R@5 / R@10 in percentuale. Tocca una cella per inserire o correggere il risultato.</p>' +
    '<div class="scroll" style="margin-top:8px"><table class="t1"><thead><tr><th>Modello</th><th class="n">output_dim</th>' + K.BENCHES.map(b => '<th class="n">' + esc(b.short) + '</th>').join('') + '</tr></thead><tbody>' + testRows + '</tbody></table></div>' +
    '<h2 style="margin-top:30px">GSV-XS Validation</h2><div class="scroll"><table class="t1"><thead><tr><th>Modello</th><th class="n">R@1</th><th class="n">R@5</th><th class="n">R@10</th><th class="n">R@20</th><th class="n">Query</th><th></th></tr></thead><tbody>' + valRows + '</tbody></table></div>' +
    '<div style="margin-top:18px;max-width:760px" id="resBox">' + form + '</div>' +
    '<section class="narrow" style="margin-top:34px"><h2>Protocollo sperimentale</h2><div class="scroll"><table><thead><tr><th>Uso dei dati</th><th>Regola</th></tr></thead><tbody>' + K.PROTOCOL.data.map(r => '<tr><th scope="row" style="white-space:nowrap">' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>').join('') + '</tbody></table></div>' +
    '<h3 style="margin-top:20px">Baseline e pilot</h3>' + K.PROTOCOL.baseline.map(b => '<p style="margin-top:6px"><b>' + esc(b[0]) + '.</b> ' + esc(b[1]) + '</p>').join('') +
    '<h3 style="margin-top:20px">Retrieval e report</h3>' + K.PROTOCOL.retrieval.map(x => '<p style="margin-top:6px">' + esc(x) + '</p>').join('') + '</section></div></section>';
}

/* ------------------------------------------------------------ the mandatory extension */
function viewExtension() {
  const e = extChoice(), pl = plan(), active = ext64Active(), why = ui.extWhy != null ? ui.extWhy : str(pl.why), split = ui.extSplit != null ? ui.extSplit : str(pl.split);
  const opts = K.EXT_OPTIONS.map(o => '<div class="opt' + (e === o.id ? ' on' : '') + '"><b>' + o.id + ' ' + esc(o.name) + '</b><p class="note">' + esc(o.signal) + '</p>' +
    (canWrite() ? '<div><button class="btn' + (e === o.id ? ' ghost' : '') + '" data-act="ext" data-v="' + (e === o.id ? '' : o.id) + '">' + (e === o.id ? 'Annulla la scelta' : 'Scegliamo la ' + o.id) + '</button></div>' : '') + '</div>').join('');
  const extDone = doneCount(EXT);
  return '<section class="band"><div class="wrap"><h1>Estensione</h1><p class="lede">Il gruppo seleziona una sola Mandatory Extension. P3 la coordina a Step 2 (scheda <a href="#scheda-P3.15">P3.15</a>), dalla validation e prima di accedere alle metriche dei test finali.</p>' +
    '<div class="box" style="margin-top:18px;max-width:900px">' + (e ? '<b>Scelta del gruppo: ' + e + ' ' + esc(K.EXT_OPTIONS.find(o => o.id === e).name) + '.</b>' + (pl.by ? ' Registrata da ' + esc(who(pl.by)) + ', ' + esc(ago(pl.at)) + '.' : '') : '<b>Nessuna estensione scelta.</b>') +
    ' P3.15 è ' + ST[status('P3.15')] + '.' + (str(pl.why) ? '<br><b>Motivazione:</b> ' + esc(pl.why) : '') + (str(pl.split) ? '<br><b>Ripartizione:</b> ' + esc(pl.split) : '') + '</div>' +
    (canWrite() ? '<div class="grid2" style="margin-top:14px;max-width:900px"><label class="f">Motivazione, budget reale e riferimenti alla validation<textarea class="inp" id="extWhy" maxlength="1000" placeholder="Da riportare anche in docs/ITERATION_LOG.md">' + esc(why) + '</textarea></label>' +
      '<label class="f">Ripartizione in quattro<textarea class="inp" id="extSplit" maxlength="1000" placeholder="Chi fa cosa: P1 …, P2 …, P3 …, P4 …">' + esc(split) + '</textarea></label></div>' +
      '<div style="margin-top:8px"><button class="btn ghost" data-act="ext-save">Salva motivazione e ripartizione</button></div>' : '') +
    '<div class="opts" style="margin-top:16px">' + opts + '</div>' +
    '<p class="note" style="margin-top:10px">' + esc(K.EXT64.record) + ' La 6.6 richiede approvazione del docente entro Gate 2.</p>' +
    '<section class="narrow" style="margin-top:34px"><h2>' + esc(K.EXT64.title) + '</h2><p>' + esc(K.EXT64.split) + '</p>' +
    '<p style="margin-top:8px"><b>Definition of Done, se scelta.</b> ' + esc(K.EXT64.dod) + '</p><p style="margin-top:8px"><b>Misure.</b> ' + esc(K.EXT64.measures) + '</p><ul>' + K.EXT64.formulas.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>' +
    (e === '6.4' ? (active ? '<p class="box" style="margin-top:12px"><b>Ripartizione confermata.</b> Le 12 schede sono attive: ' + extDone + ' di 12 Done.' + (canWrite() ? ' <button class="link inl" data-act="ext-confirm" data-v="0">Annulla la conferma</button>' : '') + '</p>' :
      '<p class="box warn" style="margin-top:12px">Il gruppo ha scelto la 6.4: confermate owner e target delle 12 schede per attivarle.' + (canWrite() ? ' <button class="btn" style="margin-top:8px" data-act="ext-confirm" data-v="1">Confermiamo la ripartizione</button>' : '') + '</p>') :
      '<p class="note" style="margin-top:12px">' + (e ? 'Il gruppo ha scelto un’altra estensione: le schede della 6.4 restano nell’archivio delle candidate, con note e progressi.' : 'Fino alla scelta, le 12 schede sono candidate e fuori dal conteggio del progetto.') + '</p>') +
    '<h3 style="margin-top:20px">' + (e && e !== '6.4' ? 'Archivio delle candidate 6.4' : 'Schede EXT.01-EXT.12') + '</h3><div class="trows" style="margin-top:8px">' + EXT.map(taskLine).join('') + '</div></section></div></section>';
}

/* ------------------------------------------------------------ a role's page */
function viewRole(r) {
  const mine = myRole === r.id, list = ofRole(r.id), h = holder(r.id), inbox = openFor(r.id), d = doneCount(list);
  const s1 = list.filter(t => t.phase === 1), s2 = list.filter(t => t.phase === 2), ext = EXT.filter(t => t.owners.includes(r.id));
  const provides = K.CONTRACTS.filter(c => c.provider === r.id), uses = K.CONTRACTS.filter(c => c.consumers.includes(r.id));
  return '<section class="band rhead" style="--c:var(--' + r.id + ')"><div class="wrap"><a class="back" href="#mappa">Tutti i ruoli</a></div><div class="rh"><span class="dot">' + r.n + '</span>' +
    '<p class="who">Persona ' + r.n + (h ? ': <b>' + esc(h) + '</b>' : ', ruolo libero') + (mine ? ', la tua pagina. <button class="link inl" data-act="change-role">Cambia ruolo</button>' : '') + '</p><h1>' + esc(r.title) + '</h1><p class="sub">' + esc(r.sub) + '</p>' +
    '<div class="pc"><b>' + pct(d, list.length) + '%</b><span>' + d + ' di ' + list.length + ' schede Done</span></div></div></section>' +
    '<section class="band" style="--c:var(--' + r.id + ')"><div class="rbody"><div>' +
    (inbox.length ? '<h2>' + (mine ? 'Richieste per te' : 'Richieste aperte per Persona ' + r.n) + '</h2><div class="list" style="margin-bottom:28px">' + inbox.map(q => reqCard(q)).join('') + '</div>' : '') +
    '<h2>Step 1, ' + doneCount(s1) + ' di ' + s1.length + '</h2><div class="trows">' + s1.map(taskLine).join('') + '</div>' +
    '<h2 style="margin-top:26px">Step 2, ' + doneCount(s2) + ' di ' + s2.length + '</h2><div class="trows">' + s2.map(taskLine).join('') + '</div>' +
    '<h2 style="margin-top:26px">Candidata 6.4</h2><p class="note">' + (ext64Active() ? 'Attive dopo la conferma del gruppo.' : 'Proposta, fuori dal conteggio finché il gruppo non sceglie e conferma la 6.4.') + '</p><div class="trows" style="margin-top:6px">' + ext.map(taskLine).join('') + '</div></div>' +
    '<aside class="side">' +
    (!mine ? '<div class="card"><p>Ti serve un confronto o un controllo da questo ruolo?</p><div><button class="btn" data-act="ask" data-to="' + r.id + '">Scrivi a Persona ' + r.n + '</button></div></div>' : '') +
    '<h2>Deliverable e handoff</h2><p>' + esc(r.handoff) + '</p>' +
    '<h2>Contratti</h2>' + (provides.length ? '<p><b>Fornisce:</b> ' + provides.map(c => '<a href="#contratti">' + c.id + ' ' + esc(c.name) + '</a>').join(', ') + '</p>' : '') +
    (uses.length ? '<p style="margin-top:6px"><b>Usa:</b> ' + uses.map(c => '<a href="#contratti">' + c.id + ' ' + esc(c.name) + '</a>').join(', ') + '</p>' : '') +
    '<h2>Ownership</h2><p class="note">Stabile negli Step 1-2: ' + s1.length + ' schede di Step 1 e ' + s2.length + ' di Step 2. I conteggi seguono la scomposizione del catalogo e non misurano il carico di lavoro.</p>' +
    '</aside></div></section>';
}

/* ------------------------------------------------------------ group-added tasks and the previous catalog */
function viewExtras() {
  const xs = S.extra;
  const ex = ui.extra, exR = ex.r || myRole || 'all';
  const rows = xs.map(x => {
    const s = (S.tasks[x.id] || {}).s === 2 ? 2 : (S.tasks[x.id] || {}).s === 1 ? 1 : 0, g = MSD[EXTRA_GATE[x.g] || x.g] || MSD.g1;
    return '<div class="trow" style="--c:' + roleColor(x.r) + '"><button class="sdot s-' + ['not_started', 'in_progress', 'done'][s] + '" style="--c:' + roleColor(x.r) + ';padding:0;cursor:pointer" data-act="cycle-extra" data-id="' + esc(x.id) + '" aria-label="' + esc(x.t) + ': cambia stato"' + (canWrite() ? '' : ' disabled') + '></button>' +
      '<span class="tb"><span class="tt">' + esc(x.t) + '</span><span class="tm"><span>' + (R[x.r] ? R[x.r].code : 'Tutti') + '</span><span>entro ' + esc(g ? g.name : '') + '</span><span>' + ['Not Started', 'In Progress', 'Done'][s] + '</span>' +
      (canWrite() ? '<button class="link inl" data-act="del-extra" data-id="' + esc(x.id) + '">Togli</button>' : '') + '</span></span></div>';
  }).join('');
  return '<section class="cg" style="margin-top:36px"><h2>Attività aggiunte dal gruppo <em>' + xs.length + '</em></h2><p class="note">Fuori dal catalogo e dal conteggio delle 80 schede.</p>' +
    (rows ? '<div class="trows" style="margin-top:8px">' + rows + '</div>' : '') +
    (canWrite() ? '<form class="card" id="extraForm" style="margin-top:14px;max-width:760px"><label class="f">Attività<input class="inp" id="exT" maxlength="140" value="' + esc(ex.t) + '" placeholder="Es. Provare batch size 32 su GeM"></label>' +
      '<div class="row"><label class="f" style="flex:1 1 200px">Di chi<select class="inp" id="exR">' + ROLES.map(r => '<option value="' + r.id + '"' + (exR === r.id ? ' selected' : '') + '>' + r.code + ' ' + esc(r.short) + '</option>').join('') + '<option value="all"' + (exR === 'all' ? ' selected' : '') + '>Tutto il gruppo</option></select></label>' +
      '<label class="f" style="flex:1 1 200px">Entro<select class="inp" id="exG">' + GATES.map(g => '<option value="' + g.id + '"' + (ex.g === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>').join('') + '</select></label></div>' +
      '<div><button class="btn ghost" type="submit">Aggiungi l’attività</button></div></form>' : '') + '</section>';
}
function viewLegacy() {
  const recs = Object.keys(S.tasks).filter(id => LEG[id]).map(id => ({ id, l: LEG[id], s: normStatus(S.tasks[id]), map: K.LEGACY_MAP[id] || null, dec: cfg('mig-' + id) }));
  if (!recs.length) return '';
  const row = x => {
    let act = '';
    if (x.map && x.map.sure) act = '<span>applicato in lettura a ' + idChip(x.map.sure).replace('<a ', '<a style="display:inline-flex" ') + '</span>';
    else if (x.dec && x.dec.decision) act = '<span>' + (x.dec.decision === 'applied' ? 'applicato a ' + esc(x.dec.to) : 'tenuto come legacy') + ', ' + esc(who(x.dec.by)) + '</span>';
    else if (x.map && x.map.review && x.s !== 'not_started') act = '<span>' + esc(x.map.why) + '.</span>' + (canWrite() ? x.map.review.map(to => '<button class="link inl" data-act="mig-apply" data-id="' + x.id + '" data-v="' + to + '">Applica a ' + to + '</button>').join('') + '<button class="link inl" data-act="mig-keep" data-id="' + x.id + '">Tieni come legacy</button>' : '');
    else act = '<span>nessuna scheda corrispondente</span>';
    return '<div class="trow"><span class="sdot s-' + x.s + '" style="--c:' + roleColor(x.l.r) + '"></span><span class="tb"><span class="tt"><span class="tid">' + esc(x.id) + '</span>' + esc(x.l.t) + '</span><span class="tm"><span>' + ST[x.s] + '</span>' + act + '</span></span></div>';
  };
  const review = recs.filter(x => x.map && x.map.review && !(x.dec && x.dec.decision) && x.s !== 'not_started').length;
  return '<section class="cg" style="margin-top:36px"><h2>Dal catalogo precedente <em>' + recs.length + '</em></h2><p class="note">Stati salvati prima dell’aggiornamento. Restano consultabili e non sono modificati: ' + (review ? review + ' da rivedere, con l’ID a cui applicarli.' : 'nessun abbinamento da rivedere.') + '</p><div class="trows" style="margin-top:8px">' + recs.map(row).join('') + '</div></section>';
}

/* ------------------------------------------------------------ choosing a role */
function viewPick() {
  const back = ui.choosing && ui.prevRole;
  return '<section class="band"><div class="wrap"><h1>Chi sei nel gruppo?</h1>' +
    '<p class="lede">Scegli il tuo ruolo: la sua pagina diventa la tua, con le schede, i contratti e le richieste che ti mandano gli altri. Puoi cambiarlo quando vuoi.</p>' +
    '<label class="f" style="max-width:420px;margin-top:22px">Il tuo nome<input class="inp" id="pickName" maxlength="40" autocomplete="given-name" value="' + esc(S.myName) + '" placeholder="Es. Federico"></label>' +
    '<p class="err" id="pickErr" hidden>Scrivi il tuo nome, così gli altri sanno chi ha il ruolo.</p>' +
    '<div class="pick">' + ROLES.map(r => {
      const d = S.roles[r.id], h = holder(r.id), mine = !!d && d.uid === S.uid, warn = ui.confirm === r.id;
      const note = warn ? 'È di ' + h + ': tocca di nuovo per prenderlo tu' : mine ? 'È il tuo' : h ? 'Scelto da ' + h : 'Libero';
      return '<button class="pk" style="--c:var(--' + r.id + ')" data-act="pick" data-role="' + r.id + '"><span class="dot">' + r.n + '</span><b>' + esc(r.title) + '</b><span>' + esc(r.sub) + '</span><em' + (warn ? ' class="warn"' : '') + '>' + esc(note) + '</em></button>';
    }).join('') + '</div>' +
    '<p style="margin-top:14px">' + (back ? '<button class="link" data-act="cancel-pick">Annulla, resto Persona ' + R[back].n + '</button>' : '<button class="link" data-act="browse">Guarda il sito senza scegliere</button>') + '</p></div></section>';
}
function pickRole(rid) {
  const nameEl = $('#pickName'), name = (nameEl ? nameEl.value : S.myName).trim().slice(0, 40);
  if (!name) { const e = $('#pickErr'); if (e) e.hidden = false; if (nameEl) nameEl.focus(); return; }
  S.myName = name;
  const d = S.roles[rid];
  if (d && d.uid !== S.uid && holder(rid) && ui.confirm !== rid) { ui.confirm = rid; render(true); return; }
  if (!canWrite()) return;
  ui.confirm = ''; ui.choosing = false; ui.prevRole = null; browsing = false;
  local.set('vpr-browse', null);
  const b = writeBatch(fb.fs), now = Date.now();
  b.set(doc(fb.fs, 'roles', rid), { name, uid: S.uid, at: now });
  Object.keys(R).forEach(k => { if (k !== rid && S.roles[k] && S.roles[k].uid === S.uid) { b.delete(doc(fb.fs, 'roles', k)); delete S.roles[k]; } });
  b.set(doc(fb.fs, 'members', S.uid), { name, at: now });
  S.roles[rid] = { name, uid: S.uid, at: now };
  b.commit().catch(writeFailed);
  location.hash = '#ruolo-' + R[rid].n;
  toast('Sei Persona ' + R[rid].n + ': questa è la tua pagina.');
}

/* ------------------------------------------------------------ requests */
function reqCard(q, compact) {
  const from = R[q.from], to = R[q.to] || null, done = q.status === 'done';
  const forMe = !!myRole && !done && (q.to === myRole || q.to === 'all') && q.from !== myRole;
  const tname = q.task ? taskName(q.task) : '', tlink = q.task ? (TD[q.task] ? q.task : (K.LEGACY_MAP[q.task] || {}).sure || '') : '';
  const whoR = r => 'Persona ' + r.n + (holder(r.id) ? ', ' + esc(holder(r.id)) : '');
  let actions = '';
  if (!compact && canWrite()) {
    if (!done) actions = '<div class="rq-a"><input class="inp" style="flex:1 1 200px" id="rep-' + esc(q.id) + '" maxlength="300" value="' + esc(ui.replies[q.id] || '') + '" placeholder="Risposta, facoltativa" aria-label="Risposta"><button class="btn" data-act="resolve" data-id="' + esc(q.id) + '">Segna come risolta</button>' +
      (q.from === myRole ? '<button class="link" data-act="withdraw" data-id="' + esc(q.id) + '">Ritira</button>' : '') + '</div>';
    else actions = '<div class="rq-a"><button class="link" data-act="reopen" data-id="' + esc(q.id) + '">Riapri</button></div>';
  }
  return '<article class="req' + (forMe ? ' mine' : '') + (done ? ' done' : '') + '" style="--c:var(--' + from.id + ')"><div class="rq-h"><b>' + whoR(from) + '</b><span>a ' + (to ? whoR(to) : 'tutto il gruppo') + '</span>' +
    '<span class="kind' + (q.kind === 'blocco' ? ' blocco' : '') + '">' + esc(KINDS[q.kind] || 'Richiesta') + '</span><span>' + esc(ago(q.at)) + '</span>' + (forMe ? '<span class="badge">per te</span>' : '') + '</div>' +
    '<p class="rq-t' + (compact ? ' clamp' : '') + '">' + esc(q.text) + '</p>' + (tname ? '<p class="rq-x">Scheda: ' + (tlink ? '<a href="#scheda-' + tlink + '">' + esc(tname) + '</a>' : esc(tname)) + '</p>' : '') +
    (done ? '<p class="rq-x">Risolta' + (R[q.doneBy] ? ' da Persona ' + R[q.doneBy].n : '') + (ago(q.doneAt) ? ', ' + esc(ago(q.doneAt)) : '') + (typeof q.reply === 'string' && q.reply ? ': ' + esc(q.reply) : '') + '</p>' : '') + actions + '</article>';
}
function viewRequests() {
  const d = ui.draft, f = ui.reqFilter;
  let list = S.reqs;
  if (f === 'open') list = list.filter(q => q.status !== 'done');
  else if (f === 'mine') list = list.filter(q => myRole && (q.to === myRole || q.to === 'all' || q.from === myRole));
  const nOpen = S.reqs.filter(q => q.status !== 'done').length;
  let form = '';
  if (!myRole) form = '<div class="card"><p>Per mandare una richiesta scegli prima il tuo ruolo.</p><div><button class="btn" data-act="change-role">Scegli il tuo ruolo</button></div></div>';
  else if (canWrite()) {
    const ids = d.to && d.to !== 'all' ? [myRole, d.to] : [myRole].concat(Object.keys(R).filter(k => k !== myRole));
    const linked = d.task ? TD[d.task] : null;
    if (linked) ownersOf(linked).forEach(o => { if (!ids.includes(o)) ids.push(o); });
    const opts = ids.map(rid => {
      const l = TASKS.filter(t => t.owner === rid).concat(EXT.filter(t => t.owners[0] === rid));
      return '<optgroup label="' + (rid === myRole ? 'Le tue schede' : 'Schede di ' + R[rid].code) + '">' + l.map(t => '<option value="' + t.id + '"' + (d.task === t.id ? ' selected' : '') + '>' + t.id + ' ' + esc(t.title) + '</option>').join('') + '</optgroup>';
    }).join('');
    form = '<form class="card" id="reqForm"><div class="f"><span>A chi</span><div class="row">' +
      ROLES.filter(r => r.id !== myRole).map(r => '<button type="button" class="chip" data-act="to" data-to="' + r.id + '" aria-pressed="' + (d.to === r.id) + '"><span class="dot sm" style="--c:var(--' + r.id + ')">' + r.n + '</span>' + esc(holder(r.id) || 'Persona ' + r.n) + '</button>').join('') +
      '<button type="button" class="chip" data-act="to" data-to="all" aria-pressed="' + (d.to === 'all') + '">Tutto il gruppo</button></div></div>' +
      '<div class="f"><span>Che cosa ti serve</span><div class="row">' + Object.keys(KINDS).map(k => '<button type="button" class="chip" data-act="kind" data-kind="' + k + '" aria-pressed="' + (d.kind === k) + '">' + KINDS[k] + '</button>').join('') + '</div></div>' +
      '<label class="f">Messaggio<textarea class="inp" id="reqText" maxlength="1000" placeholder="Es. Mi confermi che output_dim di NetVLAD è C*K prima del merge?">' + esc(d.text) + '</textarea></label>' +
      '<label class="f">Scheda collegata, facoltativa<select class="inp" id="reqTask"><option value="">Nessuna</option>' + opts + '</select></label>' +
      '<p class="err" id="reqErr" hidden></p><div><button class="btn" type="submit">Manda la richiesta</button></div></form>';
  }
  return '<section class="band"><div class="wrap" style="max-width:860px"><h1>Richieste</h1>' +
    '<p class="lede">Per un confronto, un controllo o qualcosa che ti blocca. La richiesta compare nella pagina del ruolo a cui la mandi e nella scheda collegata, con il segnale rosso; qui la vedono tutti.</p><div style="margin-top:20px">' + form + '</div>' +
    '<div class="chips">' + [['open', 'Aperte (' + nOpen + ')'], ['mine', 'Che mi riguardano'], ['all', 'Tutte']].map(([id, label]) => '<button class="chip" data-act="rfilter" data-f="' + id + '" aria-pressed="' + (f === id) + '">' + label + '</button>').join('') + '</div>' +
    (list.length ? '<div class="list">' + list.map(q => reqCard(q)).join('') + '</div>' : '<p class="empty">' + (f === 'open' ? 'Nessuna richiesta aperta.' : 'Nessuna richiesta.') + '</p>') + '</div></section>';
}

/* ------------------------------------------------------------ accounts */
const AUTH_ERR = dict({
  'auth/invalid-email': 'L’indirizzo email non è valido.',
  'auth/missing-email': 'Scrivi la tua email.',
  'auth/missing-password': 'Scrivi la password.',
  'auth/invalid-credential': 'Email o password non corrette.',
  'auth/invalid-login-credentials': 'Email o password non corrette.',
  'auth/wrong-password': 'Email o password non corrette.',
  'auth/user-not-found': 'Email o password non corrette.',
  'auth/email-already-in-use': 'Esiste già un account con questa email: scegli Ho già un account.',
  'auth/weak-password': 'La password deve avere almeno 6 caratteri.',
  'auth/too-many-requests': 'Troppi tentativi: aspetta qualche minuto e riprova.',
  'auth/network-request-failed': 'Non c’è connessione: controlla internet e riprova.',
  'auth/operation-not-allowed': 'L’accesso con email e password non è ancora attivo su Firebase.',
  'auth/user-disabled': 'Questo account è stato disattivato.',
});
const authText = e => AUTH_ERR[e && e.code] || 'Qualcosa non ha funzionato, riprova tra poco.';
const WRONG_CODE = 'Il codice del gruppo non è giusto: controllalo nel messaggio con il link e riprova.';
const netText = e => e && e.code === 'unavailable' ? 'Non c’è connessione: controlla internet e riprova.' : 'Qualcosa non ha funzionato, riprova tra poco.';
const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
function viewMessage(title, text) {
  return '<section class="band"><div class="wrap"><div class="auth">' + (title ? '<h1>' + esc(title) + '</h1>' : '') + '<p class="lede">' + esc(text) + '</p></div></div></section>';
}
function viewError() {
  return '<section class="band"><div class="wrap"><div class="auth"><h1>Non riesco a caricare i dati</h1><p class="lede">' + esc(S.errMsg) + '</p>' +
    '<div class="row" style="margin-top:18px"><button class="btn" data-act="retry">Riprova</button>' + (S.user ? '<button class="link" data-act="logout">Esci</button>' : '') + '</div></div></div></section>';
}
function viewAuth() {
  const a = ui.auth, reg = a.mode === 'register';
  return '<section class="band"><div class="wrap"><div class="auth"><h1>Guida al progetto VPR</h1>' +
    '<p class="lede">Lo spazio del gruppo per il progetto 4 di AML: ruoli, schede, roadmap, contratti, esperimenti e richieste tra i quattro membri.</p>' +
    '<div class="chips">' + [['register', 'Primo accesso'], ['login', 'Ho già un account']].map(([m, l]) => '<button class="chip" data-act="auth-mode" data-v="' + m + '" aria-pressed="' + (a.mode === m) + '">' + l + '</button>').join('') + '</div>' +
    '<form class="card" id="authForm" novalidate>' +
    (reg ? '<label class="f">Il tuo nome<input class="inp" id="auName" maxlength="40" autocomplete="given-name" value="' + esc(a.name) + '" placeholder="Es. Federico"></label>' : '') +
    '<label class="f">Email<input class="inp" id="auEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="' + esc(a.email) + '"></label>' +
    '<label class="f">Password<input class="inp" id="auPw" type="password" autocomplete="' + (reg ? 'new-password' : 'current-password') + '"' + (reg ? ' placeholder="Almeno 6 caratteri"' : '') + '></label>' +
    (reg ? '<label class="f">Codice del gruppo<input class="inp" id="auCode" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(a.code) + '" placeholder="Lo trovi nel messaggio con il link"></label>' : '') +
    '<p class="err" id="auErr" role="alert"' + (a.err ? '' : ' hidden') + '>' + esc(a.err) + '</p>' +
    '<p class="ok" id="auInfo" role="status"' + (a.info ? '' : ' hidden') + '>' + esc(a.info) + '</p>' +
    '<div class="row"><button class="btn" type="submit" id="auGo"' + (a.busy ? ' disabled' : '') + '>' + (reg ? 'Crea l’account' : 'Entra') + '</button>' +
    (reg ? '' : '<button class="link" type="button" data-act="reset-pw">Password dimenticata?</button>') + '</div></form>' +
    '<p class="note" style="margin-top:14px">' + (reg ? 'Basta farlo una volta: poi entri con email e password da qualsiasi telefono o computer.' : 'Resti dentro finché non premi Esci, anche se chiudi il browser.') + '</p></div></div></section>';
}
function viewJoin() {
  const name = S.myName || (S.user && S.user.displayName) || '';
  return '<section class="band"><div class="wrap"><div class="auth"><h1>Manca il codice del gruppo</h1>' +
    '<p class="lede">Il tuo account c’è, ma per entrare nel progetto serve il codice del gruppo che hai ricevuto insieme al link.</p>' +
    '<form class="card" id="joinForm" style="margin-top:20px" novalidate>' +
    '<label class="f">Il tuo nome<input class="inp" id="joinName" maxlength="40" autocomplete="given-name" value="' + esc(name) + '" placeholder="Es. Federico"></label>' +
    '<label class="f">Codice del gruppo<input class="inp" id="joinCode" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
    '<p class="err" id="joinErr" role="alert"' + (ui.joinErr ? '' : ' hidden') + '>' + esc(ui.joinErr) + '</p>' +
    '<div class="row"><button class="btn" type="submit" id="joinGo">Entra nel gruppo</button><button class="link" type="button" data-act="logout">Esci</button></div></form></div></div></section>';
}
function authMsg() {
  const a = ui.auth, e = $('#auErr'), i = $('#auInfo'), b = $('#auGo');
  if (e) { e.textContent = a.err; e.hidden = !a.err; }
  if (i) { i.textContent = a.info; i.hidden = !a.info; }
  if (b) b.disabled = a.busy;
}
async function submitAuth() {
  const a = ui.auth;
  if (a.busy || !fb) return;
  const reg = a.mode === 'register', email = val('auEmail'), pw = (document.getElementById('auPw') || {}).value || '';
  a.email = email; a.err = ''; a.info = '';
  if (reg) { a.name = val('auName'); a.code = val('auCode'); }
  const miss = reg && !a.name ? 'Scrivi il tuo nome.' : !email ? 'Scrivi la tua email.' : !pw ? 'Scrivi la password.'
    : reg && pw.length < 6 ? 'La password deve avere almeno 6 caratteri.' : reg && !a.code ? 'Scrivi il codice del gruppo.' : '';
  if (miss) { a.err = miss; authMsg(); return; }
  a.busy = true; authMsg();
  try {
    if (reg) {
      ui.reg = { name: a.name.slice(0, 40), code: a.code };
      const cred = await createUserWithEmailAndPassword(fb.auth, email, pw);
      updateProfile(cred.user, { displayName: a.name.slice(0, 40) }).catch(() => {});
    } else await signInWithEmailAndPassword(fb.auth, email, pw);
    local.set('vpr-account', '1');
  } catch (e) { ui.reg = null; a.err = authText(e); }
  a.busy = false; authMsg();
}
async function resetPw() {
  const a = ui.auth, email = val('auEmail');
  a.email = email; a.err = ''; a.info = '';
  if (!email) { a.err = 'Scrivi la tua email qui sopra, poi premi di nuovo Password dimenticata.'; authMsg(); return; }
  try {
    await sendPasswordResetEmail(fb.auth, email);
    a.info = 'Se c’è un account con questa email, ti arriva un messaggio per sceglierne una nuova. Guarda anche nello spam.';
  } catch (e) { a.err = authText(e); }
  authMsg();
}
async function join() {
  const code = val('joinCode'), name = val('joinName').slice(0, 40), btn = $('#joinGo');
  const show = m => { ui.joinErr = m; const e = $('#joinErr'); if (e) { e.textContent = m; e.hidden = !m; } };
  if (!name) return show('Scrivi il tuo nome.');
  if (!code) return show('Scrivi il codice del gruppo.');
  if (btn) btn.disabled = true;
  try { await setDoc(doc(fb.fs, 'joins', S.uid), { code, at: Date.now() }); }
  catch (e) { if (btn) btn.disabled = false; return show(e && e.code === 'permission-denied' ? WRONG_CODE : netText(e)); }
  try { await setDoc(doc(fb.fs, 'members', S.uid), { name, at: Date.now() }); } catch (e) { /* asked again when choosing a role */ }
  ui.joinErr = '';
  enter(S.user);
}
function logout() {
  stopListeners();
  ui.choosing = false;
  ui.auth = { mode: 'login', email: S.email, name: '', code: '', err: '', info: '', busy: false };
  if (fb) signOut(fb.auth).catch(() => {});
}

/* ------------------------------------------------------------ writes */
function writeFailed(e) {
  const code = e && e.code;
  if (code === 'permission-denied') toast('Non hai il permesso di salvare: esci e rientra.');
  else if (code === 'resource-exhausted') toast('Limite gratuito di oggi raggiunto: riprova domani.');
  else toast('Salvataggio non riuscito, riprova tra poco.');
}
function run(op, ok) { try { op().then(ok, writeFailed); } catch (e) { writeFailed(e); } }
const stamp = () => ({ by: myRole || '', uid: S.uid || '', at: Date.now() });
function showErr(id, msg) { const e = document.getElementById(id); if (e) { e.textContent = msg; e.hidden = !msg; } else if (msg) toast(msg); }

/* Moves a task through Not Started → In Progress → In Review → Done, with Blocked and audited reopening. */
function setStatus(id, to) {
  const t = TD[id];
  if (!t || !canWrite() || isCand(t) || !ST[to]) return;
  const r = rec(id) || {}, from = status(id), w = ui.work[id] || {}, why = str(w.why).trim();
  if ((to === 'blocked' || (from === 'done' && to !== 'done')) && !why) { showErr('wkErr', to === 'blocked' ? 'Scrivi il motivo del blocco.' : 'Scrivi il motivo della riapertura.'); const i = $('#wkWhy'); if (i) i.focus(); return; }
  const pr = w.pr != null ? str(w.pr).trim() : null;
  if (pr && !safeUrl(pr)) { showErr('wkErr', 'Il link alla PR/MR deve iniziare con https://'); return; }
  if (to === 'done') { const b = doneBlockers(t); if (b.length) { showErr('wkErr', 'Per portarla a Done: ' + b.join('; ') + '.'); return; } }
  const entry = Object.assign({ st: to, from }, stamp());
  if (why && (to === 'blocked' || from === 'done')) entry.why = why.slice(0, 200);
  const body = Object.assign({ status: to, s: to === 'done' ? 2 : to === 'not_started' ? 0 : 1, log: (Array.isArray(r.log) ? r.log : []).concat([entry]).slice(-20) }, stamp());
  body.reason = to === 'blocked' ? why.slice(0, 200) : '';
  if (to === 'blocked') body.prev = from;
  if (to === 'done') body.verifiedBy = myRole || '';
  if (r.derived && !S.tasks[id]) body.legacyFrom = r.derived;
  // Unsaved evidence, link and notes travel with the status change.
  if (w.ev != null) body.evidence = str(w.ev).trim().slice(0, 1500);
  if (pr != null) body.pr = pr.slice(0, 300);
  if (w.note != null) body.note = str(w.note).trim().slice(0, 500);
  S.tasks[id] = Object.assign({}, S.tasks[id] || {}, body);
  ui.work[id] = {};
  render(true);
  run(() => D.doc('tasks/' + id).merge(body), () => toast(id + ': ' + ST[to] + '.'));
}
function toggleCrit(id, i, on) {
  const t = TD[id];
  if (!t || !canWrite() || isCand(t)) return;
  const r = rec(id) || {}, crit = t.criteria.map((_, k) => !!(Array.isArray(r.crit) && r.crit[k]));
  crit[+i] = on;
  const body = Object.assign({ crit }, stamp());
  if (r.derived && !S.tasks[id]) Object.assign(body, { status: r.status, legacyFrom: r.derived });
  S.tasks[id] = Object.assign({}, S.tasks[id] || {}, body);
  render(true);
  run(() => D.doc('tasks/' + id).merge(body));
}
function saveWork(id) {
  const t = TD[id];
  if (!t || !canWrite() || isCand(t)) return;
  const r = rec(id) || {}, w = ui.work[id] || {};
  const pr = str(w.pr != null ? w.pr : r.pr).trim();
  if (pr && !safeUrl(pr)) { showErr('wkErr', 'Il link alla PR/MR deve iniziare con https://'); return; }
  const body = Object.assign({ evidence: str(w.ev != null ? w.ev : r.evidence).trim().slice(0, 1500), pr, note: str(w.note != null ? w.note : r.note).trim().slice(0, 500) }, stamp());
  if (r.derived && !S.tasks[id]) Object.assign(body, { status: r.status, legacyFrom: r.derived });
  S.tasks[id] = Object.assign({}, S.tasks[id] || {}, body);
  ui.work[id] = {};
  if (document.activeElement) document.activeElement.blur();
  render(true);
  run(() => D.doc('tasks/' + id).merge(body), () => toast('Evidenza e note salvate.'));
}
function closeGate(id) {
  const m = MSD[id], s = msState(m), f = ui.msForm[id] || {};
  if (!canWrite() || !s.ready) return;
  const ev = str(f.ev != null ? f.ev : msRec(id).evidence).trim(), dec = str(f.dec != null ? f.dec : msRec(id).decision).trim();
  if (!ev) { showErr('msErr-' + id, 'Scrivi le evidenze della chiusura.'); return; }
  const r = msRec(id), body = Object.assign({ closed: true, evidence: ev.slice(0, 1500), decision: dec.slice(0, 300), log: (Array.isArray(r.log) ? r.log : []).concat([Object.assign({ st: 'closed' }, stamp())]).slice(-20) }, stamp());
  S.cfg['ms-' + id] = Object.assign({}, r, body);
  ui.msForm[id] = {};
  render(true);
  run(() => D.doc('settings/ms-' + id).merge(body), () => toast(m.name + ' chiuso.'));
}
function reopenGate(id) {
  const m = MSD[id], f = ui.msForm[id] || {}, why = str(f.why).trim();
  if (!canWrite()) return;
  if (!why) { toast('Scrivi il motivo della riapertura.'); const i = document.getElementById('msWhy-' + id); if (i) i.focus(); return; }
  const r = msRec(id), body = Object.assign({ closed: false, log: (Array.isArray(r.log) ? r.log : []).concat([Object.assign({ st: 'reopened', why: why.slice(0, 200) }, stamp())]).slice(-20) }, stamp());
  S.cfg['ms-' + id] = Object.assign({}, r, body);
  ui.msForm[id] = {};
  render(true);
  run(() => D.doc('settings/ms-' + id).merge(body), () => toast(m.name + ' riaperto.'));
}
function saveFreeze(id, verified) {
  if (!canWrite() || !MD[id]) return;
  const r = cfg('fz-' + id) || {}, d = ui.fz[id] || {}, m = MD[id];
  const pick = k => str(d[k] != null ? d[k] : r[k] || (m.fixed && m.fixed[k]) || '').trim();
  const body = Object.assign({ ft_strategy: pick('ft_strategy').slice(0, 60), output_dim: pick('output_dim').slice(0, 12), checkpoint: pick('checkpoint').slice(0, 200), split_hash: pick('split_hash').slice(0, 100), note: pick('note').slice(0, 300), verified: !!verified }, stamp());
  if (verified && (!body.ft_strategy || !body.output_dim || !body.checkpoint)) { toast('Per verificare servono ft_strategy, output_dim e checkpoint o config.'); return; }
  if (verified && m.id !== 'zs' && !body.split_hash) { toast('Per verificare serve anche lo split hash del run.'); return; }
  S.cfg['fz-' + id] = Object.assign({}, r, body);
  ui.fz[id] = {};
  render(true);
  run(() => D.doc('settings/fz-' + id).merge(body), () => toast(verified ? 'Record di freeze verificato.' : 'Record di freeze salvato.'));
}
function unverifyFreeze(id) {
  if (!canWrite() || !MD[id]) return;
  if (msClosed('freeze')) { toast('Il Freeze baseline è chiuso: riaprilo prima nella Roadmap.'); return; }
  const body = Object.assign({ verified: false }, stamp());
  S.cfg['fz-' + id] = Object.assign({}, cfg('fz-' + id) || {}, body);
  render(true);
  run(() => D.doc('settings/fz-' + id).merge(body));
}
function parseNum(v, int) {
  const s = str(v).trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  if (!isFinite(n) || n < 0 || (int && !Number.isInteger(n)) || (!int && n > 100)) return NaN;
  return n;
}
function saveResult() {
  const sel = ui.res, isTest = sel.split === 'test', p = pretest();
  if (!canWrite() || (isTest && !(p.freeze && p.ext))) return;
  const rid = resId(sel.model, sel.split, isTest ? sel.bench : 'gsvxs'), cur = cfg(rid) || {}, d = ui.resDraft[rid] || {};
  const read = k => d[k] != null ? d[k] : cur[k] != null ? String(cur[k]) : '';
  const out = {};
  for (const [k, int] of [['r1'], ['r5'], ['r10'], ['r20'], ['queries', true], ['qwp', true]]) {
    const n = parseNum(read(k), int);
    if (Number.isNaN(n)) { showErr('resErr', (int ? 'Usa un numero intero per ' : 'Usa una percentuale fra 0 e 100 per ') + ({ r1: 'R@1', r5: 'R@5', r10: 'R@10', r20: 'R@20', queries: 'le query', qwp: 'le query senza positivi' })[k] + '.'); return; }
    out[k] = n;
  }
  if (out.r1 == null) { showErr('resErr', 'Serve almeno R@1.'); return; }
  const body = Object.assign(out, { model: sel.model, split: sel.split, bench: isTest ? sel.bench : 'gsvxs', unit: '%', source: str(read('source')).trim().slice(0, 200) }, stamp());
  S.cfg[rid] = body;
  ui.resDraft[rid] = {};
  if (document.activeElement) document.activeElement.blur();
  render(true);
  run(() => D.doc('settings/' + rid).set(body), () => toast('Risultato salvato.'));
}
async function cycleExtra(id) {
  if (!canWrite()) return;
  const cur = (S.tasks[id] || {}).s, s = ((cur === 1 || cur === 2 ? cur : 0) + 1) % 3;
  const body = Object.assign({ s }, stamp());
  S.tasks[id] = body; want[id] = body;
  render(true);
  if (S.busy.has(id)) return;
  S.busy.add(id);
  try { while (want[id]) { const b = want[id]; delete want[id]; await D.doc('tasks/' + id).set(b); } }
  catch (e) { delete want[id]; writeFailed(e); }
  S.busy.delete(id);
}
function sendRequest() {
  const d = ui.draft, err = $('#reqErr');
  const fail = m => { if (err) { err.textContent = m; err.hidden = false; } };
  if (!myRole || !canWrite()) return;
  if (!d.to) return fail('Scegli a chi mandarla.');
  const text = d.text.trim();
  if (!text) { const t = $('#reqText'); if (t) t.focus(); return fail('Scrivi il messaggio.'); }
  const body = { from: myRole, to: d.to, kind: KINDS[d.kind] ? d.kind : 'confronto', text: text.slice(0, 1000), task: d.task || '', at: Date.now(), status: 'open', reply: '' };
  run(() => D.collection('requests').add(body));
  ui.draft = { to: '', kind: 'confronto', text: '', task: '' };
  if (document.activeElement) document.activeElement.blur();
  render(true);
  toast(body.to === 'all' ? 'Richiesta mandata a tutto il gruppo.' : 'Richiesta mandata a Persona ' + R[body.to].n + '.');
}
function resolveReq(id) {
  if (!canWrite()) return;
  const reply = (ui.replies[id] || '').trim().slice(0, 300);
  run(() => D.doc('requests/' + id).update({ status: 'done', doneAt: Date.now(), doneBy: myRole || '', reply }));
  delete ui.replies[id];
  toast('Richiesta risolta.');
}
function addExtra() {
  const inp = $('#exT'), title = (inp ? inp.value : '').trim(), r = $('#exR').value, g = $('#exG').value;
  if (!title) { if (inp) inp.focus(); return; }
  if (!(R[r] || r === 'all') || !MSD[g] || !canWrite()) return;
  // 'ic' is how the previous version named the integration checkpoint: keeping it lets a rollback still show the task.
  run(() => D.collection('extra').add({ t: title.slice(0, 140), r, g: g === 'int' ? 'ic' : g, by: myRole || '', at: Date.now() }));
  ui.extra = { t: '', r, g };
  if (document.activeElement) document.activeElement.blur();
  render(true);
  toast('Attività aggiunta.');
}
function extNotes() {
  return { why: str(ui.extWhy != null ? ui.extWhy : plan().why).trim().slice(0, 1000), split: str(ui.extSplit != null ? ui.extSplit : plan().split).trim().slice(0, 1000) };
}
function chooseExt(v) {
  if (!canWrite()) return;
  const body = Object.assign({ ext: v, extConfirmed: false }, extNotes(), stamp());
  S.cfg.plan = Object.assign({}, plan(), body);
  ui.extWhy = null; ui.extSplit = null;
  render(true);
  run(() => D.doc('settings/plan').merge(body), () => toast(v ? 'Estensione scelta: ' + v + '.' : 'Scelta annullata.'));
}
function saveExtNotes() {
  if (!canWrite()) return;
  // Only the notes: the choice and its author stay as they are.
  const body = Object.assign(extNotes(), { notesBy: myRole || '', notesAt: Date.now() });
  S.cfg.plan = Object.assign({}, plan(), body);
  ui.extWhy = null; ui.extSplit = null;
  if (document.activeElement) document.activeElement.blur();
  render(true);
  run(() => D.doc('settings/plan').merge(body), () => toast('Motivazione e ripartizione salvate.'));
}
function confirmExt(on) {
  if (!canWrite() || extChoice() !== '6.4') return;
  const body = Object.assign({ extConfirmed: !!on }, stamp());
  S.cfg.plan = Object.assign({}, plan(), body);
  render(true);
  run(() => D.doc('settings/plan').merge(body), () => toast(on ? 'Ripartizione della 6.4 confermata: le 12 schede sono attive.' : 'Conferma annullata.'));
}
function migApply(old, to) {
  if (!canWrite() || !LEG[old] || !TD[to]) return;
  if (S.tasks[to]) { toast(to + ' ha già uno stato: nessuna modifica.'); return; }
  const l = S.tasks[old], st = normStatus(l), b = writeBatch(fb.fs);
  b.set(doc(fb.fs, 'tasks', to), Object.assign({ status: st, s: st === 'done' ? 2 : st === 'not_started' ? 0 : 1, legacyFrom: old, legacyRaw: { s: l.s == null ? null : l.s, by: str(l.by), at: l.at || 0 } }, stamp()));
  b.set(doc(fb.fs, 'settings', 'mig-' + old), Object.assign({ decision: 'applied', to }, stamp()));
  b.commit().then(() => toast('Stato di ' + old + ' applicato a ' + to + '.'), writeFailed);
}
function migKeep(old) {
  if (!canWrite() || !LEG[old]) return;
  run(() => D.doc('settings/mig-' + old).set(Object.assign({ decision: 'legacy' }, stamp())), () => toast(old + ' resta nel catalogo precedente.'));
}
async function exportData() {
  if (!canWrite()) return;
  try {
    const out = { exportedAt: new Date().toISOString(), catalog: K.CATALOG_VERSION, collections: {} };
    for (const c of ['roles', 'members', 'tasks', 'requests', 'extra', 'settings']) {
      const snap = await getDocs(collection(fb.fs, c));
      out.collections[c] = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
    }
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'guida-vpr-dati-' + romeISO() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Copia dei dati scaricata.');
  } catch (e) { toast('Non riesco a leggere tutti i dati: riprova tra poco.'); }
}

/* ------------------------------------------------------------ events */
document.addEventListener('click', e => {
  const stn = e.target.closest('.stn');
  if (stn && R[stn.dataset.role]) { location.hash = '#ruolo-' + R[stn.dataset.role].n; return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.type === 'checkbox') return;
  const a = el.dataset.act, id = el.dataset.id || '';
  if (a === 'auth-mode') {
    const au = ui.auth;
    au.email = val('auEmail') || au.email; au.name = val('auName') || au.name; au.code = val('auCode') || au.code;
    au.mode = el.dataset.v === 'login' ? 'login' : 'register'; au.err = ''; au.info = '';
    render(true);
  }
  else if (a === 'reset-pw') resetPw();
  else if (a === 'logout') logout();
  else if (a === 'retry') enter(S.user);
  else if (a === 'pick') pickRole(el.dataset.role);
  else if (a === 'browse') { browsing = true; local.set('vpr-browse', '1'); render(true); }
  else if (a === 'change-role') { ui.prevRole = myRole; ui.choosing = true; ui.confirm = ''; if (route() === 'mappa') render(true); else location.hash = '#mappa'; window.scrollTo(0, 0); }
  else if (a === 'cancel-pick') { ui.choosing = false; ui.confirm = ''; ui.prevRole = null; render(true); }
  else if (a === 'filt') { const k = el.dataset.f, v = el.dataset.v; ui.f[k] = k === 'ready' ? v === 'true' : v; render(true); }
  else if (a === 'rfilter') { ui.reqFilter = el.dataset.f; render(true); }
  else if (a === 'to') { ui.draft.to = el.dataset.to; render(true); }
  else if (a === 'kind') { ui.draft.kind = el.dataset.kind; render(true); }
  else if (a === 'ask') { ui.draft.to = el.dataset.to; location.hash = '#richieste'; }
  else if (a === 'ask-task') { ui.draft.task = id; const t = TD[id]; ui.draft.to = t && t.owner && t.owner !== myRole ? t.owner : ui.draft.to; location.hash = '#richieste'; }
  else if (a === 'pick-res') { ui.res = { model: id, split: el.dataset.v, bench: el.dataset.i === 'gsvxs' ? ui.res.bench : el.dataset.i }; render(true); const b = $('#resBox'); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else if (a === 'export') exportData();
  else if (!canWrite()) return;
  else if (a === 'st') setStatus(id, el.dataset.v);
  else if (a === 'save-work') saveWork(id);
  else if (a === 'ms-close') closeGate(id);
  else if (a === 'ms-reopen') reopenGate(id);
  else if (a === 'fz-save') saveFreeze(id, false);
  else if (a === 'fz-verify') saveFreeze(id, true);
  else if (a === 'fz-unverify') unverifyFreeze(id);
  else if (a === 'res-clear') { delete S.cfg[id]; render(true); run(() => D.doc('settings/' + id).delete(), () => toast('Risultato tolto.')); }
  else if (a === 'ext') chooseExt(el.dataset.v);
  else if (a === 'ext-confirm') confirmExt(el.dataset.v === '1');
  else if (a === 'ext-save') saveExtNotes();
  else if (a === 'cycle-extra') cycleExtra(id);
  else if (a === 'mig-apply') migApply(id, el.dataset.v);
  else if (a === 'mig-keep') migKeep(id);
  else if (a === 'resolve') resolveReq(id);
  else if (a === 'reopen') run(() => D.doc('requests/' + id).update({ status: 'open', doneAt: 0, doneBy: '', reply: '' }));
  else if (a === 'withdraw') run(() => D.doc('requests/' + id).delete(), () => toast('Richiesta ritirata.'));
  else if (a === 'del-extra') run(() => D.doc('extra/' + id).delete().then(() => D.doc('tasks/' + id).delete()));
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset || {};
  if (d.act === 'crit') toggleCrit(d.id, d.i, t.checked);
  else if (d.act === 'check') {
    if (!canWrite()) return;
    const body = Object.assign({ done: t.checked }, stamp());
    S.cfg['ck-' + d.id] = body; render(true);
    run(() => D.doc('settings/ck-' + d.id).set(body));
  }
  else if (t.id === 'fStatus') { ui.f.status = t.value; render(true); }
  else if (t.id === 'fContract') { ui.f.contract = t.value; render(true); }
  else if (t.id === 'resModel') { ui.res.model = t.value; render(true); }
  else if (t.id === 'resSplit') { ui.res.split = t.value; render(true); }
  else if (t.id === 'resBench') { ui.res.bench = t.value; render(true); }
  else if (t.id === 'reqTask') ui.draft.task = t.value;
  else if (t.id === 'exR') ui.extra.r = t.value;
  else if (t.id === 'exG') ui.extra.g = t.value;
});
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset || {};
  const work = k => { (ui.work[d.id] = ui.work[d.id] || {})[k] = t.value; };
  if (t.id === 'reqText') ui.draft.text = t.value;
  else if (t.id === 'exT') ui.extra.t = t.value;
  else if (t.id === 'pickName') { S.myName = t.value; const er = $('#pickErr'); if (er) er.hidden = true; }
  else if (t.id === 'auEmail') ui.auth.email = t.value.trim();
  else if (t.id === 'auName') ui.auth.name = t.value;
  else if (t.id === 'auCode') ui.auth.code = t.value.trim();
  else if (t.id === 'wkWhy') { work('why'); const er = $('#wkErr'); if (er) er.hidden = true; }
  else if (t.id === 'wkEv') work('ev');
  else if (t.id === 'wkPr') work('pr');
  else if (t.id === 'wkNote') work('note');
  else if (t.id === 'extWhy') ui.extWhy = t.value;
  else if (t.id === 'extSplit') ui.extSplit = t.value;
  else if (d.ms) { const f = ui.msForm[d.ms] = ui.msForm[d.ms] || {}; f[t.id.startsWith('msEv') ? 'ev' : t.id.startsWith('msDec') ? 'dec' : 'why'] = t.value; }
  else if (d.fz) (ui.fz[d.fz] = ui.fz[d.fz] || {})[d.k] = t.value;
  else if (d.res) { (ui.resDraft[d.res] = ui.resDraft[d.res] || {})[d.k] = t.value; showErr('resErr', ''); }
  else if (t.id && t.id.startsWith('rep-')) ui.replies[t.id.slice(4)] = t.value;
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'authForm') submitAuth();
  else if (id === 'joinForm') join();
  else if (id === 'reqForm') sendRequest();
  else if (id === 'extraForm') addExtra();
  else if (id === 'resForm') saveResult();
});

/* ------------------------------------------------------------ signing in and shared data */
let entering = 0;
async function enter(user) {
  const n = ++entering;
  stopListeners();
  ui.choosing = false; ui.prevRole = null; ui.confirm = '';
  if (!user) {
    S.user = null; S.uid = null; S.email = ''; S.myName = ''; S.phase = 'signedOut';
    render(true);
    return;
  }
  S.user = user; S.uid = user.uid; S.email = user.email || ''; S.phase = 'loading';
  render(true);
  const reg = ui.reg;
  ui.reg = null;
  if (reg) {
    try { await setDoc(doc(fb.fs, 'joins', user.uid), { code: reg.code, at: Date.now() }); }
    catch (e) {
      if (n !== entering) return;
      S.myName = reg.name; S.phase = 'joining'; ui.joinErr = e && e.code === 'permission-denied' ? WRONG_CODE : netText(e);
      render(true);
      return;
    }
    try { await setDoc(doc(fb.fs, 'members', user.uid), { name: reg.name, at: Date.now() }); } catch (e) { /* asked again when choosing a role */ }
  }
  let me = null;
  try { const snap = await getDoc(doc(fb.fs, 'members', user.uid)); me = snap.exists() ? snap.data() : null; }
  catch (e) {
    if (n !== entering) return;
    if (e && e.code === 'permission-denied') { S.phase = 'joining'; render(true); return; }
    S.phase = 'error'; S.errMsg = netText(e); render(true);
    return;
  }
  if (n !== entering) return;
  S.myName = (me && typeof me.name === 'string' && me.name.trim()) || user.displayName || (reg && reg.name) || '';
  S.phase = 'ready';
  listen();
  render(true);
}
function stopListeners() {
  unsubs.splice(0).forEach(u => { try { u(); } catch (e) { /* already closed */ } });
  S.got = new Set(); S.seen = new Set(); S.slow = false;
  S.roles = dict(); S.tasks = dict(); S.extra = []; S.reqs = []; S.cfg = dict();
}
function listen() {
  stopListeners();
  const timer = setTimeout(() => { if (S.got.size < 5) { S.slow = true; render(); } }, 10000);
  unsubs.push(() => clearTimeout(timer));
  const got = (k, snap) => { S.seen.add(k); if (!snap.metadata || !snap.metadata.fromCache) S.got.add(k); if (S.got.size >= 5) { clearTimeout(timer); S.slow = false; } };
  const fail = e => {
    if (e && e.code === 'permission-denied' && S.user) { stopListeners(); S.phase = 'joining'; render(true); return; }
    clearTimeout(timer); S.slow = true; render();
  };
  unsubs.push(D.collection('roles').onSnapshot(snap => {
    S.roles = dict();
    snap.docs.forEach(d => { const v = d.data(); if (R[d.id] && v) S.roles[d.id] = v; });
    got('roles', snap); render();
  }, fail));
  unsubs.push(D.collection('tasks').onSnapshot(snap => {
    const next = dict();
    snap.docs.forEach(d => { const v = d.data(); if (v) next[d.id] = v; });
    S.busy.forEach(id => { if (S.tasks[id]) next[id] = S.tasks[id]; });
    S.tasks = next;
    got('tasks', snap); render();
  }, fail));
  unsubs.push(D.collection('requests').orderBy('at', 'desc').limit(300).onSnapshot(snap => {
    const valid = q => !!q && !!R[q.from] && (!!R[q.to] || q.to === 'all') && typeof q.text === 'string';
    const fresh = S.seen.has('reqs') ? snap.docChanges().filter(c => c.type === 'added' && !(c.doc.metadata && c.doc.metadata.hasPendingWrites)).map(c => c.doc.data()).filter(valid) : [];
    S.reqs = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id })).filter(valid);
    got('reqs', snap);
    const me = myRoleOf(), forMe = fresh.filter(q => me && q.status !== 'done' && q.from !== me && (q.to === me || q.to === 'all'));
    if (forMe.length === 1) toast('Nuova richiesta da Persona ' + R[forMe[0].from].n + (forMe[0].to === 'all' ? ' a tutto il gruppo.' : ' per te.'));
    else if (forMe.length > 1) toast(forMe.length + ' nuove richieste per te.');
    render();
  }, fail));
  unsubs.push(D.collection('extra').onSnapshot(snap => {
    S.extra = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }))
      .filter(x => typeof x.t === 'string' && x.t.trim() && (R[x.r] || x.r === 'all') && (MSD[x.g] || EXTRA_GATE[x.g]))
      .sort((a, b) => (+a.at || 0) - (+b.at || 0));
    got('extra', snap); render();
  }, fail));
  unsubs.push(D.collection('settings').onSnapshot(snap => {
    const next = dict();
    snap.docs.forEach(d => { const v = d.data(); if (v) next[d.id] = v; });
    S.cfg = next;
    got('settings', snap); render();
  }, fail));
}
function boot() {
  window.__vprBooted = true;
  if (route().startsWith('g-')) ui.scrollTo = route();
  if (!firebaseConfig || !firebaseConfig.apiKey) { S.phase = 'unconfigured'; render(true); return; }
  try {
    const app = initializeApp(firebaseConfig);
    fb = { auth: getAuth(app), fs: getFirestore(app) };
    fb.auth.languageCode = 'it';
  } catch (e) { S.phase = 'error'; S.errMsg = 'La configurazione di Firebase non è valida.'; render(true); return; }
  render(true);
  onAuthStateChanged(fb.auth, user => { enter(user); });
}
setInterval(() => { if (!isTyping()) render(); }, 60000);
boot();
