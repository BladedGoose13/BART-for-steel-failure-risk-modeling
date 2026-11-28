// Fuente activa de Planta en vivo (una a la vez) conectada al store. Sin React: la vista y el menú solo leen.
// Por defecto, la demo a ×60 (una hora simulada por minuto) para que las tendencias se vean en una demostración.
import { store } from './store.js';
import { FuenteDemo } from './fuenteDemo.js';
import { FuenteGateway } from './fuenteGateway.js';
import { FuenteRepeticion } from './fuenteRepeticion.js';

export const VELOCIDADES = [1, 60, 600];
export const VELOCIDAD_DEMO = 60;
const CLAVE_URL = 'recocido.gatewayUrl';
let actual = null;
const subs = new Set();
const avisar = () => { for (const f of subs) f(); };

export const fuenteActual = () => actual;
export const suscribirFuente = (f) => { subs.add(f); return () => subs.delete(f); };
export function urlGuardada() { try { return localStorage.getItem(CLAVE_URL) || ''; } catch { return ''; } }

// tipo: 'demo' | 'gateway' | 'repeticion' (con `csv`: texto del histórico, docs/08_datos.md §4). Al cambiar de fuente se limpia el store para no mezclar datos de dos orígenes.
export function conectar(tipo, { url = '', velocidad = VELOCIDAD_DEMO, csv = '' } = {}) {
  store.desconectarFuente(); store.limpiar();
  const f = tipo === 'gateway' ? new FuenteGateway({ url }) : tipo === 'repeticion' ? new FuenteRepeticion({ velocidad }) : new FuenteDemo({ velocidad });
  if (tipo === 'gateway') { try { localStorage.setItem(CLAVE_URL, url); } catch {} }
  store.conectarFuente(f);
  f.conectar({ url, csv });
  actual = f; avisar();
  return f;
}
export const asegurarFuente = () => actual || conectar('demo');
export function ponerVelocidad(v) { if (actual?.ponerVelocidad) { actual.ponerVelocidad(v); avisar(); } }
export function inyectarFalla(base, falla) { actual?.inyectar?.(base, falla); }
// La app observa una base en el Horno 3D (o ninguna: null). El gateway manda el campo del gemelo solo de esa base;
// el campo de las demás se descarta en el store porque ya no se actualizaría.
export function verBase(base = null) { actual?.ver?.(base); store.soltarCampos(base); }
