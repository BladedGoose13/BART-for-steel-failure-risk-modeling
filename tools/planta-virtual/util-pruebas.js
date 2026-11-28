// Ayudas de prueba: puertos efímeros, espera por condiciones, cliente OPC UA y cliente MQTT Sparkplug.
import net from 'node:net';
import mqtt from 'mqtt';
import opcua from 'node-opcua';
import { iniciarPlantaVirtual } from './src/planta-virtual.js';
import { spB } from './src/sparkplug.js';

const { OPCUAClient, AttributeIds, MessageSecurityMode, SecurityPolicy } = opcua;

export function puertoLibre() {
  return new Promise((ok, mal) => {
    const s = net.createServer();
    s.once('error', mal);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
  });
}

export async function esperar(pred, ms = 10000, msg = 'condición') {
  const fin = Date.now() + ms;
  for (;;) {
    const r = await pred();
    if (r) return r;
    if (Date.now() > fin) throw new Error(`tiempo agotado esperando ${msg}`);
    await new Promise((ok) => setTimeout(ok, 25));
  }
}
export const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Planta rápida: puertos efímeros, velocidad alta y periodos cortos
export async function arrancar(extra = {}) {
  return iniciarPlantaVirtual({
    puertoOpcua: await puertoLibre(), puertoMqtt: 0, velocidad: 3600, periodoMs: 200, periodoPerfiladorMs: 300,
    rebirthCadaS: 0, ...extra,
  });
}

export const nodeId = (base, ruta) => `ns=2;s=Recocido.${base}.${ruta}`;

export async function clienteOpcUa(pv) {
  const cliente = OPCUAClient.create({
    endpointMustExist: false, securityMode: MessageSecurityMode.None, securityPolicy: SecurityPolicy.None,
    connectionStrategy: { maxRetry: 1, initialDelay: 100, maxDelay: 500 },
  });
  await cliente.connect(pv.endpointOpcUa);
  const sesion = await cliente.createSession();
  return {
    sesion,
    async leer(id) { return sesion.read({ nodeId: id, attributeId: AttributeIds.Value }); },
    async cerrar() { try { await sesion.close(); } catch { /* ya cerrada */ } try { await cliente.disconnect(); } catch { /* ya cerrado */ } },
  };
}

// Cliente MQTT que se suscribe a todo Sparkplug y guarda los mensajes decodificados
export async function clienteSparkplug(url, filtro = 'spBv1.0/Recocido/#') {
  const c = mqtt.connect(url, { reconnectPeriod: 0 });
  const mensajes = [];
  c.on('error', () => {});
  c.on('message', (topico, carga) => {
    const [, grupo, tipo, nodo, dispositivo] = topico.split('/');
    let payload = null;
    try { payload = spB.decodePayload(carga); } catch { /* no es Sparkplug */ }
    mensajes.push({ topico, grupo, tipo, nodo, dispositivo, payload, t: Date.now() });
  });
  await new Promise((ok, mal) => { c.once('connect', ok); c.once('error', mal); });
  await new Promise((ok) => c.subscribe(filtro, { qos: 0 }, ok));
  const num = (x) => (x !== null && typeof x === 'object' && typeof x.toNumber === 'function' ? x.toNumber() : x);
  return {
    cliente: c, mensajes, num,
    de: (tipo, nodo, dispositivo) => mensajes.filter((m) => m.tipo === tipo && (!nodo || m.nodo === nodo) && (!dispositivo || m.dispositivo === dispositivo)),
    metrica: (msg, nombre) => msg.payload.metrics.find((m) => m.name === nombre),
    async cerrar() { await new Promise((ok) => c.end(true, {}, ok)); },
  };
}

// Arranca la planta con un cliente Sparkplug ya suscrito ANTES de los primeros nacimientos
export async function arrancarConCliente(extra = {}) {
  let sp;
  const pv = await arrancar({ ...extra, alBrokerListo: async (b) => { sp = await clienteSparkplug(b.url); } });
  return { pv, sp };
}
