// Worker de la fuente demo: corre el generador (src/datos/generadorDemo.js) y envía los mensajes del contrato.
import { crearGenerador } from './generadorDemo.js';
let gen = null, timer = null, velocidad = 1;
const TICK_MS = 1000;   // un lote por segundo real
function tick() { postMessage({ lote: gen.avanzar(velocidad * TICK_MS / 1000) }); }
onmessage = (e) => {
  const m = e.data;
  if (m.cmd === 'iniciar') {
    gen = crearGenerador(m.opciones || {}); velocidad = m.velocidad || 1;
    postMessage({ lote: [gen.estadoInicial()] });
    clearInterval(timer); timer = setInterval(tick, TICK_MS);
  } else if (m.cmd === 'velocidad') velocidad = m.velocidad;
  else if (m.cmd === 'inyectar') gen?.inyectar(m.base, m.falla);
  else if (m.cmd === 'detener') { clearInterval(timer); timer = null; }
};
