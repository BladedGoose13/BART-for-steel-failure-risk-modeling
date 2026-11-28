// Base común de los conectores REALES (OPC UA, MQTT Sparkplug B, PI Web API). SOLO LECTURA.
//   · Carga el mapeo de tags (config/tags.*.json) y traduce cada lectura con mapeo.js (incluye °F -> °C).
//   · Reconexión con espera exponencial (esperaInicialMs · 2^n, tope esperaMaxMs, con jitter opcional).
//   · Al perder la conexión, las últimas lecturas conocidas se re-emiten con calidad 'bad'.
// Credenciales: nunca en el repo; cada conector las lee de variables de entorno / rutas de archivo.

import { fileURLToPath } from 'node:url';
import { ConectorBase } from './interfaz.js';
import { crearMapeo, cargarConfigTags } from '../mapeo.js';

export const RUTA_TAGS_EJEMPLO = fileURLToPath(new URL('../../../config/tags.ejemplo.json', import.meta.url));

// Espera (ms) antes del intento n (n = 1, 2, ...). jitter en [0,1): fracción aleatoria que se resta.
export function esperaExponencial(n, { inicialMs = 1000, maxMs = 60000, jitter = 0, azar = Math.random } = {}) {
  const e = Math.min(maxMs, inicialMs * 2 ** Math.max(0, n - 1));
  return Math.round(e * (1 - jitter * azar()));
}

export class ConectorReal extends ConectorBase {
  constructor(config = {}, fuente) {
    super();
    this.fuente = fuente;
    this.reloj = config.reloj;
    const cfgTags = config.configTags || cargarConfigTags(config.rutaTags || process.env.GATEWAY_TAGS || RUTA_TAGS_EJEMPLO);
    this.configTags = cfgTags;
    this.mapeo = config.mapeo || crearMapeo(cfgTags);
    this.ejemplo = this.mapeo.ejemplo;
    // lo que el archivo de tags dice de esta fuente es el valor por omisión; la config explícita manda
    this.cfg = { ...(cfgTags[fuente] || {}), ...(config[fuente] || {}) };
    this.periodoEsperadoMs = config.periodoEsperadoMs || this.cfg.intervaloMuestreoMs || 2000;
    this.espera = { inicialMs: config.esperaInicialMs ?? 1000, maxMs: config.esperaMaxMs ?? 60000, jitter: config.jitter ?? 0.2 };
    this.intentos = 0;
    this.ultimoError = null;
    this.sinMapear = new Set();
    this._ultimo = new Map();       // `${base}|${variable}` -> { base, variable, valor, tag }
    this._timer = null;
    this._cerrado = true;
    this._cbEstado = [];
  }

  now() { return this.reloj ? this.reloj.ahora() : Date.now(); }
  alCambiarEstado(cb) { this._cbEstado.push(cb); }
  _estado(conectado) {
    if (this.conectado === conectado) return;
    this.conectado = conectado;
    if (!conectado) this._marcarMalas();
    for (const cb of this._cbEstado) cb(conectado);
  }

  bases() {
    return this.mapeo.bases().map((b) => ({ base: b.base, horno: b.horno, nave: b.nave, gas: b.gas, ciclo: null }));
  }

  // Punto único de entrada de lecturas crudas: tag de origen -> variable canónica.
  _ingerir(tag, valorCrudo, calidad, t) {
    let r;
    try { r = this.mapeo.traducir(this.fuente, tag, valorCrudo); }
    catch (e) { this.ultimoError = e.message; return false; }
    if (!r) { this.sinMapear.add(tag); return false; }
    if (typeof r.valor === 'number' && !Number.isFinite(r.valor)) { r.valor = null; calidad = 'bad'; }
    this._ultimo.set(`${r.base}|${r.variable}`, { base: r.base, variable: r.variable, valor: r.valor, tag });
    this.emitirLectura({ base: r.base, variable: r.variable, valor: r.valor, calidad, t: t ?? this.now() });
    return true;
  }

  // Lectura sin valor utilizable (p. ej. StatusCode malo sin dato): variable canónica con calidad 'bad'.
  _ingerirMala(tag, t) {
    const r = this.mapeo.traducir(this.fuente, tag, null);
    if (!r) { this.sinMapear.add(tag); return false; }
    this._ultimo.set(`${r.base}|${r.variable}`, { base: r.base, variable: r.variable, valor: null, tag });
    this.emitirLectura({ base: r.base, variable: r.variable, valor: null, calidad: 'bad', t: t ?? this.now() });
    return true;
  }

  // Re-emite como 'bad' las últimas lecturas conocidas (filtro opcional sobre la entrada).
  _marcarMalas(filtro = () => true, t = this.now()) {
    for (const u of this._ultimo.values()) {
      if (filtro(u)) this.emitirLectura({ base: u.base, variable: u.variable, valor: u.valor, calidad: 'bad', t });
    }
  }

  // conectar() lanza el primer intento SIN esperarlo (un origen caído o un DNS lento no debe frenar el arranque del
  // gateway) y nunca falla: si el origen está caído se reintenta con espera exponencial. Ver alCambiarEstado().
  async conectar() {
    this._cerrado = false;
    this._primero = this._intentar();
  }

  async _intentar() {
    if (this._cerrado) return;
    try {
      this.intentos++;
      await this._abrir();
      if (this._cerrado) return;
      this.intentos = 0; this.ultimoError = null;
      this._estado(true);
    } catch (e) {
      this.ultimoError = e?.message || String(e);
      await this._cerrarRecursos().catch(() => {});
      this._estado(false);
      this._reprogramar();
    }
  }

  // Los conectores llaman a _perdida() cuando detectan que se cayó la conexión.
  _perdida(motivo) {
    if (this._cerrado || this._timer || this._perdiendo) return;
    this._perdiendo = true; this.intentos = 0;
    if (motivo) this.ultimoError = String(motivo);
    this._estado(false);
    this._cerrarRecursos().catch(() => {}).finally(() => { this._perdiendo = false; this._reprogramar(); });
  }

  _reprogramar() {
    if (this._cerrado || this._timer) return;
    const ms = esperaExponencial(Math.max(1, this.intentos), this.espera);
    this._timer = setTimeout(() => { this._timer = null; this._intentar(); }, ms);
    this._timer.unref?.();
    this.proximaEsperaMs = ms;
  }

  async desconectar() {
    this._cerrado = true;
    clearTimeout(this._timer); this._timer = null;
    await this._cerrarRecursos().catch(() => {});
    this.conectado = false;
  }

  // A implementar por cada conector
  async _abrir() { throw new Error('no implementado'); }
  async _cerrarRecursos() {}
}
