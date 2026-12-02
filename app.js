// Guida progetto VPR: the shared guide of the four-person AML project.
// The site is static; accounts and shared data live in Firebase (Authentication + Cloud Firestore).
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, collection, getDoc, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, query, orderBy, limit, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './config.js';

const dict = o => Object.assign(Object.create(null), o || {});

/* ------------------------------------------------------------ the plan, from the project document */
const ROLES = [
  { id: 'p1', n: 1, short: 'Data & GeM', title: 'Data Engineering & GeM', sub: 'Data management, reproducibility, first learned aggregator',
    resp: ['Dataset loading e preprocessing.', 'Split persistente Training/Validation.', 'Verifica delle coordinate e dei Place IDs.', 'Implementazione e addestramento GeM.', 'Esperimenti di Validation relativi a GeM.'],
    files: ['datasets/', 'splits/', 'download_datasets.py', 'models/aggregators/gem.py'],
    dod: 'Dataset riproducibili, batch corretti, GeM funzionante e risultati sperimentali documentati.',
    mock: ['Fake image files + synthetic place IDs', 'Test DataLoader'],
    ext: { '6.3': 'Descriptor-distance uncertainty e SUE', '6.4': 'PCA' }, load: '' },
  { id: 'p2', n: 2, short: 'Training & NetVLAD', title: 'Training Engine & NetVLAD', sub: 'Metric learning, optimization, cluster aggregation',
    resp: ['Contrastive Loss comune.', 'Training loop indipendente dall’aggregatore.', 'Checkpointing e Resume.', 'Implementazione NetVLAD.', 'Cluster initialization.', 'Addestramento ed esperimenti NetVLAD.'],
    files: ['training.py', 'utils.py', 'models/aggregators/netvlad.py'],
    dod: 'Training riproducibile e riprendibile, Loss verificata, NetVLAD addestrato e documentato.',
    mock: ['Dummy model + artificial image batches', 'Test training and checkpointing'],
    ext: { '6.3': 'Proposed uncertainty score, eventualmente learned', '6.4': 'PCA with Whitening' },
    load: 'Carico particolarmente importante sul Training Engine.' },
  { id: 'p3', n: 3, short: 'Evaluation', title: 'Evaluation & Experimental Framework', sub: 'Retrieval, metrics, experiment analysis, extension',
    resp: ['Descriptor extraction e caching.', 'Similarity Search e Recall@N.', 'Validation protocol.', 'Evaluator comune per tutti i modelli.', 'Raccolta risultati e analisi degli errori.', 'Coordinamento scientifico dell’estensione.'],
    files: ['evaluation.py', 'extensions/', 'script di analisi e generazione delle tabelle'],
    dod: 'Protocollo sperimentale unico, metriche verificate, risultati riproducibili e infrastruttura dell’estensione.',
    mock: ['Synthetic descriptors + known coordinates', 'Test Recall@N'],
    ext: { '6.3': 'AUPRC, Spearman, R², AUSC e protocollo comune', '6.4': 'Evaluation e memory-performance curves' },
    load: 'Ha la responsabilità operativa dell’integrazione sperimentale, della baseline GAP dopo che il backbone è disponibile e della preparazione dell’estensione.' },
  { id: 'p4', n: 4, short: 'Architecture & SALAD', title: 'Model Architecture & SALAD', sub: 'Backbone, transfer learning, advanced aggregation',
    resp: ['ResNet18 Feature Extraction.', 'Backbone Truncation e Layer Freezing.', 'Modular VPR Model.', 'GAP zero-shot baseline.', 'Fine-Tuning strategy pilot.', 'Adattamento CNN-SALAD.', 'Addestramento ed esperimenti SALAD.'],
    files: ['models/resnet.py', 'models/__init__.py', 'models/aggregators/salad.py'],
    dod: 'Backbone configurabile, strategia comune di Fine-Tuning selezionata e SALAD addestrato e documentato.',
    mock: ['Artificial images and feature maps', 'Test shapes and gradients'],
    ext: { '6.3': 'PA-score e analisi della metodologia', '6.4': 'Learned Whitening' },
    load: 'Probabilmente il carico teorico e architetturale maggiore.' },
];
const R = dict(Object.fromEntries(ROLES.map(r => [r.id, r])));
const GATES = [
  { id: 'g0', name: 'Gate 0', date: '2026-12-03', exit: 'Ruoli e interfacce congelati' },
  { id: 'ic', name: 'Integration checkpoint', short: 'Integrazione', date: '2026-12-05', exit: 'Componenti principali integrabili' },
  { id: 'g1', name: 'Gate 1', date: '2026-12-09', exit: 'Pipeline funzionante e pilot concluso' },
  { id: 'g2', name: 'Gate 2', date: '2026-12-20', exit: 'Tre aggregatori addestrati' },
  { id: 'g3', name: 'Gate 3', date: '2027-01-06', exit: 'Estensione completata' },
  { id: 'sub', name: 'Submission', short: 'Consegna', date: '2027-01-14', exit: 'Codice e report consegnabili' },
].map(g => Object.assign(g, { t: new Date(g.date + 'T12:00:00').getTime() }));
const G = dict(Object.fromEntries(GATES.map(g => [g.id, g])));
const T = (id, r, g, t, d) => ({ id, r, g, t, d: d || '' });
const TASKS = [
  T('p1-if', 'p1', 'g0', 'Interfacce Dataset e DataLoader concordate', 'Dataset: Place index → Images + Place ID. DataLoader: Places → [P,M,3,224,224] + labels.'),
  T('p1-load', 'p1', 'ic', 'Dataset loading e preprocessing'),
  T('p1-split', 'p1', 'ic', 'Split persistente Training/Validation'),
  T('p1-coord', 'p1', 'ic', 'Verifica delle coordinate e dei Place IDs'),
  T('p1-mock', 'p1', 'ic', 'DataLoader testato con immagini finte e place ID sintetici'),
  T('p1-gem', 'p1', 'g1', 'Implementazione GeM', 'models/aggregators/gem.py'),
  T('p1-gemtrain', 'p1', 'g2', 'Addestramento GeM ed esperimenti di Validation'),
  T('p1-ext', 'p1', 'g3', 'Work package dell’estensione'),
  T('p1-rep', 'p1', 'sub', 'Parte del report su dati e GeM'),
  T('p2-if', 'p2', 'g0', 'Interfaccia della Loss concordata', 'Loss: [B,d], [B], margin → Scalar.'),
  T('p2-loss', 'p2', 'ic', 'Contrastive Loss comune'),
  T('p2-loop', 'p2', 'ic', 'Training loop indipendente dall’aggregatore'),
  T('p2-ckpt', 'p2', 'ic', 'Checkpointing e Resume'),
  T('p2-mock', 'p2', 'ic', 'Training e checkpoint testati con dummy model e batch artificiali'),
  T('p2-pilot', 'p2', 'g1', 'Supporto al Fine-Tuning pilot'),
  T('p2-nv', 'p2', 'g1', 'Implementazione NetVLAD e cluster initialization', 'models/aggregators/netvlad.py'),
  T('p2-nvtrain', 'p2', 'g2', 'Addestramento ed esperimenti NetVLAD'),
  T('p2-ext', 'p2', 'g3', 'Work package dell’estensione'),
  T('p2-rep', 'p2', 'sub', 'Parte del report su training e NetVLAD'),
  T('p3-if', 'p3', 'g0', 'Interfacce di Retrieval ed Evaluation concordate', 'Retrieval: descrittori di query e database → Top-20 indices + scores. Evaluation: rankings + metadati geografici → Recall.'),
  T('p3-desc', 'p3', 'ic', 'Descriptor extraction e caching'),
  T('p3-search', 'p3', 'ic', 'Similarity Search e Recall@N'),
  T('p3-mock', 'p3', 'ic', 'Recall@N verificata su descrittori sintetici con risultato noto'),
  T('p3-eval', 'p3', 'ic', 'Evaluator comune per tutti i modelli'),
  T('p3-proto', 'p3', 'g1', 'Validation protocol'),
  T('p3-gap', 'p3', 'g1', 'Valutazione della baseline GAP, appena il backbone è disponibile'),
  T('p3-pilot', 'p3', 'g1', 'Supporto al Fine-Tuning pilot'),
  T('p3-res', 'p3', 'g2', 'Raccolta risultati e analisi degli errori'),
  T('p3-ext', 'p3', 'g3', 'Coordinamento scientifico e infrastruttura dell’estensione'),
  T('p3-tab', 'p3', 'sub', 'Script di analisi e generazione delle tabelle'),
  T('p4-if', 'p4', 'g0', 'Interfacce Backbone, Aggregator e VPR Model concordate, con output_dim', 'Backbone: [B,3,224,224] → [B,C,H,W]. Aggregator: [B,C,H,W] → [B,d]. VPR Model: → Normalized [B,d].'),
  T('p4-resnet', 'p4', 'ic', 'ResNet18 Feature Extraction'),
  T('p4-trunc', 'p4', 'ic', 'Backbone Truncation e Layer Freezing'),
  T('p4-model', 'p4', 'ic', 'Modular VPR Model'),
  T('p4-mock', 'p4', 'ic', 'Shape e gradienti testati con immagini e feature map artificiali'),
  T('p4-gap', 'p4', 'g1', 'GAP zero-shot baseline'),
  T('p4-pilot', 'p4', 'g1', 'Fine-Tuning strategy pilot', 'Responsabile, con il supporto delle Persone 2 e 3.'),
  T('p4-salad', 'p4', 'g2', 'Adattamento CNN-SALAD', 'models/aggregators/salad.py'),
  T('p4-saladtrain', 'p4', 'g2', 'Addestramento ed esperimenti SALAD'),
  T('p4-ext', 'p4', 'g3', 'Work package dell’estensione'),
  T('p4-rep', 'p4', 'sub', 'Parte del report su architettura e SALAD'),
  T('all-freeze0', 'all', 'g0', 'Ruoli e interfacce congelati da tutti'),
  T('all-strategy', 'all', 'g1', 'Strategia sperimentale comune congelata dopo il pilot'),
  T('all-ext', 'all', 'g1', 'Estensione scelta tra 6.3 e 6.4', 'Con letteratura, risorse ed errori sul Validation Set: mai i dati di test.'),
  T('all-freeze2', 'all', 'g2', 'Configurazioni delle baseline congelate'),
  T('all-final', 'all', 'g3', 'Esperimenti finali di baseline ed estensione'),
  T('all-report', 'all', 'sub', 'Report completo, scritto progressivamente da tutti'),
  T('all-code', 'all', 'sub', 'Codice consegnabile'),
];
const CONTRACTS = [
  ['Dataset', 'Place index', 'Images + Place ID', 'p1'],
  ['DataLoader', 'Places', '[P,M,3,224,224] + labels', 'p1'],
  ['Backbone', '[B,3,224,224]', '[B,C,H,W]', 'p4'],
  ['Aggregator', '[B,C,H,W]', '[B,d]', 'p1 p2 p4'],
  ['VPR Model', '[B,3,224,224]', 'Normalized [B,d]', 'p4'],
  ['Loss', '[B,d], [B], margin', 'Scalar', 'p2'],
  ['Retrieval', 'Query and database descriptors', 'Top-20 indices + scores', 'p3'],
  ['Evaluation', 'Rankings + geographical metadata', 'Recall metrics', 'p3'],
];
const MATRIX = [
  ['Data Management', '●', '', '', ''], ['Contrastive Loss', '', '●', '', ''], ['Training Engine', '', '●', '', ''],
  ['Evaluation Engine', '', '', '●', ''], ['Backbone', '', '', '', '●'], ['GAP evaluation', '', '', '●', ''],
  ['Fine-Tuning pilot', '', '○', '○', '●'], ['GeM', '●', '', '', ''], ['NetVLAD', '', '●', '', ''],
  ['SALAD', '', '', '', '●'], ['Extension', '●', '●', '●', '●'], ['Report', '●', '●', '●', '●'],
];
const EXT_ROWS = [['Interesse teorico', 'Molto alto', 'Alto'], ['Nuovo training del backbone', 'No', 'No'], ['Costo computazionale', 'Basso–medio', 'Basso–medio'],
  ['Complessità matematica', 'Alta', 'Media'], ['Parallelizzabilità', 'Alta', 'Alta'], ['Rischio temporale', 'Medio', 'Basso–medio']];
const KINDS = dict({ confronto: 'Confronto', controllo: 'Controllo', blocco: 'Mi blocca' });

/* ------------------------------------------------------------ helpers */
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const local = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* only a per-viewer convenience */ } },
};
const MS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const ML = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const day0 = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const daysTo = t => Math.round((day0(t) - day0(Date.now())) / 864e5);
const dShort = t => { const d = new Date(t); return d.getDate() + ' ' + MS[d.getMonth()]; };
const dLong = t => { const d = new Date(t); return d.getDate() + ' ' + ML[d.getMonth()]; };
const hm = t => { const d = new Date(t); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
const rel = n => n === 0 ? 'oggi' : n === 1 ? 'domani' : n === -1 ? 'ieri' : n > 1 ? 'tra ' + n + ' giorni' : (-n) + ' giorni fa';
function ago(t) {
  if (!(typeof t === 'number' && t > 0)) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'adesso';
  if (s < 3600) return Math.floor(s / 60) + ' min fa';
  const n = daysTo(t);
  if (n === 0) return 'oggi alle ' + hm(t);
  if (n === -1) return 'ieri alle ' + hm(t);
  return WD[new Date(t).getDay()] + ' ' + dLong(t);
}
const roleColor = id => id === 'all' ? 'var(--all)' : 'var(--' + id + ')';
let toastTimer = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3600); }

/* ------------------------------------------------------------ state */
const S = { phase: 'loading', user: null, uid: null, email: '', myName: '', errMsg: '', roles: dict(), tasks: dict(), extra: [], reqs: [], plan: {}, got: new Set(), seen: new Set(), slow: false, busy: new Set() };
let myRole = null;
let browsing = local.get('vpr-browse') === '1';
const ui = { reqFilter: 'open', taskFilter: 'all', draft: { to: '', kind: 'confronto', text: '', task: '' }, extra: { t: '', r: '', g: 'g1' },
  replies: dict(), flags: dict(), pending: false, choosing: false, prevRole: null, confirm: '',
  auth: { mode: local.get('vpr-account') ? 'login' : 'register', email: '', name: '', code: '', err: '', info: '', busy: false }, reg: null, joinErr: '' };
const want = dict();
const unsubs = [];
let fb = null;

const myRoleOf = () => S.uid ? Object.keys(R).find(k => S.roles[k] && S.roles[k].uid === S.uid) || null : null;
const allTasks = () => TASKS.concat(S.extra.map(x => ({ id: x.id, r: x.r, g: x.g, t: x.t.trim().slice(0, 140), d: 'Aggiunta dal gruppo', extra: true })));
const st = id => { const v = S.tasks[id] && S.tasks[id].s; return v === 1 || v === 2 ? v : 0; };
const doneOf = list => list.filter(t => st(t.id) === 2).length;
const pct = list => list.length ? Math.round(doneOf(list) / list.length * 100) : 0;
const ofRole = rid => allTasks().filter(t => t.r === rid);
const openFor = rid => S.reqs.filter(q => q.status !== 'done' && (q.to === rid || q.to === 'all') && q.from !== rid);
const nextGate = () => GATES.find(g => daysTo(g.t) >= 0) || GATES[GATES.length - 1];
const canWrite = () => S.phase === 'ready' && !!fb;
const holder = rid => { const d = S.roles[rid]; return d && typeof d.name === 'string' ? d.name.trim().slice(0, 40) : ''; };
const extChoice = () => S.plan.ext === '6.3' || S.plan.ext === '6.4' ? S.plan.ext : '';
function openOnTask() { const m = dict(); S.reqs.forEach(q => { if (q.status !== 'done' && typeof q.task === 'string' && q.task) m[q.task] = (m[q.task] || 0) + 1; }); return m; }

/* Firestore, behind the small surface the views use */
const D = {
  doc(path) {
    const ref = doc(fb.fs, path);
    return {
      set: d => setDoc(ref, d), update: d => updateDoc(ref, d), delete: () => deleteDoc(ref),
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
const route = () => (location.hash || '').slice(1) || 'mappa';
const pickShowing = () => S.phase === 'ready' && route() === 'mappa' && (ui.choosing || (!myRole && !browsing));
function renderFrame() {
  const ready = S.phase === 'ready', r = route(), mine = ready && myRole ? openFor(myRole).length : 0;
  const tabs = [['mappa', 'Mappa'], ['checklist', 'Checklist'], ['richieste', 'Richieste'], ['piano', 'Piano']];
  $('#nav').hidden = !ready;
  $('#nav').innerHTML = ready ? tabs.map(([id, label]) => '<a href="#' + id + '"' + (r === id ? ' aria-current="page"' : '') +
    (id === 'richieste' && mine ? ' aria-label="Richieste, ' + mine + ' aperte per te">' + label + '<span class="badge">' + mine + '</span>' : '>' + label) + '</a>').join('') : '';
  if (!ready) $('#me').innerHTML = '';
  else if (myRole) {
    const ro = R[myRole];
    $('#me').innerHTML = '<a href="#ruolo-' + ro.n + '" title="La tua pagina"><span class="dot" style="--c:var(--' + ro.id + ')">' + ro.n + '</span>' + esc(holder(myRole) || 'Persona ' + ro.n) + '</a>';
  } else $('#me').innerHTML = pickShowing() ? '' : '<button class="btn ghost" data-act="change-role">Scegli il tuo ruolo</button>';
  $('#notice').innerHTML = ready && S.slow ? '<div class="band" style="padding-block:10px 0"><p class="notice">I dati non arrivano: controlla la connessione. Quello che vedi potrebbe non essere aggiornato.</p></div>' : '';
  $('#foot').innerHTML = S.user ? '<div class="wrap">Sei entrato come <b>' + esc(S.email) + '</b>. <button class="link inl" data-act="logout">Esci</button></div>' : '';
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
  else if (r === 'checklist') app.innerHTML = viewChecklist();
  else if (r === 'richieste') app.innerHTML = viewRequests();
  else if (r === 'piano') app.innerHTML = viewPlan();
  else if (/^ruolo-[1-4]$/.test(r)) app.innerHTML = viewRole(ROLES[+r.slice(6) - 1]);
  else app.innerHTML = viewHome();
  mountMap();
  if (fk) { const el = [...document.querySelectorAll('#app [data-act], #me [data-act]')].find(e => keyOf(e) === fk); if (el) el.focus({ preventScroll: true }); }
}
function keyOf(e) { const d = e.dataset; return [d.act, d.id || d.role || d.f || d.to || d.kind || d.v || ''].join('|'); }
function focusKey() { const a = document.activeElement; return a && a !== document.body && a.dataset && a.dataset.act ? keyOf(a) : null; }
function isTyping() { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !!a.closest('#app'); }
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pending && !isTyping()) render(); }, 250));
window.addEventListener('hashchange', () => {
  if (ui.choosing && route() !== 'mappa') { ui.choosing = false; ui.confirm = ''; ui.prevRole = null; }
  render(true);
  window.scrollTo(0, 0);
});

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
    '<p class="lede">Lo spazio del gruppo per il progetto 4 di AML: ruoli, roadmap, checklist e richieste tra i quattro membri.</p>' +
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

/* ------------------------------------------------------------ choosing a role */
function viewPick() {
  const back = ui.choosing && ui.prevRole;
  return '<section class="band"><div class="wrap"><h1>Chi sei nel gruppo?</h1>' +
    '<p class="lede">Scegli il tuo ruolo: la sua pagina diventa la tua, con la roadmap e le richieste che ti mandano gli altri. Puoi cambiarlo quando vuoi.</p>' +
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

/* ------------------------------------------------------------ home: the route map */
function viewHome() {
  const all = allTasks(), g = nextGate(), n = daysTo(g.t);
  const lead = n >= 0 ? 'Prossima tappa: <b>' + esc(g.name) + '</b>, ' + rel(n) + ' (' + dLong(g.t) + '): ' + esc(g.exit.toLowerCase()) + '.' : 'Tutte le tappe sono passate.';
  const roles = ROLES.map(r => {
    const list = ofRole(r.id), p = pct(list), open = openFor(r.id).length, h = holder(r.id);
    return '<a class="rcard" href="#ruolo-' + r.n + '" style="--c:var(--' + r.id + ')">' + (open ? '<span class="badge" title="Richieste aperte">' + open + '</span>' : '') +
      '<span class="num">' + r.n + '</span><span class="rt">' + esc(r.title) + '</span><span class="rw">' + (h ? '<b>' + esc(h) + '</b>' : 'Ruolo libero') + (myRole === r.id ? ', sei tu' : '') + '</span>' +
      '<span class="bar"><i style="width:' + p + '%"></i></span><span class="rm">' + doneOf(list) + ' di ' + list.length + ' fatte, ' + p + '%</span></a>';
  }).join('');
  const open = S.reqs.filter(q => q.status !== 'done');
  const gates = GATES.map(x => {
    const list = all.filter(t => t.g === x.id), nn = daysTo(x.t);
    return '<div class="gate' + (x === g && nn >= 0 ? ' next' : '') + '"><p><b>' + esc(x.name) + '</b><span class="gd">' + dShort(x.t) + (nn >= 0 && nn <= 7 ? ', ' + rel(nn) : '') + '</span></p><span class="gp">' + pct(list) + '%</span><p class="ge">' + esc(x.exit) + '</p></div>';
  }).join('');
  return '<section class="band"><div class="wrap"><h1>Guida al progetto VPR</h1>' +
    '<p class="lede">' + lead + ' Il progetto è al <b>' + pct(all) + '%</b>: ' + doneOf(all) + ' attività fatte su ' + all.length + '.</p>' +
    '<div class="fig" id="map" role="img" aria-label="Mappa del progetto: i quattro ruoli attraverso le sei tappe, fino alla consegna del 14 gennaio"></div>' +
    '<p class="legend"><span>' + mini(2) + 'tappa completata</span><span>' + mini(1) + 'in corso</span><span>' + mini(0) + 'da iniziare</span><span>Tocca una linea per aprire il ruolo.</span></p></div></section>' +
    '<section class="band" style="padding-top:0"><div class="wrap"><h2>I quattro ruoli</h2><div class="roles">' + roles + '</div></div></section>' +
    '<section class="band" style="padding-top:0"><div class="cols"><div><h2>Richieste aperte</h2>' +
    (open.length ? '<div class="list">' + open.slice(0, 4).map(q => reqCard(q, true)).join('') + '</div><p style="margin-top:10px"><a href="#richieste">' + (open.length > 4 ? 'Tutte le ' + open.length + ' richieste aperte' : 'Vai alle richieste') + '</a></p>'
      : '<p class="empty">Nessuna richiesta aperta. Se ti serve un confronto con un altro ruolo, scrivila in <a href="#richieste">Richieste</a>: arriva nella sua pagina.</p>') +
    '</div><div><h2>Le tappe</h2>' + gates + '<p class="note" style="margin-top:10px">Date di pianificazione, non garanzie: tempi di addestramento e disponibilità delle GPU sono ancora da verificare.</p></div></div></section>';
}
function mini(s) {
  return '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/>' +
    (s === 2 ? '<circle cx="8" cy="8" r="6" fill="var(--ink)"/>' : s === 1 ? '<path d="M2 8a6 6 0 0 1 12 0z" fill="var(--ink)"/>' : '') + '</svg>';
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
    const vertical = W < 700, today = Date.now(), first = GATES[0].t - 3 * 864e5;
    const segPos = t => {
      if (t <= first) return 0;
      if (t < GATES[0].t) return (t - first) / (GATES[0].t - first);
      for (let i = 0; i < GATES.length - 1; i++) if (t < GATES[i + 1].t) return 1 + i + (t - GATES[i].t) / (GATES[i + 1].t - GATES[i].t);
      return GATES.length;
    };
    const stState = (rid, gid) => { const l = allTasks().filter(t => t.r === rid && t.g === gid); if (!l.length) return -1; const d = doneOf(l); return d === l.length ? 2 : (d || l.some(t => st(t.id) === 1)) ? 1 : 0; };
    const station = (x, y, s, rid, r) => {
      const c = 'var(--' + rid + ')';
      return '<g class="stn" data-role="' + rid + '" style="cursor:pointer"><circle cx="' + x + '" cy="' + y + '" r="' + (r + 7) + '" fill="transparent"/><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="var(--bg)" stroke="' + c + '" stroke-width="4"/>' +
        (s === 2 ? '<circle cx="' + x + '" cy="' + y + '" r="' + (r - 1) + '" fill="' + c + '"/>' : s === 1 ? '<path d="M' + (x - r + 2) + ' ' + y + 'a' + (r - 2) + ' ' + (r - 2) + ' 0 0 1 ' + (2 * r - 4) + ' 0z" fill="' + c + '"/>' : '') + '</g>';
    };
    let H, out = '';
    if (!vertical) {
      const L = 206, Rm = 34, top = 64, gap = 46, rad = 9;
      H = top + gap * 3 + 46;
      const step = (W - L - Rm - 40) / (GATES.length - 1), xAt = p => p <= 1 ? L + 40 * p : L + 40 + (p - 1) * step;
      GATES.forEach((g, i) => {
        const x = xAt(i + 1), last = i === GATES.length - 1, anchor = last ? 'end' : i === 0 ? 'start' : 'middle', lx = last ? x + 10 : i === 0 ? x - 10 : x;
        out += '<line x1="' + x + '" x2="' + x + '" y1="' + (top - 16) + '" y2="' + (top + gap * 3 + 14) + '" stroke="var(--line)" stroke-width="2"/>' +
          '<text x="' + lx + '" y="18" text-anchor="' + anchor + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(W < 900 && g.short ? g.short : g.name) + '</text>' +
          '<text x="' + lx + '" y="36" text-anchor="' + anchor + '" font-size="13" fill="var(--ink2)">' + dShort(g.t) + '</text>';
      });
      ROLES.forEach((r, j) => {
        const y = top + j * gap, c = 'var(--' + r.id + ')';
        out += '<g class="stn" data-role="' + r.id + '" style="cursor:pointer"><circle cx="16" cy="' + y + '" r="13" fill="' + c + '"/><text x="16" y="' + (y + 5) + '" text-anchor="middle" font-weight="800" font-size="14" fill="var(--on)">' + r.n + '</text>' +
          '<text x="38" y="' + (y - 2) + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(r.short) + '</text><text x="38" y="' + (y + 15) + '" font-size="13" fill="var(--ink2)">' + esc(trunc(holder(r.id) || 'ruolo libero', 20)) + '</text></g>' +
          '<line x1="' + L + '" x2="' + xAt(GATES.length) + '" y1="' + y + '" y2="' + y + '" stroke="' + c + '" stroke-width="7" stroke-linecap="round"/>';
        GATES.forEach((g, i) => { out += station(xAt(i + 1), y, stState(r.id, g.id), r.id, rad); });
      });
      const tx = xAt(segPos(today));
      out += '<line x1="' + tx + '" x2="' + tx + '" y1="' + (top - 18) + '" y2="' + (top + gap * 3 + 18) + '" stroke="var(--alert)" stroke-width="2.5"/>' +
        '<text x="' + tx + '" y="' + (top + gap * 3 + 36) + '" text-anchor="middle" font-weight="800" font-size="13" fill="var(--alert)">Oggi, ' + dShort(today) + '</text>';
    } else {
      const L = 118, top = 52, rowGap = 62, rad = 9;
      H = top + 40 + rowGap * (GATES.length - 1) + 40;
      const colW = (W - L - 22) / 4, xOf = j => L + colW * (j + .5), yAt = p => p <= 1 ? top + 40 * p : top + 40 + (p - 1) * rowGap;
      ROLES.forEach((r, j) => {
        const x = xOf(j), c = 'var(--' + r.id + ')';
        out += '<g class="stn" data-role="' + r.id + '" style="cursor:pointer"><circle cx="' + x + '" cy="16" r="14" fill="' + c + '"/><text x="' + x + '" y="21" text-anchor="middle" font-weight="800" font-size="15" fill="var(--on)">' + r.n + '</text></g>' +
          '<line x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + yAt(GATES.length) + '" stroke="' + c + '" stroke-width="7" stroke-linecap="round"/>';
      });
      GATES.forEach((g, i) => {
        const y = yAt(i + 1);
        out += '<line x1="' + (L - 6) + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '" stroke="var(--line)" stroke-width="2"/>' +
          '<text x="0" y="' + (y - 3) + '" font-weight="800" font-size="14" fill="var(--ink)">' + esc(g.short || g.name) + '</text><text x="0" y="' + (y + 14) + '" font-size="13" fill="var(--ink2)">' + dShort(g.t) + '</text>';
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

/* ------------------------------------------------------------ a role's page */
function taskRow(t, showRole, canAsk) {
  const s = st(t.id), rec = S.tasks[t.id], c = roleColor(t.r), open = ui.flags[t.id] || 0;
  const label = ['da fare', 'in corso', 'fatta'][s];
  const who = rec && s ? [(s === 2 ? 'Fatta' : 'Iniziata') + (R[rec.by] ? ' da Persona ' + R[rec.by].n : ''), ago(rec.at)].filter(Boolean).join(', ') : '';
  const tag = showRole ? (t.r === 'all' ? 'Tutti' : 'P' + R[t.r].n) : '';
  return '<div class="task s' + s + '" style="--c:' + c + '"><button class="tick" data-act="cycle" data-id="' + esc(t.id) + '"' + (canWrite() ? '' : ' disabled') + ' aria-label="' + esc(t.t) + ': ' + label + '. Tocca per cambiare stato">' +
    (s === 2 ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="var(--on)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</button>' +
    '<span class="tx"><span class="tt">' + (tag ? '<span class="tag i">' + tag + '</span>' : '') + esc(t.t) + '</span>' + (t.d ? '<span class="tm">' + esc(t.d) + '</span>' : '') + (who ? '<span class="tm">' + esc(who) + '</span>' : '') +
    (open ? '<a class="flag" href="#richieste">' + (open === 1 ? '1 richiesta aperta' : open + ' richieste aperte') + '</a>' : '') + '</span>' +
    (tag ? '<span class="tag r">' + tag + '</span>' : '') +
    (canAsk && s !== 2 && canWrite() ? '<button class="ask" data-act="ask-task" data-id="' + esc(t.id) + '" aria-label="Chiedi un confronto su: ' + esc(t.t) + '">Chiedi</button>' : '') +
    (t.extra && canWrite() ? '<button class="link" style="min-height:30px;padding:0;font-size:13px" data-act="del-extra" data-id="' + esc(t.id) + '">Togli</button>' : '') + '</div>';
}
function viewRole(r) {
  const mine = myRole === r.id, list = ofRole(r.id), h = holder(r.id), inbox = openFor(r.id), ext = extChoice();
  const steps = GATES.map(g => {
    const own = list.filter(t => t.g === g.id), team = allTasks().filter(t => t.r === 'all' && t.g === g.id), nn = daysTo(g.t);
    const full = own.length > 0 && doneOf(own) === own.length;
    return '<div class="stop' + (full ? ' full' : '') + '"><h3>' + esc(g.name) + ', ' + dLong(g.t) + '</h3><p class="sx">' + esc(g.exit) + (nn >= 0 && nn <= 7 ? ', ' + rel(nn) : '') + '</p>' +
      own.map(t => taskRow(t, false, mine)).join('') + team.map(t => taskRow(t, true, mine)).join('') + '</div>';
  }).join('');
  const contracts = CONTRACTS.filter(c => c[3].split(' ').includes(r.id));
  const arrow = '<svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true"><path d="M1 7h18M14 2l5 5-5 5" fill="none" stroke="var(--c)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return '<section class="band rhead" style="--c:var(--' + r.id + ')"><div class="wrap"><a class="back" href="#mappa">Tutti i ruoli</a></div><div class="rh"><span class="dot">' + r.n + '</span>' +
    '<p class="who">Persona ' + r.n + (h ? ': <b>' + esc(h) + '</b>' : ', ruolo libero') + (mine ? ', la tua pagina. <button class="link inl" data-act="change-role">Cambia ruolo</button>' : '') + '</p><h1>' + esc(r.title) + '</h1><p class="sub">' + esc(r.sub) + '</p>' +
    '<div class="pc"><b>' + pct(list) + '%</b><span>' + doneOf(list) + ' di ' + list.length + ' attività fatte</span></div></div></section>' +
    '<section class="band" style="--c:var(--' + r.id + ')"><div class="rbody"><div>' +
    (inbox.length ? '<h2>' + (mine ? 'Richieste per te' : 'Richieste aperte per Persona ' + r.n) + '</h2><div class="list" style="margin-bottom:28px">' + inbox.map(q => reqCard(q)).join('') + '</div>' : '') +
    '<h2>' + (mine ? 'La tua roadmap' : 'Roadmap') + '</h2>' + steps + '</div>' +
    '<aside class="side">' +
    (!mine ? '<div class="card"><p>Ti serve un confronto o un controllo da questo ruolo?</p><div><button class="btn" data-act="ask" data-to="' + r.id + '">Scrivi a Persona ' + r.n + '</button></div></div>' : '') +
    '<h2>Responsabilità</h2><ul>' + r.resp.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' + (r.load ? '<p class="note" style="margin-top:8px">' + esc(r.load) + '</p>' : '') +
    '<h2>File di competenza</h2><p class="files">' + r.files.map(f => '<code>' + esc(f) + '</code>').join('') + '</p>' +
    '<h2>Definition of Done</h2><p>' + esc(r.dod) + '</p>' +
    '<h2>Lavorare senza aspettare</h2><div class="mock"><span>' + esc(r.mock[0]) + '</span>' + arrow + '<span>' + esc(r.mock[1]) + '</span></div>' +
    (contracts.length ? '<h2>Interfacce</h2><div class="scroll"><table><thead><tr><th>Component</th><th>Input</th><th>Output</th></tr></thead><tbody>' + contracts.map(c => '<tr><td>' + esc(c[0]) + '</td><td class="mono">' + esc(c[1]) + '</td><td class="mono">' + esc(c[2]) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
    '<h2>Estensione</h2>' + ['6.3', '6.4'].map(k => '<p style="margin-bottom:6px"><b>' + k + (k === '6.3' ? ' Uncertainty' : ' Compression') + (ext === k ? ', scelta dal gruppo' : '') + '</b>: ' + esc(r.ext[k]) + '</p>').join('') +
    '</aside></div></section>';
}

/* ------------------------------------------------------------ checklist */
function viewChecklist() {
  const all = allTasks(), f = ui.taskFilter, inProgress = all.filter(t => st(t.id) === 1).length;
  const cells = GATES.map(g => all.filter(t => t.g === g.id).map(t => '<i class="s' + st(t.id) + '" style="--c:' + roleColor(t.r) + '" title="' + esc(t.t) + '"></i>').join('')).join('<i class="gap"></i>');
  const chips = [['all', 'Tutte']].concat(ROLES.map(r => [r.id, 'Persona ' + r.n]), [['team', 'Di tutto il gruppo']]);
  const shown = all.filter(t => f === 'all' || (f === 'team' ? t.r === 'all' : t.r === f));
  const groups = GATES.map(g => {
    const l = shown.filter(t => t.g === g.id);
    if (!l.length) return '';
    return '<div class="cg"><h2>' + esc(g.name) + ' <small>' + dLong(g.t) + ', ' + esc(g.exit.toLowerCase()) + '</small><em>' + doneOf(l) + ' di ' + l.length + '</em></h2>' + l.map(t => taskRow(t, true, false)).join('') + '</div>';
  }).join('');
  const ex = ui.extra, exR = ex.r || myRole || 'all';
  return '<section class="band"><div class="wrap"><h1>Checklist del progetto</h1>' +
    '<div class="total"><b>' + pct(all) + '%</b><p>' + doneOf(all) + ' di ' + all.length + ' attività fatte' + (inProgress ? ', ' + inProgress + ' in corso' : '') + '. Ognuno spunta le proprie: tocca il cerchio per passare da da fare, a in corso, a fatta.</p></div>' +
    '<div class="cells" aria-hidden="true">' + cells + '</div>' +
    '<div class="chips">' + chips.map(([id, label]) => '<button class="chip" data-act="tfilter" data-f="' + id + '" aria-pressed="' + (f === id) + '">' + (R[id] ? '<span class="dot sm" style="--c:var(--' + id + ')">' + R[id].n + '</span>' : '') + label + '</button>').join('') + '</div>' +
    groups +
    (canWrite() ? '<form class="card" id="extraForm" style="margin-top:30px;max-width:760px"><h2 style="margin:0">Aggiungi un’attività</h2>' +
      '<label class="f">Attività<input class="inp" id="exT" maxlength="140" value="' + esc(ex.t) + '" placeholder="Es. Provare batch size 32 su GeM"></label>' +
      '<div class="row"><label class="f" style="flex:1 1 220px">Di chi<select class="inp" id="exR">' + ROLES.map(r => '<option value="' + r.id + '"' + (exR === r.id ? ' selected' : '') + '>Persona ' + r.n + ', ' + esc(r.short) + '</option>').join('') + '<option value="all"' + (exR === 'all' ? ' selected' : '') + '>Tutto il gruppo</option></select></label>' +
      '<label class="f" style="flex:1 1 220px">Entro<select class="inp" id="exG">' + GATES.map(g => '<option value="' + g.id + '"' + (ex.g === g.id ? ' selected' : '') + '>' + esc(g.name) + ', ' + dShort(g.t) + '</option>').join('') + '</select></label></div>' +
      '<div><button class="btn" type="submit">Aggiungi alla checklist</button></div></form>' : '') +
    '</div></section>';
}

/* ------------------------------------------------------------ requests */
function reqCard(q, compact) {
  const from = R[q.from], to = R[q.to] || null, done = q.status === 'done';
  const forMe = !!myRole && !done && (q.to === myRole || q.to === 'all') && q.from !== myRole;
  const task = q.task ? allTasks().find(t => t.id === q.task) : null;
  const who = r => 'Persona ' + r.n + (holder(r.id) ? ', ' + esc(holder(r.id)) : '');
  let actions = '';
  if (!compact && canWrite()) {
    if (!done) actions = '<div class="rq-a"><input class="inp" style="flex:1 1 200px" id="rep-' + esc(q.id) + '" maxlength="300" value="' + esc(ui.replies[q.id] || '') + '" placeholder="Risposta, facoltativa" aria-label="Risposta"><button class="btn" data-act="resolve" data-id="' + esc(q.id) + '">Segna come risolta</button>' +
      (q.from === myRole ? '<button class="link" data-act="withdraw" data-id="' + esc(q.id) + '">Ritira</button>' : '') + '</div>';
    else actions = '<div class="rq-a"><button class="link" data-act="reopen" data-id="' + esc(q.id) + '">Riapri</button></div>';
  }
  return '<article class="req' + (forMe ? ' mine' : '') + (done ? ' done' : '') + '" style="--c:var(--' + from.id + ')"><div class="rq-h"><b>' + who(from) + '</b><span>a ' + (to ? who(to) : 'tutto il gruppo') + '</span>' +
    '<span class="kind' + (q.kind === 'blocco' ? ' blocco' : '') + '">' + esc(KINDS[q.kind] || 'Richiesta') + '</span><span>' + esc(ago(q.at)) + '</span>' + (forMe ? '<span class="badge">per te</span>' : '') + '</div>' +
    '<p class="rq-t' + (compact ? ' clamp' : '') + '">' + esc(q.text) + '</p>' + (task ? '<p class="rq-x">Attività: ' + esc(task.t) + '</p>' : '') +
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
    const linked = d.task ? allTasks().find(t => t.id === d.task) : null;
    if (linked && linked.r !== 'all' && !ids.includes(linked.r)) ids.push(linked.r);
    ids.push('all');
    const opts = ids.map(rid => {
      const l = allTasks().filter(t => t.r === rid);
      if (!l.length) return '';
      return '<optgroup label="' + (rid === 'all' ? 'Di tutto il gruppo' : rid === myRole ? 'Le tue' : 'Di Persona ' + R[rid].n) + '">' + l.map(t => '<option value="' + esc(t.id) + '"' + (d.task === t.id ? ' selected' : '') + '>' + esc(t.t) + '</option>').join('') + '</optgroup>';
    }).join('');
    form = '<form class="card" id="reqForm"><div class="f"><span>A chi</span><div class="row">' +
      ROLES.filter(r => r.id !== myRole).map(r => '<button type="button" class="chip" data-act="to" data-to="' + r.id + '" aria-pressed="' + (d.to === r.id) + '"><span class="dot sm" style="--c:var(--' + r.id + ')">' + r.n + '</span>' + esc(holder(r.id) || 'Persona ' + r.n) + '</button>').join('') +
      '<button type="button" class="chip" data-act="to" data-to="all" aria-pressed="' + (d.to === 'all') + '">Tutto il gruppo</button></div></div>' +
      '<div class="f"><span>Che cosa ti serve</span><div class="row">' + Object.keys(KINDS).map(k => '<button type="button" class="chip" data-act="kind" data-kind="' + k + '" aria-pressed="' + (d.kind === k) + '">' + KINDS[k] + '</button>').join('') + '</div></div>' +
      '<label class="f">Messaggio<textarea class="inp" id="reqText" maxlength="1000" placeholder="Es. Mi confermi che output_dim di NetVLAD è K×D prima del merge?">' + esc(d.text) + '</textarea></label>' +
      '<label class="f">Attività collegata, facoltativa<select class="inp" id="reqTask"><option value="">Nessuna</option>' + opts + '</select></label>' +
      '<p class="err" id="reqErr" hidden></p><div><button class="btn" type="submit">Manda la richiesta</button></div></form>';
  }
  return '<section class="band"><div class="wrap" style="max-width:860px"><h1>Richieste</h1>' +
    '<p class="lede">Per un confronto, un controllo o qualcosa che ti blocca. La richiesta compare nella pagina del ruolo a cui la mandi, con il segnale rosso; qui la vedono tutti.</p><div style="margin-top:20px">' + form + '</div>' +
    '<div class="chips">' + [['open', 'Aperte (' + nOpen + ')'], ['mine', 'Che mi riguardano'], ['all', 'Tutte']].map(([id, label]) => '<button class="chip" data-act="rfilter" data-f="' + id + '" aria-pressed="' + (f === id) + '">' + label + '</button>').join('') + '</div>' +
    (list.length ? '<div class="list">' + list.map(q => reqCard(q)).join('') + '</div>' : '<p class="empty">' + (f === 'open' ? 'Nessuna richiesta aperta.' : 'Nessuna richiesta.') + '</p>') + '</div></section>';
}

/* ------------------------------------------------------------ the plan, for reference */
function viewPlan() {
  const ext = extChoice();
  const roleHead = ROLES.map(r => '<th class="c"><span class="dot" style="--c:var(--' + r.id + ')">' + r.n + '</span></th>').join('');
  const owners = s => s.split(' ').map(id => '<span class="dot sm" style="--c:var(--' + id + ');margin-right:3px">' + R[id].n + '</span>').join('');
  return '<section class="band"><div class="plan"><div><h1>Il piano</h1><p class="lede">Il documento di progettazione, da consultare da telefono o da PC.</p></div>' +
    '<section><h2>Ownership stabile</h2><p>Ognuno mantiene la proprietà delle proprie componenti dall’inizio alla fine. Infrastruttura e aggregatori partono in parallelo, senza aspettare che l’infrastruttura sia completa.</p>' +
    '<p>I file trasversali <code class="mono">main.py</code>, <code class="mono">parser.py</code> e <code class="mono">pyproject.toml</code> si modificano solo con Pull Request coordinate. Il report lo scrivono tutti, progressivamente, ciascuno sulle proprie responsabilità.</p></section>' +
    '<section><h2>Chi fa cosa</h2><div class="scroll"><table><thead><tr><th>Attività</th>' + roleHead + '</tr></thead><tbody>' +
    MATRIX.map(row => '<tr><td>' + esc(row[0]) + '</td>' + row.slice(1).map((v, j) => '<td class="c" style="color:var(--p' + (j + 1) + ')">' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
    '<p class="note">● responsabile, ○ supporto. La Persona 4 ha probabilmente il carico teorico e architetturale maggiore e la Persona 2 un carico importante sul Training Engine: per questo la Persona 3 cura l’integrazione sperimentale, la baseline GAP dopo il backbone e la preparazione dell’estensione.</p></section>' +
    '<section><h2>Interface contracts</h2><p class="note">Da concordare prima di iniziare. Ogni modello espone la propria <code class="mono">output_dim</code>: <code class="mono">extract_descriptors()</code> in <code class="mono">evaluation.py</code> la usa per allocare la memoria dei descrittori, e un valore sbagliato rompe l’Evaluation.</p><div class="scroll"><table><thead><tr><th>Component</th><th>Input</th><th>Output</th></tr></thead><tbody>' +
    CONTRACTS.map(c => '<tr><td>' + esc(c[0]) + ' <span style="white-space:nowrap">' + owners(c[3]) + '</span></td><td class="mono">' + esc(c[1]) + '</td><td class="mono">' + esc(c[2]) + '</td></tr>').join('') + '</tbody></table></div></section>' +
    '<section><h2>Lavorare senza aspettare</h2><div class="scroll"><table><thead><tr><th>Chi</th><th>Mock</th><th>Per testare</th></tr></thead><tbody>' +
    ROLES.map(r => '<tr><td>' + owners(r.id) + '</td><td>' + esc(r.mock[0]) + '</td><td>' + esc(r.mock[1]) + '</td></tr>').join('') + '</tbody></table></div></section>' +
    '<section><h2>Il percorso critico</h2><ol class="path">' + [
      ['Interface Contracts: decisione comune iniziale', 1], ['Dataset, Trainer, Evaluator e Backbone, in parallelo', 0], ['GAP Fine-Tuning Pilot', 1],
      ['Freeze della strategia sperimentale comune', 1], ['Train GeM, Train NetVLAD e Train SALAD, in parallelo', 0], ['Freeze delle configurazioni di baseline', 1], ['Esperimenti finali di baseline ed estensione', 0],
    ].map((s, i) => '<li' + (s[1] ? ' class="sync"' : '') + '><b>' + (i + 1) + '</b><span>' + esc(s[0]) + '</span></li>').join('') + '</ol>' +
    '<p class="note">In rosso i punti in cui ci si sincronizza. Il Fine-Tuning pilot è il principale punto di sincronizzazione obbligatorio; lo sviluppo degli aggregatori e dell’estensione può iniziare molto prima.</p></section>' +
    '<section><h2>Scelta dell’estensione</h2><div class="scroll"><table><thead><tr><th></th><th>6.3 Uncertainty</th><th>6.4 Compression</th></tr></thead><tbody>' +
    EXT_ROWS.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>').join('') + '</tbody></table></div>' +
    '<p>Orientamento: <b>6.3 Uncertainty Estimation</b>, perché offre più varietà di problemi di Machine Learning da distribuire tra quattro persone. Se la priorità fosse minimizzare il rischio di non finire in tempo: 6.4.</p>' +
    '<p class="note">La scelta si fa con letteratura, risorse disponibili ed errori sul Validation Set. La consegna vieta di usare i dati di test per scegliere o addestrare gli estimatori di incertezza.</p>' +
    '<div class="ext">' + ['6.3', '6.4'].map(k => '<div class="card' + (ext === k ? ' on' : '') + '"><h3>' + k + (k === '6.3' ? ' Uncertainty' : ' Compression') + (ext === k ? ', scelta dal gruppo' : '') + '</h3><ul style="margin:0;padding-left:20px">' +
      ROLES.map(r => '<li>Persona ' + r.n + ': ' + esc(r.ext[k]) + '</li>').join('') + '</ul>' + (canWrite() ? '<div><button class="btn' + (ext === k ? ' ghost' : '') + '" data-act="ext" data-v="' + (ext === k ? '' : k) + '">' + (ext === k ? 'Annulla la scelta' : 'Scegliamo la ' + k) + '</button></div>' : '') + '</div>').join('') + '</div></section>' +
    '<section><h2>Roadmap</h2><div class="scroll"><table><thead><tr><th>Milestone</th><th>Target</th><th>Exit criteria</th></tr></thead><tbody>' +
    GATES.map(g => '<tr><td><b>' + esc(g.name) + '</b></td><td style="white-space:nowrap">' + dLong(g.t) + '</td><td>' + esc(g.exit) + '</td></tr>').join('') + '</tbody></table></div>' +
    '<p class="note">Timeline basata sulla deadline del 14 gennaio presente nel PLAN.md, non ancora confermata attraverso il portale del corso. Sono date di pianificazione, non garanzie: non conosciamo ancora i tempi di addestramento né la disponibilità delle GPU.</p></section></div></section>';
}

/* ------------------------------------------------------------ writes */
function writeFailed(e) {
  const code = e && e.code;
  if (code === 'permission-denied') toast('Non hai il permesso di salvare: esci e rientra.');
  else if (code === 'resource-exhausted') toast('Limite gratuito di oggi raggiunto: riprova domani.');
  else toast('Salvataggio non riuscito, riprova tra poco.');
}
function run(op, ok) { try { op().then(ok, writeFailed); } catch (e) { writeFailed(e); } }
async function cycle(id) {
  if (!canWrite()) return;
  const body = { s: (st(id) + 1) % 3, by: myRole || '', at: Date.now() };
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
  if (!(R[r] || r === 'all') || !G[g] || !canWrite()) return;
  run(() => D.collection('extra').add({ t: title.slice(0, 140), r, g, by: myRole || '', at: Date.now() }));
  ui.extra = { t: '', r, g };
  if (document.activeElement) document.activeElement.blur();
  render(true);
  toast('Attività aggiunta alla checklist.');
}

/* ------------------------------------------------------------ events */
document.addEventListener('click', e => {
  const stn = e.target.closest('.stn');
  if (stn && R[stn.dataset.role]) { location.hash = '#ruolo-' + R[stn.dataset.role].n; return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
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
  else if (a === 'cycle') cycle(id);
  else if (a === 'tfilter') { ui.taskFilter = el.dataset.f; render(true); }
  else if (a === 'rfilter') { ui.reqFilter = el.dataset.f; render(true); }
  else if (a === 'to') { ui.draft.to = el.dataset.to; render(true); }
  else if (a === 'kind') { ui.draft.kind = el.dataset.kind; render(true); }
  else if (a === 'ask') { ui.draft.to = el.dataset.to; location.hash = '#richieste'; }
  else if (a === 'ask-task') { ui.draft.task = id; location.hash = '#richieste'; }
  else if (a === 'resolve') resolveReq(id);
  else if (!canWrite()) return;
  else if (a === 'reopen') run(() => D.doc('requests/' + id).update({ status: 'open', doneAt: 0, doneBy: '', reply: '' }));
  else if (a === 'withdraw') run(() => D.doc('requests/' + id).delete(), () => toast('Richiesta ritirata.'));
  else if (a === 'ext') { const v = el.dataset.v; run(() => D.doc('settings/plan').set({ ext: v, by: myRole || '', at: Date.now() }), () => toast(v ? 'Estensione scelta: ' + v + '.' : 'Scelta annullata.')); }
  else if (a === 'del-extra') run(() => D.doc('extra/' + id).delete().then(() => D.doc('tasks/' + id).delete()));
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'reqText') ui.draft.text = t.value;
  else if (t.id === 'exT') ui.extra.t = t.value;
  else if (t.id === 'pickName') { S.myName = t.value; const er = $('#pickErr'); if (er) er.hidden = true; }
  else if (t.id === 'auEmail') ui.auth.email = t.value.trim();
  else if (t.id === 'auName') ui.auth.name = t.value;
  else if (t.id === 'auCode') ui.auth.code = t.value.trim();
  else if (t.id && t.id.startsWith('rep-')) ui.replies[t.id.slice(4)] = t.value;
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'reqTask') ui.draft.task = t.value;
  else if (t.id === 'exR') ui.extra.r = t.value;
  else if (t.id === 'exG') ui.extra.g = t.value;
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'authForm') submitAuth();
  else if (id === 'joinForm') join();
  else if (id === 'reqForm') sendRequest();
  else if (id === 'extraForm') addExtra();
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
  S.roles = dict(); S.tasks = dict(); S.extra = []; S.reqs = []; S.plan = {};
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
      .filter(x => typeof x.t === 'string' && x.t.trim() && (R[x.r] || x.r === 'all') && G[x.g])
      .sort((a, b) => (+a.at || 0) - (+b.at || 0));
    got('extra', snap); render();
  }, fail));
  unsubs.push(D.doc('settings/plan').onSnapshot(snap => {
    S.plan = snap.exists ? snap.data() || {} : {};
    got('plan', snap); render();
  }, fail));
}
function boot() {
  window.__vprBooted = true;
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
