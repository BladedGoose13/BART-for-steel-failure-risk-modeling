// Importación de rollos desde Excel (.xlsx) o CSV, sin dependencias. Columnas como en el Excel de Ternium
// (docs/08_datos.md §1: «RH- Espesor», «RH- Ancho», …) o con nombres simples (espesor, ancho, peso, …).
// Funciones puras: se prueban en Node (test/datos.mjs).

// ---------- CSV ----------
// Detecta el separador (coma, punto y coma o tabulador) y respeta comillas.
export function parsearTabla(texto) {
  texto = texto.replace(/^﻿/, '');
  const primera = texto.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = []; let fila = [], c = '', q = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (q) { if (ch === '"') { if (texto[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { fila.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; fila.push(c); c = ''; filas.push(fila); fila = []; }
    else c += ch;
  }
  if (c !== '' || fila.length) { fila.push(c); filas.push(fila); }
  return filas.filter((f) => f.some((x) => String(x).trim() !== ''));
}

// ---------- XLSX mínimo (ZIP + SpreadsheetML) ----------
const u16 = (d, o) => d[o] | (d[o + 1] << 8), u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
async function inflar(datos) {
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}
async function leerZip(buf) {
  const d = new Uint8Array(buf), archivos = {};
  let fin = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 65558); i--) if (u32(d, i) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('El archivo no es un .xlsx válido');
  const n = u16(d, fin + 10);
  let p = u32(d, fin + 16);
  for (let k = 0; k < n; k++) {
    if (u32(d, p) !== 0x02014b50) break;
    const metodo = u16(d, p + 10), tam = u32(d, p + 20), nl = u16(d, p + 28), ex = u16(d, p + 30), co = u16(d, p + 32), loc = u32(d, p + 42);
    const nombre = new TextDecoder().decode(d.subarray(p + 46, p + 46 + nl));
    const ini = loc + 30 + u16(d, loc + 26) + u16(d, loc + 28), crudo = d.subarray(ini, ini + tam);
    if (/^xl\/(worksheets\/[^/]+|sharedStrings|workbook)\.xml$/.test(nombre)) archivos[nombre] = new TextDecoder().decode(metodo === 0 ? crudo : await inflar(crudo));
    p += 46 + nl + ex + co;
  }
  return archivos;
}
const desesc = (s) => s.replace(/&(lt|gt|amp|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (_, a, dec, hex) => dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[a.toLowerCase()]);
const textoXml = (x) => [...x.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => desesc(m[1])).join('');
const colIdx = (ref) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };

export async function leerXlsx(buf) {
  const z = await leerZip(buf);
  const hojas = Object.keys(z).filter((k) => k.startsWith('xl/worksheets/')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!hojas.length) throw new Error('El libro no tiene hojas');
  const comp = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml'].matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoXml(m[1])) : [];
  const filas = [];
  for (const r of z[hojas[0]].matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const fila = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+\d+)"/.exec(c[1]), tipo = /t="(\w+)"/.exec(c[1])?.[1], cuerpo = c[2] || '';
      if (!ref) continue;
      const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
      let val = '';
      if (tipo === 's') val = comp[+v] ?? '';
      else if (tipo === 'inlineStr') val = textoXml(cuerpo);
      else if (v !== undefined) val = tipo === 'str' ? desesc(v) : Number.isFinite(+v) ? +v : desesc(v);
      fila[colIdx(ref[1])] = val;
    }
    if (fila.some((x) => x !== undefined && x !== '')) filas.push(Array.from(fila, (x) => x ?? ''));
  }
  return filas;
}

// ---------- Filas → rollos ----------
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const ALIAS = {
  rollo: ['material', 'rollo', 'id', 'idrollo'],
  espesor: ['rhespesor', 'espesor'],
  ancho: ['rhancho', 'ancho'],
  peso: ['rhpesoentrada', 'pesoentrada', 'peso'],
  reduccion: ['reduccionenfrio', 'reduccion'],
  familia: ['rhfamiliaacero', 'familiaacero', 'familia'],
  destino: ['destino', 'sector'],
};
export const COLUMNAS_ROLLO = { rollo: 'Material', espesor: 'RH- Espesor', ancho: 'RH- Ancho', peso: 'RH- Peso Entrada', reduccion: 'Reducción en frío', familia: 'RH-Familia acero', destino: 'Destino (opcional)' };

// opciones: { familias: ['CS', …], destinos: { clave: { nombre } }, max }
export function filasARollos(filas, { familias = ['CS', 'IF', 'MS', 'GR50'], destinos = {}, max = 200 } = {}) {
  const avisos = [], rollos = [];
  if (filas.length < 2) return { rollos, avisos: ['El archivo no tiene filas de datos'] };
  const enc = filas[0].map(norm), col = {};
  for (const [k, al] of Object.entries(ALIAS)) col[k] = enc.findIndex((e) => al.includes(e));
  const faltan = ['espesor', 'ancho', 'peso'].filter((k) => col[k] < 0);
  if (faltan.length) return { rollos, avisos: [`Faltan columnas: ${faltan.map((k) => COLUMNAS_ROLLO[k]).join(', ')}`] };
  const num = (v) => (typeof v === 'number' ? v : Number(String(v).replace(',', '.').replace(/[^\d.\-eE]/g, '')));
  let omitidas = 0, familiaDesconocida = 0;
  filas.slice(1).forEach((f, i) => {
    const e = num(f[col.espesor]), a = num(f[col.ancho]), p = num(f[col.peso]);
    if (![e, a, p].every((x) => Number.isFinite(x) && x > 0)) { omitidas++; return; }
    let fam = col.familia >= 0 ? String(f[col.familia]).trim().toUpperCase() : '';
    if (!familias.includes(fam)) { if (fam) familiaDesconocida++; fam = 'CS'; }
    const red = col.reduccion >= 0 ? num(f[col.reduccion]) : NaN;
    const dClave = col.destino >= 0 ? norm(f[col.destino]) : '';
    const dest = Object.keys(destinos).find((k) => norm(k) === dClave || norm(destinos[k].nombre || '') === dClave) || 'general';
    rollos.push({ rollo: col.rollo >= 0 && String(f[col.rollo]).trim() ? String(f[col.rollo]).trim() : `fila ${i + 2}`, familia: fam, espesor: e, ancho: a, peso: p,
      reduccion: Number.isFinite(red) ? (red > 0 && red <= 1 ? red * 100 : red) : 60, sector: dest });
  });
  if (omitidas) avisos.push(`${omitidas} fila(s) omitida(s) por espesor, ancho o peso inválidos`);
  if (familiaDesconocida) avisos.push(`${familiaDesconocida} rollo(s) con familia desconocida: se usó CS`);
  if (col.reduccion < 0) avisos.push('Sin columna de reducción en frío: se usó 60 % (ejemplo)');
  if (rollos.length > max) { avisos.push(`Se tomaron los primeros ${max} rollos`); rollos.length = max; }
  return { rollos, avisos };
}

export async function leerArchivo(archivo, opciones) {
  const filas = /\.xlsx$/i.test(archivo.name) ? await leerXlsx(await archivo.arrayBuffer()) : parsearTabla(await archivo.text());
  return filasARollos(filas, opciones);
}
