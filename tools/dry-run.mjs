// Dry run of the catalog update: checks the catalog and simulates the migration on a data snapshot, writing nothing.
//   node tools/dry-run.mjs                      checks the catalog only
//   node tools/dry-run.mjs copia-dati.json      also plans the migration of a snapshot
//   node tools/dry-run.mjs copia-dati.json --json   the same, as JSON
// The snapshot is the file the site downloads from "Scarica una copia dei dati".
import { readFileSync } from 'node:fs';
import * as K from '../catalog.js';

const ALL = K.TASKS.concat(K.EXT);
const TD = new Map(ALL.map(t => [t.id, t]));
const MS = new Map(K.MILESTONES.map(m => [m.id, m]));
const ROLE = new Set(K.ROLES.map(r => r.id));
const LEG = new Map(K.LEGACY.map(([id, r, t]) => [id, { id, r, t }]));
const ST = { not_started: 'Not Started', in_progress: 'In Progress', blocked: 'Blocked', in_review: 'In Review', done: 'Done' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------ catalog */
export function checkCatalog() {
  const errors = [], facts = {};
  const ids = ALL.map(t => t.id), dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  facts.ids = ids.length; facts.unique = new Set(ids).size;
  if (dup.length) errors.push('ID duplicati: ' + dup.join(', '));
  if (ids.length !== 92) errors.push('Attesi 92 ID, trovati ' + ids.length);
  const per = r => K.TASKS.filter(t => t.owner === r).length;
  facts.core = K.TASKS.length; facts.perRole = K.ROLES.map(r => r.code + ' ' + per(r.id)).join(', ');
  facts.perPhase = [1, 2].map(p => 'Step ' + p + ' ' + K.TASKS.filter(t => t.phase === p).length).join(', ');
  if (K.TASKS.length !== 80) errors.push('Attese 80 schede core');
  [['p1', 18], ['p2', 23], ['p3', 20], ['p4', 19]].forEach(([r, n]) => { if (per(r) !== n) errors.push(r + ': attese ' + n + ' schede, trovate ' + per(r)); });
  facts.candidates = K.EXT.length;
  if (K.EXT.length !== 12 || K.EXT.some(t => !t.candidate || t.phase !== 3)) errors.push('Attese 12 candidate 6.4 di Step 3');
  K.TASKS.forEach(t => { if (!ROLE.has(t.owner)) errors.push(t.id + ': owner non valido'); if (t.candidate) errors.push(t.id + ': una scheda core non è candidata'); });
  K.EXT.forEach(t => { if (!t.owners.length || t.owners.some(o => !ROLE.has(o))) errors.push(t.id + ': owner proposti non validi'); });
  ALL.forEach(t => {
    if (!ISO.test(t.date) || (t.end && !ISO.test(t.end))) errors.push(t.id + ': data non ISO');
    if (!MS.has(t.ms)) errors.push(t.id + ': milestone ' + t.ms + ' sconosciuta');
    if (!t.criteria.length) errors.push(t.id + ': nessun criterio di completamento');
  });
  const step = n => K.STEPS.find(s => s.n === n);
  K.TASKS.forEach(t => { const s = step(t.phase); if (s && (t.date < s.from || (t.end || t.date) > s.to)) errors.push(t.id + ': target ' + t.date + ' fuori dallo Step ' + t.phase); });
  // contracts
  facts.contracts = K.CONTRACTS.map(c => c.id).join(' ');
  if (K.CONTRACTS.length !== 6) errors.push('Attesi 6 contratti');
  K.CONTRACTS.forEach(c => { if (!ROLE.has(c.provider) || c.consumers.some(x => !ROLE.has(x))) errors.push(c.id + ': ruoli non validi'); });
  const CIDS = new Set(K.CONTRACTS.map(c => c.id));
  let links = 0;
  ALL.forEach(t => t.contracts.forEach(c => { links++; if (!CIDS.has(c)) errors.push(t.id + ': contratto ' + c + ' inesistente'); }));
  facts.contractLinks = links;
  K.CONTRACTS.forEach(c => { if (!ALL.some(t => t.contracts.includes(c.id))) errors.push(c.id + ': nessuna scheda collegata'); });
  // prerequisites: every token resolves, and tasks plus milestones form no cycle
  const node = tok => tok.startsWith('ms:') ? tok : tok;
  const edges = new Map();
  ALL.forEach(t => {
    edges.set(t.id, t.prereq.map(node));
    t.prereq.forEach(p => {
      if (p === t.id) errors.push(t.id + ': dipende da sé stessa');
      else if (p.startsWith('ms:')) { if (!MS.has(p.slice(3))) errors.push(t.id + ': milestone ' + p + ' sconosciuta'); }
      else if (p !== 'ext64' && !TD.has(p)) errors.push(t.id + ': prerequisito ' + p + ' inesistente');
    });
  });
  K.MILESTONES.forEach(m => {
    const deps = (m.requires || []).concat(m.after ? ['ms:' + m.after] : []).concat(m.id === 'g3' ? K.EXT.map(t => t.id) : []);
    (m.requires || []).forEach(id => { if (!TD.has(id)) errors.push(m.name + ': requisito ' + id + ' inesistente'); });
    if (m.after && !MS.has(m.after)) errors.push(m.name + ': milestone precedente sconosciuta');
    (m.checklists || []).forEach(c => { if (!K.CHECKLISTS.some(x => x.id === c)) errors.push(m.name + ': checklist ' + c + ' sconosciuta'); });
    edges.set('ms:' + m.id, deps);
  });
  edges.set('ext64', []);
  const state = new Map(), cycles = [];
  const visit = (n, path) => {
    if (state.get(n) === 2) return;
    if (state.get(n) === 1) { cycles.push(path.slice(path.indexOf(n)).concat(n).join(' → ')); return; }
    state.set(n, 1);
    (edges.get(n) || []).forEach(d => visit(d, path.concat(n)));
    state.set(n, 2);
  };
  [...edges.keys()].forEach(n => visit(n, []));
  if (cycles.length) errors.push('Dipendenze circolari: ' + cycles.join('; '));
  facts.prereqLinks = ALL.reduce((a, t) => a + t.prereq.length, 0);
  facts.acyclic = !cycles.length;
  K.MODELS.forEach(m => { if (!TD.has(m.freezeTask) || !TD.has(m.testTask)) errors.push(m.name + ': schede di freeze o test inesistenti'); });
  // legacy map
  const targets = new Map();
  Object.entries(K.LEGACY_MAP).forEach(([old, m]) => {
    if (!LEG.has(old)) errors.push('Mappa: ' + old + ' non è un ID precedente');
    if (m.sure) { if (!TD.has(m.sure)) errors.push('Mappa: ' + old + ' → ' + m.sure + ' inesistente'); if (targets.has(m.sure)) errors.push('Mappa: ' + m.sure + ' riceve sia ' + targets.get(m.sure) + ' sia ' + old); targets.set(m.sure, old); }
    (m.review || []).forEach(id => { if (!TD.has(id)) errors.push('Mappa: ' + old + ' → ' + id + ' inesistente'); });
    if (!m.sure && !(m.review || []).length) errors.push('Mappa: ' + old + ' senza destinazione');
  });
  facts.legacy = LEG.size;
  facts.sure = Object.values(K.LEGACY_MAP).filter(m => m.sure).length;
  facts.review = Object.values(K.LEGACY_MAP).filter(m => m.review).length;
  facts.orphans = [...LEG.keys()].filter(id => !K.LEGACY_MAP[id]).length;
  return { errors, facts };
}

/* ------------------------------------------------------------ data */
const normStatus = d => d && typeof d.status === 'string' && ST[d.status] ? d.status : d && d.s === 2 ? 'done' : d && d.s === 1 ? 'in_progress' : 'not_started';
export function planMigration(snap) {
  const C = snap.collections || {}, tasks = C.tasks || {}, settings = C.settings || {}, extra = C.extra || {}, requests = C.requests || {};
  const rows = [], conflicts = [], review = [], unknown = [];
  const sureFrom = new Map();
  Object.entries(K.LEGACY_MAP).forEach(([old, m]) => { if (m.sure) sureFrom.set(m.sure, old); });
  // the state the site shows for a catalog ID: its own record first, else the old record it surely replaces
  const effective = id => {
    if (tasks[id]) return { status: normStatus(tasks[id]), from: id };
    const old = sureFrom.get(id);
    if (old && tasks[old] && normStatus(tasks[old]) !== 'not_started') return { status: normStatus(tasks[old]), from: old };
    return { status: 'not_started', from: '' };
  };
  Object.entries(tasks).forEach(([id, d]) => {
    const s = normStatus(d);
    if (TD.has(id)) { rows.push({ id, kind: 'catalogo', status: s, action: 'conservato' }); return; }
    if (extra[id]) { rows.push({ id, kind: 'attività aggiunta', status: s, action: 'conservato' }); return; }
    const l = LEG.get(id);
    if (!l) { unknown.push(id); rows.push({ id, kind: 'sconosciuto', status: s, action: 'ignorato, dati intatti' }); return; }
    const m = K.LEGACY_MAP[id];
    if (m && m.sure) {
      if (s === 'not_started') rows.push({ id, kind: 'legacy', to: m.sure, status: s, action: 'niente da applicare' });
      else if (tasks[m.sure]) { conflicts.push({ id, to: m.sure, legacy: s, current: normStatus(tasks[m.sure]) }); rows.push({ id, kind: 'legacy', to: m.sure, status: s, action: 'conflitto: vale il record di ' + m.sure }); }
      else rows.push({ id, kind: 'legacy', to: m.sure, status: s, action: 'applicato in lettura a ' + m.sure });
      return;
    }
    if (m && m.review) {
      const dec = settings['mig-' + id];
      if (dec && dec.decision === 'applied') rows.push({ id, kind: 'legacy', to: dec.to, status: s, action: 'applicato a ' + dec.to + ' dal gruppo' });
      else if (dec && dec.decision === 'legacy') rows.push({ id, kind: 'legacy', status: s, action: 'tenuto come legacy dal gruppo' });
      else if (s === 'not_started') rows.push({ id, kind: 'legacy', status: s, action: 'niente da applicare' });
      else { review.push({ id, candidates: m.review, status: s }); rows.push({ id, kind: 'legacy', status: s, action: 'in revisione: ' + m.review.join(' o ') }); }
      return;
    }
    rows.push({ id, kind: 'legacy', status: s, action: s === 'not_started' ? 'niente da applicare' : 'orfano, consultabile come legacy' });
  });
  // A catalog ID shows one record: its own, or else one old record read in its place. Two old records feeding it would be a duplicate.
  const feeds = new Map();
  rows.filter(r => r.action.startsWith('applicato in lettura')).forEach(r => feeds.set(r.to, (feeds.get(r.to) || []).concat(r.id)));
  const duplicates = [...feeds.entries()].filter(([, v]) => v.length > 1);
  const done = K.TASKS.filter(t => effective(t.id).status === 'done').length;
  const byStatus = {}; K.TASKS.forEach(t => { const s = effective(t.id).status; byStatus[s] = (byStatus[s] || 0) + 1; });
  const extDone = K.EXT.filter(t => effective(t.id).status === 'done').length;
  const reqLinks = Object.values(requests).filter(q => q && q.task).map(q => q.task);
  const reqBroken = reqLinks.filter(id => !TD.has(id) && !LEG.has(id) && !extra[id]);
  const V1 = new Set(['g0', 'ic', 'g1', 'g2', 'g3']);
  const extraBad = Object.entries(extra).filter(([, x]) => !(V1.has(x.g) || MS.has(x.g))).map(([id]) => id);
  const settingsKnown = Object.keys(settings).filter(k => k === 'plan' || /^(ms|fz|ck|rs|mig)-/.test(k)).length;
  return {
    counts: { tasks: Object.keys(tasks).length, settings: Object.keys(settings).length, settingsKnown, extra: Object.keys(extra).length, requests: Object.keys(requests).length },
    progress: { core: K.TASKS.length, done, pct: Math.round(done / K.TASKS.length * 100), byStatus, extDone },
    rows, conflicts, review, unknown, duplicates, reqLinks: reqLinks.length, reqBroken, extraBad, writes: 0,
  };
}

/* ------------------------------------------------------------ report */
function report(cat, plan) {
  const out = [];
  out.push('Catalogo: ' + K.CATALOG_VERSION);
  out.push('ID: ' + cat.facts.ids + ' (' + cat.facts.unique + ' unici), core ' + cat.facts.core + ' (' + cat.facts.perRole + '; ' + cat.facts.perPhase + '), candidate 6.4 ' + cat.facts.candidates);
  out.push('Contratti: ' + cat.facts.contracts + ', ' + cat.facts.contractLinks + ' collegamenti dalle schede');
  out.push('Prerequisiti: ' + cat.facts.prereqLinks + ' collegamenti, ' + (cat.facts.acyclic ? 'tutti risolti e senza cicli' : 'CON CICLI'));
  out.push('Mappa precedente: ' + cat.facts.legacy + ' ID, ' + cat.facts.sure + ' sicuri, ' + cat.facts.review + ' da rivedere, ' + cat.facts.orphans + ' orfani');
  out.push(cat.errors.length ? 'ERRORI DEL CATALOGO:\n  ' + cat.errors.join('\n  ') : 'Catalogo valido.');
  if (plan) {
    out.push('');
    out.push('Snapshot: ' + plan.counts.tasks + ' stati di schede, ' + plan.counts.settings + ' impostazioni, ' + plan.counts.extra + ' attività aggiunte, ' + plan.counts.requests + ' richieste');
    out.push('Progresso core: ' + plan.progress.done + ' Done su ' + plan.progress.core + ' (' + plan.progress.pct + '%); ' + Object.entries(plan.progress.byStatus).map(([k, v]) => v + ' ' + ST[k]).join(', ') + '. Candidate 6.4 Done: ' + plan.progress.extDone + ' (contate a parte).');
    plan.rows.filter(r => r.kind !== 'catalogo').forEach(r => out.push('  ' + r.id + ' [' + ST[r.status] + '] ' + r.action));
    out.push('Conflitti: ' + (plan.conflicts.length ? plan.conflicts.map(c => c.id + ' (' + ST[c.legacy] + ') e ' + c.to + ' (' + ST[c.current] + ')').join('; ') : 'nessuno'));
    out.push('In revisione: ' + (plan.review.length ? plan.review.map(r => r.id + ' → ' + r.candidates.join('/')).join('; ') : 'nessuno'));
    out.push('Duplicati: ' + (plan.duplicates.length ? plan.duplicates.map(([k, v]) => k + ' ← ' + v.join(', ')).join('; ') : 'nessuno'));
    out.push('Richieste con scheda collegata: ' + plan.reqLinks + ', collegamenti rotti: ' + (plan.reqBroken.length ? plan.reqBroken.join(', ') : 'nessuno'));
    out.push('Attività aggiunte con scadenza non valida: ' + (plan.extraBad.length ? plan.extraBad.join(', ') : 'nessuna'));
    out.push('Record sconosciuti: ' + (plan.unknown.length ? plan.unknown.join(', ') : 'nessuno'));
    out.push('Scritture eseguite: ' + plan.writes + ' (dry run).');
  }
  return out.join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) {
  const file = process.argv.slice(2).find(a => !a.startsWith('--'));
  const cat = checkCatalog();
  const plan = file ? planMigration(JSON.parse(readFileSync(file, 'utf8'))) : null;
  if (process.argv.includes('--json')) console.log(JSON.stringify({ catalog: cat, plan }, null, 2));
  else console.log(report(cat, plan));
  process.exitCode = cat.errors.length ? 1 : 0;
}
