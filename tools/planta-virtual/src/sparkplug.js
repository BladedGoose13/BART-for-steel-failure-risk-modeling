// Broker MQTT (aedes) y nodos de borde Sparkplug B (spBv1.0) de la planta virtual (EJEMPLO).
//
// Broker: sin credenciales; los clientes externos pueden SUSCRIBIRSE a todo, pero solo publican los clientes
// internos de este proceso (id aleatorio por arranque) y, además, órdenes NCMD de "Rebirth".
// NodoBorde: un nodo de borde Sparkplug B con sus dispositivos (uno por base):
//   NBIRTH al conectar · DBIRTH por dispositivo (nombres + alias) · DDATA (nombre + alias + calidad) ·
//   DDEATH al detener un dispositivo · NDEATH como Last Will y al cerrar limpio.
// Calidad: propiedad Quality de cada métrica (192 buena, 64 dudosa, 0 mala).

import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import sparkplug from 'sparkplug-payload';

export const spB = sparkplug.get('spBv1.0');
export const CALIDAD_SPARKPLUG = { good: 192, uncertain: 64, bad: 0 };
const num = (x) => (x !== null && typeof x === 'object' && typeof x.toNumber === 'function' ? x.toNumber() : x);

export const topico = (grupo, tipo, nodo, dispositivo) => `spBv1.0/${grupo}/${tipo}/${nodo}${dispositivo ? `/${dispositivo}` : ''}`;

// ---- broker -----------------------------------------------------------------------------------------
export async function crearBroker({ puerto, host = '127.0.0.1', grupo }) {
  const aedes = await Aedes.createBroker();
  const idsInternos = new Set();
  const prefijoNcmd = `spBv1.0/${grupo}/NCMD/`;
  aedes.authorizePublish = (cliente, paquete, cb) => {
    if (!cliente || idsInternos.has(cliente.id)) return cb(null);
    if (paquete.topic.startsWith(prefijoNcmd)) return cb(null);              // órdenes de rebirth (inocuas)
    return cb(new Error('planta virtual: solo lectura (publicación rechazada)'));
  };
  const servidor = net.createServer(aedes.handle);
  const sockets = new Set();
  servidor.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok, mal) => { servidor.once('error', mal); servidor.listen(puerto, host, ok); });
  const puertoReal = servidor.address().port;
  return {
    aedes, puerto: puertoReal, host,
    url: `mqtt://${host === '0.0.0.0' ? '127.0.0.1' : host}:${puertoReal}`,
    nuevoIdInterno(nombre) { const id = `pv-${nombre}-${randomBytes(6).toString('hex')}`; idsInternos.add(id); return id; },
    async cerrar() {
      for (const s of sockets) s.destroy();
      await new Promise((ok) => servidor.close(ok));
      await new Promise((ok) => aedes.close(ok));
    },
  };
}

// ---- nodo de borde ----------------------------------------------------------------------------------
export class NodoBorde {
  // alRebirth: se llama al recibir un NCMD de Rebirth (el orquestador vuelve a publicar los nacimientos)
  constructor({ url, grupo, nodo, clientId, alRebirth = () => {} }) {
    Object.assign(this, { url, grupo, nodo, clientId, alRebirth });
    this.bdSeq = Math.floor(Math.random() * 256);
    this.seq = 0;
    this.cliente = null;
    this.dispositivos = new Map();    // nombre -> { metricas: [{ name, tipo, alias }], porNombre: Map }
    this.vivo = false;
    this.publicados = 0;
  }

  _sello() { return Date.now(); }

  async conectar() {
    const ndeath = spB.encodePayload({ timestamp: this._sello(), metrics: [{ name: 'bdSeq', value: this.bdSeq, type: 'Int64' }] });
    const c = this.cliente = mqtt.connect(this.url, {
      clientId: this.clientId, clean: true, reconnectPeriod: 0, connectTimeout: 10000,
      will: { topic: topico(this.grupo, 'NDEATH', this.nodo), payload: Buffer.from(ndeath), qos: 1, retain: false },
    });
    c.on('error', () => {});
    await new Promise((ok, mal) => { c.once('connect', ok); c.once('error', mal); c.once('close', () => mal(new Error('MQTT cerrado'))); });
    c.on('message', (t, carga) => {
      try {
        const m = spB.decodePayload(carga).metrics?.find((x) => x.name === 'Node Control/Rebirth');
        if (m && m.value === true) this.alRebirth(this);
      } catch { /* carga inválida: se ignora */ }
    });
    await new Promise((ok) => c.subscribe(topico(this.grupo, 'NCMD', this.nodo), { qos: 0 }, ok));
    await this.nacerNodo();
  }

  _publicar(tipo, dispositivo, carga, qos = 0) {
    if (!this.cliente || !this.cliente.connected) return Promise.resolve();
    this.publicados++;
    return new Promise((ok) => this.cliente.publish(topico(this.grupo, tipo, this.nodo, dispositivo), Buffer.from(spB.encodePayload(carga)), { qos }, () => ok()));
  }
  _siguienteSeq() { const s = this.seq; this.seq = (this.seq + 1) % 256; return s; }

  async nacerNodo() {
    this.seq = 0;
    await this._publicar('NBIRTH', null, {
      timestamp: this._sello(), seq: this._siguienteSeq(),
      metrics: [{ name: 'bdSeq', value: this.bdSeq, type: 'Int64', timestamp: this._sello() },
        { name: 'Node Control/Rebirth', value: false, type: 'Boolean', timestamp: this._sello() }],
    });
    this.vivo = true;
  }

  // defs: [{ metrica, tipo }] (tipo Sparkplug: Double, Boolean, String). valores: { metrica: { v, q } }
  async nacerDispositivo(nombre, defs, valores = {}) {
    let d = this.dispositivos.get(nombre);
    if (!d) {
      const metricas = defs.map((m, i) => ({ name: m.metrica, tipo: m.tipo, alias: i + 1 }));
      d = { metricas, porNombre: new Map(metricas.map((m) => [m.name, m])), vivo: false };
      this.dispositivos.set(nombre, d);
    }
    const t = this._sello();
    d.vivo = true;
    await this._publicar('DBIRTH', nombre, {
      timestamp: t, seq: this._siguienteSeq(),
      metrics: d.metricas.map((m) => this._metrica(m, valores[m.name], t)),
    });
  }

  _metrica(m, x, t) {
    const q = CALIDAD_SPARKPLUG[x?.q ?? 'good'];
    const salida = { name: m.name, alias: m.alias, type: m.tipo, timestamp: t, properties: { Quality: { type: 'Int32', value: q } } };
    if (x === undefined || x.v === null || x.v === undefined) salida.isNull = true; else salida.value = x.v;
    return salida;
  }

  // metricas: { nombre: { v, q } }; solo se publican las métricas dadas
  datos(nombre, metricas, t = this._sello()) {
    const d = this.dispositivos.get(nombre);
    if (!d || !d.vivo) return Promise.resolve();
    const lista = [];
    for (const [n, x] of Object.entries(metricas)) { const m = d.porNombre.get(n); if (m) lista.push(this._metrica(m, x, t)); }
    if (!lista.length) return Promise.resolve();
    return this._publicar('DDATA', nombre, { timestamp: t, seq: this._siguienteSeq(), metrics: lista });
  }

  async muerteDispositivo(nombre) {
    const d = this.dispositivos.get(nombre);
    if (!d || !d.vivo) return;
    d.vivo = false;
    await this._publicar('DDEATH', nombre, { timestamp: this._sello(), seq: this._siguienteSeq(), metrics: [] });
  }
  dispositivoVivo(nombre) { return this.dispositivos.get(nombre)?.vivo === true; }

  // Cierre limpio: NDEATH explícito (el Last Will solo salta en cortes abruptos) y desconexión
  async cerrar() {
    const c = this.cliente;
    if (!c) return;
    this.cliente = null;
    if (c.connected) {
      await new Promise((ok) => c.publish(topico(this.grupo, 'NDEATH', this.nodo),
        Buffer.from(spB.encodePayload({ timestamp: this._sello(), metrics: [{ name: 'bdSeq', value: this.bdSeq, type: 'Int64' }] })), { qos: 1 }, () => ok()));
    }
    this.vivo = false;
    await new Promise((ok) => c.end(false, {}, ok));
  }
}
