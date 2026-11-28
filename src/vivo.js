// Modo en vivo del Horno 3D: la carga, la receta y el tiempo transcurrido de una base salen del store en vivo
// (src/datos/store.js), nunca del estado del simulador de recetas. La parte pura se prueba en Node (test/vivo.mjs).
import { HORNOS, PATIO, MAX_ROLLOS, pila } from './furnace.js';
import { SECTORES } from './model.js';
import { store } from './datos/store.js';
import { ahoraDe, derivarBase } from './datos/tabla.js';

export const idRolloVivo = (posicion) => `v${posicion}`;
export const posicionDeId = (id) => (typeof id === 'string' && /^v\d+$/.test(id) ? +id.slice(1) : null);

// Carga de la base → rollos con el formato del motor. El diámetro interior es un supuesto de ejemplo (el de un rollo
// del patio con la misma familia, espesor y ancho; si no hay, 508 mm). Si la pila no cabe en el horno se descartan
// los de arriba (el gateway no manda la altura de la carga).
export function rollosDeCarga(carga = [], horno = 'h2') {
  const lista = [...carga].sort((a, b) => a.posicion - b.posicion).slice(0, MAX_ROLLOS).map((c) => {
    const tipo = PATIO.find((p) => p.familia === c.familia && p.espesor === c.espesor && p.ancho === c.ancho) || {};
    return { id: idRolloVivo(c.posicion), modelo: 'planta', diamInt: tipo.diamInt || 508, familia: c.familia, espesor: c.espesor, ancho: c.ancho, peso: c.peso,
      reduccion: c.reduccion, sector: SECTORES[c.destino] ? c.destino : 'general', rollo: c.rollo, posicion: c.posicion };
  });
  const lim = (HORNOS[horno] || HORNOS.h2).alturaMax;
  while (lista.length > 1 && pila(lista).altura > lim + 1e-6) lista.pop();
  return lista;
}

// Horas de proceso transcurridas (t = 0 al empezar el calentamiento, como en el simulador). El plan trae el inicio de la
// saturación: t = tRampa + (ahora − inicio de la saturación). Antes de calentar (fase de carga) da 0.
export function tProcesoDe(plan, horno, tRef) {
  const ini = plan && plan.inicio_saturacion ? Date.parse(plan.inicio_saturacion) : NaN;
  if (!Number.isFinite(ini) || !tRef) return 0;
  return Math.max(0, (HORNOS[horno] || HORNOS.h2).tRampa + (tRef - ini) / 3.6e6);
}

// Tiempo de proceso de una base del store. Con plan (demo, repetición) como arriba. El gateway no manda plan: su gemelo
// informa `t_proceso` (h desde el inicio del calentamiento, en tiempo de planta) en `estimacion` y en `campo`; se toma el
// más reciente. Devuelve { t, fuente: 'plan' | 'gemelo' | null }.
export function tProcesoBase(b, horno, tRef) {
  if (b && b.plan && b.plan.inicio_saturacion) return { t: tProcesoDe(b.plan, horno, tRef), fuente: 'plan' };
  const ts = [b?.estimacion?.t_proceso, b?.campo?.t_proceso].filter((x) => Number.isFinite(x));
  return ts.length ? { t: Math.max(0, ...ts), fuente: 'gemelo' } : { t: 0, fuente: null };
}

// Posición del rollo crítico (el de menor dosis / requerida) si el gemelo ya lo estima
export const criticoDe = (f) => (f && f.critico ? f.critico.posicion : null);

const FOTO0 = { bases: {}, registro: [], alarmasActivas: [], fuente: null };
const sinSuscripcion = () => () => {};

// Hook: la base en vivo derivada del store (a lo más 2 Hz). Sin id no se suscribe, así que la app no se vuelve a pintar.
export function useBaseVivo(id) {
  const { useSyncExternalStore, useMemo } = React;
  const foto = useSyncExternalStore(id ? store.suscribir : sinSuscripcion, id ? store.foto : () => FOTO0);
  return useMemo(() => {
    const b = id ? foto.bases[id] : null;
    if (!b) return null;
    const tRef = ahoraDe(foto), f = derivarBase(b, tRef);
    const horno = HORNOS[b.horno] ? b.horno : 'h2';
    const receta = b.receta ? { Tsat: b.receta.Tsat, tSat: b.receta.tSat } : null;
    const tp = tProcesoBase(b, horno, tRef);
    return { id, f, horno, receta, rollos: receta ? rollosDeCarga(b.carga, horno) : [], tProc: tp.t, tFuente: tp.fuente, campo: b.campo || null, tRef };
  }, [foto, id]);
}
