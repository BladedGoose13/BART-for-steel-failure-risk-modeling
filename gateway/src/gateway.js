// Núcleo del gateway: conector -> normalizador -> (almacén + mensajes del contrato de docs/02).
// No sabe de red: publica mensajes JSON-serializables a los suscriptores (el servidor WebSocket).
// Todo avanza en paso(), que llama el temporizador en producción y las pruebas a mano con un reloj manual.

import { Normalizador } from './normalizador.js';
import { crearAlmacenMemoria } from './almacen.js';
import { iso } from './reloj.js';

export class Gateway {
  constructor({ conector, reloj, almacen = crearAlmacenMemoria(), normalizador, gemelo = null, latidoMs = 5000, muestrasMs = 1000, estimacionMs = 60000, refrescoMs = 0 }) {
    this.conector = conector; this.reloj = reloj; this.almacen = almacen;
    this.gemelo = gemelo;            // si existe, calcula las estimaciones con la T medida (src/gemelo.js)
    this.latidoMs = latidoMs; this.muestrasMs = muestrasMs; this.estimacionMs = estimacionMs;
    // refrescoMs > 0: cada tanto se vuelven a publicar en `muestras` los valores que no han llegado (OPC UA solo reporta
    // CAMBIOS: una consigna o un cero legítimo no emiten nada y la app los vería como datos viejos). La calidad vigente
    // (uncertain si el normalizador los marcó congelados) viaja con ellos; no se vuelven a guardar en el historial.
    this.refrescoMs = refrescoMs; this.ultimaPub = new Map();
    this.suscriptores = new Set();
    this.subsCampo = new Set();
    this.valores = new Map();        // base -> { variable: { v, q } }
    this.alarmasActivas = new Map(); // `${base}|${codigo}|${variable}` -> mensaje de alarma
    this.pendientes = new Map();     // base -> { variable: { v, q } } desde el último vaciado
    this.tPendiente = new Map();
    this.ultimo = { latido: reloj.ahora(), muestras: reloj.ahora(), estimacion: reloj.ahora() };
    this.norm = normalizador || new Normalizador({
      reglas: conector.periodoEsperadoMs ? { periodoEsperadoMs: conector.periodoEsperadoMs } : {},
    });
    this.norm.alAlarma = (a) => this._alarma(a);
    this.timer = null;
  }

  suscribir(cb) { this.suscriptores.add(cb); return () => this.suscriptores.delete(cb); }
  // cb(bases): tras cada paso del gemelo, con las bases cuyo campo cambió. campo(base, opciones): el mensaje `campo` o null.
  suscribirCampos(cb) { this.subsCampo.add(cb); return () => this.subsCampo.delete(cb); }
  campo(base, opciones = {}) { return this.gemelo?.campo ? this.gemelo.campo(base, { periodoS: this.estimacionMs / 1000, ...opciones }) : null; }
  _publicar(msg) { for (const cb of this.suscriptores) cb(msg); }

  async iniciar({ intervaloMs = 0 } = {}) {
    this.conector.alRecibir((l) => this._lectura(l));
    this.conector.alEvento((e) => this._evento(e));
    this.conector.alEstadoBase?.((e) => this.norm.fijarBase(e.base, { fase: e.fase, gas: e.gas, horno: e.horno }, e.t ?? this.reloj.ahora()));
    await this.conector.conectar();
    const t = this.reloj.ahora();
    for (const b of this.conector.bases()) this.norm.fijarBase(b.base, { fase: b.ciclo?.fase, gas: b.gas, horno: b.horno }, t);
    if (intervaloMs > 0) { this.timer = setInterval(() => this.paso(), intervaloMs); this.timer.unref?.(); }
  }

  async detener() {
    if (this.timer) clearInterval(this.timer);
    await this.conector.desconectar();
  }

  // Ingesta HTTP (POST /ingesta): lecturas ya validadas, con origen `ingesta`; mismo normalizador y almacén que las demás.
  ingerir(lecturas) { for (const l of lecturas) this._lectura({ ...l, origen: 'ingesta' }); }

  conoceBase(base) {
    this._basesConocidas ??= new Set(this.conector.bases().map((b) => b.base));
    return this._basesConocidas.has(base);
  }

  _lectura(l) {
    const n = this.norm.procesar(l);
    this._registrar(n);
  }

  _registrar(n) {
    this.almacen.guardar(n);
    this.gemelo?.lectura(n);
    const dato = { v: n.valor, q: n.calidad };
    (this.valores.get(n.base) || this.valores.set(n.base, {}).get(n.base))[n.variable] = dato;
    (this.pendientes.get(n.base) || this.pendientes.set(n.base, {}).get(n.base))[n.variable] = dato;
    this.tPendiente.set(n.base, Math.max(this.tPendiente.get(n.base) || 0, n.t));
  }

  _evento(e) {
    this.norm.fijarBase(e.base, { fase: e.fase, gas: undefined }, e.t);
    this._publicar({ tipo: 'ciclo', base: e.base, t: iso(e.t), evento: e.evento, ciclo: e.ciclo, ...(e.fase ? { fase: e.fase } : {}), receta: e.receta, carga: e.carga });
  }

  _alarma(a) {
    const msg = { tipo: 'alarma', base: a.base, t: iso(a.t), codigo: a.codigo, severidad: a.severidad, variable: a.variable, mensaje: a.mensaje, activa: a.activa };
    const clave = `${a.base}|${a.codigo}|${a.variable || ''}`;
    if (a.activa) this.alarmasActivas.set(clave, msg); else this.alarmasActivas.delete(clave);
    this._publicar(msg);
  }

  _refrescar(ahora) {
    for (const [base, valores] of this.valores) {
      for (const [variable, dato] of Object.entries(valores)) {
        if (ahora - (this.ultimaPub.get(`${base}|${variable}`) ?? 0) < this.refrescoMs) continue;
        const pend = this.pendientes.get(base) || this.pendientes.set(base, {}).get(base);
        if (!(variable in pend)) { pend[variable] = dato; this.tPendiente.set(base, Math.max(this.tPendiente.get(base) || 0, ahora)); }
      }
    }
  }

  vaciarMuestras() {
    if (this.refrescoMs > 0) this._refrescar(this.reloj.ahora());
    for (const [base, valores] of this.pendientes) {
      const ahora = this.reloj.ahora();
      for (const variable of Object.keys(valores)) this.ultimaPub.set(`${base}|${variable}`, ahora);
      this._publicar({ tipo: 'muestras', base, t: iso(this.tPendiente.get(base)), valores });
    }
    this.pendientes = new Map(); this.tPendiente = new Map();
  }

  estadoInicial() {
    return {
      tipo: 'estado_inicial', t: iso(this.reloj.ahora()),
      bases: this.conector.bases().map((b) => ({
        base: b.base, horno: b.horno, nave: b.nave, ciclo: b.ciclo, valores: { ...(this.valores.get(b.base) || {}) },
        alarmas: [...this.alarmasActivas.values()].filter((a) => a.base === b.base).map(({ codigo, severidad, variable, mensaje, t }) => ({ codigo, severidad, variable, mensaje, t })),
      })),
    };
  }

  paso() {
    const ahora = this.reloj.ahora();
    this.conector.sondear();
    for (const l of this.norm.revisar(ahora)) this._registrar(l);
    if (ahora - this.ultimo.muestras >= this.muestrasMs) { this.vaciarMuestras(); this.ultimo.muestras = ahora; }
    if (ahora - this.ultimo.estimacion >= this.estimacionMs) {
      this.ultimo.estimacion = ahora;
      const estimaciones = this.gemelo ? this.gemelo.estimaciones(ahora, this.conector.bases()) : this.conector.estimaciones();
      for (const e of estimaciones) {
        this._publicar({
          tipo: 'estimacion', base: e.base, t: iso(e.t), rollos: e.rollos,
          ...(e.degradada === undefined ? {} : { degradada: e.degradada, motivo: e.motivo ?? null, causa: e.causa ?? null, fuente_T: e.fuente_T ?? null }),
          ...(Number.isFinite(e.t_proceso) ? { t_proceso: e.t_proceso } : {}), ...(Number.isFinite(e.factor_h) ? { factor_h: e.factor_h } : {}),
          ...(e.ejemplo ? { ejemplo: true } : {}),
        });
      }
      // Campo del gemelo para el 3D: el servidor lo manda solo a quien observa cada base (mensaje `ver` de la app)
      if (this.gemelo?.campo) { const bases = estimaciones.map((e) => e.base); for (const cb of this.subsCampo) cb(bases); }
    }
    if (ahora - this.ultimo.latido >= this.latidoMs) { this.ultimo.latido = ahora; this._publicar({ tipo: 'latido', t: iso(ahora) }); }
  }
}
