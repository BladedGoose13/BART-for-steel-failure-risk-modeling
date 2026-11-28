#!/usr/bin/env node
// `npm run planta`: arranca la planta virtual (OPC UA 4840, MQTT 1883) y, cuando ambos puertos aceptan conexiones,
// el gateway con la fuente `planta` (WebSocket 8787; ingesta e historial 8788). Solo lanza procesos de este repo:
// nunca mata procesos ajenos. Lo que escribas en esta terminal llega a la planta (comandos: falla, listar, ...).
//
//   npm run planta                                     velocidad x60 por defecto
//   npm run planta -- --falla B07:termopar_congelado --velocidad 600
//
// Las opciones tras `--` se reenvían a la planta virtual. `--velocidad`, `--host`, `--puerto-opcua` y `--puerto-mqtt`
// también se leen aquí para que el gateway quede alineado (GATEWAY_PLANTA_VELOCIDAD, endpoints).
// Las variables de entorno del gateway (GATEWAY_PORT, GATEWAY_HOST, GATEWAY_INGESTA_PORT...) se respetan.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUERTOS_ARCHIVO = path.join(RAIZ, 'config', 'puertos.json');
const PLANTA_INDEX = path.join(RAIZ, 'tools', 'planta-virtual', 'index.js');
const GATEWAY_INDEX = path.join(RAIZ, 'gateway', 'src', 'index.js');
const ESPERA_MAX_MS = 30_000;   // tiempo máximo para que la planta abra OPC UA y MQTT
const GRACIA_MS = 5_000;        // SIGTERM y, si sigue vivo tras esto, SIGKILL
const VELOCIDAD_DEFECTO = 60;

export function leerPuertos(ruta = PUERTOS_ARCHIVO) {
  return JSON.parse(readFileSync(ruta, 'utf8'));
}

// Opciones tras `--` (npm las pasa así); si no hay `--`, todo lo que sigue al nombre del script.
export function extraerExtras(argv) {
  const i = argv.indexOf('--');
  return i >= 0 ? argv.slice(i + 1) : argv.slice(2);
}

// Lee las banderas que este lanzador necesita (las demás se reenvían sin tocar).
export function interpretarOpciones(extras) {
  const valor = (nombre) => {
    for (let k = 0; k < extras.length; k++) {
      if (extras[k] === `--${nombre}`) return extras[k + 1];
      if (extras[k].startsWith(`--${nombre}=`)) return extras[k].slice(nombre.length + 3);
    }
    return undefined;
  };
  const velocidad = Number(valor('velocidad'));
  const puerto = (nombre) => (valor(nombre) === undefined ? null : Number(valor(nombre)));
  return {
    velocidad: Number.isFinite(velocidad) && velocidad > 0 ? velocidad : VELOCIDAD_DEFECTO,
    host: valor('host') ?? null,
    puertoOpcua: puerto('puerto-opcua'),
    puertoMqtt: puerto('puerto-mqtt'),
    extras,
  };
}

// Host por el que este lanzador (y el gateway) alcanzan la planta. 0.0.0.0 escucha en todas las interfaces: se conecta a loopback.
export function hostCliente({ host }) {
  if (!host || host === '0.0.0.0' || host === '::') return '127.0.0.1';
  return host;
}

// Puertos efectivos: config/puertos.json con las banderas de la planta y las variables del gateway por encima.
export function puertosEfectivos(opciones, puertos, env = process.env) {
  return {
    opcua: opciones.puertoOpcua ?? puertos.opcua,
    mqtt: opciones.puertoMqtt ?? puertos.mqtt,
    websocket: Number(env.GATEWAY_PORT ?? puertos.websocket),
    ingesta: Number(env.GATEWAY_INGESTA_PORT ?? puertos.ingesta),
  };
}

// Variables de entorno del gateway. La fuente es `planta` y su velocidad es la de la planta virtual; los endpoints y el
// host solo se fijan si hace falta (una variable ya definida por el usuario tiene prioridad).
export function entornoGateway(opciones, puertos, base = process.env) {
  const env = { ...base, GATEWAY_FUENTE: 'planta', GATEWAY_PLANTA_VELOCIDAD: String(opciones.velocidad) };
  const fijarSiFalta = (clave, valor) => { if (!base[clave]) env[clave] = valor; };
  if (opciones.host !== null) fijarSiFalta('GATEWAY_PLANTA_HOST', hostCliente(opciones));
  const pe = puertosEfectivos(opciones, puertos, base);
  if (opciones.puertoOpcua !== null) fijarSiFalta('GATEWAY_OPCUA_ENDPOINT', `opc.tcp://${hostCliente(opciones)}:${pe.opcua}`);
  if (opciones.puertoMqtt !== null) fijarSiFalta('GATEWAY_MQTT_URL', `mqtt://${hostCliente(opciones)}:${pe.mqtt}`);
  return env;
}

// Filas de la tabla de arranque: [servicio, URL, nota].
export function filasServicios(opciones, puertos, env = process.env) {
  const pe = puertosEfectivos(opciones, puertos, env);
  const h = hostCliente(opciones);
  const hGateway = env.GATEWAY_HOST && env.GATEWAY_HOST !== '0.0.0.0' ? env.GATEWAY_HOST : '127.0.0.1';
  return [
    ['OPC UA (planta virtual)', `opc.tcp://${h}:${pe.opcua}`, 'solo lectura, sin credenciales'],
    ['MQTT Sparkplug B (planta)', `mqtt://${h}:${pe.mqtt}`, 'grupo Recocido'],
    ['WebSocket para la app', `ws://${hGateway}:${pe.websocket}`, 'app: Datos y conexión > Gateway'],
    ['Ingesta e historial', `http://${hGateway}:${pe.ingesta}`, 'POST /ingesta, GET /historial, GET /salud'],
  ];
}

// Sondeo TCP de un puerto hasta que acepta una conexión o se agota el plazo (o `vigente()` dice que ya no hay que esperar).
function conecta(puerto, host) {
  return new Promise((resolver) => {
    const s = net.connect({ port: puerto, host });
    const fin = (ok) => { s.destroy(); resolver(ok); };
    s.setTimeout(1000, () => fin(false));
    s.once('connect', () => fin(true));
    s.once('error', () => fin(false));
  });
}

async function esperarPuerto(puerto, host, limite, vigente) {
  while (Date.now() < limite && vigente()) {
    if (await conecta(puerto, host)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// Si el puerto se puede abrir en cada host, está libre (las pruebas de ocupación usan un servidor efímero).
function puertoLibre(puerto, hosts) {
  return new Promise((resolver) => {
    const probar = (i) => {
      if (i >= hosts.length) return resolver(true);
      const srv = net.createServer();
      srv.once('error', () => resolver(false));
      srv.listen({ port: puerto, host: hosts[i], exclusive: true }, () => srv.close(() => probar(i + 1)));
    };
    probar(0);
  });
}

// ---------- Supervisión de los procesos hijos ----------
const hijos = [];
let apagando = false;
let codigoSalida = 0;
let temporizadorKill = null;

function comprobarFin() {
  if (hijos.some((h) => h.vivo)) return;
  clearTimeout(temporizadorKill);
  process.exit(codigoSalida);
}

// Cierra todo: SIGTERM, y SIGKILL a los 5 s. El código de salida es el primero que se pidió.
function apagar(codigo) {
  if (!apagando) {
    apagando = true;
    codigoSalida = codigo;
    for (const h of hijos) if (h.vivo) h.proc.kill('SIGTERM');
    temporizadorKill = setTimeout(() => {
      for (const h of hijos) if (h.vivo) { console.error(`[planta] ${h.nombre} no cerró en 5 s; lo termino.`); h.proc.kill('SIGKILL'); }
    }, GRACIA_MS);
  }
  comprobarFin();
}

function prefijar(stream, etiqueta, salida) {
  createInterface({ input: stream }).on('line', (linea) => salida(`[${etiqueta}] ${linea}`));
}

function lanzar(nombre, script, args, cwd, env) {
  const proc = spawn(process.execPath, [script, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const h = { nombre, proc, vivo: true };
  hijos.push(h);
  prefijar(proc.stdout, nombre, console.log);
  prefijar(proc.stderr, nombre, console.error);
  proc.stdin.on('error', () => {});   // EPIPE si el proceso ya cerró su entrada
  proc.on('error', (e) => { console.error(`[planta] no pude lanzar ${nombre}: ${e.message}`); apagar(1); });
  proc.on('exit', (codigo, senal) => {
    h.vivo = false;
    if (apagando) return comprobarFin();
    const error = codigo !== 0 || senal !== null;
    console.error(`[planta] ${nombre} terminó (${senal ?? `código ${codigo}`}); cierro el otro proceso.`);
    apagar(error ? 1 : 0);
  });
  return h;
}

async function main() {
  const opciones = interpretarOpciones(extraerExtras(process.argv));
  const puertos = leerPuertos();

  const faltan = ['gateway', 'tools/planta-virtual'].filter((d) => !existsSync(path.join(RAIZ, d, 'node_modules')));
  if (faltan.length) {
    console.error('[planta] Faltan dependencias; instálalas antes de arrancar (no lo hago solo):');
    console.error('[planta]   npm run planta:instalar');
    console.error(`[planta] (equivale a: ${faltan.map((d) => `npm install --prefix ${d}`).join(' && ')})`);
    process.exit(1);
  }

  const pe = puertosEfectivos(opciones, puertos);
  const hosts = [...new Set(['127.0.0.1', opciones.host || '127.0.0.1', process.env.GATEWAY_HOST || '127.0.0.1'])];
  const ocupados = [];
  for (const [nombre, puerto] of [['OPC UA', pe.opcua], ['MQTT', pe.mqtt], ['WebSocket', pe.websocket], ['ingesta', pe.ingesta]]) {
    if (!(await puertoLibre(puerto, hosts))) ocupados.push([nombre, puerto]);
  }
  if (ocupados.length) {
    for (const [nombre, puerto] of ocupados) {
      console.error(`[planta] El puerto ${puerto} (${nombre}, config/puertos.json) ya está en uso. Ciérralo (no lo mato por ti) y vuelve a correr.`);
    }
    process.exit(1);
  }

  process.on('SIGINT', () => apagar(0));
  process.on('SIGTERM', () => apagar(0));

  const planta = lanzar('planta', PLANTA_INDEX, extraerExtras(process.argv), RAIZ, process.env);
  process.stdin.pipe(planta.proc.stdin);

  const host = hostCliente(opciones);
  const limite = Date.now() + ESPERA_MAX_MS;
  const vigente = () => !apagando;
  const [opcuaOk, mqttOk] = await Promise.all([
    esperarPuerto(pe.opcua, host, limite, vigente),
    esperarPuerto(pe.mqtt, host, limite, vigente),
  ]);
  if (apagando) return;
  if (!opcuaOk || !mqttOk) {
    const falta = [!opcuaOk && `OPC UA (${pe.opcua})`, !mqttOk && `MQTT (${pe.mqtt})`].filter(Boolean).join(' y ');
    console.error(`[planta] La planta virtual no abrió ${falta} en ${ESPERA_MAX_MS / 1000} s. Cierro.`);
    return apagar(1);
  }

  const env = entornoGateway(opciones, puertos);
  console.log(`[planta] Planta lista (velocidad x${opciones.velocidad}). Arranco el gateway (fuente planta).`);
  lanzar('gateway', GATEWAY_INDEX, [], path.join(RAIZ, 'gateway'), env);

  console.log('[planta] Servicios:');
  for (const [servicio, url, nota] of filasServicios(opciones, puertos, process.env)) {
    console.log(`[planta]   ${servicio.padEnd(27)} ${url.padEnd(28)} ${nota}`);
  }
  console.log('[planta] Ctrl+C cierra ambos. En la planta escribe "ayuda" (p. ej. falla B07 ventilador_detenido).');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`[planta] error: ${e.message}`);
    apagar(1);
  });
}
