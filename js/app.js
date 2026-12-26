import { firebaseConfig } from './firebase-config.js';
import { createLocalStore } from './store/localStore.js';
import { formatMs } from './core/timing.js';
import { UserError, html, toast, ui } from './ui.js';
import { history, home, ranking } from './views/public.js';
import { student, studentActions, studentForms } from './views/student.js';
import { createActions, createForms, login, onEventSelected, panel } from './views/panel.js';

const main = document.querySelector('main');
const TITLES = { '': 'Inicio', clasificacion: 'Clasificación', historial: 'Historial', cronometro: 'Mi cronómetro', panel: 'Panel docente' };

const wantsDemo = !firebaseConfig || new URLSearchParams(location.search).has('demo');
let store;
try {
  store = wantsDemo ? createLocalStore() : await (await import('./store/firebaseStore.js')).createFirebaseStore(firebaseConfig);
} catch (e) {
  console.error(e);
  main.innerHTML = html`<section class="empty"><h1>No se puede conectar con Firebase</h1><p>Comprueba la conexión y la configuración de <code>js/firebase-config.js</code>, y recarga la página.</p></section>`;
  throw e;
}

const route = () => location.hash.replace(/^#\/?/, '').split('/');

const pointers = new Set();
let pending = false;

/**
 * Repinta la vista. Se aplaza mientras hay un dedo sobre la pantalla (si no, un cambio
 * remoto podría tragarse un toque) o si hay un formulario a medio rellenar.
 */
function draw(force = false) {
  if (!force && pointers.size) { pending = true; return; }
  const [page, tab] = route();
  store.showPublic(page !== 'panel' && page !== 'cronometro');
  const keepForm = !force && main.querySelector('form[data-dirty]');
  pending = false;
  document.title = `${TITLES[page] ?? 'Inicio'} · Salesianos Hybrid Challenge`;
  document.querySelectorAll('.site-nav a').forEach((a) => {
    const active = a.getAttribute('href') === `#/${page}`;
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelector('#demo-banner').hidden = store.mode !== 'demo';
  const status = document.querySelector('#status');
  status.textContent = store.error || (store.online ? '' : 'Sin conexión. Los tiempos se guardan en este dispositivo y se enviarán al volver la red.');
  status.hidden = !status.textContent;
  if (keepForm) return;

  const focused = main.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focused && [focused.id && `#${focused.id}`, focused.dataset.ui && `[data-ui="${focused.dataset.ui}"]`,
    focused.dataset.action && `[data-action="${focused.dataset.action}"]${['id', 'key', 'value', 'index', 'delta'].filter((k) => k in focused.dataset).map((k) => `[data-${k}="${CSS.escape(focused.dataset[k])}"]`).join('')}`].find(Boolean);
  const caret = focused?.type === 'search' ? focused.selectionStart : null;

  const views = { clasificacion: ranking, historial: history, cronometro: student };
  if (page === 'panel') main.innerHTML = store.user?.authorized ? panel(store, tab) : login(store);
  else main.innerHTML = (views[page] ?? home)(store);
  tick();

  if (focusKey) {
    // En el cronómetro del alumnado el botón grande cambia de función pero conserva el foco,
    // de modo que se puede marcar cada parcial con la tecla Intro.
    const el = main.querySelector(focusKey) ?? (focused.dataset.id === 'main' ? main.querySelector('[data-id="main"]') : null);
    el?.focus({ preventScroll: true });
    if (caret != null) el?.setSelectionRange(caret, caret);
  }
}

function tick() {
  const now = store.now();
  main.querySelectorAll('[data-since]').forEach((el) => { el.textContent = formatMs(now - Number(el.dataset.since)); });
}

const actions = {
  ...createActions(store, draw),
  ...studentActions(store),
  set: (el) => { ui[el.dataset.key] = el.dataset.value; draw(true); },
  'open-edition': (el) => { ui.publicId = el.dataset.id; location.hash = '#/clasificacion'; },
  fullscreen: async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); },
};
const forms = { ...createForms(store), ...studentForms(store) };

const AUTH_ERRORS = {
  'auth/invalid-credential': 'El correo o la contraseña no son correctos.',
  'auth/popup-closed-by-user': 'Se cerró la ventana de acceso antes de terminar.',
  'auth/popup-blocked': 'El navegador ha bloqueado la ventana de acceso. Permite las ventanas emergentes.',
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase Authentication.',
  'auth/network-request-failed': 'No hay conexión con Firebase.',
};
const guard = async (fn) => {
  try { await fn(); } catch (e) { if (!(e instanceof UserError)) console.error(e); toast(AUTH_ERRORS[e.code] ?? e.message, { error: true }); }
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled) guard(() => actions[el.dataset.action](el));
});
main.addEventListener('submit', (e) => {
  e.preventDefault();
  guard(() => forms[e.target.dataset.form](e.target));
});
main.addEventListener('input', (e) => {
  if (e.target.dataset.ui) {
    if (e.target.dataset.ui === 'eventId') onEventSelected(e.target.value);
    else ui[e.target.dataset.ui] = e.target.value;
    draw(true);
  } else if (e.target.form?.dataset.form) e.target.form.dataset.dirty = '1';
});

addEventListener('pointerdown', (e) => { pointers.add(e.pointerId); }, true);
for (const type of ['pointerup', 'pointercancel']) {
  // El clic llega después de pointerup: se espera a que se haya procesado.
  addEventListener(type, (e) => { setTimeout(() => { pointers.delete(e.pointerId); if (pending) draw(); }, 60); }, true);
}
addEventListener('hashchange', () => { ui.circuitDraft = null; draw(true); scrollTo(0, 0); main.focus({ preventScroll: true }); });

store.subscribe(() => draw());
setInterval(tick, 100);
draw(true);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
