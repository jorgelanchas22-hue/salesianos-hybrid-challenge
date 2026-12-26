// Cronometraje por el alumnado: cada inscripción tiene un código secreto que da acceso
// solo a su propio cronómetro. No hacen falta cuentas de alumnado.
import { publicLabel, runMetersFor, segments, taskFor } from './model.js';
import { penaltyMs, splitCount, stateOf, totalMs } from './timing.js';

// Sin 0/O, 1/I/L ni U, que se confunden al copiarlos de un papel. 30^8 combinaciones.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const REVIEW_MS = 5000;

export function newCode() {
  let code = '';
  while (code.length < 8) {
    // Se descartan los bytes altos para que todas las letras sean igual de probables.
    for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && code.length < 8) code += ALPHABET[b % 30];
  }
  return code;
}

export const normalizeCode = (text) => text.toUpperCase().replace(/[^0-9A-Z]/g, '');
export const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
export const isCode = (code) => code.length === 8 && [...code].every((c) => ALPHABET.includes(c));

/** El dispositivo del alumnado marca los tiempos salvo que el profesorado haya dado la salida. */
export const isTeacherTimed = (teacher) => teacher?.startedAt != null;

/**
 * Une las marcas del alumnado con lo que registra el profesorado (penalizaciones,
 * correcciones, descalificaciones). Si el profesorado cronometra, sus tiempos mandan.
 */
export function mergeResult(teacher, mark) {
  if (!mark || isTeacherTimed(teacher)) return teacher;
  return {
    id: mark.entryId, eventId: mark.eventId, penalties: {}, outcome: null, manualMs: null, log: {},
    ...teacher, startedAt: mark.startedAt, splits: mark.splits ?? {}, source: 'alumnado', review: needsReview(mark),
  };
}

/** ¿La duración declarada difiere de la que ha visto el servidor? Ocurre sin conexión o si se manipula. */
export function needsReview(mark) {
  const marks = Object.values(mark.splits ?? {});
  if (!marks.length || !mark.seen || !mark.startSeen) return false;
  return Math.abs((Math.max(...marks) - mark.startedAt) - (mark.seen - mark.startSeen)) > REVIEW_MS;
}

export function mergeAll(results, marks) {
  const out = { ...results };
  for (const m of Object.values(marks)) out[m.entryId] = mergeResult(results[m.entryId], m);
  return out;
}

/** Resultado listo para guardar como propio del profesorado. */
export function ownResult(result) {
  const { source, review, ...rest } = result;
  return rest;
}

/** Lo único que ve quien entra con el código: su tarea, sin nombres ni notas. */
export function buildAccess(ev, entry, teacher, merged) {
  const state = stateOf(ev, merged);
  return {
    id: entry.code, entryId: entry.id, eventId: ev.id, eventName: ev.name,
    dorsal: entry.dorsal, label: publicLabel(entry), modality: entry.modality,
    open: ev.status === 'en_curso' && !isTeacherTimed(teacher) && !teacher?.outcome && teacher?.manualMs == null,
    teacherTimed: isTeacherTimed(teacher),
    splitMode: ev.splitMode, runMeters: runMetersFor(ev, entry), rule: ev.rules[entry.modality],
    stations: ev.stations.map((s, i) => { const t = taskFor(ev, entry, i); return { id: s.id, name: t.name, amount: t.amount, unit: t.unit }; }),
    official: ['finalizado', 'retirado', 'descalificado'].includes(state)
      ? { state, totalMs: totalMs(ev, merged), penaltyMs: penaltyMs(merged) } : null,
  };
}

/** Accesos que deben existir ahora mismo, por código. */
export function buildAllAccess(events, entries, results, marks) {
  const out = {};
  for (const e of Object.values(entries)) {
    const ev = events[e.eventId];
    if (!e.code || !ev?.studentTiming || ev.status === 'cerrada') continue;
    out[e.code] = buildAccess(ev, e, results[e.id], mergeResult(results[e.id], marks[e.code]));
  }
  return out;
}

export const newMark = (access, at) => ({ id: access.id, entryId: access.entryId, eventId: access.eventId, startedAt: at, splits: {} });

export function currentTask(access, mark) {
  const seg = segments(access)[splitCount(access, mark)];
  if (!seg) return null;
  if (seg.type === 'total') return { title: 'Circuito completo', detail: `${access.runMeters * 8} m de carrera y ocho estaciones` };
  const s = access.stations[seg.index];
  if (seg.type === 'run') return { title: `Carrera ${seg.index + 1}`, detail: `${access.runMeters} m. Después: ${s.name}` };
  return { title: `${seg.index + 1}. ${s.name}`, detail: `${access.splitMode === 'estacion' ? `Primero ${access.runMeters} m de carrera. ` : ''}${s.amount} ${s.unit}` };
}
