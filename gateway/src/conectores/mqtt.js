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
// Metadatos del ciclo (no son variables del mapeo): métricas string JSON `Ciclo/Id`, `Ciclo/Receta`, `Ciclo/Carga` y
// `Ciclo/Evento` de cada dispositivo (la base), ver tools/planta-virtual/README.md. Id/Receta/Carga salen en el DBIRTH y
// al cambiar de ciclo; Evento en cada evento. Un Evento con `reconstruido: true` (DBIRTH de un ciclo que ya venía en
// curso) solo fija la fase y el horno: NO emite un evento `ciclo` nuevo. Con eso `bases()` rellena `ciclo` para el
// estado_inicial con el mismo formato que el conector simulado: { id, fase, inicio, receta, carga, t_horas }.
//
// Configuración (config.mqtt o sección "mqtt" del archivo de tags): url, grupo, nodo (texto o lista).
//   Credenciales por entorno: GATEWAY_MQTT_URL, GATEWAY_MQTT_USUARIO, GATEWAY_MQTT_CLAVE, GATEWAY_MQTT_CA (ruta PEM),
//   GATEWAY_MQTT_CERT y GATEWAY_MQTT_LLAVE (rutas PEM, TLS mutuo), GATEWAY_MQTT_CLIENT_ID.
import { readFileSync } from 'node:fs';
import mqtt from 'mqtt';
import sparkplug from 'sparkplug-payload';
import { ConectorReal } from './real.js';

const spB = sparkplug.get('spBv1.0');

const PREFIJO_CICLO = 'Ciclo/';
const HORA = 3600 * 1000;

const aNumero = (x) => (x !== null && typeof x === 'object' && typeof x.toNumber === 'function' ? x.toNumber() : x);

// JSON dentro de una métrica string; undefined si no es JSON válido (el conector nunca se cae por un mensaje raro)
const leerJson = (texto) => { try { return JSON.parse(texto); } catch { return undefined; } };
// `Ciclo/Id` viaja como texto plano ("C-2026-11-28-B07") o como JSON string ("\"C-...\"")
const leerId = (texto) => { const x = texto.startsWith('"') ? leerJson(texto) : texto; return typeof x === 'string' && x ? x : undefined; };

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
    this.ciclos = new Map();           // base -> { id, receta, carga, fase, horno, inicio, vistos, espera } (metadatos del ciclo)
    // Un evento que llega antes que los metadatos de su ciclo (Id/Receta/Carga, que salen en el DBIRTH) espera hasta tenerlos
    // (con el refresco de 30 s de la planta virtual) o hasta esta espera; pasada, sale con receta y carga vacías.
    this.esperaMetadatosMs = config.esperaMetadatosMs ?? this.cfg.esperaMetadatosMs ?? 35000;
    this._basesMapeadas = new Set(this.mapeo.bases().map((b) => b.base));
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
    const ciclo = {};                   // métricas Ciclo/* de este mensaje (se procesan juntas, en orden fijo)
    for (const m of payload.metrics || []) {
      const alias_ = aNumero(m.alias);
      let nombre = m.name;
      if (nombre && alias_ !== undefined && alias_ !== null && nacimiento) alias.set(alias_, nombre);
      if (!nombre && alias_ !== undefined && alias_ !== null) nombre = alias?.get(alias_);
      if (!nombre) continue;
      if (nombre.startsWith(PREFIJO_CICLO)) { if (!m.isNull && typeof m.value === 'string') ciclo[nombre] = m.value; continue; }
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
    if (Object.keys(ciclo).length) this._ciclo(dispositivo, ciclo, tPayload);
  }

  // ---- metadatos del ciclo -----------------------------------------------------------------------------------
  _estadoCiclo(base) {
    let c = this.ciclos.get(base);
    if (!c) { c = { id: null, receta: null, carga: null, fase: null, horno: null, inicio: null, vistos: new Set(), espera: [] }; this.ciclos.set(base, c); }
    return c;
  }

  // m: { 'Ciclo/Id'?, 'Ciclo/Receta'?, 'Ciclo/Carga'?, 'Ciclo/Evento'? } (texto). Orden: Id, Receta, Carga, Evento.
  _ciclo(base, m, tPayload) {
    if (!this._basesMapeadas.has(base)) return;
    const c = this._estadoCiclo(base);
    const evento = m['Ciclo/Evento'] !== undefined ? leerJson(m['Ciclo/Evento']) : undefined;
    const ev = evento && typeof evento === 'object' && typeof evento.evento === 'string' ? evento : null;

    const id = m['Ciclo/Id'] !== undefined ? leerId(m['Ciclo/Id']) : ev?.ciclo;   // un evento de ciclo nuevo sin Id también lo anuncia
    if (typeof id === 'string' && id && id !== c.id) {
      Object.assign(c, { id, receta: null, carga: null, inicio: null }); c.vistos.clear();
    }
    if (m['Ciclo/Receta'] !== undefined) {
      const r = leerJson(m['Ciclo/Receta']);
      if (r && Number.isFinite(r.Tsat) && Number.isFinite(r.tSat)) c.receta = { Tsat: r.Tsat, tSat: r.tSat };
    }
    if (m['Ciclo/Carga'] !== undefined) {
      const k = leerJson(m['Ciclo/Carga']);
      if (Array.isArray(k)) c.carga = k;
    }
    if (c.espera.length) this._vaciarEspera(c);   // llegaron metadatos: salen los eventos retenidos
    if (!ev) return;

    const t = Date.parse(ev.t) || tPayload || this.now();
    if (typeof ev.fase === 'string') c.fase = ev.fase;
    if (typeof ev.horno === 'string') c.horno = ev.horno;
    if (ev.reconstruido === true) {      // nacimiento de un ciclo en curso: solo contexto, sin evento nuevo
      this.emitirEstadoBase({ base, fase: c.fase, horno: c.horno ?? undefined, gas: this._gasDe(base), t });
      return;
    }
    const clave = `${ev.ciclo ?? c.id}|${ev.evento}`;
    if (c.vistos.has(clave)) return;      // el mismo evento repetido (reenvío) no se emite dos veces
    c.vistos.add(clave);
    if (ev.evento === 'carga_lista') c.inicio = t;
    c.espera.push({ base, t, evento: ev.evento, ciclo: ev.ciclo ?? c.id, fase: c.fase, llegada: this.now() });
    this._vaciarEspera(c);
  }

  // Emite, en orden, los eventos cuyo ciclo ya tiene receta y carga (o que esperaron demasiado).
  _vaciarEspera(c) {
    const ahora = this.now();
    while (c.espera.length) {
      const e = c.espera[0];
      const completo = c.id === e.ciclo && c.receta && c.carga;
      if (!completo && ahora - e.llegada < this.esperaMetadatosMs) break;
      c.espera.shift();
      const mismo = c.id === e.ciclo;
      this.emitirEvento({
        base: e.base, horno: c.horno ?? this._hornoDe(e.base), t: e.t, evento: e.evento, ciclo: e.ciclo,
        receta: mismo ? c.receta : null, carga: mismo ? (c.carga ?? []) : [], fase: e.fase,
      });
    }
  }

  sondear() { for (const c of this.ciclos.values()) if (c.espera.length) this._vaciarEspera(c); }

  _base(base) { return this.mapeo.bases().find((b) => b.base === base); }
  _hornoDe(base) { return this._base(base)?.horno; }
  _gasDe(base) { return this._base(base)?.gas; }

  // Mapeo + ciclo vigente (para el estado_inicial): mismo formato que el conector simulado.
  bases() {
    const ahora = this.now();
    return super.bases().map((b) => {
      const c = this.ciclos.get(b.base);
      if (!c || !c.id) return b;
      return {
        ...b, horno: c.horno || b.horno,
        ciclo: {
          id: c.id, fase: c.fase, inicio: c.inicio ? new Date(c.inicio).toISOString() : null,
          receta: c.receta, carga: c.carga ?? [], t_horas: c.inicio ? Math.max(0, (ahora - c.inicio) / HORA) : null,
        },
      };
    });
  }

  _conocido(tag) { return this.mapeo.traducir('mqtt', tag, 0) !== null; }

  // ¿Está vivo el nodo/dispositivo? (NBIRTH/DBIRTH -> true, NDEATH/DDEATH -> false)
  vivo(nodo, dispositivo) {
    return dispositivo === undefined ? this.nodosVivos.get(nodo) === true : this.dispositivosVivos.get(`${nodo}/${dispositivo}`) === true;
  }
}
