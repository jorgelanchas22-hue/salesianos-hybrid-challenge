// Utilidades de interfaz: plantillas con escape automático, diálogos y avisos.

/** Error esperado que se explica a la persona, por ejemplo un dato mal escrito. */
export class UserError extends Error {}

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }

const escape = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v) => {
  if (v == null || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(render).join('');
  return v instanceof Safe ? v.s : escape(v);
};

/** Todo lo interpolado se escapa, salvo otras plantillas html``. */
export const html = (strings, ...values) =>
  new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

export const options = (map, selected) =>
  Object.entries(map).map(([v, label]) => html`<option value="${v}" ${String(v) === String(selected) && 'selected'}>${label}</option>`);

/** Preferencias de pantalla; no contiene datos de la competición. */
export const ui = {
  eventId: localStorage.getItem('shc-evento') ?? '',
  publicId: '',
  modality: 'individual',
  category: '',
  group: '',
  wave: '',
  search: '',
  entryModality: '',
  circuitDraft: null,
};

let toastTimer;
/** action: { label, run } opcional, por ejemplo para deshacer. */
export function toast(message, { error = false, action = null } = {}) {
  const el = document.querySelector('#toast');
  el.className = error ? 'toast is-error' : 'toast';
  el.innerHTML = html`<span>${message}</span>${action && html`<button type="button">${action.label}</button>`}`;
  el.hidden = false;
  if (action) el.querySelector('button').onclick = () => { el.hidden = true; action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? 10000 : 4500);
}

/**
 * Abre un formulario en un diálogo. onSubmit recibe FormData y puede devolver
 * una lista de errores, en cuyo caso el diálogo sigue abierto.
 */
export function openDialog({ title, body, submit = 'Guardar', danger = false, onSubmit, onOpen }) {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = html`<form method="dialog" novalidate>
    <h2 id="dialog-title">${title}</h2>
    <div class="dialog-body">${body}</div>
    <div class="errors" role="alert" hidden></div>
    <footer><button type="button" class="btn" data-close>${onSubmit ? 'Cancelar' : 'Cerrar'}</button>
    ${onSubmit && html`<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${submit}</button>`}</footer></form>`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    let errors;
    try { errors = await onSubmit(new FormData(form), form); } catch (err) { errors = [err.message]; }
    if (errors?.length) {
      const box = dialog.querySelector('.errors');
      box.innerHTML = html`${errors.map((x) => html`<p>${x}</p>`)}`;
      box.hidden = false;
      box.scrollIntoView({ block: 'nearest' });
    } else dialog.close();
  });
  onOpen?.(form, dialog);
  dialog.showModal();
  return dialog;
}

export const confirmDialog = (title, text, submit, run) =>
  openDialog({ title, body: html`<p>${text}</p>`, submit, danger: true, onSubmit: async () => { await run(); } });

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const formatDate = (iso) => (iso
  ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  : 'Fecha por confirmar');

/** map admite un objeto o una lista de pares (los objetos ordenan primero las claves numéricas). */
export const segmented = (name, map, selected, label) => html`<div class="segmented" role="group" aria-label="${label}">
  ${(Array.isArray(map) ? map : Object.entries(map)).map(([v, text]) => html`<button type="button" data-action="set" data-key="${name}" data-value="${v}" aria-pressed="${String(v) === String(selected) ? 'true' : 'false'}">${text}</button>`)}</div>`;

export const badge = (state, text) => html`<span class="badge badge-${state}">${text}</span>`;
