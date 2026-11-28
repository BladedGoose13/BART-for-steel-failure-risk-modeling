// Conector MQTT Sparkplug B (cliente `mqtt` + `sparkplug-payload`). SOLO LECTURA: únicamente se SUSCRIBE; no hay
// publish de ninguna clase (ni NCMD de "rebirth"). Tópicos suscritos, para cada grupo/nodo configurado:
//   spBv1.0/<grupo>/DDATA/<nodo>/+     datos de dispositivos
//   spBv1.0/<grupo>/DBIRTH/<nodo>/+    nacimiento de dispositivo (definición de métricas/alias y valores iniciales)
//   spBv1.0/<grupo>/DDEATH/<nodo>/+    muerte de dispositivo  -> calidad 'bad' de sus variables
//   spBv1.0/<grupo>/NBIRTH/<nodo>      nacimiento del nodo    -> nodo vivo
//   spBv1.0/<grupo>/NDEATH/<nodo>      muerte del nodo        -> calidad 'bad' de todas sus variables
//
// Mapeo: campo "mqtt" de cada variable en config/tags.*.json = nombre de la métrica (se prueba "<dispositivo>/<métrica>"
// y luego solo "<métrica>"). Si una métrica llega solo con alias y no se conoció su DBIRTH, se ignora (no se pide rebirth
// porque eso sería publicar; el nodo la anuncia en su siguiente NBIRTH/DBIRTH).
//
// Configuración (config.mqtt o sección "mqtt" del archivo de tags): url, grupo, nodo (texto o lista).
//   Credenciales por entorno: GATEWAY_MQTT_URL, GATEWAY_MQTT_USUARIO, GATEWAY_MQTT_CLAVE, GATEWAY_MQTT_CA (ruta PEM),
//   GATEWAY_MQTT_CERT y GATEWAY_MQTT_LLAVE (rutas PEM, TLS mutuo), GATEWAY_MQTT_CLIENT_ID.
import { readFileSync } from 'node:fs';
import mqtt from 'mqtt';
import sparkplug from 'sparkplug-payload';
import { ConectorReal } from './real.js';

const spB = sparkplug.get('spBv1.0');

const aNumero = (x) => (x !== null && typeof x === 'object' && typeof x.toNumber === 'function' ? x.toNumber() : x);

// Propiedad "Quality" de Sparkplug (código OPC DA: 192 bueno, 64 dudoso, 0 malo)
function calidadMetrica(m) {
  if (m.isNull) return 'bad';
  const q = m.properties?.Quality ?? m.properties?.quality;
  if (q && typeof aNumero(q.value) === 'number') { const c = aNumero(q.value) >> 6; return c === 3 ? 'good' : c === 1 ? 'uncertain' : 'bad'; }
  return 'good';
}

export class ConectorMqtt extends ConectorReal {
  constructor(config = {}) {
    super(config, 'mqtt');
    const e = process.env;
    this.url = e.GATEWAY_MQTT_URL || this.cfg.url;
    if (!this.url) throw new Error('MQTT: falta url (config.mqtt.url o GATEWAY_MQTT_URL)');
    this.grupo = this.cfg.grupo; this.nodos = [].concat(this.cfg.nodo ?? this.cfg.nodos ?? []);
    if (!this.grupo || !this.nodos.length) throw new Error('MQTT: faltan grupo y nodo Sparkplug');
    this.opcionesTls = {
      username: e.GATEWAY_MQTT_USUARIO, password: e.GATEWAY_MQTT_CLAVE,
      ca: e.GATEWAY_MQTT_CA ? readFileSync(e.GATEWAY_MQTT_CA) : undefined,
      cert: e.GATEWAY_MQTT_CERT ? readFileSync(e.GATEWAY_MQTT_CERT) : undefined,
      key: e.GATEWAY_MQTT_LLAVE ? readFileSync(e.GATEWAY_MQTT_LLAVE) : undefined,
    };
    this.clientId = e.GATEWAY_MQTT_CLIENT_ID || `gateway-recocido-${Math.random().toString(16).slice(2, 8)}`;
    this.cliente = null;
    this.nodosVivos = new Map();       // nodo -> boolean
    this.dispositivosVivos = new Map(); // `${nodo}/${dispositivo}` -> boolean
    this.alias = new Map();            // `${nodo}/${dispositivo}` -> Map(alias -> nombre)
    this._porFuente = new Map();       // `${nodo}/${dispositivo}` -> Set(claves `${base}|${variable}`)
    this.topicos = this.nodos.flatMap((n) => [
      `spBv1.0/${this.grupo}/DDATA/${n}/+`, `spBv1.0/${this.grupo}/DBIRTH/${n}/+`, `spBv1.0/${this.grupo}/DDEATH/${n}/+`,
      `spBv1.0/${this.grupo}/NBIRTH/${n}`, `spBv1.0/${this.grupo}/NDEATH/${n}`,
    ]);
  }

  async _abrir() {
    const cliente = this.cliente = mqtt.connect(this.url, {
      ...this.opcionesTls, clientId: this.clientId, clean: true, reconnectPeriod: 0, connectTimeout: 10000,   // reconexión propia (exponencial)
    });
    await new Promise((ok, mal) => {
      cliente.once('connect', ok); cliente.once('error', mal); cliente.once('close', () => mal(new Error('MQTT cerrado')));
    });
    cliente.on('message', (topico, carga) => { try { this._mensaje(topico, carga); } catch (e) { this.ultimoError = e.message; } });
    cliente.on('close', () => this._perdida('conexión MQTT cerrada'));
    cliente.on('error', (e) => { this.ultimoError = e.message; });
    await new Promise((ok, mal) => cliente.subscribe(this.topicos, { qos: 0 }, (err, conc) => {
      if (err) return mal(err);
      const rechazado = conc?.find((g) => g.qos === 128);
      return rechazado ? mal(new Error(`suscripción rechazada: ${rechazado.topic}`)) : ok();
    }));
    this.nodosVivos.clear(); this.dispositivosVivos.clear();   // el estado se reconstruye con los NBIRTH/DBIRTH
  }

  async _cerrarRecursos() {
    const c = this.cliente; this.cliente = null;
    if (c) { c.removeAllListeners('close'); await new Promise((ok) => c.end(true, {}, ok)); }
  }

  _mensaje(topico, carga) {
    const [ns, grupo, tipo, nodo, dispositivo] = topico.split('/');
    if (ns !== 'spBv1.0' || grupo !== this.grupo) return;
    const clave = `${nodo}/${dispositivo}`;
    switch (tipo) {
      case 'NBIRTH': this.nodosVivos.set(nodo, true); break;
      case 'NDEATH':
        this.nodosVivos.set(nodo, false);
        for (const [k, set] of this._porFuente) if (k.startsWith(`${nodo}/`)) { this.dispositivosVivos.set(k, false); this._malas(set); }
        break;
      case 'DDEATH': this.dispositivosVivos.set(clave, false); this._malas(this._porFuente.get(clave)); break;
      case 'DBIRTH': this.dispositivosVivos.set(clave, true); this._datos(clave, dispositivo, spB.decodePayload(carga), true); break;
      case 'DDATA': this._datos(clave, dispositivo, spB.decodePayload(carga), false); break;
      default: break;   // NDATA/NCMD/DCMD/STATE: no se suscribe
    }
  }

  _malas(set) {
    if (!set) return;
    this._marcarMalas((u) => set.has(`${u.base}|${u.variable}`));
  }

  _datos(clave, dispositivo, payload, nacimiento) {
    let alias = this.alias.get(clave);
    if (nacimiento) { alias = new Map(); this.alias.set(clave, alias); this._porFuente.set(clave, this._porFuente.get(clave) || new Set()); }
    const tPayload = aNumero(payload.timestamp);
    for (const m of payload.metrics || []) {
      const alias_ = aNumero(m.alias);
      let nombre = m.name;
      if (nombre && alias_ !== undefined && alias_ !== null && nacimiento) alias.set(alias_, nombre);
      if (!nombre && alias_ !== undefined && alias_ !== null) nombre = alias?.get(alias_);
      if (!nombre) continue;
      const tag = [`${dispositivo}/${nombre}`, nombre].find((x) => this._conocido(x));
      if (!tag) { this.sinMapear.add(nombre); continue; }
      let valor = aNumero(m.value);
      const calidad = calidadMetrica(m);
      const t = aNumero(m.timestamp) ?? tPayload ?? this.now();   // sello de origen de la métrica
      if (typeof valor === 'string' && valor !== '' && Number.isFinite(Number(valor))) valor = Number(valor);
      if (typeof valor !== 'number' && typeof valor !== 'boolean') { this._ingerirMala(tag, t); }
      else this._ingerir(tag, valor, calidad, t);
      const r = this.mapeo.traducir('mqtt', tag, 0);
      if (r) (this._porFuente.get(clave) || this._porFuente.set(clave, new Set()).get(clave)).add(`${r.base}|${r.variable}`);
    }
  }

  _conocido(tag) { return this.mapeo.traducir('mqtt', tag, 0) !== null; }

  // ¿Está vivo el nodo/dispositivo? (NBIRTH/DBIRTH -> true, NDEATH/DDEATH -> false)
  vivo(nodo, dispositivo) {
    return dispositivo === undefined ? this.nodosVivos.get(nodo) === true : this.dispositivosVivos.get(`${nodo}/${dispositivo}`) === true;
  }
}
