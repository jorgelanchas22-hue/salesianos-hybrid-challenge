// Modo demostración: todo vive en este navegador y se sincroniza entre pestañas.
import { demoData } from '../core/demo.js';
import { upgradeEvents } from '../core/model.js';
import { buildPublic } from '../core/ranking.js';
import { buildAllAccess, mergeAll, newMark } from '../core/access.js';
import { applyPatch } from './patch.js';

const KEY = 'shc-demo-v1';
const SESSION = 'shc-demo-panel';
const ACCESS = 'shc-acceso';

export function createLocalStore() {
  const listeners = new Set();
  let data;

  const load = () => {
    try { data = JSON.parse(localStorage.getItem(KEY)); } catch { data = null; }
    if (!data?.events) { data = demoData(); localStorage.setItem(KEY, JSON.stringify(data)); }
    data.events = upgradeEvents(data.events);
  };
  const emit = () => listeners.forEach((fn) => fn());
  const commit = () => { localStorage.setItem(KEY, JSON.stringify(data)); emit(); };

  load();
  addEventListener('storage', (e) => { if (e.key === KEY) { load(); emit(); } });

  return {
    mode: 'demo',
    ready: true,
    online: true,
    error: null,
    get user() { return sessionStorage.getItem(SESSION) ? { name: 'Docente (demo)', authorized: true } : null; },
    get events() { return data.events; },
    get entries() { return data.entries; },
    /** Resultados con las marcas del alumnado ya incorporadas. */
    get results() { return mergeAll(data.results, data.marks); },
    /** Solo lo registrado por el profesorado. */
    get ownResults() { return data.results; },
    get marks() { return data.marks; },
    get student() {
      const saved = JSON.parse(sessionStorage.getItem(ACCESS) ?? 'null');
      if (!saved) return { status: 'none' };
      const access = buildAllAccess(data.events, data.entries, data.results, data.marks)[saved.code];
      return access?.dorsal === saved.dorsal ? { status: 'ok', access, mark: data.marks[saved.code] ?? null } : { status: 'missing' };
    },
    openAccess(code, dorsal) { sessionStorage.setItem(ACCESS, JSON.stringify({ code, dorsal })); emit(); },
    closeAccess() { sessionStorage.removeItem(ACCESS); emit(); },
    async studentStart(at) {
      const { access } = this.student;
      data.marks[access.id] = { ...newMark(access, at), startSeen: Date.now(), seen: Date.now() };
      commit();
    },
    async studentPatch(patch) {
      const { access } = this.student;
      data.marks[access.id] = applyPatch(data.marks[access.id], { ...patch, seen: Date.now() });
      commit();
    },
    get publicEvents() {
      return Object.values(data.events).filter((e) => e.published)
        .map((e) => buildPublic(e, Object.values(data.entries), mergeAll(data.results, data.marks)));
    },
    publicLoaded: true,
    showPublic() {},
    // En la demostración los accesos se calculan al leerlos: desaparecen con la inscripción.
    async revokeAccess() {},
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    now: () => Date.now(),
    async signIn() { sessionStorage.setItem(SESSION, '1'); emit(); },
    async signOut() { sessionStorage.removeItem(SESSION); emit(); },
    async put(collection, doc) { data[collection][doc.id] = structuredClone(doc); commit(); },
    async patch(collection, id, patch) { data[collection][id] = applyPatch(data[collection][id], patch); commit(); },
    async remove(collection, ids) { for (const id of ids) delete data[collection][id]; commit(); },
    /** items: [[colección, documento], …] */
    async putMany(items) { for (const [c, doc] of items) data[c][doc.id] = structuredClone(doc); commit(); },
    async reset() { data = demoData(); commit(); },
  };
}
