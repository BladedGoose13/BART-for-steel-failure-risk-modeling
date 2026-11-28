import { ConectorSimulado } from '../src/conectores/simulado.js';
import { Gateway } from '../src/gateway.js';
import { crearRelojManual } from '../src/reloj.js';

export function montar({ nBases = 6, semilla = 42, fallas = false, estimaciones = false, gw = {}, sim = {} } = {}) {
  const reloj = crearRelojManual();
  const conector = new ConectorSimulado({ reloj, nBases, semilla, fallas, estimaciones, ...sim });
  const gateway = new Gateway({ conector, reloj, ...gw });
  const mensajes = [];
  gateway.suscribir((m) => mensajes.push(m));
  return { reloj, conector, gateway, mensajes };
}

// Avanza el reloj en pasos de `paso` ms llamando a gateway.paso() cada vez
export function avanzar({ reloj, gateway }, ms, paso = 2000) {
  for (let t = 0; t < ms; t += paso) { reloj.avanzar(paso); gateway.paso(); }
}
