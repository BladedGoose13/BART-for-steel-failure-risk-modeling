// Corre el motor fuera del hilo de la interfaz para que la escena 3D no se trabe.
// Cada rollo se simula por separado (las placas convectoras los aíslan) y los resultados se guardan:
// si cambia un rollo, solo ese se recalcula; si solo cambia el tiempo de saturación, el barrido se reusa.
// Física: la de Paulina (src/fisica/, traducción con paridad) para el simulador (p.fisica === 'paulina'); el motor v0.3
// (src/engine.js) solo para el modo En vivo, cuyo gemelo (demo, gateway, planta virtual) todavía es v0.3 (N9).
import { simular as simularV03, barrerSaturacion as barrerV03 } from './engine.js';
import { simular as simularPaulina, barrerSaturacion as barrerPaulina } from './fisica/simulacion.js';
import { calcularReferencia, calcularSimulador } from './fisica/vistamodelo.js';

export const CANDIDATOS = Array.from({ length: 77 }, (_, i) => 2 + 0.5 * i);   // 2…40 h cada media hora

const cacheSim = new Map(), cacheBarrido = new Map();
function recordar(mapa, clave, calcularlo) {
  if (mapa.has(clave)) return mapa.get(clave);
  const v = calcularlo();
  mapa.set(clave, v);
  if (mapa.size > 24) mapa.delete(mapa.keys().next().value);
  return v;
}
const esPaulina = (p) => p.fisica === 'paulina';

// soloSims: solo las simulaciones con cuadros (sin el barrido de tiempos); lo usa el modo en vivo, que no optimiza
// iniciales: [{ t, T, D } | null] por rollo (proyección del 3D en vivo desde el estado del gemelo, src/campovivo.js);
// el estado va en la clave de la caché junto con los parámetros.
export function calcular(rollos, avisar, { soloSims = false, iniciales = null } = {}) {
  const total = (soloSims ? 1 : 2) * rollos.length;
  let hecho = 0;
  const sims = rollos.map((p, k) => {
    const inicial = iniciales ? iniciales[k] || null : null;
    const clave = inicial ? JSON.stringify(p) + '|inicial|' + JSON.stringify(inicial) : JSON.stringify(p);
    const s = recordar(cacheSim, clave, () => (esPaulina(p) && !inicial ? simularPaulina(p) : simularV03(p, { inicial })));
    avisar({ tipo: 'progreso', hecho: ++hecho, total });
    return s;
  });
  avisar({ tipo: 'sims', sims });
  if (soloSims) return;
  const barridos = rollos.map((p) => {
    const b = recordar(cacheBarrido, JSON.stringify({ ...p, tSat: 0 }), () => (esPaulina(p) ? barrerPaulina(p, CANDIDATOS) : barrerV03(p, CANDIDATOS)));
    avisar({ tipo: 'progreso', hecho: ++hecho, total });
    return b;
  });
  avisar({ tipo: 'barridos', barridos, candidatos: CANDIDATOS });
}

// Vista Modelo: la carga de referencia (antes/después) o la del simulador, con cuadros para animar los mapas de calor
export function calcularVistaModelo({ fuente, ref, params }) {
  return fuente === 'referencia' ? calcularReferencia(ref) : calcularSimulador(params);
}

if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.onmessage = (e) => e.data.tipo === 'modelo'
    ? self.postMessage({ id: e.data.id, tipo: 'modelo', res: calcularVistaModelo(e.data) })
    : calcular(e.data.rollos, (msg) => self.postMessage({ id: e.data.id, ...msg }), { soloSims: !!e.data.soloSims, iniciales: e.data.iniciales || null });
}
