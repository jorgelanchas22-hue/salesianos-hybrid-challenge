import { MODALITIES, hasAdaptations, publicLabel } from './model.js';
import { penaltyMs, stateOf, totalMs } from './timing.js';

const tenths = (ms) => Math.floor(ms / 100);
const ORDER = { finalizado: 0, en_carrera: 2, pendiente: 3, retirado: 4, descalificado: 5 };

export const rowsFor = (ev, entries, results) =>
  entries.filter((e) => e.eventId === ev.id).map((entry) => {
    const result = results[entry.id];
    return {
      id: entry.id,
      dorsal: entry.dorsal,
      label: publicLabel(entry),
      modality: entry.modality,
      category: entry.category,
      group: entry.group || '',
      competitive: entry.competitive !== false,
      state: stateOf(ev, result),
      startedAt: result?.startedAt ?? null,
      totalMs: totalMs(ev, result),
      penaltyMs: penaltyMs(result),
    };
  });

/**
 * Ordena y puntúa una sola modalidad. Las modalidades nunca se mezclan.
 * Los empates a la décima comparten puesto (1, 1, 3).
 */
export function rank(rows, { modality, category = '', group = '' }) {
  const order = (r) => (r.state === 'finalizado' && !r.competitive ? 1 : ORDER[r.state]);
  const list = rows
    .filter((r) => r.modality === modality && (!category || r.category === category) && (!group || r.group === group))
    .sort((a, b) => order(a) - order(b) || (a.totalMs ?? 0) - (b.totalMs ?? 0) || a.dorsal - b.dorsal);
  let position = 0;
  let previous = null;
  let counted = 0;
  return list.map((r) => {
    if (r.state !== 'finalizado' || !r.competitive) return { ...r, position: null };
    counted += 1;
    if (previous === null || tenths(r.totalMs) !== previous) position = counted;
    previous = tenths(r.totalMs);
    return { ...r, position };
  });
}

/**
 * Copia pública de una edición. Solo lleva dorsal, nombre de equipo, grupo y
 * tiempos: ni nombres, ni adaptaciones, ni motivos de penalización.
 */
export function buildPublic(ev, entries, results) {
  return {
    id: ev.id, name: ev.name, course: ev.course, date: ev.date, status: ev.status,
    runMeters: ev.runMeters, stations: ev.stations, rules: ev.rules,
    rows: rowsFor(ev, entries, results).sort((a, b) => a.dorsal - b.dorsal),
  };
}

export const circuitKey = (ev) =>
  JSON.stringify([ev.runMeters, ev.stations.map((s) => [s.name, s.unit, Object.keys(MODALITIES).map((m) => s.amounts[m])])]);

/** Mejor marca por modalidad entre ediciones con exactamente el mismo circuito. */
export function records(publicEvents, reference) {
  const same = publicEvents.filter((ev) => circuitKey(ev) === circuitKey(reference));
  return Object.keys(MODALITIES).map((modality) => {
    const best = same
      .flatMap((ev) => rank(ev.rows, { modality }).filter((r) => r.position === 1).map((r) => ({ ...r, eventName: ev.name, course: ev.course })))
      .sort((a, b) => a.totalMs - b.totalMs)[0];
    return { modality, best: best ?? null };
  });
}

export function summary(ev, entries, results) {
  const rows = rowsFor(ev, entries, results);
  const count = (s) => rows.filter((r) => r.state === s).length;
  return {
    total: rows.length,
    pendiente: count('pendiente'),
    en_carrera: count('en_carrera'),
    finalizado: count('finalizado'),
    adaptadas: entries.filter((e) => e.eventId === ev.id && hasAdaptations(e)).length,
  };
}
