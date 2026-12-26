// Modelo de dominio: funciones puras, sin DOM ni red.

export const MODALITIES = {
  individual: { label: 'Individual', size: 1 },
  parejas: { label: 'Parejas', size: 2 },
  trios: { label: 'Grupos de tres', size: 3 },
  cuartetos: { label: 'Grupos de cuatro', size: 4 },
  quintetos: { label: 'Grupos de cinco', size: 5 },
};

export const MAX_TEAM = Math.max(...Object.values(MODALITIES).map((m) => m.size));

export const CATEGORIES = {
  femenina: 'Femenina',
  masculina: 'Masculina',
  mixta: 'Mixta',
  abierta: 'Abierta',
};

export const SPLIT_MODES = {
  completo: 'Carrera y estación por separado (16 parciales)',
  estacion: 'Un parcial por estación (8 parciales)',
  total: 'Solo tiempo final',
};

export const EVENT_STATUS = {
  preparacion: 'En preparación',
  en_curso: 'En curso',
  cerrada: 'Cerrada',
};

export const STATES = {
  pendiente: 'Sin salir',
  en_carrera: 'En carrera',
  finalizado: 'Finalizado',
  retirado: 'Retirado',
  descalificado: 'Descalificado',
};

export const STATION_COUNT = 8;
/** Dos toques separados por menos de esto se consideran un doble toque accidental. */
export const MIN_SPLIT_MS = 2000;

export const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);

export const categoriesFor = (modality) =>
  modality === 'individual' ? ['femenina', 'masculina', 'abierta'] : ['femenina', 'masculina', 'mixta', 'abierta'];

const station = (id, name, description, unit, a, b, c, d) => ({
  id, name, description, unit,
  // En los grupos de cuatro y de cinco trabajan dos personas a la vez: la cantidad inicial es la misma.
  amounts: { individual: a, parejas: b, trios: c, cuartetos: d, quintetos: d },
});

export function defaultStations() {
  return [
    station('comba', 'Comba', 'Saltos a pies juntos. Si se corta, se sigue contando.', 'saltos', 60, 100, 150, 200),
    station('colchoneta', 'Arrastre de colchoneta', 'Arrastrar la colchoneta de línea a línea.', 'm', 20, 40, 60, 80),
    station('burpees', 'Burpees con avance', 'Pecho cerca del suelo y salto corto hacia delante.', 'rep.', 10, 20, 30, 40),
    station('remo', 'Remo con banda elástica', 'Espalda recta y codos pegados al cuerpo.', 'rep.', 25, 50, 75, 100),
    station('transporte', 'Transporte de balones', 'Llevar dos balones medicinales sin apoyarlos.', 'm', 40, 80, 120, 160),
    station('zancadas', 'Zancadas', 'La rodilla de atrás roza el suelo, tronco erguido.', 'pasos', 20, 40, 60, 80),
    station('banco', 'Subidas al banco', 'Apoyar el pie entero y extender la cadera arriba.', 'rep.', 20, 40, 60, 80),
    station('lanzamientos', 'Lanzamientos a pared', 'Sentadilla y lanzamiento del balón a la marca.', 'rep.', 15, 30, 45, 60),
  ];
}

const FIVE_RULE = 'El grupo corre junto. En las estaciones trabajan dos personas a la vez, con relevos libres, y una hace de entrenadora. Ese papel cambia en cada estación.';

export function newEvent(overrides = {}) {
  return {
    id: newId(),
    name: 'Salesianos Hybrid Challenge',
    course: '2027-2028',
    date: '',
    status: 'preparacion',
    published: false,
    studentTiming: false,
    runMeters: 200,
    splitMode: 'completo',
    penaltySeconds: 10,
    stations: defaultStations(),
    rules: {
      individual: 'Cada participante completa toda la carrera y las ocho estaciones.',
      parejas: 'La pareja corre junta. En las estaciones se reparten el trabajo como quieran.',
      trios: 'El grupo corre junto. En las estaciones trabaja una persona cada vez, con relevos libres.',
      cuartetos: 'El grupo corre junto. En las estaciones trabajan dos personas a la vez, con relevos libres.',
      quintetos: FIVE_RULE,
    },
    ...overrides,
  };
}

/** Completa las ediciones guardadas antes de que existieran los grupos de cinco, con los valores de los de cuatro. */
export function upgradeEvent(ev) {
  const fill = (map) => (map?.cuartetos && !('quintetos' in map) ? { ...map, quintetos: structuredClone(map.cuartetos) } : map);
  const next = { ...ev };
  if (Array.isArray(ev.stations)) next.stations = ev.stations.map((s) => ({ ...s, amounts: fill(s.amounts) }));
  if (ev.rules) next.rules = { quintetos: FIVE_RULE, ...ev.rules };
  if (ev.grading) next.grading = { ...ev.grading, tables: fill(ev.grading.tables) };
  return next;
}

export const upgradeEvents = (events) => Object.fromEntries(Object.entries(events).map(([id, ev]) => [id, upgradeEvent(ev)]));

/** Fecha real en formato AAAA-MM-DD: 2028-02-31 no vale. */
function isDate(text) {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(text);
}

export function validateEvent(ev) {
  const errors = [];
  if (!ev.name?.trim()) errors.push('Escribe el nombre de la edición.');
  if (!/^\d{4}-\d{4}$/.test(ev.course ?? '') || +ev.course.slice(5) !== +ev.course.slice(0, 4) + 1) {
    errors.push('El curso debe tener el formato 2027-2028.');
  }
  if (ev.date && !isDate(ev.date)) errors.push('La fecha no es válida.');
  if (!(ev.runMeters > 0 && ev.runMeters <= 5000)) errors.push('La carrera debe medir entre 1 y 5000 metros.');
  if (!(ev.penaltySeconds >= 0 && ev.penaltySeconds <= 600)) errors.push('La penalización debe estar entre 0 y 600 segundos.');
  if (!SPLIT_MODES[ev.splitMode]) errors.push('Elige cómo se toman los parciales.');
  if (!EVENT_STATUS[ev.status]) errors.push('El estado de la edición no es válido.');
  if (ev.stations?.length !== STATION_COUNT) errors.push(`El circuito debe tener ${STATION_COUNT} estaciones.`);
  ev.stations?.forEach((s, i) => {
    if (!s.name?.trim()) errors.push(`Falta el nombre de la estación ${i + 1}.`);
    for (const m of Object.keys(MODALITIES)) {
      if (!(s.amounts?.[m] > 0)) errors.push(`Estación ${i + 1}: indica una cantidad mayor que 0 para ${MODALITIES[m].label.toLowerCase()}.`);
    }
  });
  return errors;
}

export function validateEntry(entry, others = []) {
  const errors = [];
  const mod = MODALITIES[entry.modality];
  if (!mod) return ['Elige una modalidad.'];
  if (!categoriesFor(entry.modality).includes(entry.category)) errors.push('Elige una categoría válida para la modalidad.');
  if (!Number.isInteger(entry.dorsal) || entry.dorsal < 1 || entry.dorsal > 9999) errors.push('El dorsal debe ser un número entre 1 y 9999.');
  if (others.some((o) => o.id !== entry.id && o.dorsal === entry.dorsal)) errors.push(`El dorsal ${entry.dorsal} ya está asignado.`);
  const members = (entry.members ?? []).filter((m) => m.trim());
  if (members.length !== mod.size) errors.push(`${mod.label}: hacen falta ${mod.size} ${mod.size === 1 ? 'participante' : 'participantes'} y hay ${members.length}.`);
  if (new Set(members.map((m) => m.trim().toLowerCase())).size !== members.length) errors.push('Hay un participante repetido en el equipo.');
  if (mod.size > 1 && !entry.name?.trim()) errors.push('Escribe el nombre del equipo.');
  if (!Number.isInteger(entry.wave) || entry.wave < 1) errors.push('La tanda debe ser un número a partir de 1.');
  return errors;
}

/** Tramos que se cronometran, en orden, según el tipo de parciales. */
export function segments(ev) {
  if (ev.splitMode === 'total') return [{ type: 'total', label: 'Meta' }];
  if (ev.splitMode === 'estacion') {
    return ev.stations.map((s, i) => ({ type: 'station', index: i, label: `${i + 1}. ${s.name}` }));
  }
  return ev.stations.flatMap((s, i) => [
    { type: 'run', index: i, label: `Carrera ${i + 1}` },
    { type: 'station', index: i, label: `${i + 1}. ${s.name}` },
  ]);
}

/** Lo que tiene que hacer una inscripción en una estación, con su adaptación si la hay. */
export function taskFor(ev, entry, stationIndex) {
  const s = ev.stations[stationIndex];
  const ad = entry.adaptations?.stations?.[s.id];
  return {
    name: ad?.text?.trim() || s.name,
    amount: ad?.amount || s.amounts[entry.modality],
    unit: s.unit,
    adapted: Boolean(ad?.text?.trim() || ad?.amount),
  };
}

export const runMetersFor = (ev, entry) => entry.adaptations?.runMeters || ev.runMeters;

export function hasAdaptations(entry) {
  const a = entry.adaptations;
  return Boolean(a && (a.runMeters || a.note?.trim() || Object.values(a.stations ?? {}).some((s) => s.text?.trim() || s.amount)));
}

export const memberList = (entry) => (entry.members ?? []).filter(Boolean).join(', ');

export function displayName(entry) {
  if (entry.modality === 'individual') return entry.members?.[0] || `Dorsal ${entry.dorsal}`;
  return entry.name || `Equipo ${entry.dorsal}`;
}

/** Nombre apto para la web pública: nunca incluye nombres de participantes. */
export const publicLabel = (entry) =>
  entry.modality === 'individual' ? `Dorsal ${entry.dorsal}` : entry.name || `Equipo ${entry.dorsal}`;

export function nextDorsal(entries) {
  const used = new Set(entries.map((e) => e.dorsal));
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

/** Quita los datos personales conservando dorsal, grupo y tiempos. */
export const anonymizeEntry = (entry) => ({ ...entry, members: [], adaptations: null, code: '' });
