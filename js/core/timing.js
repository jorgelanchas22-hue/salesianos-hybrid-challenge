// Cronometraje: un resultado guarda marcas de tiempo absolutas, de modo que
// recargar la página o cambiar de dispositivo no detiene el reloj.
import { MIN_SPLIT_MS, segments } from './model.js';

export const splitAt = (result, i) => result?.splits?.[i] ?? null;

export function splitCount(ev, result) {
  const total = segments(ev).length;
  let n = 0;
  while (n < total && splitAt(result, n) != null) n += 1;
  return n;
}

export function stateOf(ev, result) {
  if (!result) return 'pendiente';
  if (result.outcome === 'dnf') return 'retirado';
  if (result.outcome === 'dsq') return 'descalificado';
  if (result.manualMs != null) return 'finalizado';
  if (result.startedAt == null) return 'pendiente';
  return splitCount(ev, result) === segments(ev).length ? 'finalizado' : 'en_carrera';
}

export const penaltyMs = (result) =>
  Object.values(result?.penalties ?? {}).reduce((sum, p) => sum + p.seconds * 1000, 0);

/** Tiempo de carrera sin penalizaciones, o null si no ha terminado. */
export function rawMs(ev, result) {
  if (stateOf(ev, result) !== 'finalizado') return null;
  if (result.manualMs != null) return result.manualMs;
  return splitAt(result, segments(ev).length - 1) - result.startedAt;
}

export function totalMs(ev, result) {
  const raw = rawMs(ev, result);
  return raw == null ? null : raw + penaltyMs(result);
}

/** Duración de cada tramo; null en los que aún no se han completado. */
export function segmentTimes(ev, result) {
  return segments(ev).map((seg, i) => {
    const end = splitAt(result, i);
    const start = i === 0 ? result?.startedAt : splitAt(result, i - 1);
    return { ...seg, ms: end != null && start != null ? end - start : null };
  });
}

/** Devuelve el cambio que registra el siguiente parcial, o { error }. */
export function nextSplit(ev, result, now) {
  if (stateOf(ev, result) !== 'en_carrera') return { error: 'Este dorsal no está en carrera.' };
  const i = splitCount(ev, result);
  const previous = i === 0 ? result.startedAt : splitAt(result, i - 1);
  if (now - previous < MIN_SPLIT_MS) return { error: 'Toque repetido: no se ha registrado otro parcial.' };
  return { patch: { [`splits.${i}`]: now }, index: i };
}

export function undoSplit(ev, result) {
  const i = splitCount(ev, result);
  if (i === 0) return { error: 'No hay parciales que deshacer.' };
  return { patch: { [`splits.${i - 1}`]: null } };
}

const pad = (n) => String(n).padStart(2, '0');

export function formatMs(ms) {
  if (ms == null) return '–';
  const tenths = Math.max(0, Math.floor(ms / 100));
  const s = Math.floor(tenths / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${pad(m)}` : pad(m)}:${pad(s % 60)},${tenths % 10}`;
}

/** Lee mm:ss, mm:ss,d o h:mm:ss. Devuelve milisegundos o null. */
export function parseTime(text) {
  const match = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:[.,](\d))?$/.exec(text.trim());
  if (!match) return null;
  const [, h, m, s, d] = match;
  if (h && +m > 59) return null;
  return ((+(h ?? 0) * 60 + +m) * 60 + +s) * 1000 + +(d ?? 0) * 100;
}
