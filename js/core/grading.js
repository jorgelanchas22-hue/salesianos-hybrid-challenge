// Notas: por cada modalidad y categoría se fijan el tiempo del 10 y el del 5, y el resto
// sale en escalones iguales, como en el baremo de puntos de las Olimpiadas.
import { CATEGORIES, MODALITIES, categoriesFor } from './model.js';
import { totalMs } from './timing.js';

export const ROUNDING = { entero: 'Notas enteras, sin redondear al alza', decimal: 'Con un decimal' };
export const MIN_GRADE = 1;

const min = (m) => m * 60000;

/** Tiempos provisionales: hay que ajustarlos tras un ensayo. */
export function defaultGrading() {
  const pair = (best, pass) => ({ best: min(best), pass: min(pass) });
  const team = () => ({ femenina: pair(15, 23.5), masculina: pair(13.5, 21), mixta: pair(14, 22), abierta: pair(14, 22) });
  return {
    enabled: false,
    rounding: 'entero',
    tables: {
      individual: { femenina: pair(15.5, 24.5), masculina: pair(14, 22), abierta: pair(15, 23) },
      parejas: team(), trios: team(), cuartetos: team(), quintetos: team(),
    },
  };
}

export const gradingOf = (ev) => ev.grading ?? defaultGrading();

export function validateGrading(grading) {
  const errors = [];
  if (!ROUNDING[grading.rounding]) errors.push('Elige cómo se redondean las notas.');
  for (const [m, { label }] of Object.entries(MODALITIES)) {
    for (const c of categoriesFor(m)) {
      const cell = grading.tables?.[m]?.[c];
      const where = `${label}, ${CATEGORIES[c].toLowerCase()}`;
      if (!(cell?.best > 0) || !(cell?.pass > 0)) errors.push(`${where}: escribe los dos tiempos como mm:ss.`);
      else if (cell.best >= cell.pass) errors.push(`${where}: el tiempo del 10 debe ser menor que el del 5.`);
    }
  }
  return errors;
}

/** Tiempo máximo, en ms, con el que se alcanza una nota. */
export const timeForGrade = ({ best, pass }, grade) => Math.round(pass - ((grade - 5) / 5) * (pass - best));

export function gradeForTime(cell, ms, rounding) {
  // Se compara a la décima, que es lo que se ve en pantalla.
  const t = Math.floor(ms / 100) * 100;
  const raw = 5 + (5 * (cell.pass - t)) / (cell.pass - cell.best);
  const factor = rounding === 'decimal' ? 10 : 1;
  return Math.min(10, Math.max(MIN_GRADE, Math.floor(raw * factor + 1e-6) / factor));
}

/** Nota de una inscripción: la que ponga el profesorado o la del baremo. Null si no hay. */
export function gradeFor(ev, entry, result) {
  if (result?.grade != null) return { value: result.grade, manual: true };
  const grading = gradingOf(ev);
  const ms = totalMs(ev, result);
  const cell = grading.tables[entry.modality]?.[entry.category];
  if (!grading.enabled || ms == null || !cell) return null;
  return { value: gradeForTime(cell, ms, grading.rounding), manual: false };
}

export const formatGrade = (g) => (g ? String(g.value).replace('.', ',') : '–');

/** Lee una nota de 0 a 10 con un decimal como máximo. Devuelve null si no es válida. */
export function parseGrade(text) {
  const t = text.trim().replace(',', '.');
  return /^(10(\.0)?|\d(\.\d)?)$/.test(t) ? Number(t) : null;
}
