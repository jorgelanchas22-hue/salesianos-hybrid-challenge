// Datos ficticios. No añadas aquí nombres de personas reales.
import { defaultGrading } from './grading.js';
import { MODALITIES, newEvent, segments } from './model.js';

/** Generador determinista: la demo es siempre igual y las pruebas también. */
function random(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

const TEAMS = ['Azulejo', 'Guadalquivir', 'Albero', 'Altozano', 'Zurraque', 'Cachorro', 'Barranco', 'Betis', 'Alfarería', 'Pureza', 'Castilla', 'Puente', 'Faro', 'Marinero', 'Cerámica', 'Naranjo', 'Azahar', 'Velero', 'Torno', 'Ribera', 'Cava', 'Horno', 'Esmalte', 'Corral'];
const GROUPS = ['4.º A', '4.º B', '4.º C'];

export function demoData() {
  const rnd = random(20272028);
  const events = {};
  const entries = {};
  const results = {};
  let person = 0;

  const build = (ev, perModality, finishedShare) => {
    events[ev.id] = ev;
    const count = segments(ev).length;
    let dorsal = 0;
    let team = 0;
    for (const [modality, { size }] of Object.entries(MODALITIES)) {
      const cats = size === 1 ? ['femenina', 'masculina'] : ['mixta', 'femenina', 'masculina'];
      for (let i = 0; i < perModality; i += 1) {
        dorsal += 1;
        const id = `${ev.id}-${dorsal}`;
        entries[id] = {
          id, eventId: ev.id, dorsal, modality,
          category: cats[i % cats.length], group: GROUPS[i % GROUPS.length],
          name: size === 1 ? '' : `Equipo ${TEAMS[team++ % TEAMS.length]}`,
          members: Array.from({ length: size }, () => `Participante Demo ${String((person += 1)).padStart(3, '0')}`),
          wave: Math.ceil(dorsal / 6), competitive: true, adaptations: null,
          code: `${ev.id === 'demo-actual' ? 'DEMA' : 'DEMP'}${2000 + dorsal}`.replaceAll('0', 'Z').replaceAll('1', 'Y'),
        };
        if (i < perModality * finishedShare) {
          const startedAt = Date.parse(`${ev.date}T09:00:00Z`) + Math.ceil(dorsal / 6) * 1800000;
          let at = startedAt;
          const splits = {};
          for (let k = 0; k < count; k += 1) {
            at += Math.round((k % 2 ? 62000 : 52000) * (0.8 + rnd() * 0.5));
            splits[k] = at;
          }
          results[id] = { id, eventId: ev.id, startedAt, splits, penalties: {}, outcome: null, manualMs: null, log: {} };
          if (i === 2) results[id].penalties.p1 = { seconds: 10, reason: 'Repetición incompleta', at };
        }
      }
    }
  };

  build(newEvent({ id: 'demo-piloto', name: 'Prueba piloto (demo)', course: '2026-2027', date: '2027-05-21', status: 'cerrada', published: true }), 5, 1);
  build(newEvent({ id: 'demo-actual', name: 'I Salesianos Hybrid Challenge (demo)', course: '2027-2028', date: '2028-05-19', status: 'en_curso', published: true, studentTiming: true, grading: { ...defaultGrading(), enabled: true } }), 6, 0.5);

  entries['demo-actual-5'].adaptations = {
    runMeters: 100, note: 'Ejemplo ficticio: evitar saltos.',
    stations: { comba: { text: 'Marcha en el sitio', amount: 60 }, burpees: { text: 'Flexiones en banco', amount: 10 } },
  };
  return { events, entries, results, marks: {} };
}
