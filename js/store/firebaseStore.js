// Modo real: Firebase Authentication + Cloud Firestore, con caché sin conexión.
import { upgradeEvent } from '../core/model.js';
import { buildPublic } from '../core/ranking.js';
import { createWorker } from './worker.js';
import { buildAllAccess, mergeAll, newMark } from '../core/access.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
// Nombre interno → colección de Firestore.
const COLLECTIONS = { events: 'ediciones', entries: 'inscripciones', results: 'resultados', marks: 'marcas', access: 'accesos' };
const SAVED_ACCESS = 'shc-acceso';
const PUBLIC = 'publico';
const PUBLISH_GAP = 15000;

const stable = (v) => JSON.stringify(v, (_, x) =>
  (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export async function createFirebaseStore(config) {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(config);
  const authn = auth.getAuth(app);
  const db = fs.initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });

  const listeners = new Set();
  const data = { events: {}, entries: {}, results: {}, marks: {}, access: {} };
  const synced = Object.fromEntries(Object.keys(data).map((c) => [c, false]));
  let publicDocs = {};
  let publicSynced = false;
  let user = null;
  let error = null;
  let clockOffset = 0;
  let stop = [];
  let publicVisible = false;
  let publicLoaded = false;
  let stopPublic = null;
  let student = { status: 'none' };
  let stopStudent = [];

  const emit = () => listeners.forEach((fn) => fn());
  let errorTimer;
  const fail = (e) => {
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => { error = null; emit(); }, 10000);
    console.error(e); error = e.code === 'permission-denied' ? 'Firebase ha denegado el acceso a los datos.' : `Error de Firebase: ${e.code ?? e.message}`;
    emit();
  };
  const ref = (c, id) => fs.doc(db, COLLECTIONS[c], id);

  const teacherReady = () => Boolean(user?.authorized) && navigator.onLine && Object.values(synced).every(Boolean);

  // Cada dispositivo docente compara lo publicado con sus datos tras cada cambio sincronizado,
  // así que todos convergen al mismo contenido aunque escriban a la vez.
  const syncAccess = createWorker({
    gap: 1000, delay: () => 200 + Math.random() * 600, can: teacherReady, onError: (e) => fail(e),
    async job() {
      const wanted = JSON.parse(JSON.stringify(buildAllAccess(data.events, data.entries, data.results, data.marks)));
      await commitAll([
        ...Object.values(wanted).filter((x) => stable(x) !== stable(data.access[x.id])).map((x) => (batch) => batch.set(ref('access', x.id), x)),
        ...Object.keys(data.access).filter((id) => !wanted[id]).map((id) => (batch) => batch.delete(ref('access', id))),
      ], (promise) => promise);
    },
  });

  // Cada publicación cuesta una lectura por pantalla abierta: el intervalo protege el cupo de Firebase.
  const syncPublic = createWorker({
    gap: PUBLISH_GAP, delay: () => 300 + Math.random() * 900, can: () => teacherReady() && publicSynced, onError: (e) => fail(e),
    async job() {
      const entries = Object.values(data.entries);
      const merged = mergeAll(data.results, data.marks);
      for (const ev of Object.values(data.events).filter((e) => e.published)) {
        const next = JSON.parse(JSON.stringify(buildPublic(ev, entries, merged)));
        if (stable(next) !== stable(publicDocs[ev.id])) await fs.setDoc(fs.doc(db, PUBLIC, ev.id), next);
      }
      for (const id of Object.keys(publicDocs)) {
        if (!data.events[id]?.published) await fs.deleteDoc(fs.doc(db, PUBLIC, id));
      }
    },
  });

  function schedulePublish() {
    if (!user?.authorized) return;
    syncAccess();
    syncPublic();
  }

  /** Desfase entre el reloj de este dispositivo y el del servidor (mejor de tres medidas). */
  async function syncClock() {
    const clock = fs.doc(db, 'reloj', user.uid);
    let best = Infinity;
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      await fs.setDoc(clock, { at: fs.serverTimestamp() });
      const t1 = Date.now();
      if (t1 - t0 < best) {
        const snap = await fs.getDocFromServer(clock);
        best = t1 - t0;
        clockOffset = snap.data().at.toMillis() - (t0 + t1) / 2;
      }
    }
  }

  /** La clasificación solo se escucha donde se muestra o se publica, no en el cronómetro del alumnado. */
  function updatePublicWatch() {
    const wanted = publicVisible || Boolean(user?.authorized);
    if (wanted === Boolean(stopPublic)) return;
    if (!wanted) {
      stopPublic();
      stopPublic = null;
      publicSynced = false;
      return;
    }
    stopPublic = fs.onSnapshot(fs.collection(db, PUBLIC), { includeMetadataChanges: true }, (snap) => {
      publicDocs = Object.fromEntries(snap.docs.map((d) => [d.id, upgradeEvent(d.data())]));
      publicSynced = !snap.metadata.fromCache;
      if (publicSynced || snap.docs.length) publicLoaded = true;
      schedulePublish();
      emit();
    }, fail);
  }

  /** Las marcas del alumnado llevan la hora del servidor como Timestamp: se pasa a milisegundos. */
  function readDoc(d) {
    const v = d.data({ serverTimestamps: 'estimate' });
    for (const k of ['seen', 'startSeen']) if (v[k]?.toMillis) v[k] = v[k].toMillis();
    return v;
  }

  /** Escucha solo el acceso y las marcas del código indicado. */
  function openAccess(code, dorsal) {
    stopStudent.forEach((fn) => fn());
    sessionStorage.setItem(SAVED_ACCESS, JSON.stringify({ code, dorsal }));
    student = { status: 'loading' };
    let access;
    let mark;
    const update = () => {
      if (access === undefined || mark === undefined) return;
      student = access?.dorsal === dorsal ? { status: 'ok', access, mark } : { status: 'missing' };
      emit();
    };
    // Un documento ausente en la caché no significa que no exista en el servidor.
    const watch = (c, set) => fs.onSnapshot(ref(c, code), { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists() && snap.metadata.fromCache) return;
      set(snap.exists() ? readDoc(snap) : null);
      update();
    }, fail);
    stopStudent = [watch('access', (v) => { access = v; }), watch('marks', (v) => { mark = v; })];
    emit();
  }

  function listen() {
    stop = Object.keys(COLLECTIONS).map((c) =>
      fs.onSnapshot(fs.collection(db, COLLECTIONS[c]), { includeMetadataChanges: true }, (snap) => {
        data[c] = Object.fromEntries(snap.docs.map((d) => [d.id, c === 'events' ? upgradeEvent(readDoc(d)) : readDoc(d)]));
        synced[c] = !snap.metadata.fromCache;
        schedulePublish();
        emit();
      }, fail));
  }

  const saved = JSON.parse(sessionStorage.getItem(SAVED_ACCESS) ?? 'null');
  if (saved) openAccess(saved.code, saved.dorsal);

  let authReady;
  const firstAuth = new Promise((resolve) => { authReady = resolve; });
  auth.onAuthStateChanged(authn, async (u) => {
    stop.forEach((fn) => fn());
    stop = [];
    error = null;
    for (const c of Object.keys(data)) { data[c] = {}; synced[c] = false; }
    user = u && { uid: u.uid, name: u.displayName || u.email, authorized: false, checking: true };
    emit();
    if (u) {
      try {
        const snap = await fs.getDoc(fs.doc(db, 'docentes', u.uid));
        if (authn.currentUser?.uid !== u.uid) return;
        user = { ...user, authorized: snap.exists(), checking: false };
      } catch (e) {
        user = { ...user, checking: false };
        fail(e);
      }
      if (user.authorized) {
        updatePublicWatch();
        listen();
        syncClock().catch((e) => console.warn('No se ha podido sincronizar el reloj', e));
      }
    }
    updatePublicWatch();
    authReady();
    emit();
  });
  addEventListener('online', () => { if (user?.authorized) syncClock().catch(() => {}); schedulePublish(); emit(); });
  addEventListener('offline', emit);
  await Promise.race([firstAuth, new Promise((r) => { setTimeout(r, 4000); })]);

  // Firestore aplica las escrituras en local al instante y las envía al recuperar la
  // conexión. No se espera al servidor para que el cronometraje funcione sin cobertura.
  const send = async (promise) => { promise.catch(fail); };

  async function commitAll(ops, deliver = send) {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = fs.writeBatch(db);
      ops.slice(i, i + 400).forEach((op) => op(batch));
      await deliver(batch.commit());
    }
  }

  return {
    mode: 'firebase',
    ready: true,
    get online() { return navigator.onLine; },
    get error() { return error; },
    get user() { return user; },
    get events() { return data.events; },
    get entries() { return data.entries; },
    /** Resultados con las marcas del alumnado ya incorporadas. */
    get results() { return mergeAll(data.results, data.marks); },
    /** Solo lo registrado por el profesorado. */
    get ownResults() { return data.results; },
    get marks() { return data.marks; },
    get student() { return student; },
    openAccess,
    closeAccess() {
      stopStudent.forEach((fn) => fn());
      stopStudent = [];
      student = { status: 'none' };
      sessionStorage.removeItem(SAVED_ACCESS);
      emit();
    },
    studentStart: (at) => send(fs.setDoc(ref('marks', student.access.id), { ...newMark(student.access, at), startSeen: fs.serverTimestamp(), seen: fs.serverTimestamp() })),
    studentPatch: (patch) => send(fs.updateDoc(ref('marks', student.access.id), {
      ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null ? fs.deleteField() : v])), seen: fs.serverTimestamp(),
    })),
    get publicEvents() { return Object.values(publicDocs); },
    get publicLoaded() { return publicLoaded; },
    showPublic(visible) { publicVisible = visible; updatePublicWatch(); },
    /** Anula tarjetas al momento, sin esperar a la siguiente sincronización. */
    revokeAccess: (codes) => commitAll(codes.filter((c) => data.access[c]).map((c) => (b) => b.delete(ref('access', c)))),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    now: () => Math.round(Date.now() + clockOffset),
    async signIn(credentials) {
      if (credentials) await auth.signInWithEmailAndPassword(authn, credentials.email, credentials.password);
      else await auth.signInWithPopup(authn, new auth.GoogleAuthProvider());
    },
    /** Al salir se borra la caché local: el dispositivo puede ser compartido. */
    async signOut() {
      const sent = await Promise.race([
        fs.waitForPendingWrites(db).then(() => true),
        new Promise((r) => { setTimeout(() => r(false), 5000); }),
      ]);
      if (!sent) throw new Error('Hay cambios sin enviar. Recupera la conexión antes de salir para no perderlos.');
      stop.forEach((fn) => fn());
      await auth.signOut(authn);
      await fs.terminate(db);
      await fs.clearIndexedDbPersistence(db).catch(() => {});
      location.reload();
    },
    put: (c, doc) => send(fs.setDoc(ref(c, doc.id), doc)),
    patch: (c, id, patch) => send(fs.updateDoc(ref(c, id), Object.fromEntries(
      Object.entries(patch).map(([k, v]) => [k, v === null && k.includes('.') ? fs.deleteField() : v]),
    ))),
    remove: (c, ids) => commitAll(ids.map((id) => (b) => b.delete(ref(c, id)))),
    putMany: (items) => commitAll(items.map(([c, doc]) => (b) => b.set(ref(c, doc.id), doc))),
  };
}
