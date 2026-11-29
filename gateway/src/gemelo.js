// Gemelo digital del gateway: por cada base activa corre el motor térmico r–z (src/engine.js, el mismo del navegador y
// de la planta virtual) con la TEMPERATURA MEDIDA del gas como condición de frontera, y con la dosis estimada del punto
// frío de cada rollo calcula, con el modelo de propiedades de src/model.js (evaluar), la probabilidad p de salir de
// especificación y los percentiles p10/p90 del posterior. Emite el mensaje `estimacion` del contrato (docs/02).
//
// ⚠ EJEMPLO / DEMOSTRACIÓN: el modelo de propiedades de src/model.js es el JMAK de demostración (no el BART entrenado)
//   y las especificaciones por destino y los costos son de ejemplo. Los números de p/p10/p90 NO son de Ternium.
//
// Entradas: lectura(n) con cada lectura normalizada (T_gas_pv, T_campana_int, T_carga) y estimaciones(ahora, bases) con
// el ciclo de cada base (id, fase, receta, carga) tal como lo entrega conector.bases().
//
// Tiempo: el motor avanza en tiempo de planta. Con una planta real la velocidad es 1; la planta virtual corre x60 (por
// defecto), y los sellos de tiempo que publica son de reloj real, así que la velocidad se configura
// (GATEWAY_PLANTA_VELOCIDAD) y debe coincidir con la de la planta.
//
// Arranque en caliente: si el gateway empieza a ver un ciclo que ya estaba en curso, la historia anterior se reconstruye con
// la curva PLANEADA hasta el punto que indica la T medida y la fase (en saturación se supone que acaba de empezar:
// prudente, la dosis queda subestimada) y la estimación sale marcada `degradada` con su motivo (y su `causa`, un código).
//
// Ventilador: con `vent_rpm` bueno el h de las caras es h_nom · factorHVentilador(rpm) (src/ventilador.js, la MISMA función
// de la planta virtual): (rpm/rpm_nom)^0.8 por Dittus–Boelter con caudal ∝ rpm, con piso de convección natural; rpm_nom y
// el piso son EJEMPLO (config/ventilador.json). Sin la señal del ventilador se usa el h nominal. Con la circulación
// reducida (factor < umbralReducido) la T de retorno del gas (T_gas_pv, en la base) ya no representa el gas que baña la
// carga: la frontera pasa a T_campana_int (lado de la alimentación) si está buena. Sin rpm, la frontera sigue siendo
// T_gas_pv con h nominal: si la T de retorno ya refleja la falla (como en la planta virtual), el gemelo la ve igual.
//
// Campo para el 3D (mensaje `campo`, src/campovivo.js): de cada base activa se guarda una historia de rejillas r–z
// reducidas (T y dosis por celda, un cuadro por media hora de proceso, a lo más CAMPO.maxCuadros) que el servidor
// manda SOLO a los clientes que observan esa base.
import { crearGemelo, gas, T0 } from '../../src/engine.js';
import { HORNOS, PATIO, paraMotor } from '../../src/furnace.js';
import { evaluar, dosisRequerida, SECTORES } from '../../src/model.js';
import { CAMPO, agregarCuadro } from '../../src/campovivo.js';
import { VENTILADOR, configVentilador, factorHVentilador, circulacionReducida } from '../../src/ventilador.js';
import { iso } from './reloj.js';

export const Q_ACTIVACION = 250;                 // kJ/mol (ejemplo; el mismo de src/app.jsx y del simulado)
export const MALLA = { Nr: 8, Nz: 8 };           // más gruesa que la del simulador: corre para 24 bases (como la demo del navegador)
const T_FIN_GAS = 40;                            // °C, hacia donde enfría el gas en el motor (src/engine.js)
const T_ENFRIAMIENTO_H = 12;                     // h, como T_ENFRIAMIENTO del motor
const FASES_ACTIVAS = ['calentamiento', 'saturacion', 'enfriamiento'];
const PASO_RECONSTRUIR_S = 120;
const DIAM_INT_DEFECTO = 508;                    // mm, ojo típico del patio de ejemplo si el rollo no es de PATIO

const r = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const sig3 = (v) => (v < 1e-4 ? 0 : Number(v.toPrecision(3)));   // dosis: 3 cifras (debajo de 1e-4 h-eq no se ve en el mapa)
const acotar = (v, a, b) => Math.min(b, Math.max(a, v));

// El Excel de Ternium trae el diámetro interior; el mensaje `ciclo` no. Si el rollo es de los del patio de ejemplo se toma de ahí.
export function diamIntDe(rollo) {
  const p = PATIO.find((x) => x.familia === rollo.familia && x.espesor === rollo.espesor && x.ancho === rollo.ancho && x.peso === rollo.peso);
  return rollo.diamInt ?? p?.diamInt ?? DIAM_INT_DEFECTO;
}

export class GemeloGateway {
  // velocidad: factor de tiempo de la planta (1 = real). fuenteT: variable preferida para la frontera.
  // ventilador: configuración de h(rpm) (src/ventilador.js; el gateway la lee de config/ventilador.json, EJEMPLO)
  constructor({ velocidad = 60, malla = MALLA, fuenteT = 'T_gas_pv', maxAvanceMs = 10 * 60 * 1000, edadMaxCargaMs = 30000, Q = Q_ACTIVACION,
    ventilador = VENTILADOR } = {}) {
    if (!(velocidad > 0)) throw new Error('GemeloGateway: velocidad debe ser mayor que 0');
    if (!['T_gas_pv', 'T_campana_int'].includes(fuenteT)) throw new Error('GemeloGateway: fuenteT debe ser T_gas_pv o T_campana_int');
    Object.assign(this, { velocidad, malla, fuenteT, maxAvanceMs, edadMaxCargaMs, Q, ventilador: configVentilador(ventilador) });
    this.medidas = new Map();   // base -> { T_gas_pv: { v, q, t, nuevas: [v...] }, T_campana_int: ..., T_carga: ... }
    this.bases = new Map();     // base -> estado del ciclo en curso
  }

  // ---- entradas -----------------------------------------------------------------------------------------------
  lectura(n) {
    if (!['T_gas_pv', 'T_campana_int', 'T_carga', 'vent_rpm'].includes(n.variable)) return;
    let m = this.medidas.get(n.base);
    if (!m) { m = {}; this.medidas.set(n.base, m); }
    const x = m[n.variable] || (m[n.variable] = { v: null, q: 'bad', t: 0, nuevas: [] });
    const bueno = typeof n.valor === 'number' && Number.isFinite(n.valor);
    x.q = bueno ? n.calidad : 'bad'; x.t = n.t;
    if (bueno) { x.v = n.valor; if (n.calidad === 'good') x.nuevas.push(n.valor); }
  }

  // T que se usa como frontera en este paso: { T, variable } o null si no hay ninguna medida buena.
  // Prefiere `fuenteT` (con la circulación reducida, T_campana_int); si no está buena, la otra. Promedia las lecturas nuevas
  // desde el paso anterior.
  _medida(base, reducida = false) {
    const m = this.medidas.get(base);
    if (!m) return null;
    const pref = reducida ? 'T_campana_int' : this.fuenteT, otra = pref === 'T_gas_pv' ? 'T_campana_int' : 'T_gas_pv';
    for (const variable of [pref, otra]) {
      const x = m[variable];
      if (!x || x.q !== 'good' || !Number.isFinite(x.v)) continue;
      const T = x.nuevas.length ? x.nuevas.reduce((a, b) => a + b, 0) / x.nuevas.length : x.v;
      return { T, variable };
    }
    return null;
  }

  // Factor del h por el ventilador: { f, rpm, sinDato }. Sin la señal (fuente que no la trae) el h es el nominal; con la
  // señal no buena se conservan el último factor y las últimas rpm y la estimación se marca degradada.
  _factorH(base, b) {
    const x = this.medidas.get(base)?.vent_rpm;
    if (!x) return { f: b.factorH, rpm: b.rpm, sinDato: false };
    if (x.q !== 'good' || !Number.isFinite(x.v)) return { f: b.factorH, rpm: b.rpm, sinDato: true };
    return { f: factorHVentilador(x.v, this.ventilador), rpm: x.v, sinDato: false };
  }

  // ---- estado de un ciclo -------------------------------------------------------------------------------------
  _nuevo(ci, horno, ahora) {
    const rollos = ci.carga.map((c) => ({ ...c, diamInt: diamIntDe(c) }));
    const params = paraMotor(rollos, horno, ci.receta, this.Q);
    return {
      id: ci.id, horno, receta: ci.receta, carga: ci.carga, params,
      gemelos: params.map((p) => crearGemelo(p, undefined, this.malla)),
      creadoEnFase: ci.fase, activo: false, caliente: false, tUlt: ahora, prevD: null, finalEmitido: false, ultimaT: null,
      factorH: 1, rpm: null, historia: [], ultima: null,
    };
  }

  // Reconstruye la historia con la curva planeada hasta donde indican la fase y la T medida (arranque en caliente)
  _reconstruir(b, fase, T) {
    const p = b.params[0], { Tsat, tSat, tRampa, tauEnf } = p;
    let tProc;
    if (fase === 'calentamiento') tProc = acotar((T - T0) / (Tsat - T0), 0, 1) * tRampa;
    else if (fase === 'saturacion') tProc = tRampa;     // supuesto prudente: la saturación acaba de empezar
    else {
      const x = (T - T_FIN_GAS) / (Tsat - T_FIN_GAS);
      tProc = tRampa + tSat + (x > 0 ? Math.min(T_ENFRIAMIENTO_H, -(tauEnf || 6) * Math.log(Math.min(1, x))) : T_ENFRIAMIENTO_H);
    }
    this._cuadro(b, gas(0, p), true);
    for (let s = 0; s < tProc * 3600 - 1e-9; s += PASO_RECONSTRUIR_S) {
      const dt = Math.min(PASO_RECONSTRUIR_S, tProc * 3600 - s), g = gas((s + dt / 2) / 3600, p);
      for (const gm of b.gemelos) gm.avanzar(dt, g);
      this._cuadro(b, g, true);
    }
  }

  // Cuadro de la historia del campo (rejilla reducida de cada rollo en este instante del proceso)
  _cuadro(b, Tgas, reconstruido = false) {
    const c = {
      t_proceso: b.gemelos[0].estado().t / 3600, T_gas: Tgas, factor_h: b.factorH, vent_rpm: reconstruido ? null : b.rpm, reconstruido,
      rollos: b.gemelos.map((gm, k) => ({ posicion: b.carga[k].posicion, T: Float32Array.from(gm.T), D: Float32Array.from(gm.D) }))
        .sort((x, y) => x.posicion - y.posicion).slice(0, CAMPO.maxRollos),   // la app dibuja a lo más 4 (los de abajo)
    };
    agregarCuadro(b.historia, c);
  }

  // ---- estimaciones --------------------------------------------------------------------------------------------
  // bases: conector.bases() -> [{ base, horno, ciclo: { id, fase, receta, carga } | null }]
  // Devuelve [{ base, t, rollos, degradada, motivo, fuente_T, ejemplo }] para las bases con ciclo activo.
  estimaciones(ahora, bases) {
    const salida = [];
    for (const info of bases) {
      const ci = info.ciclo;
      const fase = ci?.fase;
      if (!ci || !ci.id || !ci.receta || !ci.carga?.length || !fase) continue;
      if (!HORNOS[info.horno]) continue;
      let b = this.bases.get(info.base);
      if (!b || b.id !== ci.id) {
        try { b = this._nuevo(ci, info.horno, ahora); } catch { continue; }
        this.bases.set(info.base, b);
      }
      const activa = FASES_ACTIVAS.includes(fase);
      if (!activa && !(fase === 'descarga' && b.activo && !b.finalEmitido)) { this._limpiar(info.base); continue; }
      const fh = this._factorH(info.base, b);
      const med = this._medida(info.base, circulacionReducida(fh.f, this.ventilador));
      if (med) b.ultimaT = med;

      let degradada = false, motivo = null, causa = null;
      let Tusada;
      if (!b.activo) {
        if (!med) continue;                                 // aún no hay medida buena para arrancar
        b.activo = true; b.tUlt = ahora; b.factorH = fh.f; b.rpm = fh.rpm;
        if (b.creadoEnFase !== 'carga') {                   // el ciclo ya venía en curso: arranque en caliente
          b.caliente = true;
          this._reconstruir(b, fase, med.T);
        }
        Tusada = med.T;
      } else {
        const T = med?.T ?? b.ultimaT?.T;
        if (T === undefined) continue;
        b.factorH = fh.f; b.rpm = fh.rpm;
        const dtMs = Math.min(Math.max(0, ahora - b.tUlt), this.maxAvanceMs);
        const dtSim = dtMs / 1000 * this.velocidad;
        if (dtSim > 1e-6) for (const gm of b.gemelos) gm.avanzar(dtSim, acotar(T, 0, 800), b.factorH);
        b.tUlt = ahora; Tusada = T;
        if (!med) { degradada = true; causa = 'sin_T'; motivo = 'sin medida buena de la temperatura del gas: se mantiene el último valor'; }
      }
      if (fh.sinDato && !degradada) { degradada = true; causa = 'ventilador_sin_dato'; motivo = 'sin dato bueno del ventilador: se supone el último estado'; }
      if (b.caliente && !degradada) { degradada = true; causa = 'arranque_caliente'; motivo = 'arranque en caliente: historia anterior reconstruida con la curva planeada'; }
      this._vaciarNuevas(info.base);
      this._cuadro(b, Tusada);

      const carga = this.medidas.get(info.base)?.T_carga;
      const rollos = b.gemelos.map((gm, k) => this._rollo(b, gm, k, ahora, fase, carga));
      b.prevD = rollos.map((x) => ({ d: x.dosis, t: ahora }));
      if (fase === 'descarga') b.finalEmitido = true;
      const tProceso = r(b.gemelos[0].estado().t / 3600, 3);
      b.ultima = { degradada, motivo, causa, fuente_T: (med ?? b.ultimaT)?.variable ?? null };
      salida.push({ base: info.base, t: ahora, rollos, t_proceso: tProceso, factor_h: r(b.factorH, 4), ...b.ultima, ejemplo: true });
    }
    return salida;
  }

  // Mensaje `campo` (contrato en docs/02 y src/campovivo.js) de una base, o null si su gemelo aún no corre.
  // historia: true manda todos los cuadros guardados (al empezar a observar la base); si no, solo el último.
  campo(base, { historia = false, periodoS = CAMPO.periodoDefectoS } = {}) {
    const b = this.bases.get(base);
    if (!b || !b.activo || !b.historia.length || !b.ultima) return null;
    const cs = historia ? b.historia : [b.historia[b.historia.length - 1]];
    const ult = b.historia[b.historia.length - 1];
    return {
      tipo: 'campo', base, t: iso(b.tUlt), ciclo: b.id, t_proceso: r(ult.t_proceso, 3), malla: { Nr: this.malla.Nr, Nz: this.malla.Nz },
      historia, periodo_s: periodoS, ...b.ultima, ejemplo: true,
      cuadros: cs.map((c) => ({
        t_proceso: r(c.t_proceso, 3), T_gas: Number.isFinite(c.T_gas) ? r(c.T_gas, 1) : null, factor_h: r(c.factor_h, 4),
        ...(Number.isFinite(c.vent_rpm) ? { vent_rpm: r(c.vent_rpm, 1) } : {}), ...(c.reconstruido ? { reconstruido: true } : {}),
        rollos: c.rollos.map((x) => ({ posicion: x.posicion, T: Array.from(x.T, (v) => Math.round(v)), D: Array.from(x.D, sig3) })),
      })),
    };
  }

  _vaciarNuevas(base) { const m = this.medidas.get(base); if (m) for (const x of Object.values(m)) x.nuevas.length = 0; }
  _limpiar(base) { this._vaciarNuevas(base); }

  _rollo(b, gm, k, ahora, fase, carga) {
    const c = b.carga[k], est = gm.estado(), req = dosisRequerida(c);
    const dos = Math.max(est.dosisFrio, 0);
    let ev = null;
    try { ev = evaluar(c, Math.max(dos, 1e-3), SECTORES[c.destino] ? c.destino : 'general'); } catch { /* familia sin modelo: p queda nulo */ }
    const prev = b.prevD?.[k];
    let eta = null;
    if (dos >= req) eta = iso(ahora);
    else if (prev && prev.d < dos && ahora > prev.t && fase !== 'enfriamiento') {
      const falta = (req - dos) / ((dos - prev.d) / (ahora - prev.t));
      if (Number.isFinite(falta) && falta < 7 * 864e5) eta = iso(ahora + falta);
    }
    const salida = {
      posicion: c.posicion, T_frio: r(est.Tfrio, 1), dosis: r(dos, 3), dosis_req: r(req, 3), eta_dosis: eta,
      p: ev ? r(ev.p, 5) : null, p10: ev ? r(ev.p10, 5) : null, p90: ev ? r(ev.p90, 5) : null,
    };
    // Contraste con el termopar de prueba del perfilador (punto frío del rollo de abajo): solo se informa, no corrige el motor
    if (k === 0 && carga && carga.q === 'good' && Number.isFinite(carga.v) && ahora - carga.t < this.edadMaxCargaMs) {
      salida.T_carga = r(carga.v, 1); salida.dif_T_carga = r(est.Tfrio - carga.v, 1);
    }
    return salida;
  }
}
