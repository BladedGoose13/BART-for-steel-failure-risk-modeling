// Conector PI Web API (AVEVA PI). SOLO LECTURA vía channels (WebSocket):
//   modo 'streamsets' (omisión): UN socket  wss://<host>/piwebapi/streamsets/channel?webId=A&webId=B...
//   modo 'stream':               un socket por tag  wss://<host>/piwebapi/streams/{webId}/channel
// El socket es solo de recepción: el conector NUNCA envía nada por él. Las únicas peticiones HTTP son GET de lectura,
// y solo para RESOLVER webIds cuando el mapeo trae una ruta de PI (empieza con "\\" o "pi:"): GET /points?path= y, si no,
// GET /attributes?path=. NO se hace ningún POST (no se usa el endpoint /streamsets/channel por POST ni /batch).
//
// Mapeo: campo "piwebapi" de cada variable en config/tags.*.json = WebId, o ruta de PI a resolver.
// Configuración (config.piwebapi o sección "piwebapi" del archivo de tags): url (https://host/piwebapi), modo.
//   Autenticación por entorno (nunca en el repo):
//     GATEWAY_PI_URL · GATEWAY_PI_TOKEN (+ GATEWAY_PI_ESQUEMA = Bearer (omisión) | Negotiate, para token Kerberos/OIDC)
//     o GATEWAY_PI_USUARIO + GATEWAY_PI_CLAVE (Basic) · GATEWAY_PI_CA (ruta PEM de la CA interna) ·
//     GATEWAY_PI_VERIFICAR_TLS=0 solo para pruebas locales.
// Mensajes del channel: { Items: [{ WebId, Items: [{ Timestamp, Value, Good, Questionable, Substituted }] }] } (streamsets)
//                       { Events | Items: [{ Timestamp, Value, Good, ... }] }                               (stream)
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { ConectorReal } from './real.js';

const esRuta = (tag) => tag.startsWith('\\\\') || tag.startsWith('pi:');

// Calidad de un evento PI: Good=false -> bad; Questionable/Substituted -> uncertain; si no, good.
export function calidadPi(ev) {
  if (ev.Good === false) return 'bad';
  if (ev.Questionable === true || ev.Substituted === true) return 'uncertain';
  return 'good';
}

export class ConectorPi extends ConectorReal {
  constructor(config = {}) {
    super(config, 'piwebapi');
    const e = process.env;
    this.url = (e.GATEWAY_PI_URL || this.cfg.url || '').replace(/\/+$/, '');
    if (!this.url) throw new Error('PI Web API: falta url (config.piwebapi.url o GATEWAY_PI_URL)');
    this.modo = this.cfg.modo || 'streamsets';
    this.encabezados = {};
    if (e.GATEWAY_PI_TOKEN) this.encabezados.Authorization = `${e.GATEWAY_PI_ESQUEMA || 'Bearer'} ${e.GATEWAY_PI_TOKEN}`;
    else if (e.GATEWAY_PI_USUARIO) this.encabezados.Authorization = `Basic ${Buffer.from(`${e.GATEWAY_PI_USUARIO}:${e.GATEWAY_PI_CLAVE ?? ''}`).toString('base64')}`;
    this.ca = e.GATEWAY_PI_CA ? readFileSync(e.GATEWAY_PI_CA) : undefined;
    this.rechazarTlsInvalido = e.GATEWAY_PI_VERIFICAR_TLS !== '0';
    this.webIds = new Map();       // webId -> tag del mapeo
    this.sockets = [];
    this.fetch = config.fetch || globalThis.fetch;
  }

  _opcionesWs() { return { headers: this.encabezados, ca: this.ca, rejectUnauthorized: this.rechazarTlsInvalido, handshakeTimeout: 10000 }; }
  _opcionesHttp() { return { method: 'GET', headers: { ...this.encabezados, Accept: 'application/json' } }; }

  async _resolver(tag) {
    if (!esRuta(tag)) return tag;
    const ruta = encodeURIComponent(tag.startsWith('pi:') ? tag.slice(3) : tag);
    for (const recurso of ['points', 'attributes']) {
      const r = await this.fetch(`${this.url}/${recurso}?path=${ruta}&selectedFields=WebId`, this._opcionesHttp());
      if (r.ok) { const j = await r.json(); if (j.WebId) return j.WebId; }
    }
    throw new Error(`PI Web API: no se pudo resolver ${tag}`);
  }

  async _abrir() {
    this.webIds = new Map();
    for (const e of this.mapeo.tags('piwebapi')) this.webIds.set(await this._resolver(e.tag), e.tag);
    const base = this.url.replace(/^http/, 'ws');
    const urls = this.modo === 'stream'
      ? [...this.webIds.keys()].map((w) => ({ url: `${base}/streams/${encodeURIComponent(w)}/channel`, webId: w }))
      : [{ url: `${base}/streamsets/channel?${[...this.webIds.keys()].map((w) => `webId=${encodeURIComponent(w)}`).join('&')}` }];
    await Promise.all(urls.map((u) => this._abrirSocket(u)));
  }

  _abrirSocket({ url, webId }) {
    return new Promise((ok, mal) => {
      const ws = new WebSocket(url, this._opcionesWs());
      this.sockets.push(ws);
      let abierto = false;
      ws.on('open', () => { abierto = true; ok(); });
      ws.on('message', (d) => { try { this._mensaje(JSON.parse(d.toString()), webId); } catch (e) { this.ultimoError = e.message; } });
      ws.on('error', (e) => { this.ultimoError = e.message; if (!abierto) mal(e); });
      ws.on('unexpected-response', (req, res) => { mal(new Error(`PI Web API: HTTP ${res.statusCode}`)); });
      ws.on('close', () => { if (abierto) this._perdida('channel PI cerrado'); else mal(new Error('channel PI cerrado')); });
    });
  }

  _mensaje(msg, webIdSocket) {
    // streamsets: Items[{WebId, Items:[eventos]}] · stream: Events[...] o Items[eventos]
    if (webIdSocket) this._eventos(webIdSocket, msg.Events || msg.Items || []);
    else for (const s of msg.Items || []) this._eventos(s.WebId, s.Items || s.Events || []);
  }

  _eventos(webId, eventos) {
    const tag = this.webIds.get(webId);
    if (!tag) return;
    for (const ev of eventos) {
      const t = Date.parse(ev.Timestamp);                       // sello de tiempo de ORIGEN
      let v = ev.Value;
      if (v !== null && typeof v === 'object') v = ev.Good === false ? null : (v.Value ?? v.Name);   // estado digital
      if (typeof v === 'string' && v !== '' && Number.isFinite(Number(v))) v = Number(v);
      const calidad = calidadPi(ev);
      if ((typeof v !== 'number' && typeof v !== 'boolean') || Number.isNaN(t)) {
        if (typeof v === 'string') this._ingerirMala(tag, Number.isNaN(t) ? undefined : t);   // p. ej. "Bad Input", "Pt Created"
        continue;
      }
      this._ingerir(tag, v, calidad, Number.isNaN(t) ? undefined : t);
    }
  }

  async _cerrarRecursos() {
    const s = this.sockets; this.sockets = [];
    for (const ws of s) { ws.removeAllListeners('close'); ws.on('error', () => {}); try { ws.terminate(); } catch { /* ya cerrado */ } }
  }
}
