// Configuración editable de la app, persistida en localStorage: costos, especificaciones por destino y mapeo de tags.
// Todos los valores por defecto son de EJEMPLO (model.js); Ternium los reemplaza aquí sin tocar el código.
import { COSTOS, SECTORES } from '../model.js';

const CLAVE = 'recocido.config';
// JSON no admite Infinity: se guarda como "∞" / "-∞"
const ser = (k, v) => (v === Infinity ? '∞' : v === -Infinity ? '-∞' : v);
const des = (k, v) => (v === '∞' ? Infinity : v === '-∞' ? -Infinity : v);
const copia = (o) => JSON.parse(JSON.stringify(o, ser), des);
const POR_DEFECTO = copia({ costos: COSTOS, sectores: SECTORES });
export const porDefecto = () => copia(POR_DEFECTO);

const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || 'null', des); } catch { return null; } };
export function guardarConfig(c) { try { localStorage.setItem(CLAVE, JSON.stringify(c, ser)); } catch {} }
// Aplica una configuración sobre los objetos del modelo (se modifican en sitio: el resto del código los importa)
export function aplicarConfig(c) {
  Object.assign(COSTOS, c.costos);
  for (const [k, s] of Object.entries(c.sectores || {})) if (SECTORES[k]) Object.assign(SECTORES[k], { lo: [...s.lo], hi: [...s.hi], reclamo: s.reclamo });
}
export function cargarConfig() {
  const g = leer(), c = porDefecto();
  if (g) { Object.assign(c.costos, g.costos); for (const k of Object.keys(c.sectores)) if (g.sectores?.[k]) Object.assign(c.sectores[k], g.sectores[k]); }
  aplicarConfig(c);
  return c;
}
export function configActual() {
  return { costos: { ...COSTOS }, sectores: Object.fromEntries(Object.entries(SECTORES).map(([k, s]) => [k, { nombre: s.nombre, lo: [...s.lo], hi: [...s.hi], reclamo: s.reclamo, ejemplo: s.ejemplo }])) };
}

// Validación del mapeo de tags (config/tags.ejemplo.json): devuelve un resumen o lanza con un mensaje en español
export function validarTags(json) {
  if (!json || typeof json !== 'object' || !json.bases || typeof json.bases !== 'object') throw new Error('El JSON no tiene el objeto «bases»');
  const bases = Object.entries(json.bases);
  if (!bases.length) throw new Error('«bases» está vacío');
  let variables = 0;
  for (const [id, b] of bases) {
    if (!b || typeof b.variables !== 'object') throw new Error(`La base ${id} no tiene «variables»`);
    variables += Object.keys(b.variables).length;
  }
  return { fuente: json.fuente || '—', bases: bases.length, variables };
}

// El mapeo de tags se guarda aparte (es un JSON de otro formato y puede ser grande)
const CLAVE_TAGS = 'recocido.tags';
export const leerTags = () => { try { return JSON.parse(localStorage.getItem(CLAVE_TAGS) || 'null'); } catch { return null; } };
export function guardarTags(json) { try { json ? localStorage.setItem(CLAVE_TAGS, JSON.stringify(json)) : localStorage.removeItem(CLAVE_TAGS); } catch {} }
