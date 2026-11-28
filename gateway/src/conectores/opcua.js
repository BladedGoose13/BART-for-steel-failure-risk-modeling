// Conector OPC UA (node-opcua). SOLO LECTURA: crea sesión, UNA suscripción y un grupo de monitored items por base.
// Nunca usa write, call ni métodos que modifiquen nodos (una prueba lo verifica del lado del servidor).
//
// Configuración (config.opcua o la sección "opcua" de config/tags.*.json; las variables de entorno mandan):
//   endpoint (GATEWAY_OPCUA_ENDPOINT) · intervaloMuestreoMs (se acota a 1000–5000)
//   seguridad (GATEWAY_OPCUA_SEGURIDAD = None | Sign | SignAndEncrypt) · politica (GATEWAY_OPCUA_POLITICA = Basic256Sha256 ...)
//   Usuario/clave: GATEWAY_OPCUA_USUARIO, GATEWAY_OPCUA_CLAVE (anónimo si no existen).
//   Certificado de aplicación: GATEWAY_OPCUA_CERT y GATEWAY_OPCUA_LLAVE (rutas a archivos PEM).
import opcua from 'node-opcua';
import { ConectorReal } from './real.js';

const { OPCUAClient, ClientSubscription, ClientMonitoredItemGroup, AttributeIds, TimestampsToReturn, MessageSecurityMode, SecurityPolicy, UserTokenType } = opcua;

// StatusCode OPC UA: bits 31-30 = 00 Good, 01 Uncertain, 10/11 Bad
export function calidadOpcUa(statusCode) {
  const v = statusCode && typeof statusCode.value === 'number' ? statusCode.value : 0;
  const s = v >>> 30;
  return s === 0 ? 'good' : s === 1 ? 'uncertain' : 'bad';
}

export class ConectorOpcUa extends ConectorReal {
  constructor(config = {}) {
    super(config, 'opcua');
    const e = process.env;
    this.endpoint = e.GATEWAY_OPCUA_ENDPOINT || this.cfg.endpoint;
    if (!this.endpoint) throw new Error('OPC UA: falta endpoint (config.opcua.endpoint o GATEWAY_OPCUA_ENDPOINT)');
    this.muestreoMs = Math.min(5000, Math.max(1000, this.cfg.intervaloMuestreoMs ?? 2000));
    this.periodoEsperadoMs = config.periodoEsperadoMs || this.muestreoMs;
    this.seguridad = e.GATEWAY_OPCUA_SEGURIDAD || this.cfg.seguridad || 'None';
    this.politica = e.GATEWAY_OPCUA_POLITICA || this.cfg.politica || 'None';
    this.usuario = e.GATEWAY_OPCUA_USUARIO; this.clave = e.GATEWAY_OPCUA_CLAVE;
    this.certificado = e.GATEWAY_OPCUA_CERT; this.llave = e.GATEWAY_OPCUA_LLAVE;
    this.cliente = null; this.sesion = null; this.suscripcion = null; this.grupos = [];
  }

  async _abrir() {
    const opciones = {
      applicationName: 'Gateway Recocido (solo lectura)',
      connectionStrategy: { maxRetry: 0, initialDelay: 100, maxDelay: 1000 },   // la reconexión la hace ConectorReal
      securityMode: MessageSecurityMode[this.seguridad] ?? MessageSecurityMode.None,
      securityPolicy: SecurityPolicy[this.politica] ?? SecurityPolicy.None,
      endpointMustExist: false, keepSessionAlive: true,
    };
    if (this.certificado && this.llave) { opciones.certificateFile = this.certificado; opciones.privateKeyFile = this.llave; }
    const cliente = this.cliente = OPCUAClient.create(opciones);
    cliente.on('connection_lost', () => this._perdida('conexión OPC UA perdida'));
    cliente.on('close', () => this._perdida('conexión OPC UA cerrada'));
    await cliente.connect(this.endpoint);
    const identidad = this.usuario ? { type: UserTokenType.UserName, userName: this.usuario, password: this.clave ?? '' } : undefined;
    const sesion = this.sesion = await cliente.createSession(identidad);
    sesion.on('keepalive_failure', () => this._perdida('keepalive OPC UA falló'));
    sesion.on('session_closed', () => this._perdida('sesión OPC UA cerrada'));

    const sus = this.suscripcion = ClientSubscription.create(sesion, {
      requestedPublishingInterval: this.muestreoMs, requestedLifetimeCount: 120, requestedMaxKeepAliveCount: 10,
      maxNotificationsPerPublish: 1000, publishingEnabled: true, priority: 10,
    });
    sus.on('terminated', () => this._perdida('suscripción OPC UA terminada'));

    // un grupo (varios monitored items) por base
    const porBase = new Map();
    for (const e of this.mapeo.tags('opcua')) (porBase.get(e.base) || porBase.set(e.base, []).get(e.base)).push(e.tag);
    this.grupos = [];
    for (const tags of porBase.values()) {
      const g = ClientMonitoredItemGroup.create(sus,
        tags.map((nodeId) => ({ nodeId, attributeId: AttributeIds.Value })),
        { samplingInterval: this.muestreoMs, discardOldest: true, queueSize: 5 }, TimestampsToReturn.Both);
      g.on('changed', (item, dv, i) => this._cambio(tags[i], dv));
      this.grupos.push(g);
    }
  }

  _cambio(tag, dv) {
    const calidad = calidadOpcUa(dv.statusCode);
    const t = (dv.sourceTimestamp || dv.serverTimestamp)?.getTime() ?? this.now();   // sello de tiempo de ORIGEN
    let valor = dv.value?.value;
    if (typeof valor === 'bigint') valor = Number(valor);
    if (typeof valor !== 'number' && typeof valor !== 'boolean') { this._ingerirMala(tag, t); return; }
    this._ingerir(tag, valor, calidad, t);
  }

  async _cerrarRecursos() {
    const c = this.cliente, s = this.sesion, sus = this.suscripcion;
    this.cliente = this.sesion = this.suscripcion = null; this.grupos = [];
    try { await sus?.terminate(); } catch { /* ya caída */ }
    try { await s?.close(); } catch { /* ya caída */ }
    try { await c?.disconnect(); } catch { /* ya caída */ }
  }
}
