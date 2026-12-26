import { MODALITIES, STATES, segments } from '../core/model.js';
import { currentTask, isCode, normalizeCode } from '../core/access.js';
import { formatMs, nextSplit, splitCount, stateOf, totalMs, undoSplit } from '../core/timing.js';
import { UserError, html, toast } from '../ui.js';

const strip = (access, mark) => {
  const segs = segments(access);
  const done = splitCount(access, mark);
  return html`<ol class="strip" aria-label="${done} de ${segs.length} parciales">${segs.map((s, i) => html`<li class="${s.type} ${i < done ? 'done' : i === done && mark ? 'now' : ''}"></li>`)}</ol>`;
};

export function student(store) {
  const { access, mark, status } = store.student;
  if (!access) {
    return html`<section class="login"><h1>Mi cronómetro</h1>
      <p>Escribe tu dorsal y el código que te ha dado tu docente. En equipo, usad un solo Chromebook.</p>
      ${status === 'loading' ? html`<p role="status">${store.online ? 'Comprobando el código…' : 'Sin conexión. No se puede comprobar el código hasta que vuelva la red.'}</p><button type="button" class="btn" data-action="student-exit">Cancelar</button>`
    : html`${status === 'missing' && html`<p class="errors" role="alert">Ese código no está activo. Revísalo o pregunta a tu docente.</p>`}
      <form data-form="access"><label>Dorsal<input name="dorsal" inputmode="numeric" autocomplete="off" required></label>
        <label>Código<input name="code" class="code-input" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-2345" maxlength="12" required></label>
        <button class="btn btn-primary">Entrar</button></form>`}</section>`;
  }
  const state = stateOf(access, mark);
  const task = currentTask(access, mark);
  const last = splitCount(access, mark) === segments(access).length - 1;
  const { official } = access;
  let body;
  if (official) {
    body = html`<p class="big-clock">${official.totalMs != null ? formatMs(official.totalMs) : STATES[official.state]}</p>
      <p class="student-task">${official.penaltyMs > 0 && official.totalMs != null ? `Incluye ${official.penaltyMs / 1000} s de penalización.` : official.state === 'finalizado' ? '¡Circuito completado!' : 'Habla con tu docente si tienes dudas.'}</p>
      ${access.open && state === 'finalizado' && html`<button type="button" class="btn" data-action="student-undo">Deshacer la meta</button>`}`;
  } else if (access.teacherTimed) {
    body = html`<p class="notice">Tu docente está tomando tu tiempo. No tienes que marcar nada aquí.</p>`;
  } else if (!access.open) {
    body = html`<p class="notice">El cronómetro todavía no está abierto. Se activará aquí mismo cuando empiece la jornada.</p>`;
  } else if (!mark) {
    body = html`<p class="student-task">${access.rule}</p>
      <button type="button" class="btn btn-accent btn-huge" data-action="student-start" data-id="main">Empezar</button>
      <p class="hint">El tiempo empieza al pulsar. Solo tu docente puede borrar una salida.</p>`;
  } else if (state === 'finalizado') {
    body = html`<p class="big-clock">${formatMs(totalMs(access, mark))}</p><p class="student-task">¡Circuito completado! Tu docente revisará el tiempo.</p>
      <button type="button" class="btn" data-action="student-undo">Deshacer la meta</button>`;
  } else {
    body = html`<p class="big-clock"><span data-since="${mark.startedAt}"></span></p>${strip(access, mark)}
      <div class="student-task"><h2>${task.title}</h2><p>${task.detail}</p></div>
      <button type="button" class="btn btn-accent btn-huge" data-action="student-split" data-id="main">${last ? 'He llegado a meta' : 'Hecho, siguiente'}</button>
      <button type="button" class="btn" data-action="student-undo" ${splitCount(access, mark) === 0 && 'disabled'}>Deshacer el último</button>`;
  }
  return html`<section class="student"><header><span class="dorsal">${access.dorsal}</span>
      <div><h1>${access.modality === 'individual' ? 'Mi cronómetro' : access.label}</h1><p>${MODALITIES[access.modality].label}. ${access.eventName}</p></div>
      <button type="button" class="btn" data-action="student-exit">Salir</button></header>
    ${body}
    <details><summary>Ver todo mi circuito</summary><ol class="my-circuit">${access.stations.map((s) => html`<li>${access.runMeters} m de carrera y <strong>${s.name}</strong>: ${s.amount} ${s.unit}</li>`)}</ol></details></section>`;
}

export const studentActions = (store) => ({
  'student-start': async () => {
    const { access, mark } = store.student;
    if (access?.open && !mark) await store.studentStart(store.now());
  },
  'student-split': async () => {
    const { access, mark } = store.student;
    if (!access?.open) return;
    const res = nextSplit(access, mark, store.now());
    if (res.error) toast('Ya está marcado. Espera un momento antes de volver a pulsar.', { error: true });
    else await store.studentPatch(res.patch);
  },
  'student-undo': async () => {
    const { access, mark } = store.student;
    if (!access?.open) return;
    const res = undoSplit(access, mark);
    if (!res.error) await store.studentPatch(res.patch);
  },
  'student-exit': () => store.closeAccess(),
});

export const studentForms = (store) => ({
  access: async (form) => {
    const f = new FormData(form);
    const code = normalizeCode(f.get('code'));
    const dorsal = Number(f.get('dorsal'));
    if (!dorsal || !isCode(code)) throw new UserError('Escribe tu dorsal y las ocho letras y números del código.');
    delete form.dataset.dirty;
    store.openAccess(code, dorsal);
  },
});
