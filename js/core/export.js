// Exportaciones: CSV para Excel en español, XLSX sin dependencias y copia JSON.
import { CATEGORIES, MODALITIES, STATES, STATION_COUNT, displayName, memberList, validateEntry, nextDorsal, newId, upgradeEvents, validateEvent } from './model.js';
import { formatMs, rawMs, segmentTimes, stateOf } from './timing.js';
import { rank, rowsFor } from './ranking.js';
import { gradeFor, gradingOf, validateGrading } from './grading.js';
import { newCode, ownResult } from './access.js';

/** Evita que un nombre como «=1+1» se ejecute como fórmula en la hoja de cálculo. */
const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? '');

export function toCsv(rows) {
  const cell = (v) => {
    // Los decimales llevan coma para que Excel en español los lea como números.
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(safeCell(v));
    return /[;"\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = firstLine.includes(';') ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Tabla de clasificación de una modalidad. */
export function rankingTable(ev, entries, results, modality) {
  const byId = Object.fromEntries(entries.map((e) => [e.id, e]));
  const header = ['Puesto', 'Dorsal', MODALITIES[modality].size === 1 ? 'Participante' : 'Equipo', 'Integrantes', 'Categoría', 'Grupo', 'Tiempo', 'Penalización', 'Total', 'Estado', ...(gradingOf(ev).enabled ? ['Nota'] : [])];
  const body = rank(rowsFor(ev, entries, results), { modality }).map((r) => {
    const e = byId[r.id];
    return [
      r.position ?? '', r.dorsal, displayName(e), memberList(e), CATEGORIES[r.category], r.group,
      formatMs(rawMs(ev, results[r.id])), r.penaltyMs ? formatMs(r.penaltyMs) : '', formatMs(r.totalMs),
      r.competitive ? STATES[r.state] : `${STATES[r.state]} (sin clasificar)`,
      ...(gradingOf(ev).enabled ? [gradeFor(ev, e, results[r.id])?.value ?? ''] : []),
    ];
  });
  return [header, ...body];
}

export function splitsTable(ev, entries, results) {
  const list = entries.filter((e) => e.eventId === ev.id).sort((a, b) => a.dorsal - b.dorsal);
  const labels = segmentTimes(ev, null).map((s) => s.label);
  return [
    ['Dorsal', 'Nombre', 'Modalidad', 'Estado', ...labels],
    ...list.map((e) => [
      e.dorsal, displayName(e), MODALITIES[e.modality].label, STATES[stateOf(ev, results[e.id])],
      ...segmentTimes(ev, results[e.id]).map((s) => formatMs(s.ms)),
    ]),
  ];
}

/* ---------- XLSX mínimo: un ZIP sin comprimir con hojas de texto y números ---------- */

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const record = (size, fill) => { const v = new DataView(new ArrayBuffer(size)); fill(v); return new Uint8Array(v.buffer); };
  for (const [name, content] of files) {
    const n = enc.encode(name);
    const data = enc.encode(content);
    const crc = crc32(data);
    const common = (v, at) => {
      v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 4, 0, true);
      v.setUint16(at + 6, 0, true); v.setUint16(at + 8, 0x21, true);
      v.setUint32(at + 10, crc, true); v.setUint32(at + 14, data.length, true); v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, n.length, true);
    };
    parts.push(record(30, (v) => { v.setUint32(0, 0x04034b50, true); common(v, 4); }), n, data);
    central.push(record(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, offset, true); }), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = record(22, (v) => {
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
    v.setUint32(12, size, true); v.setUint32(16, offset, true);
  });
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

const xml = (s) => String(s)
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const column = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));

/** sheets: [{ name, rows }]. La primera fila de cada hoja es la cabecera. */
export function toXlsx(sheets) {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const sheetXml = ({ rows }) => {
    const cols = rows[0].map((_, c) => Math.min(40, 2 + Math.max(...rows.map((r) => String(r[c] ?? '').length))));
    const cell = (v, r, c) => {
      const ref = `r="${column(c)}${r + 1}"${r === 0 ? ' s="1"' : ''}`;
      return typeof v === 'number' ? `<c ${ref}><v>${v}</v></c>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xml(v ?? '')}</t></is></c>`;
    };
    return `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  };
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}

export const workbookFor = (ev, entries, results) => toXlsx([
  ...Object.entries(MODALITIES).map(([m, { label }]) => ({ name: label, rows: rankingTable(ev, entries, results, m) })),
  { name: 'Parciales', rows: splitsTable(ev, entries, results) },
]);

/* ---------- Importación de inscripciones y copia de seguridad ---------- */

export const IMPORT_HEADER = ['dorsal', 'modalidad', 'categoria', 'grupo', 'equipo', 'integrantes', 'tanda'];
const plain = (s) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const MODALITY_ALIASES = {
  individual: 'individual', parejas: 'parejas', pareja: 'parejas', trios: 'trios', trio: 'trios', 'grupos de tres': 'trios',
  cuartetos: 'cuartetos', cuarteto: 'cuartetos', 'grupos de cuatro': 'cuartetos',
  quintetos: 'quintetos', quinteto: 'quintetos', 'grupos de cinco': 'quintetos',
};

/** Convierte un CSV en inscripciones. Si hay algún error no debe guardarse ninguna. */
export function importEntries(text, eventId, existing) {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map(plain);
  const missing = ['modalidad', 'categoria', 'integrantes'].filter((c) => !names.includes(c));
  if (missing.length) return { entries: [], errors: [`Faltan columnas: ${missing.join(', ')}.`] };
  const entries = [];
  const errors = [];
  // Los dorsales escritos en el archivo se reservan antes de asignar los vacíos.
  const reserved = rows.map((r) => ({ dorsal: Number(r[names.indexOf('dorsal')]) || 0 }));
  rows.forEach((r, i) => {
    const get = (c) => (r[names.indexOf(c)] ?? '').trim();
    const entry = {
      id: newId(), eventId,
      dorsal: get('dorsal') ? Number(get('dorsal')) : nextDorsal([...existing, ...reserved, ...entries]),
      modality: MODALITY_ALIASES[plain(get('modalidad'))] ?? '',
      category: plain(get('categoria')),
      group: get('grupo'), name: get('equipo'),
      members: get('integrantes').split('|').map((m) => m.trim()).filter(Boolean),
      wave: get('tanda') ? Number(get('tanda')) : 1,
      competitive: true, adaptations: null, code: newCode(),
    };
    if (entry.modality === 'individual') entry.name = '';
    const problems = validateEntry(entry, [...existing, ...entries]);
    if (problems.length) errors.push(`Fila ${i + 2}: ${problems.join(' ')}`);
    entries.push(entry);
  });
  if (!rows.length) errors.push('El archivo no tiene filas de inscripciones.');
  return { entries, errors };
}

export const toBackup = (state) => JSON.stringify({
  app: 'salesianos-hybrid-challenge', version: 1, events: state.events, entries: state.entries,
  results: Object.fromEntries(Object.entries(state.results).map(([id, r]) => [id, ownResult(r)])),
}, null, 2);

export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('El archivo no es una copia de seguridad válida.'); }
  const isMap = (o) => o && typeof o === 'object' && !Array.isArray(o);
  if (data?.app !== 'salesianos-hybrid-challenge' || data.version !== 1 || ![data.events, data.entries, data.results].every(isMap)) {
    throw new Error('El archivo no es una copia de seguridad de esta aplicación.');
  }
  data.events = upgradeEvents(data.events);
  for (const ev of Object.values(data.events)) {
    if (validateEvent(ev).length || validateGrading(gradingOf(ev)).length || ev.stations.length !== STATION_COUNT) throw new Error(`La edición «${ev.name}» de la copia no es válida.`);
  }
  for (const [id, e] of Object.entries(data.entries)) {
    if (e.id !== id || !data.events[e.eventId] || !MODALITIES[e.modality]) throw new Error('La copia contiene inscripciones dañadas.');
  }
  const codes = Object.values(data.entries).map((e) => e.code).filter(Boolean);
  if (new Set(codes).size !== codes.length) throw new Error('La copia contiene códigos de alumnado repetidos.');
  for (const id of Object.keys(data.results)) {
    if (!data.entries[id]) throw new Error('La copia contiene resultados sin inscripción.');
  }
  return { events: data.events, entries: data.entries, results: data.results };
}
