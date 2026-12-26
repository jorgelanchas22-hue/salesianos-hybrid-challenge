import { CATEGORIES, EVENT_STATUS, MODALITIES, STATES } from '../core/model.js';
import { formatMs } from '../core/timing.js';
import { rank, records } from '../core/ranking.js';
import { badge, formatDate, html, options, segmented, ui } from '../ui.js';

const byDate = (a, b) => (b.date || '9999').localeCompare(a.date || '9999');
const modalityLabels = Object.fromEntries(Object.entries(MODALITIES).map(([k, v]) => [k, v.label]));

function current(store) {
  const list = [...store.publicEvents].sort(byDate);
  return list.find((e) => e.id === ui.publicId) ?? list.find((e) => e.status === 'en_curso') ?? list[0];
}

const nothing = (store) => (!store.publicLoaded ? html`<p class="loading" role="status">Cargando…</p>` : html`<section class="empty"><h1>Todavía no hay ninguna edición publicada</h1>
  <p>El profesorado puede crearla y publicarla desde el <a href="#/panel">panel docente</a>.</p></section>`);

export function home(store) {
  const ev = current(store);
  const m = ui.modality;
  const intro = html`<section class="hero">
    <div class="hero-text">
      <p class="hero-school">Educación Física, 4.º ESO<br>Salesianos San Pedro, Triana</p>
      <h1>Salesianos <span>Hybrid</span> Challenge</h1>
      <p class="lead">Correr, parar en una estación, volver a correr. Ocho veces. Solo, en pareja o en equipo.</p>
      ${ev && html`<div class="hero-actions"><a class="btn btn-accent" href="#/clasificacion">Ver la clasificación</a>
        <p>${ev.name}<br>${formatDate(ev.date)}. ${EVENT_STATUS[ev.status]}.</p></div>`}
    </div>
    <ol class="tiles" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => html`<li>${i + 1}</li>`)}</ol>
  </section>`;
  if (!ev) return html`${intro}${nothing(store)}`;
  return html`${intro}
  <section class="section">
    <div class="section-head"><h2>El circuito</h2>${segmented('modality', modalityLabels, m, 'Modalidad')}</div>
    <p class="rule">${ev.rules[m]}</p>
    <p class="hint">Carrera total: ${(ev.runMeters * 8).toLocaleString('es-ES')} m, en ocho tramos de ${ev.runMeters} m. Las cantidades son por ${m === 'individual' ? 'participante' : 'equipo'}.</p>
    <ol class="circuit">${ev.stations.map((s, i) => html`<li>
      <span class="circuit-run">Carrera ${ev.runMeters} m</span>
      <span class="tile">${i + 1}</span>
      <div><h3>${s.name}</h3><p>${s.description}</p></div>
      <strong>${s.amounts[m]} <small>${s.unit}</small></strong></li>`)}</ol>
  </section>
  <section class="section">
    <h2>Participar a tu manera</h2>
    <p class="prose">Cada estación y cada carrera se pueden adaptar. Habla con tu docente de Educación Física antes de la jornada: la adaptación solo la ve el profesorado y no aparece en la clasificación pública.</p>
  </section>`;
}

export function ranking(store) {
  const ev = current(store);
  if (!ev) return nothing(store);
  const groups = [...new Set(ev.rows.map((r) => r.group).filter(Boolean))].sort();
  const rows = rank(ev.rows, { modality: ui.modality, category: ui.category, group: groups.includes(ui.group) ? ui.group : '' });
  const isTeam = ui.modality !== 'individual';
  return html`<section class="section" id="ranking">
    <div class="section-head"><div><h1>Clasificación</h1><p class="hint">${ev.name}. ${formatDate(ev.date)}. ${EVENT_STATUS[ev.status]}.</p></div>
      <button type="button" class="btn no-print" data-action="fullscreen">Pantalla completa</button></div>
    ${segmented('modality', modalityLabels, ui.modality, 'Modalidad')}
    <div class="filters">
      <label>Edición<select data-ui="publicId">${options(Object.fromEntries([...store.publicEvents].sort(byDate).map((e) => [e.id, `${e.name} (${e.course})`])), ev.id)}</select></label>
      <label>Categoría<select data-ui="category">${options({ '': 'Todas', ...CATEGORIES }, ui.category)}</select></label>
      <label>Grupo<select data-ui="group">${options({ '': 'Todos', ...Object.fromEntries(groups.map((g) => [g, g])) }, ui.group)}</select></label>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="ranking">
      <thead><tr><th>Puesto</th><th>${isTeam ? 'Equipo' : 'Participante'}</th><th>Categoría</th><th>Grupo</th><th class="num">Penalización</th><th class="num">Tiempo</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="${r.position && r.position <= 3 && `podium-${r.position}`}">
        <td class="pos">${r.position ?? '–'}</td>
        <th scope="row">${r.label}${isTeam && html` <small>Dorsal ${r.dorsal}</small>`}</th>
        <td>${CATEGORIES[r.category]}</td><td>${r.group || '–'}</td>
        <td class="num">${r.penaltyMs ? `+${formatMs(r.penaltyMs)}` : ''}</td>
        <td class="num time">${r.state === 'finalizado' ? html`${formatMs(r.totalMs)}${!r.competitive && html`<small> sin clasificar</small>`}`
          : r.state === 'en_carrera' ? html`<span class="live" data-since="${r.startedAt}"></span>` : badge(r.state, STATES[r.state])}</td></tr>`)}</tbody></table></div>`
      : html`<p class="empty-row">No hay inscripciones en ${modalityLabels[ui.modality].toLowerCase()} con estos filtros.</p>`}
  </section>`;
}

export function history(store) {
  const list = [...store.publicEvents].sort(byDate);
  if (!list.length) return nothing(store);
  return html`<section class="section"><h1>Historial</h1>
    <h2>Mejores marcas</h2>
    <p class="hint">Solo se comparan ediciones con el mismo circuito que «${list[0].name}».</p>
    <dl class="records">${records(list, list[0]).map(({ modality, best }) => html`<div><dt>${modalityLabels[modality]}</dt>
      <dd>${best ? html`<strong>${formatMs(best.totalMs)}</strong> ${best.label}<br><small>${best.course}</small>` : 'Sin marca'}</dd></div>`)}</dl>
    <h2>Ediciones</h2>
    <div class="editions">${list.map((ev) => html`<article>
      <header><h3>${ev.name}</h3><p>${ev.course}. ${formatDate(ev.date)}. ${EVENT_STATUS[ev.status]}.</p></header>
      <ul>${Object.keys(MODALITIES).map((m) => {
    const first = rank(ev.rows, { modality: m }).filter((r) => r.position === 1);
    return html`<li><span>${modalityLabels[m]}</span> <b>${first.length ? first.map((r) => r.label).join(', ') : '–'}</b> <span class="time">${first.length ? formatMs(first[0].totalMs) : ''}</span></li>`;
  })}</ul>
      <button type="button" class="btn" data-action="open-edition" data-id="${ev.id}">Ver clasificación</button></article>`)}</div>
  </section>`;
}
