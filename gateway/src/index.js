// Punto de entrada: `npm start` (en gateway/). Configuración por variables de entorno, sin credenciales en el repo:
//   GATEWAY_PORT (8787) · GATEWAY_HOST (127.0.0.1) · GATEWAY_FUENTE (simulado) · GATEWAY_VELOCIDAD (1)
//   GATEWAY_BASES (24) · GATEWAY_SEMILLA (42) · GATEWAY_TAGS (ruta a config/tags.*.json, para conectores reales)
import { crearConector } from './conectores/index.js';
import { crearRelojReal } from './reloj.js';
import { Gateway } from './gateway.js';
import { crearServidor } from './servidor.js';

const velocidad = Number(process.env.GATEWAY_VELOCIDAD ?? 1);
const reloj = crearRelojReal({ velocidad });
const conector = crearConector({
  fuente: process.env.GATEWAY_FUENTE || 'simulado', reloj,
  nBases: Number(process.env.GATEWAY_BASES ?? 24), semilla: Number(process.env.GATEWAY_SEMILLA ?? 42),
  rutaTags: process.env.GATEWAY_TAGS,   // conectores reales: config/tags.ejemplo.json si no se define (EJEMPLO, no son tags de Ternium)
});
if (conector.mapeo?.ejemplo) console.warn('Aviso: mapeo de tags de EJEMPLO; define GATEWAY_TAGS con los tags reales.');
// Con tiempo acelerado, los periodos del gateway (latido, muestras) siguen contándose en tiempo simulado.
const gateway = new Gateway({ conector, reloj });
await gateway.iniciar({ intervaloMs: 500 });
const servidor = crearServidor({ gateway, rutas: [] });   // parte 3: rutas REST de historial
const puerto = await servidor.escuchar();
console.log(`Gateway (${process.env.GATEWAY_FUENTE || 'simulado'}, solo lectura) en ws://${process.env.GATEWAY_HOST || '127.0.0.1'}:${puerto} · velocidad x${velocidad}`);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await servidor.cerrar(); await gateway.detener(); process.exit(0); });
