// Conector SIMULADO (datos de demostración: cargas del PATIO, recetas y tags de EJEMPLO, nada de Ternium).
// N bases con ciclos escalonados; la T del gas sale de la receta (gas() del motor) con ruido de medición;
// fallas inyectadas; semilla fija. Todo se calcula a partir del reloj inyectado: con el mismo reloj y semilla
// la salida es idéntica (las pruebas avanzan un reloj manual).

import { gas, T_ENFRIAMIENTO, simular } from '../../../src/engine.js';
import { HORNOS, PATIO, pila, paraMotor } from '../../../src/furnace.js';
import { dosisRequerida } from '../../../src/model.js';
import { ConectorBase } from './interfaz.js';
import { crearRng } from '../rng.js';
import { iso } from '../reloj.js';

const H = 3600 * 1000;
const Q_ACTIVACION = 250;                       // kJ/mol, el mismo de src/app.jsx
const TIPOS_HORNO = ['h2', 'hnxAlta', 'hnx'];
const NAVES = 3;
const VENT_NOMINAL = 1480;                      // rpm (ejemplo)
const T_AMBIENTE = 30;
export const TIPOS_FALLA = ['termopar_abierto', 'dato_congelado', 'ventilador_detenido', 'h2_bajo', 'rocio_alto'];
const DURACION_FALLA = { termopar_abierto: 20, dato_congelado: 30, ventilador_detenido: 5, h2_bajo: 20, rocio_alto: 30 };   // min

// Tiempos del ciclo (horas desde el inicio). Ajustables; son de ejemplo.
const T_CAMPANA_INT = 0.5, T_PURGA = 0.75, T_CALENT = 1.0, T_DESCARGA_DEMORA = 0.5, T_HUECO = 1.0;

const redondear = (v, paso) => Math.round(v / paso) * paso;
const interp = (arr, f) => { const i = Math.min(Math.max(f, 0), arr.length - 1), a = Math.floor(i), b = Math.min(a + 1, arr.length - 1); return arr[a] + (arr[b] - arr[a]) * (i - a); };

export class ConectorSimulado extends ConectorBase {
  constructor({ reloj, nBases = 24, semilla = 42, periodoMs = 2000, fallas = true, probFalla = 0.25,
    estimaciones = true, maxPasosPorSondeo = 300, maxSimsPorSondeo = 2 } = {}) {
    super();
    if (!reloj) throw new Error('ConectorSimulado requiere un reloj');
    Object.assign(this, { reloj, nBases, semilla, periodoMs, fallas, probFalla, usarEstimaciones: estimaciones, maxPasosPorSondeo, maxSimsPorSondeo });
    this.periodoEsperadoMs = periodoMs;
    this.ejemplo = true;
    this._bases = [];
    this._simCache = new Map();
  }

  async conectar() {
    const t0 = this.reloj.ahora();
    this._bases = Array.from({ length: this.nBases }, (_, i) => this._crearBase(i, t0));
    await super.conectar();
  }

  // ---- generación determinista de ciclos ------------------------------------------------------
  _crearBase(i, t0) {
    const base = `B${String(i + 1).padStart(2, '0')}`;
    const b = {
      i, base, horno: TIPOS_HORNO[i % TIPOS_HORNO.length], nave: `Nave ${(i % NAVES) + 1}`,
      rng: crearRng(this.semilla + 1000 + i), manuales: [], ultimoPv: null, congelado: null, cacheCiclo: null,
    };
    b.gas = HORNOS[b.horno].gas;
    b.c = this._generarCiclo(b, 0, 0);
    // Escalonado: el primer ciclo ya va avanzado una fracción distinta en cada base
    const frac = ((i * 0.381966) % 1) * 0.97;
    b.c.inicio = t0 - frac * b.c.dur;
    b.nextT = Math.ceil(t0 / this.periodoMs) * this.periodoMs;
    b.iEv = b.c.eventos.filter((e) => b.c.inicio + e.h * H <= t0).length;   // no se reemiten los eventos pasados
    return b;
  }

  _generarCiclo(b, n, inicio) {
    const rng = crearRng(this.semilla * 7919 + b.i * 104729 + n * 1299709);
    const H_ = HORNOS[b.horno];
    let rollos;
    do {
      const k = 2 + Math.floor(rng.u() * 3);
      rollos = Array.from({ length: k }, () => ({ ...rng.elegir(PATIO) }));
      while (rollos.length > 2 && pila(rollos).altura > H_.alturaMax) rollos.pop();
    } while (pila(rollos).altura > H_.alturaMax);
    const receta = { Tsat: Math.round(rng.entre(650, 700) / 5) * 5, tSat: Math.round(rng.entre(10, 16)) };
    const params = paraMotor(rollos, b.horno, receta, Q_ACTIVACION);
    const tInicioSat = T_CALENT + H_.tRampa, tFinSat = tInicioSat + receta.tSat;
    const tFinCiclo = tFinSat + T_ENFRIAMIENTO, tDescarga = tFinCiclo + T_DESCARGA_DEMORA;
    const eventos = [
      { evento: 'carga_lista', h: 0 }, { evento: 'campana_interior_puesta', h: T_CAMPANA_INT }, { evento: 'purga', h: T_PURGA },
      { evento: 'campana_calentamiento_puesta', h: T_CALENT }, { evento: 'inicio_saturacion', h: tInicioSat },
      { evento: 'fin_saturacion', h: tFinSat }, { evento: 'campana_enfriamiento_puesta', h: tFinSat + 0.5 },
      { evento: 'fin_ciclo', h: tFinCiclo }, { evento: 'descarga', h: tDescarga },
    ];
    const carga = rollos.map((r, k) => ({
      posicion: k + 1, rollo: `M${String(100000 + Math.floor(rng.u() * 899999))}`, familia: r.familia, espesor: r.espesor,
      ancho: r.ancho, peso: r.peso, reduccion: r.reduccion, destino: r.sector,
    }));
    const fallas = [];
    if (this.fallas && rng.u() < this.probFalla) {
      const tipo = rng.elegir(TIPOS_FALLA);
      const desdeH = rng.entre(2, tInicioSat + receta.tSat * 0.8);
      fallas.push({ tipo, desde: desdeH * H, hasta: desdeH * H + DURACION_FALLA[tipo] * 60000, rel: true });
    }
    return {
      n, receta, rollos, carga, params, eventos, fallas, inicio, tInicioSat, tFinSat, tFinCiclo,
      dur: (tDescarga + T_HUECO) * H, id: null,
    };
  }

  _asignarId(b) {
    b.c.id ??= `C-${iso(b.c.inicio).slice(0, 10)}-${b.base}`;
    return b.c;
  }

  _faseDe(c, t) {
    const h = (t - c.inicio) / H;
    if (h < T_CALENT) return 'carga';
    if (h < c.tInicioSat) return 'calentamiento';
    if (h < c.tFinSat) return 'saturacion';
    if (h < c.tFinCiclo) return 'enfriamiento';
    return 'descarga';
  }

  _cicloInfo(b, t) {
    const c = this._asignarId(b);
    return { id: c.id, fase: this._faseDe(c, t), inicio: iso(c.inicio), receta: c.receta, carga: c.carga, t_horas: Math.max(0, (t - c.inicio) / H) };
  }

  // ---- API de conector -------------------------------------------------------------------------
  bases() {
    const t = this.reloj.ahora();
    return this._bases.map((b) => ({ base: b.base, horno: b.horno, nave: b.nave, gas: b.gas, ciclo: this._cicloInfo(b, t) }));
  }

  // Falla manual (pruebas / demostraciones): desde ahora por duracionMs
  inyectarFalla(base, tipo, duracionMs = DURACION_FALLA[tipo] * 60000) {
    if (!TIPOS_FALLA.includes(tipo)) throw new Error(`falla desconocida: ${tipo}`);
    const b = this._bases.find((x) => x.base === base);
    if (!b) throw new Error(`base desconocida: ${base}`);
    const t = this.reloj.ahora();
    b.manuales.push({ tipo, desde: t, hasta: t + duracionMs });
  }

  sondear() {
    const ahora = this.reloj.ahora();
    for (const b of this._bases) {
      let pasos = 0;
      if ((ahora - b.nextT) / this.periodoMs > this.maxPasosPorSondeo) b.nextT = Math.ceil((ahora - this.maxPasosPorSondeo * this.periodoMs) / this.periodoMs) * this.periodoMs;
      while (b.nextT <= ahora && pasos++ < this.maxPasosPorSondeo + 1) {
        this._muestrear(b, b.nextT);
        b.nextT += this.periodoMs;
      }
    }
  }

  _muestrear(b, t) {
    // 1) ciclo: pasar al siguiente si terminó y emitir los eventos que ya ocurrieron
    while (t >= b.c.inicio + b.c.dur) {
      b.c = this._generarCiclo(b, b.c.n + 1, b.c.inicio + b.c.dur);
      b.iEv = 0; b.congelado = null;
    }
    const c = this._asignarId(b);
    while (b.iEv < c.eventos.length && c.inicio + c.eventos[b.iEv].h * H <= t) {
      const e = c.eventos[b.iEv++];
      this.emitirEvento({
        base: b.base, horno: b.horno, t: c.inicio + e.h * H, evento: e.evento, ciclo: c.id, receta: c.receta,
        carga: c.carga, fase: this._faseDe(c, c.inicio + e.h * H + 1),
      });
    }
    const h = (t - c.inicio) / H;
    const tc = h - T_CALENT;                                   // horas desde que arranca el calentamiento
    const p = c.params[0];
    const sp = tc < 0 ? T_AMBIENTE : gas(tc, p);
    const pvReal = tc < 0 ? T_AMBIENTE : gas(Math.max(0, tc - 0.01), p);   // retardo ~36 s del lazo de medición

    // 2) fallas activas en t
    const activas = new Set();
    for (const f of [...c.fallas.map((x) => ({ ...x, desde: c.inicio + x.desde, hasta: c.inicio + x.hasta })), ...b.manuales]) {
      if (t >= f.desde && t < f.hasta) activas.add(f.tipo);
    }
    b.manuales = b.manuales.filter((f) => f.hasta > t);

    // 3) ruido: siempre las mismas extracciones, haya falla o no
    const n = [b.rng.normal(), b.rng.normal(), b.rng.normal(), b.rng.normal(), b.rng.normal()];
    const L = (variable, valor, calidad = 'good') => this.emitirLectura({ base: b.base, variable, valor, calidad, t });

    let pv = redondear(pvReal + 1.5 * n[0], 0.1);
    if (activas.has('dato_congelado')) { b.congelado ??= pv; pv = b.congelado; } else b.congelado = null;
    if (activas.has('termopar_abierto')) pv = 1370;            // el instrumento se va a escala alta
    const campanaPuesta = h >= T_CAMPANA_INT && h < c.tFinCiclo + 0.25;
    let rpm = campanaPuesta ? redondear(VENT_NOMINAL + 6 * n[2], 0.1) : 0;
    if (activas.has('ventilador_detenido')) rpm = 0;
    const purgado = h >= T_PURGA && h < c.tFinCiclo + T_DESCARGA_DEMORA;
    let h2 = purgado ? (b.gas === 'H2' ? Math.min(100, 99.5 + 0.15 * n[3]) : 5 + 0.1 * n[3]) : 0;
    if (activas.has('h2_bajo')) h2 = b.gas === 'H2' ? 60 + 0.3 * n[3] : 1 + 0.1 * n[3];
    let rocio = purgado ? -55 + 0.5 * n[4] : 10 + 0.5 * n[4];
    if (activas.has('rocio_alto')) rocio = -12 + 0.3 * n[4];

    L('T_gas_sp', redondear(sp, 0.5));
    L('T_gas_pv', pv);
    L('T_campana_int', redondear(pvReal - 3 + 1.2 * n[1], 0.1));
    L('vent_rpm', rpm);
    L('H2_pct', redondear(h2, 0.01));
    L('punto_rocio', redondear(rocio, 0.01));
    L('campana_calentamiento', h >= T_CALENT && h < c.tFinSat + 0.25);
    L('campana_enfriamiento', h >= c.tFinSat + 0.5 && h < c.tFinCiclo + 0.25);
  }

  // ---- gemelo simplificado ---------------------------------------------------------------------
  // LIMITACIÓN: usa la curva PLANEADA del gas (no la T medida) y una sola simulación por ciclo (cache),
  // en malla gruesa. Sirve para poblar T_frio/dosis/ETA en la demo; el gemelo con T medida va en el navegador.
  _simulacion(b) {
    const c = b.c, clave = `${b.base}|${c.n}`;
    let s = this._simCache.get(clave);
    if (!s) {
      if (this._simsEnSondeo >= this.maxSimsPorSondeo) return null;
      this._simsEnSondeo++;
      s = c.params.map((p) => simular(p, { Nr: 8, Nz: 8, dtCuadro: 0.25 }));
      this._simCache.set(clave, s);
      for (const k of this._simCache.keys()) if (this._simCache.size > this.nBases * 2) this._simCache.delete(k);
    }
    return s;
  }

  estimaciones() {
    if (!this.usarEstimaciones) return [];
    const t = this.reloj.ahora(), salida = [];
    this._simsEnSondeo = 0;
    for (const b of this._bases) {
      const c = b.c, tc = (t - c.inicio) / H - T_CALENT;
      if (tc < 0 || t >= c.inicio + c.tFinCiclo * H) continue;
      const sims = this._simulacion(b);
      if (!sims) continue;
      salida.push({
        base: b.base, t,
        rollos: sims.map((s, k) => {
          const f = tc / s.dtCuadro, r = c.rollos[k], req = dosisRequerida(r);
          const iEta = s.frio.D.findIndex((d) => d >= req);
          return {
            posicion: k + 1,
            T_frio: Math.round(interp(s.frio.T, f) * 10) / 10,
            dosis: Math.round(interp(s.frio.D, f) * 1000) / 1000,
            dosis_req: Math.round(req * 1000) / 1000,
            eta_dosis: iEta >= 0 ? iso(c.inicio + (T_CALENT + iEta * s.dtCuadro) * H) : null,
            p: null, p10: null, p90: null,   // el modelo de riesgo vive en el navegador (src/model.js)
          };
        }),
      });
    }
    return salida;
  }
}
