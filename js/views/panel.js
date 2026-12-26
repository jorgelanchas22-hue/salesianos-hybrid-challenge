import {
  CATEGORIES, EVENT_STATUS, MAX_TEAM, MODALITIES, SPLIT_MODES, STATES, STATION_COUNT, anonymizeEntry, categoriesFor, displayName,
  hasAdaptations, memberList, newEvent, newId, nextDorsal, runMetersFor, segments, taskFor, validateEntry, validateEvent,
} from '../core/model.js';
import { formatMs, nextSplit, parseTime, penaltyMs, rawMs, segmentTimes, splitCount, stateOf, totalMs, undoSplit } from '../core/timing.js';
import { rank, rowsFor, summary } from '../core/ranking.js';
import { IMPORT_HEADER, importEntries, parseBackup, rankingTable, splitsTable, toBackup, toCsv, workbookFor } from '../core/export.js';
import { MIN_GRADE, ROUNDING, formatGrade, gradeFor, gradingOf, parseGrade, timeForGrade, validateGrading } from '../core/grading.js';
import { formatCode, newCode, ownResult } from '../core/access.js';
import { badge, confirmDialog, download, formatDate, html, openDialog, options, segmented, toast, ui } from '../ui.js';

const TABS = { edicion: 'Edición', circuito: 'Circuito', inscripciones: 'Inscripciones', codigos: 'Códigos', cronometraje: 'Cronometraje', notas: 'Notas', resultados: 'Resultados' };
const modalityLabels = Object.fromEntries(Object.entries(MODALITIES).map(([k, v]) => [k, v.label]));

const sortedEvents = (store) => Object.values(store.events).sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999'));
export const activeEvent = (store) => store.events[ui.eventId] ?? sortedEvents(store).find((e) => e.status === 'en_curso') ?? sortedEvents(store)[0];
const entriesOf = (store, ev) => Object.values(store.entries).filter((e) => e.eventId === ev.id).sort((a, b) => a.dorsal - b.dorsal);
const hasResults = (store, ev) => entriesOf(store, ev).some((e) => store.results[e.id]);

/* ---------------------------------- Acceso ---------------------------------- */

export function login(store) {
  if (store.mode === 'demo') {
    return html`<section class="login"><h1>Panel docente</h1>
      <p>Estás en modo demostración. Los datos son ficticios y se guardan solo en este navegador. No escribas nombres reales de alumnado.</p>
      <button type="button" class="btn btn-primary" data-action="sign-in">Entrar en la demostración</button></section>`;
  }
  if (store.user?.checking) return html`<section class="login"><h1>Panel docente</h1><p>Comprobando tu acceso…</p></section>`;
  if (store.user) {
    return html`<section class="login"><h1>Falta autorizar esta cuenta</h1>
      <p>Has entrado como ${store.user.name}, pero la cuenta no está en la lista de docentes. Pasa este identificador a quien administra Firebase:</p>
      <p><code>${store.user.uid}</code></p><button type="button" class="btn" data-action="sign-out">Salir</button></section>`;
  }
  return html`<section class="login"><h1>Panel docente</h1>
    <p>Acceso solo para profesorado autorizado.</p>
    <button type="button" class="btn btn-primary" data-action="sign-in">Entrar con Google</button>
    <form data-form="login"><h2>O con correo y contraseña</h2>
      <label>Correo<input type="email" name="email" autocomplete="username" required></label>
      <label>Contraseña<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="btn">Entrar</button></form></section>`;
}

/* ---------------------------------- Marco ---------------------------------- */

export function panel(store, tab) {
  const ev = activeEvent(store);
  if (!ev) {
    return html`<section class="empty"><h1>Crea la primera edición</h1><p>Empieza con el circuito sugerido y ajústalo después.</p>
      <button type="button" class="btn btn-primary" data-action="new-event">Crear edición</button>
      <button type="button" class="btn" data-action="restore">Restaurar copia de seguridad</button></section>`;
  }
  const active = TABS[tab] ? tab : 'edicion';
  const views = { edicion: eventTab, circuito: circuitTab, inscripciones: entriesTab, codigos: codesTab, cronometraje: timingTab, notas: gradingTab, resultados: resultsTab };
  return html`<div class="panel-bar no-print">
      <label>Edición<select data-ui="eventId">${options(Object.fromEntries(sortedEvents(store).map((e) => [e.id, `${e.name} (${e.course})`])), ev.id)}</select></label>
      <button type="button" class="btn" data-action="new-event">Nueva edición</button>
      <button type="button" class="btn btn-quiet" data-action="sign-out">Salir</button></div>
    <nav class="tabs no-print" aria-label="Panel docente">${Object.entries(TABS).map(([k, label]) => html`<a href="#/panel/${k}" ${k === active && html`aria-current="page"`}>${label}</a>`)}</nav>
    <section class="section panel-${active}">${views[active](store, ev)}</section>`;
}

/* ---------------------------------- Edición ---------------------------------- */

function eventTab(store, ev) {
  const s = summary(ev, Object.values(store.entries), store.results);
  return html`<div class="section-head"><h1>${ev.name}</h1>${badge(ev.status, EVENT_STATUS[ev.status])}</div>
    <dl class="stats"><div><dt>Inscripciones</dt><dd>${s.total}</dd></div><div><dt>Sin salir</dt><dd>${s.pendiente}</dd></div>
      <div><dt>En carrera</dt><dd>${s.en_carrera}</dd></div><div><dt>Finalizadas</dt><dd>${s.finalizado}</dd></div><div><dt>Con adaptación</dt><dd>${s.adaptadas}</dd></div></dl>
    <form class="form-grid" data-form="event">
      <label>Nombre<input name="name" value="${ev.name}" required></label>
      <label>Curso escolar<input name="course" value="${ev.course}" placeholder="2027-2028" required></label>
      <label>Fecha<input type="date" name="date" value="${ev.date}"></label>
      <label>Estado<select name="status">${options(EVENT_STATUS, ev.status)}</select></label>
      <label>Penalización por defecto (segundos)<input type="number" name="penaltySeconds" min="0" max="600" value="${ev.penaltySeconds}"></label>
      <label class="check"><input type="checkbox" name="published" ${ev.published && 'checked'}> <span>Publicar la clasificación. Se verán dorsales, nombres de equipo, grupos y tiempos, nunca los nombres del alumnado.</span></label>
      <div class="errors" role="alert" hidden></div>
      <button class="btn btn-primary">Guardar edición</button></form>
    <h2>Datos</h2>
    <div class="actions">
      <button type="button" class="btn" data-action="backup">Descargar copia de seguridad</button>
      <button type="button" class="btn" data-action="restore">Restaurar copia</button>
      <button type="button" class="btn" data-action="anonymize">Anonimizar edición</button>
      <button type="button" class="btn btn-danger-quiet" data-action="delete-event">Eliminar edición</button>
      ${store.mode === 'demo' && html`<button type="button" class="btn" data-action="reset-demo">Restablecer demostración</button>`}</div>`;
}

const showErrors = (form, errors) => {
  const box = form.querySelector('.errors');
  box.hidden = !errors.length;
  box.innerHTML = html`${errors.map((e) => html`<p>${e}</p>`)}`;
  if (errors.length) box.scrollIntoView({ block: 'center' });
  return errors.length > 0;
};

/* ---------------------------------- Circuito ---------------------------------- */

function circuitTab(store, ev) {
  const locked = hasResults(store, ev) || ev.status === 'cerrada';
  const d = ui.circuitDraft?.id === ev.id && !locked ? ui.circuitDraft : ev;
  const off = locked && 'disabled';
  return html`<h1>Circuito</h1>
    <p class="hint">Ocho estaciones, cada una precedida de una carrera. Las cantidades iniciales son una sugerencia: ajústalas al nivel del grupo y al material disponible.</p>
    ${locked && html`<p class="notice">El circuito está bloqueado porque la edición ya tiene tiempos registrados o está cerrada. Cambiarlo falsearía los resultados.</p>`}
    <form data-form="circuit"><fieldset ${off}><legend class="sr-only">Configuración del circuito</legend>
      <div class="form-grid"><label>Metros de cada carrera<input type="number" name="runMeters" min="1" max="5000" value="${d.runMeters}"></label>
        <label>Parciales<select name="splitMode">${options(SPLIT_MODES, d.splitMode)}</select></label></div>
      <ol class="stations">${d.stations.map((s, i) => html`<li>
        <div class="station-order"><span class="tile">${i + 1}</span>
          <button type="button" class="btn btn-icon" data-action="move-station" data-index="${i}" data-delta="-1" ${i === 0 && 'disabled'} aria-label="Subir estación ${i + 1}">↑</button>
          <button type="button" class="btn btn-icon" data-action="move-station" data-index="${i}" data-delta="1" ${i === STATION_COUNT - 1 && 'disabled'} aria-label="Bajar estación ${i + 1}">↓</button></div>
        <div class="station-fields">
          <label>Ejercicio<input name="name-${i}" value="${s.name}"></label>
          <label class="wide">Indicaciones<input name="description-${i}" value="${s.description}"></label>
          <label>Unidad<input name="unit-${i}" value="${s.unit}"></label>
          ${Object.entries(MODALITIES).map(([m, { label }]) => html`<label>${label}<input type="number" min="1" name="${m}-${i}" value="${s.amounts[m]}"></label>`)}</div></li>`)}</ol>
      <h2>Reparto del trabajo</h2>
      <div class="form-grid">${Object.entries(MODALITIES).map(([m, { label }]) => html`<label class="wide">${label}<textarea name="rule-${m}" rows="2">${d.rules[m]}</textarea></label>`)}</div>
      <div class="errors" role="alert" hidden></div>
      <button class="btn btn-primary">Guardar circuito</button></fieldset></form>`;
}

function readCircuit(ev, form) {
  const f = new FormData(form);
  const base = ui.circuitDraft?.id === ev.id ? ui.circuitDraft : ev;
  return {
    ...ev,
    runMeters: Number(f.get('runMeters')),
    splitMode: f.get('splitMode'),
    rules: Object.fromEntries(Object.keys(MODALITIES).map((m) => [m, f.get(`rule-${m}`).trim()])),
    stations: base.stations.map((s, i) => ({
      id: s.id, name: f.get(`name-${i}`).trim(), description: f.get(`description-${i}`).trim(), unit: f.get(`unit-${i}`).trim(),
      amounts: Object.fromEntries(Object.keys(MODALITIES).map((m) => [m, Number(f.get(`${m}-${i}`))])),
    })),
  };
}

/* ---------------------------------- Inscripciones ---------------------------------- */

function entriesTab(store, ev) {
  const all = entriesOf(store, ev);
  const q = ui.search.trim().toLowerCase();
  const list = all.filter((e) => (!ui.entryModality || e.modality === ui.entryModality)
    && (!q || `${e.dorsal} ${displayName(e)} ${memberList(e)} ${e.group}`.toLowerCase().includes(q)));
  const closed = ev.status === 'cerrada';
  return html`<div class="section-head"><h1>Inscripciones</h1><div class="actions">
      <button type="button" class="btn btn-primary" data-action="edit-entry" ${closed && 'disabled'}>Nueva inscripción</button>
      <button type="button" class="btn" data-action="import-entries" ${closed && 'disabled'}>Importar CSV</button></div></div>
    <div class="filters"><label>Buscar<input type="search" id="entry-search" data-ui="search" value="${ui.search}" placeholder="Dorsal, nombre o grupo"></label>
      <label>Modalidad<select data-ui="entryModality">${options({ '': 'Todas', ...modalityLabels }, ui.entryModality)}</select></label></div>
    ${list.length ? html`<div class="table-wrap"><table class="stack"><thead><tr><th>Dorsal</th><th>Nombre</th><th>Modalidad</th><th>Categoría</th><th>Grupo</th><th>Tanda</th><th><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${list.map((e) => html`<tr><td class="dorsal">${e.dorsal}</td>
        <th scope="row">${displayName(e)}${e.modality !== 'individual' && html`<small class="block">${memberList(e)}</small>`}
          ${hasAdaptations(e) && html`<span class="tag">Adaptada</span>`}${e.competitive === false && html`<span class="tag">Sin clasificar</span>`}</th>
        <td data-label="Modalidad">${modalityLabels[e.modality]}</td><td data-label="Categoría">${CATEGORIES[e.category]}</td><td data-label="Grupo">${e.group || '–'}</td><td data-label="Tanda">${e.wave}</td>
        <td class="row-actions">${!closed && html`<button type="button" class="btn btn-small" data-action="edit-entry" data-id="${e.id}" aria-label="Editar dorsal ${e.dorsal}">Editar</button>
          <button type="button" class="btn btn-small btn-danger-quiet" data-action="delete-entry" data-id="${e.id}" aria-label="Eliminar dorsal ${e.dorsal}">Eliminar</button>`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="empty-row">${all.length ? 'Ninguna inscripción coincide con la búsqueda.' : 'Aún no hay inscripciones. Añade la primera o importa una lista en CSV.'}</p>`}`;
}

function entryDialog(store, ev, entry) {
  const isNew = !entry;
  const all = entriesOf(store, ev);
  const e = entry ?? { id: newId(), eventId: ev.id, dorsal: nextDorsal(all), modality: ui.entryModality || 'individual', category: '', group: '', name: '', members: [], wave: Math.max(1, ...all.map((x) => x.wave)), competitive: true, adaptations: null };
  const started = Boolean(store.results[e.id]);
  const ad = e.adaptations ?? {};
  openDialog({
    title: isNew ? 'Nueva inscripción' : `Dorsal ${e.dorsal}`,
    body: html`<div class="form-grid">
      <label>Modalidad<select name="modality" ${started && 'disabled'}>${options(modalityLabels, e.modality)}</select></label>
      <label>Categoría<select name="category"></select></label>
      <label>Dorsal<input type="number" name="dorsal" min="1" max="9999" value="${e.dorsal}"></label>
      <label>Grupo<input name="group" value="${e.group}" placeholder="4.º A" list="grupos"></label>
      <label>Tanda de salida<input type="number" name="wave" min="1" value="${e.wave}"></label>
      <datalist id="grupos">${[...new Set(all.map((x) => x.group).filter(Boolean))].map((g) => html`<option value="${g}">`)}</datalist>
      <label class="wide" data-team>Nombre del equipo<input name="name" value="${e.name}"><small>Es público. No uses nombres ni apellidos del alumnado.</small></label>
      ${Array.from({ length: MAX_TEAM }, (_, i) => html`<label data-member="${i}">Participante ${i + 1}<input name="member-${i}" value="${e.members[i] ?? ''}" autocomplete="off"></label>`)}
      <label class="check wide"><input type="checkbox" name="competitive" ${e.competitive !== false && 'checked'}> <span>Entra en la clasificación</span></label></div>
      <details ${hasAdaptations(e) && 'open'}><summary>Adaptaciones</summary>
        <p class="hint">Rellena solo lo que cambie. No escribas diagnósticos ni datos médicos: basta con lo que hay que hacer.</p>
        <div class="form-grid"><label>Metros por carrera<input type="number" name="ad-run" min="1" max="5000" value="${ad.runMeters ?? ''}" placeholder="${ev.runMeters}"></label>
          <label class="wide">Indicación para quien arbitra<input name="ad-note" value="${ad.note ?? ''}"></label></div>
        ${ev.stations.map((s, i) => html`<div class="ad-row"><span>${i + 1}. ${s.name}</span>
          <input name="ad-text-${s.id}" value="${ad.stations?.[s.id]?.text ?? ''}" placeholder="Ejercicio alternativo" aria-label="Ejercicio alternativo en ${s.name}">
          <input type="number" min="1" name="ad-amount-${s.id}" value="${ad.stations?.[s.id]?.amount ?? ''}" placeholder="${s.unit}" aria-label="Cantidad adaptada en ${s.name}"></div>`)}</details>`,
    onOpen(form) {
      const modality = form.elements.modality;
      const sync = () => {
        const size = MODALITIES[modality.value].size;
        const cats = categoriesFor(modality.value);
        const chosen = form.elements.category.value || e.category;
        form.elements.category.innerHTML = html`<option value="">Elige…</option>${options(Object.fromEntries(cats.map((c) => [c, CATEGORIES[c]])), chosen)}`;
        form.querySelector('[data-team]').hidden = size === 1;
        form.querySelectorAll('[data-member]').forEach((el) => { el.hidden = Number(el.dataset.member) >= size; });
      };
      modality.onchange = sync;
      sync();
    },
    async onSubmit(f, form) {
      const modality = form.elements.modality.value;
      const stations = {};
      for (const s of ev.stations) {
        const text = f.get(`ad-text-${s.id}`).trim();
        const amount = Number(f.get(`ad-amount-${s.id}`)) || null;
        if (text || amount) stations[s.id] = { text, amount };
      }
      const adaptations = { runMeters: Number(f.get('ad-run')) || null, note: f.get('ad-note').trim(), stations };
      const next = {
        id: e.id, eventId: ev.id, modality, category: f.get('category'), dorsal: Number(f.get('dorsal')), wave: Number(f.get('wave')),
        code: e.code || newCode(), group: f.get('group').trim(), name: modality === 'individual' ? '' : f.get('name').trim(),
        members: Array.from({ length: MODALITIES[modality].size }, (_, i) => f.get(`member-${i}`).trim()).filter(Boolean),
        competitive: f.has('competitive'), adaptations: null,
      };
      if (hasAdaptations({ adaptations })) next.adaptations = adaptations;
      const errors = validateEntry(next, entriesOf(store, ev));
      if (!errors.length) { await store.put('entries', next); toast(isNew ? `Dorsal ${next.dorsal} inscrito.` : 'Inscripción guardada.'); }
      return errors;
    },
  });
}

/* ---------------------------------- Códigos del alumnado ---------------------------------- */

function codesTab(store, ev) {
  const all = entriesOf(store, ev);
  if (!ev.studentTiming) {
    return html`<h1>Cronómetro del alumnado</h1>
      <p class="prose">Cada participante o equipo puede marcar su salida, sus parciales y su meta desde un Chromebook. Entra en «Mi cronómetro» con su dorsal y un código, sin cuenta, y solo ve su propio circuito. Tú puedes corregir cualquier tiempo o tomar el control.</p>
      <button type="button" class="btn btn-primary" data-action="student-timing" data-on="1" ${ev.status === 'cerrada' && 'disabled'}>Activar para esta edición</button>`;
  }
  const missing = all.filter((e) => !e.code).length;
  return html`<div class="section-head no-print"><h1>Cronómetro del alumnado</h1><div class="actions">
      ${missing > 0 && html`<button type="button" class="btn btn-primary" data-action="make-codes">Crear ${missing} códigos que faltan</button>`}
      <button type="button" class="btn btn-primary" data-action="print">Imprimir tarjetas</button>
      <button type="button" class="btn" data-action="student-timing">Desactivar</button></div></div>
    <p class="hint no-print">Entrega cada tarjeta solo a su participante o equipo: quien tenga el código puede marcar sus tiempos. ${ev.status === 'en_curso' ? 'El cronómetro está abierto.' : 'El cronómetro se abrirá cuando pongas la edición en curso.'}</p>
    ${all.length ? html`<ul class="codes">${all.map((e) => html`<li><span class="dorsal">${e.dorsal}</span>
      <div><h2>${displayName(e)}</h2><p>${modalityLabels[e.modality]}${e.group && `, ${e.group}`}</p></div>
      <p class="code">${e.code ? formatCode(e.code) : 'Sin código'}</p>
      <p class="code-url">${location.host}${location.pathname}#/cronometro</p>
      ${e.code && !store.marks[e.code] && html`<button type="button" class="btn btn-small no-print" data-action="renew-code" data-id="${e.id}" aria-label="Cambiar el código del dorsal ${e.dorsal}">Cambiar código</button>`}</li>`)}</ul>`
    : html`<p class="empty-row">Aún no hay inscripciones.</p>`}`;
}

/* ---------------------------------- Cronometraje ---------------------------------- */

const waves = (list) => [...new Set(list.map((e) => e.wave))].sort((a, b) => a - b);

function timingTab(store, ev) {
  const all = entriesOf(store, ev);
  const wave = waves(all).includes(Number(ui.wave)) ? Number(ui.wave) : '';
  const list = all.filter((e) => !wave || e.wave === wave);
  const waiting = list.filter((e) => stateOf(ev, store.results[e.id]) === 'pendiente').length;
  const open = ev.status === 'en_curso';
  return html`<div class="section-head"><h1>Cronometraje</h1>
      ${segmented('wave', [['', 'Todas'], ...waves(all).map((w) => [w, `Tanda ${w}`])], wave, 'Tanda')}</div>
    ${!open && html`<p class="notice">El cronómetro solo funciona con la edición en curso. ${ev.status === 'cerrada' ? 'Esta edición está cerrada.' : html`<button type="button" class="btn btn-small" data-action="open-event">Poner en curso</button>`}</p>`}
    ${wave && open && waiting > 0 && html`<button type="button" class="btn btn-accent btn-start" data-action="start-wave" data-wave="${wave}">Dar la salida a la tanda ${wave} (${waiting})</button>`}
    ${!wave && open && waiting > 0 && html`<p class="hint">Elige una tanda para dar una salida conjunta.</p>`}
    ${list.length ? html`<ul class="cards">${list.map((e) => timingCard(store, ev, e, open))}</ul>` : html`<p class="empty-row">No hay inscripciones que cronometrar.</p>`}`;
}

function timingCard(store, ev, e, open) {
  const r = store.results[e.id];
  const state = stateOf(ev, r);
  const segs = segments(ev);
  const done = splitCount(ev, r);
  const next = segs[done];
  const penalty = penaltyMs(r);
  const byStudent = r?.source === 'alumnado';
  let task = null;
  if (state === 'en_carrera' && next) {
    if (next.type === 'run') task = `${runMetersFor(ev, e)} m`;
    else if (next.type === 'station') {
      const t = taskFor(ev, e, next.index);
      task = `${ev.splitMode === 'estacion' ? `${runMetersFor(ev, e)} m + ` : ''}${t.name}: ${t.amount} ${t.unit}`;
    } else task = 'Circuito completo';
  }
  return html`<li class="card is-${state}">
    <header><span class="dorsal">${e.dorsal}</span><div><h2>${displayName(e)}</h2><p>${modalityLabels[e.modality]}${e.group && `, ${e.group}`}${hasAdaptations(e) && html` <span class="tag">Adaptada</span>`}${byStudent && html` <span class="tag">Marca el alumnado</span>`}</p></div></header>
    <p class="clock">${state === 'en_carrera' ? html`<span data-since="${r.startedAt}"></span>` : state === 'finalizado' ? formatMs(totalMs(ev, r)) : STATES[state]}
      ${penalty > 0 && html`<small>${state === 'finalizado' ? 'incluye' : ''} +${penalty / 1000} s</small>`}</p>
    <ol class="strip" aria-label="${done} de ${segs.length} parciales">${segs.map((s, i) => html`<li class="${s.type} ${i < done ? 'done' : i === done && state === 'en_carrera' ? 'now' : ''}"></li>`)}</ol>
    <p class="task">${task}${e.adaptations?.note && html`<span class="ad-note">${e.adaptations.note}</span>`}${r?.review && html`<span class="ad-note">Revisar: la duración no coincide con la hora de llegada al servidor. Puede deberse a un corte de conexión.</span>`}</p>
    <div class="card-actions">${!open ? '' : state === 'pendiente' ? html`<button type="button" class="btn btn-primary btn-main" data-action="start" data-id="${e.id}">Salida</button>`
    : state === 'en_carrera' && byStudent ? html`<button type="button" class="btn" data-action="take-over" data-id="${e.id}">Tomar el control</button>
      <button type="button" class="btn" data-action="penalty" data-id="${e.id}">+${ev.penaltySeconds} s</button>`
    : state === 'en_carrera' ? html`<button type="button" class="btn btn-accent btn-main" data-action="split" data-id="${e.id}">${done === segs.length - 1 ? 'Meta' : `Fin ${next.label}`}</button>
      <button type="button" class="btn" data-action="undo" data-id="${e.id}" ${done === 0 && 'disabled'}>Deshacer</button>
      <button type="button" class="btn" data-action="penalty" data-id="${e.id}">+${ev.penaltySeconds} s</button>` : ''}
      <button type="button" class="btn" data-action="detail" data-id="${e.id}" aria-label="Detalle del dorsal ${e.dorsal}">Detalle</button></div></li>`;
}

const blankResult = (e, startedAt) => ({ id: e.id, eventId: e.eventId, startedAt, splits: {}, penalties: {}, outcome: null, manualMs: null, log: {} });

/** Las correcciones se guardan aparte de las marcas del alumnado: crea su documento si falta. */
const ensureOwn = async (store, e) => { if (!store.ownResults[e.id]) await store.put('results', blankResult(e, null)); };

/** Borra el resultado completo, también lo marcado desde el Chromebook. */
async function removeResults(store, list) {
  await store.remove('results', list.filter((e) => store.ownResults[e.id]).map((e) => e.id));
  await store.remove('marks', list.filter((e) => store.marks[e.code]).map((e) => e.code));
}

const logPatch = (store, text) => ({ [`log.${newId()}`]: { at: store.now(), by: store.user?.name ?? '', text } });

function detailDialog(store, ev, e) {
  const r = store.results[e.id];
  const state = stateOf(ev, r);
  const editable = ev.status !== 'cerrada';
  const penalties = Object.entries(r?.penalties ?? {}).sort((a, b) => a[1].at - b[1].at);
  const log = Object.values(r?.log ?? {}).sort((a, b) => b.at - a.at);
  const outcomes = { '': 'Válido', dnf: 'Retirado', dsq: 'Descalificado' };
  openDialog({
    title: `Dorsal ${e.dorsal}: ${displayName(e)}`,
    submit: 'Guardar cambios',
    body: html`<p>${STATES[state]}${state === 'finalizado' && html`. Tiempo ${formatMs(rawMs(ev, r))}, total <strong>${formatMs(totalMs(ev, r))}</strong>`}</p>
      ${r?.startedAt && html`<details><summary>Parciales</summary><table class="compact"><tbody>${segmentTimes(ev, r).map((s) => html`<tr><td>${s.label}</td><td class="num">${formatMs(s.ms)}</td></tr>`)}</tbody></table></details>`}
      ${penalties.length > 0 && html`<h3>Penalizaciones</h3>${penalties.map(([id, p]) => html`<label class="check"><input type="checkbox" name="keep" value="${id}" checked ${!editable && 'disabled'}> <span>+${p.seconds} s. ${p.reason || 'Sin motivo'}</span></label>`)}<p class="hint">Desmarca una penalización para quitarla.</p>`}
      ${editable && html`<div class="form-grid">
        <label>Añadir penalización (s)<input type="number" name="seconds" min="1" max="3600"></label>
        <label>Motivo<input name="reason"></label>
        <label>Resultado<select name="outcome">${options(outcomes, r?.outcome ?? '')}</select></label>
        <label>Tiempo corregido<input name="manual" inputmode="numeric" placeholder="mm:ss,d" value="${r?.manualMs != null ? formatMs(r.manualMs) : ''}"><small>Sin penalizaciones. Vacío: se usa el cronómetro.</small></label>
        <label>Nota puesta a mano<input name="grade" inputmode="decimal" value="${r?.grade != null ? formatGrade({ value: r.grade }) : ''}"><small>${hasAdaptations(e) ? 'Con adaptaciones, revisa si el baremo es justo. ' : ''}Vacío: se usa el baremo.</small></label></div>
      ${r && html`<button type="button" class="btn btn-danger-quiet" data-reset>Borrar el tiempo y volver a empezar</button>`}`}
      ${log.length > 0 && html`<details><summary>Registro de cambios (${log.length})</summary><ul class="log">${log.map((l) => html`<li><time>${new Date(l.at).toLocaleString('es-ES')}</time> ${l.by}: ${l.text}</li>`)}</ul></details>`}`,
    onOpen(form, dialog) {
      const reset = form.querySelector('[data-reset]');
      if (reset) {
        reset.onclick = () => {
          dialog.close();
          confirmDialog(`¿Borrar el tiempo del dorsal ${e.dorsal}?`, 'Se borran la salida, los parciales, las penalizaciones y el registro. No se puede deshacer.', 'Borrar tiempo', async () => { await removeResults(store, [e]); toast('Tiempo borrado.'); });
        };
      }
    },
    onSubmit: editable ? async (f) => {
      const patch = {};
      const now = store.now();
      const note = (text) => Object.assign(patch, logPatch(store, text));
      const manualText = f.get('manual').trim();
      const manualMs = manualText ? parseTime(manualText) : null;
      if (manualText && manualMs == null) return ['Escribe el tiempo como mm:ss o mm:ss,d. Por ejemplo, 18:42,5.'];
      const before = r?.manualMs ?? null;
      if (manualText !== (before != null ? formatMs(before) : '')) {
        patch.manualMs = manualMs;
        note(manualMs == null ? 'Se quita el tiempo corregido.' : `Tiempo corregido a ${formatMs(manualMs)}.`);
      }
      const seconds = f.get('seconds') ? Number(f.get('seconds')) : 0;
      if (f.get('seconds') && !(Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600)) return ['La penalización debe estar entre 1 y 3600 segundos.'];
      if (seconds) {
        patch[`penalties.${newId()}`] = { seconds, reason: f.get('reason').trim(), at: now };
        note(`Penalización de ${seconds} s. ${f.get('reason').trim()}`);
      }
      const keep = f.getAll('keep');
      for (const [id, p] of penalties) {
        if (!keep.includes(id)) { patch[`penalties.${id}`] = null; note(`Se quita la penalización de ${p.seconds} s.`); }
      }
      const gradeText = f.get('grade').trim();
      const grade = gradeText ? parseGrade(gradeText) : null;
      if (gradeText && grade == null) return ['La nota debe estar entre 0 y 10, con un decimal como máximo.'];
      if (grade !== (r?.grade ?? null)) { patch.grade = grade; note(grade == null ? 'Se quita la nota puesta a mano.' : `Nota puesta a mano: ${gradeText}.`); }
      const outcome = f.get('outcome') || null;
      if (outcome !== (r?.outcome ?? null)) { patch.outcome = outcome; note(`Resultado: ${outcomes[outcome ?? '']}.`); }
      if (!Object.keys(patch).length) return [];
      await ensureOwn(store, e);
      await store.patch('results', e.id, patch);
      toast('Cambios guardados.');
      return [];
    } : undefined,
  });
}

/* ---------------------------------- Notas ---------------------------------- */

const shortTime = (ms) => formatMs(ms).replace(/,0$/, '');

function gradingTab(store, ev) {
  const g = gradingOf(ev);
  return html`<h1>Notas</h1>
    <p class="prose">Escribe para cada modalidad y categoría el tiempo que vale un 10 y el que vale un 5. Las demás notas salen en escalones iguales, y quien termina tiene como mínimo un ${MIN_GRADE}. Cuenta el tiempo total, con penalizaciones.</p>
    <p class="notice">Los tiempos iniciales son provisionales. Ajústalos con los resultados de un ensayo antes de calificar. Las notas solo se ven en este panel y en los archivos que descargues.</p>
    <form data-form="grading">
      <label class="check"><input type="checkbox" name="enabled" ${g.enabled && 'checked'}> <span>Calcular la nota a partir del tiempo</span></label>
      <div class="form-grid"><label>Redondeo<select name="rounding">${options(ROUNDING, g.rounding)}</select></label></div>
      <div class="grading">${Object.entries(MODALITIES).map(([m, { label }]) => html`<fieldset><legend>${label}</legend>
        ${categoriesFor(m).map((c) => html`<div class="grade-row"><span>${CATEGORIES[c]}</span>
          <label>10 con<input name="best-${m}-${c}" inputmode="numeric" value="${shortTime(g.tables[m][c].best)}" aria-label="${label}, ${CATEGORIES[c].toLowerCase()}: tiempo para un 10"></label>
          <label>5 con<input name="pass-${m}-${c}" inputmode="numeric" value="${shortTime(g.tables[m][c].pass)}" aria-label="${label}, ${CATEGORIES[c].toLowerCase()}: tiempo para un 5"></label></div>`)}</fieldset>`)}</div>
      <div class="errors" role="alert" hidden></div>
      <button class="btn btn-primary">Guardar notas</button></form>
    <div class="section-head grade-preview"><h2>Tabla resultante</h2>${segmented('modality', modalityLabels, ui.modality, 'Modalidad')}</div>
    <div class="table-wrap"><table class="compact"><thead><tr><th>Nota</th>${categoriesFor(ui.modality).map((c) => html`<th class="num">${CATEGORIES[c]}</th>`)}</tr></thead>
      <tbody>${[10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => html`<tr><th scope="row">${n}</th>${categoriesFor(ui.modality).map((c) => html`<td class="num">hasta ${shortTime(timeForGrade(g.tables[ui.modality][c], n))}</td>`)}</tr>`)}</tbody></table></div>`;
}

/* ---------------------------------- Resultados ---------------------------------- */

function resultsTab(store, ev) {
  const entries = Object.values(store.entries);
  const byId = store.entries;
  const rows = rank(rowsFor(ev, entries, store.results), { modality: ui.modality, category: ui.category });
  return html`<div class="section-head"><div><h1>Resultados</h1><p class="hint">${ev.name}. ${formatDate(ev.date)}.</p></div>
      <div class="actions no-print"><button type="button" class="btn btn-primary" data-action="export-xlsx">Descargar Excel</button>
        <button type="button" class="btn" data-action="export-csv">CSV de ${modalityLabels[ui.modality].toLowerCase()}</button>
        <button type="button" class="btn" data-action="export-splits">CSV de parciales</button>
        <button type="button" class="btn" data-action="print">Imprimir o PDF</button></div></div>
    <p class="notice no-print">Estos archivos incluyen nombres. Guárdalos en un espacio del centro y no los publiques. Las adaptaciones no se exportan aquí, solo en la copia de seguridad.</p>
    <div class="no-print">${segmented('modality', modalityLabels, ui.modality, 'Modalidad')}</div>
    <div class="filters no-print"><label>Categoría<select data-ui="category">${options({ '': 'Todas', ...CATEGORIES }, ui.category)}</select></label></div>
    <h2>${modalityLabels[ui.modality]}${ui.category && `, categoría ${CATEGORIES[ui.category].toLowerCase()}`}</h2>
    ${rows.length ? html`<div class="table-wrap"><table class="ranking"><thead><tr><th>Puesto</th><th>Dorsal</th><th>Nombre</th><th>Categoría</th><th>Grupo</th><th class="num">Tiempo</th><th class="num">Penalización</th><th class="num">Total</th>${gradingOf(ev).enabled && html`<th class="num">Nota</th>`}</tr></thead>
      <tbody>${rows.map((r) => html`<tr><td class="pos">${r.position ?? '–'}</td><td>${r.dorsal}</td><th scope="row">${displayName(byId[r.id])}${r.modality !== 'individual' && html`<small class="block">${memberList(byId[r.id])}</small>`}</th>
        <td>${CATEGORIES[r.category]}</td><td>${r.group || '–'}</td><td class="num">${formatMs(rawMs(ev, store.results[r.id]))}</td><td class="num">${r.penaltyMs ? `+${r.penaltyMs / 1000} s` : ''}</td>
        <td class="num time">${r.state === 'finalizado' ? html`${formatMs(r.totalMs)}${!r.competitive && html`<small> sin clasificar</small>`}` : badge(r.state, STATES[r.state])}</td>
        ${gradingOf(ev).enabled && html`<td class="num grade">${formatGrade(gradeFor(ev, byId[r.id], store.results[r.id]))}${hasAdaptations(byId[r.id]) && html`<small class="block">Adaptada</small>`}</td>`}</tr>`)}</tbody></table></div>`
      : html`<p class="empty-row">No hay inscripciones en esta clasificación.</p>`}`;
}

/* ---------------------------------- Acciones ---------------------------------- */

const slug = (ev) => ev.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'edicion';
const selectEvent = (id) => { ui.eventId = id; ui.wave = ''; ui.circuitDraft = null; localStorage.setItem('shc-evento', id); };

function fileDialog({ title, body, accept, submit, onText }) {
  openDialog({
    title, submit,
    body: html`${body}<label>Archivo<input type="file" name="file" accept="${accept}"></label>`,
    async onSubmit(f) {
      const file = f.get('file');
      if (!file?.size) return ['Elige un archivo.'];
      return onText(await file.text());
    },
  });
}

export function createActions(store, rerender) {
  const ev = () => activeEvent(store);
  const entry = (el) => store.entries[el.dataset.id];
  // Comprobación común: la edición puede haberse cerrado desde otro dispositivo.
  const timing = (fn) => async (el) => {
    const e = entry(el);
    if (!e || ev().status !== 'en_curso') return;
    await fn(e, store.results[e.id]);
  };
  const start = async (list, at) => {
    await store.putMany(list.map((e) => ['results', { ...blankResult(e, at), grade: store.ownResults[e.id]?.grade ?? null }]));
    toast(list.length === 1 ? `Dorsal ${list[0].dorsal} en carrera.` : `${list.length} salidas registradas.`, {
      action: { label: 'Anular salida', run: () => {
        const untouched = list.filter((e) => store.results[e.id]?.startedAt === at && splitCount(ev(), store.results[e.id]) === 0);
        store.remove('results', untouched.map((e) => e.id));
      } },
    });
  };

  return {
    'sign-in': async () => { await store.signIn(); },
    'sign-out': async () => { await store.signOut(); },
    'new-event': () => openDialog({
      title: 'Nueva edición', submit: 'Crear edición',
      body: html`<div class="form-grid"><label class="wide">Nombre<input name="name" value="Salesianos Hybrid Challenge"></label>
        <label>Curso escolar<input name="course" value="2027-2028"></label><label>Fecha<input type="date" name="date"></label>
        ${ev() && html`<label class="check wide"><input type="checkbox" name="copy" checked> <span>Copiar el circuito y el baremo de «${ev().name}»</span></label>`}</div>`,
      async onSubmit(f) {
        const src = f.has('copy') ? ev() : null;
        const next = newEvent({
          name: f.get('name').trim(), course: f.get('course').trim(), date: f.get('date'),
          ...(src && structuredClone({ stations: src.stations, rules: src.rules, runMeters: src.runMeters, splitMode: src.splitMode, penaltySeconds: src.penaltySeconds, grading: gradingOf(src) })),
        });
        const errors = validateEvent(next);
        if (!errors.length) { selectEvent(next.id); await store.put('events', next); toast('Edición creada.'); }
        return errors;
      },
    }),
    'open-event': async () => { await store.patch('events', ev().id, { status: 'en_curso' }); toast('Edición en curso.'); },
    'delete-event': () => {
      const target = ev();
      const list = entriesOf(store, target);
      const ids = list.map((e) => e.id);
      confirmDialog(`¿Eliminar «${target.name}»?`, `Se borrarán la edición, ${ids.length} inscripciones y todos sus tiempos. No se puede deshacer. Descarga antes una copia de seguridad.`, 'Eliminar edición', async () => {
        await store.revokeAccess(list.map((e) => e.code));
        await removeResults(store, list);
        await store.remove('entries', ids);
        await store.remove('events', [target.id]);
        toast('Edición eliminada.');
      });
    },
    anonymize: () => {
      const target = ev();
      const list = entriesOf(store, target);
      confirmDialog('¿Anonimizar esta edición?', `Se borrarán para siempre los nombres, los códigos y las adaptaciones de ${list.length} inscripciones, los motivos de penalización, las notas puestas a mano y el registro de cambios. Se conservan dorsales, equipos, grupos y tiempos para el historial.`, 'Anonimizar', async () => {
        await store.revokeAccess(list.map((e) => e.code));
        await store.putMany(list.flatMap((e) => {
          const r = store.results[e.id];
          const clean = r && { ...ownResult(r), grade: null, log: {}, penalties: Object.fromEntries(Object.entries(r.penalties ?? {}).map(([k, p]) => [k, { ...p, reason: '' }])) };
          return [['entries', anonymizeEntry(e)], ...(clean ? [['results', clean]] : [])];
        }));
        await store.remove('marks', list.filter((e) => store.marks[e.code]).map((e) => e.code));
        toast('Edición anonimizada.');
      });
    },
    'reset-demo': () => confirmDialog('¿Restablecer la demostración?', 'Se perderán los cambios hechos en este navegador y volverán los datos ficticios iniciales.', 'Restablecer', async () => { ui.eventId = ''; await store.reset(); toast('Demostración restablecida.'); }),
    backup: () => { download(`copia-hybrid-challenge-${new Date().toISOString().slice(0, 10)}.json`, toBackup(store), 'application/json'); toast('Copia descargada. Contiene nombres y adaptaciones: guárdala en un lugar seguro.'); },
    restore: () => fileDialog({
      title: 'Restaurar copia de seguridad', accept: '.json,application/json', submit: 'Restaurar',
      body: html`<p>Se añaden las ediciones de la copia. Si una ya existe, vuelve exactamente al estado de la copia: se borran las inscripciones y los tiempos que no estén en ella.</p>`,
      async onText(text) {
        const data = parseBackup(text);
        await store.putMany(['events', 'entries', 'results'].flatMap((c) => Object.values(data[c]).map((d) => [c, d])));
        // Primero se guarda la copia y después se retira lo que sobra: un corte no deja la edición vacía.
        const old = Object.values(store.entries).filter((e) => data.events[e.eventId]);
        const extra = old.filter((e) => !data.entries[e.id]);
        await store.revokeAccess(extra.map((e) => e.code));
        await store.remove('marks', Object.values(store.marks).filter((m) => data.events[m.eventId]).map((m) => m.id));
        await store.remove('results', old.filter((e) => store.ownResults[e.id] && !data.results[e.id]).map((e) => e.id));
        await store.remove('entries', extra.map((e) => e.id));
        toast('Copia restaurada.');
        return [];
      },
    }),
    'move-station': (el) => {
      const form = el.closest('form');
      const draft = readCircuit(ev(), form);
      const i = Number(el.dataset.index);
      const j = i + Number(el.dataset.delta);
      [draft.stations[i], draft.stations[j]] = [draft.stations[j], draft.stations[i]];
      ui.circuitDraft = draft;
      rerender(true);
    },
    'edit-entry': (el) => entryDialog(store, ev(), el.dataset.id && entry(el)),
    'delete-entry': (el) => {
      const e = entry(el);
      confirmDialog(`¿Eliminar el dorsal ${e.dorsal}?`, `Se borrará la inscripción de ${displayName(e)}${store.results[e.id] ? ' y su tiempo' : ''}. No se puede deshacer.`, 'Eliminar', async () => {
        await store.revokeAccess([e.code]);
        await removeResults(store, [e]);
        await store.remove('entries', [e.id]);
        toast('Inscripción eliminada.');
      });
    },
    'import-entries': () => {
      fileDialog({
        title: 'Importar inscripciones', accept: '.csv,text/csv', submit: 'Importar',
        body: html`<p>Guarda la lista como CSV con estas columnas: ${IMPORT_HEADER.join(', ')}. Separa a los integrantes con una barra vertical (|). Si falta el dorsal, se asigna solo.</p>
          <p><button type="button" class="btn btn-small" data-action="import-template">Descargar plantilla</button></p>`,
        async onText(text) {
          const { entries, errors } = importEntries(text, ev().id, entriesOf(store, ev()));
          if (errors.length) return [...errors.slice(0, 8), ...(errors.length > 8 ? [`Y ${errors.length - 8} errores más.`] : []), 'No se ha importado ninguna fila.'];
          await store.putMany(entries.map((e) => ['entries', e]));
          toast(`${entries.length} inscripciones importadas.`);
          return [];
        },
      });
    },
    'import-template': () => download('plantilla-inscripciones.csv', toCsv([IMPORT_HEADER,
      ['', 'individual', 'femenina', '4.º A', '', 'Participante Ejemplo 1', 1],
      ['', 'parejas', 'mixta', '4.º B', 'Equipo Ejemplo', 'Participante Ejemplo 2|Participante Ejemplo 3', 1]]), 'text/csv;charset=utf-8'),
    start: timing(async (e, r) => { if (stateOf(ev(), r) === 'pendiente') await start([e], store.now()); }),
    'start-wave': async (el) => {
      const at = store.now();
      const list = entriesOf(store, ev()).filter((e) => e.wave === Number(el.dataset.wave) && stateOf(ev(), store.results[e.id]) === 'pendiente');
      if (list.length && ev().status === 'en_curso') await start(list, at);
    },
    split: timing(async (e, r) => {
      const res = nextSplit(ev(), r, store.now());
      if (res.error) { toast(res.error, { error: true }); return; }
      await store.patch('results', e.id, res.patch);
      if (res.index === segments(ev()).length - 1) toast(`Dorsal ${e.dorsal} en meta.`, { action: { label: 'Deshacer', run: () => store.patch('results', e.id, { [`splits.${res.index}`]: null }) } });
    }),
    undo: timing(async (e, r) => {
      const res = undoSplit(ev(), r);
      if (res.error) toast(res.error, { error: true });
      else await store.patch('results', e.id, res.patch);
    }),
    'take-over': (el) => {
      const e = entry(el);
      confirmDialog(`¿Tomar el control del dorsal ${e.dorsal}?`, 'Se conservan sus tiempos hasta ahora. Desde ese momento marcas tú los parciales y su Chromebook deja de hacerlo.', 'Tomar el control', async () => {
        const r = store.results[e.id];
        if (r?.source !== 'alumnado') return;
        await store.put('results', ownResult(r));
        await store.patch('results', e.id, logPatch(store, 'El profesorado toma el control del cronómetro.'));
      });
    },
    'student-timing': async (el) => {
      const on = Boolean(el.dataset.on);
      const list = entriesOf(store, ev()).filter((e) => on && !e.code);
      await store.putMany([...list.map((e) => ['entries', { ...e, code: newCode() }]), ['events', { ...ev(), studentTiming: on }]]);
      toast(on ? 'Cronómetro del alumnado activado.' : 'Cronómetro del alumnado desactivado. Se conservan los tiempos ya marcados.');
    },
    'make-codes': () => store.putMany(entriesOf(store, ev()).filter((e) => !e.code).map((e) => ['entries', { ...e, code: newCode() }])),
    'renew-code': (el) => {
      const e = entry(el);
      confirmDialog(`¿Cambiar el código del dorsal ${e.dorsal}?`, 'La tarjeta anterior dejará de funcionar.', 'Cambiar código', async () => {
        await store.revokeAccess([e.code]);
        await store.put('entries', { ...e, code: newCode() });
      });
    },
    penalty: timing(async (e) => {
      const id = newId();
      const seconds = ev().penaltySeconds;
      if (!seconds) { toast('La penalización por defecto es 0. Cámbiala en Edición.', { error: true }); return; }
      await ensureOwn(store, e);
      await store.patch('results', e.id, { [`penalties.${id}`]: { seconds, reason: '', at: store.now() }, ...logPatch(store, `Penalización de ${seconds} s.`) });
      toast(`+${seconds} s para el dorsal ${e.dorsal}.`, { action: { label: 'Deshacer', run: () => store.patch('results', e.id, { [`penalties.${id}`]: null, ...logPatch(store, `Se quita la penalización de ${seconds} s.`) }) } });
    }),
    detail: (el) => detailDialog(store, ev(), entry(el)),
    'export-xlsx': () => download(`${slug(ev())}.xlsx`, workbookFor(ev(), Object.values(store.entries), store.results), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    'export-csv': () => download(`${slug(ev())}-${ui.modality}.csv`, toCsv(rankingTable(ev(), Object.values(store.entries), store.results, ui.modality)), 'text/csv;charset=utf-8'),
    'export-splits': () => download(`${slug(ev())}-parciales.csv`, toCsv(splitsTable(ev(), Object.values(store.entries), store.results)), 'text/csv;charset=utf-8'),
    print: () => window.print(),
  };
}

export function createForms(store) {
  return {
    login: async (form) => {
      const f = new FormData(form);
      await store.signIn({ email: f.get('email'), password: f.get('password') });
    },
    event: async (form) => {
      const ev = activeEvent(store);
      const f = new FormData(form);
      const next = { ...ev, name: f.get('name').trim(), course: f.get('course').trim(), date: f.get('date'), status: f.get('status'), penaltySeconds: Number(f.get('penaltySeconds')), published: f.has('published') };
      if (showErrors(form, validateEvent(next))) return;
      delete form.dataset.dirty;
      await store.put('events', next);
      toast('Edición guardada.');
    },
    grading: async (form) => {
      const f = new FormData(form);
      const time = (name) => parseTime(f.get(name));
      const grading = {
        enabled: f.has('enabled'), rounding: f.get('rounding'),
        tables: Object.fromEntries(Object.keys(MODALITIES).map((m) => [m, Object.fromEntries(categoriesFor(m).map((c) => [c, { best: time(`best-${m}-${c}`), pass: time(`pass-${m}-${c}`) }]))])),
      };
      if (showErrors(form, validateGrading(grading))) return;
      delete form.dataset.dirty;
      await store.patch('events', activeEvent(store).id, { grading });
      toast('Notas guardadas.');
    },
    circuit: async (form) => {
      const ev = activeEvent(store);
      if (hasResults(store, ev)) { toast('Ya hay tiempos registrados: el circuito no se puede cambiar.', { error: true }); return; }
      const next = readCircuit(ev, form);
      if (showErrors(form, validateEvent(next))) return;
      delete form.dataset.dirty;
      ui.circuitDraft = null;
      await store.put('events', next);
      toast('Circuito guardado.');
    },
  };
}

/** Se llama al cambiar de edición desde el selector. */
export const onEventSelected = selectEvent;
