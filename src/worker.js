// Corre el motor fuera del hilo de la interfaz para que la escena 3D no se trabe.
// Cada rollo se simula por separado (las placas convectoras los aíslan) y los resultados se guardan:
// si cambia un rollo, solo ese se recalcula; si solo cambia el tiempo de saturación, el barrido se reusa.
import { simular, barrerSaturacion } from './engine.js';

export const CANDIDATOS = Array.from({ length: 77 }, (_, i) => 2 + 0.5 * i);   // 2…40 h cada media hora

const cacheSim = new Map(), cacheBarrido = new Map();
function recordar(mapa, clave, calcularlo) {
  if (mapa.has(clave)) return mapa.get(clave);
  const v = calcularlo();
  mapa.set(clave, v);
  if (mapa.size > 24) mapa.delete(mapa.keys().next().value);
  return v;
}

// soloSims: solo las simulaciones con cuadros (sin el barrido de tiempos); lo usa el modo en vivo, que no optimiza
export function calcular(rollos, avisar, { soloSims = false } = {}) {
  const total = (soloSims ? 1 : 2) * rollos.length;
  let hecho = 0;
  const sims = rollos.map((p) => {
    const s = recordar(cacheSim, JSON.stringify(p), () => simular(p));
    avisar({ tipo: 'progreso', hecho: ++hecho, total });
    return s;
  });
  avisar({ tipo: 'sims', sims });
  if (soloSims) return;
  const barridos = rollos.map((p) => {
    const b = recordar(cacheBarrido, JSON.stringify({ ...p, tSat: 0 }), () => barrerSaturacion(p, CANDIDATOS));
    avisar({ tipo: 'progreso', hecho: ++hecho, total });
    return b;
  });
  avisar({ tipo: 'barridos', barridos, candidatos: CANDIDATOS });
}

if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.onmessage = (e) => calcular(e.data.rollos, (msg) => self.postMessage({ id: e.data.id, ...msg }), { soloSims: !!e.data.soloSims });
}
