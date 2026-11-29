// Punto de entrada: `npm start` (en gateway/). Configuración por variables de entorno, sin credenciales en el repo:
//   GATEWAY_FUENTE (planta) · GATEWAY_HOST (127.0.0.1) · GATEWAY_TAGS (ruta a config/tags.*.json, para conectores reales)
//   Puertos (config/puertos.json; la variable tiene prioridad): GATEWAY_PORT (websocket, 8787) · GATEWAY_INGESTA_PORT (ingesta, 8788)
//   GATEWAY_INGESTA_TOKEN (opcional: exige Authorization: Bearer en POST /ingesta)
//   GATEWAY_DB_URL (vacía: historial en memoria; definida: TimescaleDB, ver sql/001_lecturas.sql)
//   GATEWAY_CORS_ORIGEN (vacía: sin CORS; lista separada por comas para GET /historial)
//   Gemelo con la T medida (fuente planta): GATEWAY_PLANTA_VELOCIDAD (60, debe coincidir con la planta virtual; 1 = planta real)
//     · GATEWAY_GEMELO (1; 0 lo apaga) · GATEWAY_GEMELO_T (T_gas_pv | T_campana_int) · GATEWAY_ESTIMACION_MS (5000)
//     · GATEWAY_VENTILADOR (ruta del JSON de h(rpm); por defecto config/ventilador.json, EJEMPLO)
//   GATEWAY_REFRESCO_MS (5000; 0 lo apaga): reenvía en `muestras` los valores sin cambio (OPC UA solo reporta cambios)
//   Solo fuente simulado: GATEWAY_VELOCIDAD (1) · GATEWAY_BASES (24) · GATEWAY_SEMILLA (42)
import { crearConector } from './conectores/index.js';
import { crearRelojReal } from './reloj.js';
import { Gateway } from './gateway.js';
import { crearServidor, crearServidorHttp } from './servidor.js';
import { crearAlmacenMemoria } from './almacen.js';
import { crearRutaHistorial } from './historial.js';
import { crearRutaIngesta } from './ingesta.js';
import { resolverPuertos } from './puertos.js';
import { GemeloGateway } from './gemelo.js';
import { leerVentilador } from './ventilador.js';

const fuente = process.env.GATEWAY_FUENTE || 'planta';
const puertos = resolverPuertos();
const host = process.env.GATEWAY_HOST || '127.0.0.1';

// Con tiempo acelerado, los periodos del gateway (latido, muestras) siguen contándose en tiempo simulado. Solo tiene
// sentido con el simulado: las demás fuentes traen sellos de tiempo de reloj real.
let velocidad = Number(process.env.GATEWAY_VELOCIDAD ?? 1);
if (fuente !== 'simulado' && velocidad !== 1) { console.warn(`Aviso: GATEWAY_VELOCIDAD solo aplica a la fuente simulado; con "${fuente}" se usa x1.`); velocidad = 1; }
const reloj = crearRelojReal({ velocidad });
const conector = crearConector({
  fuente, reloj,
  nBases: Number(process.env.GATEWAY_BASES ?? 24), semilla: Number(process.env.GATEWAY_SEMILLA ?? 42),
  rutaTags: process.env.GATEWAY_TAGS,   // conectores reales: config/tags.ejemplo.json si no se define (EJEMPLO, no son tags de Ternium)
});
if (conector.mapeo?.ejemplo) console.warn('Aviso: mapeo de tags de EJEMPLO; define GATEWAY_TAGS con los tags reales.');

// Historial: TimescaleDB solo si hay GATEWAY_DB_URL (import dinámico: `pg` no se carga en el modo memoria).
const usaBaseDeDatos = Boolean(process.env.GATEWAY_DB_URL);
const almacen = usaBaseDeDatos
  ? await (await import('./almacen-timescale.js')).crearAlmacenTimescale({ url: process.env.GATEWAY_DB_URL })
  : crearAlmacenMemoria();

// Gemelo digital con la T medida: solo con fuentes reales (el simulado ya trae su propia estimación con la curva planeada).
// Modelo de propiedades de DEMOSTRACIÓN (JMAK); costos y especificaciones de ejemplo.
const usaGemelo = fuente !== 'simulado' && process.env.GATEWAY_GEMELO !== '0';
const gemelo = usaGemelo ? new GemeloGateway({
  velocidad: Number(process.env.GATEWAY_PLANTA_VELOCIDAD ?? 60), fuenteT: process.env.GATEWAY_GEMELO_T || 'T_gas_pv',
  ventilador: leerVentilador(),   // h ∝ rpm^0.8 con piso (config/ventilador.json, EJEMPLO; GATEWAY_VENTILADOR cambia la ruta)
}) : null;
const gateway = new Gateway({ conector, reloj, almacen, gemelo, estimacionMs: Number(process.env.GATEWAY_ESTIMACION_MS ?? (gemelo ? 5000 : 60000)),
  refrescoMs: Number(process.env.GATEWAY_REFRESCO_MS ?? (fuente === 'simulado' ? 0 : 5000)) });
await gateway.iniciar({ intervaloMs: 500 });

// WebSocket hacia la app (8787) y HTTP de ingesta/historial (8788): servidores separados.
const servidorWs = crearServidor({ gateway, host, port: puertos.websocket });
const ingesta = crearRutaIngesta({ token: process.env.GATEWAY_INGESTA_TOKEN });
const servidorHttp = crearServidorHttp({ gateway, host, port: puertos.ingesta, rutas: [ingesta, crearRutaHistorial({ cors: process.env.GATEWAY_CORS_ORIGEN })] });
const puertoWs = await servidorWs.escuchar();
const puertoHttp = await servidorHttp.escuchar();

console.log(`Gateway (${fuente}, solo lectura, historial ${usaBaseDeDatos ? 'TimescaleDB' : 'en memoria'}) · velocidad x${velocidad}`);
if (gemelo) console.log(`  Gemelo con la T medida (${gemelo.fuenteT}), planta a x${gemelo.velocidad}, estimación cada ${gateway.estimacionMs / 1000} s · modelo de propiedades de DEMOSTRACIÓN`);
console.log(`  WebSocket       ws://${host}:${puertoWs}`);
console.log(`  Ingesta/historial http://${host}:${puertoHttp}  (POST /ingesta, GET /historial, GET /salud)`);
if (!process.env.GATEWAY_INGESTA_TOKEN) console.warn('Aviso: POST /ingesta sin token (GATEWAY_INGESTA_TOKEN no definida): úsala solo en una red de confianza.');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => {
  await servidorWs.cerrar(); await servidorHttp.cerrar(); await gateway.detener(); await almacen.cerrar?.(); process.exit(0);
});
