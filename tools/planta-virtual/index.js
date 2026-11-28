#!/usr/bin/env node
// Planta virtual de recocido en campana (EJEMPLO). 24 bases simuladas con el motor térmico que publican por
// OPC UA (opc.tcp://localhost:4840) y MQTT Sparkplug B (mqtt://127.0.0.1:1883). Solo para probar el gateway.
//   node tools/planta-virtual/index.js [--velocidad 60] [--semilla 42] [--perfilador B07] [--falla B07:termopar_congelado]
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { iniciarPlantaVirtual } from './src/planta-virtual.js';
import { parsearFalla, ejecutarComando, AYUDA } from './src/comandos.js';
import { leerPuertos } from './src/puertos.js';
import { TIPOS_FALLA } from './src/fisica.js';

const USO = `Planta virtual de recocido (EJEMPLO, no son datos de Ternium)
uso: node tools/planta-virtual/index.js [opciones]
  --velocidad N          factor de tiempo simulado (por defecto 60)
  --semilla N            semilla del simulador (por defecto 42)
  --bases N              número de bases (por defecto 24)
  --host H               interfaz del broker MQTT (127.0.0.1; 0.0.0.0 para abrirlo a la red)
  --puerto-opcua P       puerto OPC UA (por defecto config/puertos.json)
  --puerto-mqtt P        puerto MQTT (por defecto config/puertos.json)
  --perfilador B07       base del perfilador de termopares de prueba (por defecto automático)
  --falla B07:tipo       falla al arrancar, repetible (tipos: ${TIPOS_FALLA.join(', ')})
  --rebirth-cada S       segundos entre NBIRTH/DBIRTH de refresco (30; 0 = nunca)
  --ayuda                esta ayuda
En marcha acepta comandos por la entrada estándar: falla, limpiar, listar, detener, iniciar, perfilador, salir.`;

let args;
try {
  args = parseArgs({
    options: {
      velocidad: { type: 'string' }, semilla: { type: 'string' }, bases: { type: 'string' }, host: { type: 'string' },
      'puerto-opcua': { type: 'string' }, 'puerto-mqtt': { type: 'string' }, perfilador: { type: 'string' },
      falla: { type: 'string', multiple: true }, 'rebirth-cada': { type: 'string' }, ayuda: { type: 'boolean' },
    },
  }).values;
} catch (e) { console.error(`${e.message}\n\n${USO}`); process.exit(2); }
if (args.ayuda) { console.log(USO); process.exit(0); }

const numero = (v, nombre, def) => {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) { console.error(`--${nombre} debe ser un número ≥ 0`); process.exit(2); }
  return n;
};

let pv;
try {
  const puertos = leerPuertos();
  pv = await iniciarPlantaVirtual({
    velocidad: numero(args.velocidad, 'velocidad', 60) || 60, semilla: numero(args.semilla, 'semilla', 42), nBases: numero(args.bases, 'bases', 24),
    host: args.host ?? '127.0.0.1',
    puertoOpcua: numero(args['puerto-opcua'], 'puerto-opcua', puertos.opcua), puertoMqtt: numero(args['puerto-mqtt'], 'puerto-mqtt', puertos.mqtt),
    perfilador: args.perfilador?.toUpperCase() ?? null, fallas: (args.falla ?? []).map(parsearFalla),
    rebirthCadaS: numero(args['rebirth-cada'], 'rebirth-cada', 30), log: (m) => console.error(m),
  });
} catch (e) {
  console.error(`No se pudo iniciar la planta virtual: ${e.message}`);
  process.exit(1);
}

const f = pv.planta;
console.log(`Planta virtual (EJEMPLO) en marcha: ${f.nombres.length} bases, velocidad x${f.velocidad}, semilla ${f.semilla}`);
console.log(`  OPC UA : ${pv.endpointOpcUa}   (ns=2;s=Recocido.B07.TC_Control.PV ...)`);
console.log(`  MQTT   : ${pv.urlMqtt}   (Sparkplug B, grupo Recocido, nodos Nave1 y Perfilador1)`);
console.log(`  Perfilador de termopares: ${pv.perfilador.base ?? 'sin base activa'}${pv.perfilador.baseFija ? ' (fija)' : ' (automático)'}`);
const activas = f.listarFallas();
if (activas.length) console.log(`  Fallas al arrancar: ${activas.map((x) => `${x.base}:${x.tipo}`).join(', ')}`);
console.log('Escribe "ayuda" para ver los comandos; Ctrl+C o "salir" para cerrar.');

let cerrando = false;
async function salir(codigo = 0) {
  if (cerrando) return;
  cerrando = true;
  console.log('Cerrando (NDEATH y desconexión)...');
  setTimeout(() => process.exit(codigo || 1), 8000).unref();      // por si algo no cierra
  try { await pv.detener(); } catch (e) { console.error(e.message); codigo = 1; }
  process.exit(codigo);
}
process.on('SIGINT', () => salir(0));
process.on('SIGTERM', () => salir(0));

{
  const rl = createInterface({ input: process.stdin });
  rl.on('line', async (linea) => {
    try {
      const r = await ejecutarComando(linea, pv);
      if (r && r.salir) return salir(0);
      if (r) console.log(r);
    } catch (e) { console.log(`error: ${e.message}`); }
  });
}
