// Física de la planta virtual (EJEMPLO). Reutiliza ConectorSimulado del gateway (24 bases, ciclos escalonados,
// recetas y cargas del PATIO, curva del gas del motor r–z de src/engine.js) como fuente de las variables
// base, y le agrega lo que ese conector no genera: quemadores, T de la cámara de calentamiento, corriente del
// ventilador, presión, flujos, O2 y agua de enfriamiento (fórmulas simples e ilustrativas).
//
// Tiempo: el reloj de la simulación corre `velocidad` veces más rápido que el real. Los sellos de tiempo que
// se publican afuera son siempre de reloj real (Date.now()), los pone quien publica.
// Fallas: se inyectan aquí (capa propia) y no con las del conector, para poder limpiarlas y no depender de
// sus ventanas de tiempo. El conector se crea con sus fallas aleatorias apagadas: la planta es reproducible.
//
// Modelo térmico de la carga (la "verdad" de la planta, EJEMPLO): bajo demanda (perfilador o ventilador detenido) se corre
// el motor r–z de cada rollo con el gas de ALIMENTACIÓN = la curva planeada (la campana de calentamiento regula la campana
// interior, por eso T_campana_int sigue a la receta) y h = h_nom · factorHVentilador(rpm) (src/ventilador.js, la misma
// función del gemelo del gateway; rpm nominal y piso de ejemplo en config/ventilador.json). La historia del ventilador se
// guarda en tiempo simulado, así que el modelo se puede crear tarde (se pone al día desde el inicio del calentamiento).
// T medida del gas (T_gas_pv, termopar en la base, en el gas de RETORNO): con la circulación nominal el gas sale de la carga
// casi a la T de alimentación (el supuesto de gas uniforme del motor); con el ventilador lento se estanca y se acerca a la
// superficie de la carga: T_gas_pv = T_sup + f · (T_alim − T_sup), con f = h/h_nom y T_sup la T media de las caras de la
// pila (mezcla lineal, EJEMPLO). Con esa forma, h_nom · (T_gas_pv − T_sup) = f · h_nom · (T_alim − T_sup): un gemelo que no
// lee las rpm y usa T_gas_pv con el h nominal recibe en promedio el mismo calor que la carga: ve la falla en la T medida.

import { ConectorSimulado } from '../../../gateway/src/conectores/simulado.js';
import { crearRng } from '../../../gateway/src/rng.js';
import { crearGemelo, gas as gasPlan, T0 } from '../../../src/engine.js';
import { VENTILADOR, configVentilador, factorHVentilador } from '../../../src/ventilador.js';

export const TIPOS_FALLA = ['termopar_congelado', 'ventilador_detenido', 'punto_rocio_alto', 'termopar_abierto', 'h2_bajo'];
export const DESCRIPCION_FALLA = {
  termopar_congelado: 'T_gas_pv y T_campana_int dejan de cambiar (calidad buena: el dato se queda pegado)',
  ventilador_detenido: 'vent_rpm y vent_A en 0; h = h_nom·(rpm/rpm_nom)^0,8 con piso de convección natural (ejemplo): la carga se calienta más lento y T_gas_pv (retorno) se acerca a la T de la carga',
  punto_rocio_alto: 'el punto de rocío sube sobre −30 °C (≈ −15 °C)',
  termopar_abierto: 'T_gas_pv se va a escala alta (1370 °C) con calidad mala',
  h2_bajo: 'H₂ por debajo de lo normal (60 % en H₂ puro, 1 % en HNx)',
};
export const FASES_ACTIVAS = ['calentamiento', 'saturacion', 'enfriamiento'];

const H = 3600 * 1000;
const T_AMBIENTE = 35;
const VENT_NOMINAL = 1480;                       // rpm con la campana puesta (las del conector simulado, ejemplo)
export const MALLA_CARGA = { Nr: 10, Nz: 10 };   // rejilla del modelo térmico de la carga (y del perfilador)
const PASO_CARGA_S = 120;                        // s simulados por paso del modelo de la carga
const TAU_RETORNO_MS = 5 * 60 * 1000;            // inercia del gas de retorno y del termopar al cambiar el ventilador (ejemplo)
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const acotar = (v, a, b) => Math.min(b, Math.max(a, v));

export class PlantaFisica {
  constructor({ velocidad = 60, semilla = 42, nBases = 24, periodoPublicacionMs = 1000, ahoraReal = Date.now, ventilador = VENTILADOR } = {}) {
    this.velocidad = velocidad;
    this.ventilador = configVentilador(ventilador);
    this.paradas = new Map();           // base -> [{ desde, hasta }] del ventilador detenido, en tiempo SIMULADO (ms)
    this.modelos = new Map();           // base -> modelo térmico de la carga del ciclo en curso (bajo demanda)
    this.retorno = new Map();           // base -> { f, t }: factor de mezcla del gas de retorno (sigue a h/h_nom con inercia)
    this.semilla = semilla;
    this.ahoraReal = ahoraReal;
    const inicioReal = ahoraReal();
    let adelanto = 0;
    // reloj de la simulación: tiempo simulado = inicio + adelanto + (tiempo real transcurrido) · velocidad
    this.reloj = {
      velocidad,
      ahora: () => inicioReal + adelanto + (ahoraReal() - inicioReal) * velocidad,
      adelantar: (ms) => { adelanto += ms; },
    };
    // al menos ~2 muestras simuladas por periodo de publicación
    const periodoMs = Math.max(1000, Math.round(velocidad * periodoPublicacionMs / 2));
    this.conector = new ConectorSimulado({
      reloj: this.reloj, nBases, semilla, periodoMs, fallas: false, estimaciones: false, maxPasosPorSondeo: 600,
    });
    this.periodoMs = periodoMs;
    this.rng = crearRng(semilla + 99);
    this.ultimo = new Map();            // base -> { variable: valor } del conector simulado
    this.eventos = [];                  // eventos del ciclo pendientes de publicar
    this.fallasActivas = new Map();     // base -> Map(tipo -> { desde, valor? })
    this.detenidas = new Set();
    this._infos = new Map();            // base -> ciclo (de conector.bases())
    this.nombres = [];
  }

  async iniciar() {
    this.conector.alRecibir((l) => { (this.ultimo.get(l.base) || this.ultimo.set(l.base, {}).get(l.base))[l.variable] = l.valor; });
    this.conector.alEvento((e) => this.eventos.push(e));
    await this.conector.conectar();
    this.nombres = this.conector.bases().map((b) => b.base);
    this.reloj.adelantar(2 * this.periodoMs);   // para que ya haya muestras de todas las bases
    this.avanzar();
    this.eventos.length = 0;                     // los eventos anteriores al arranque no se publican
  }

  // Avanza la simulación hasta el reloj actual y refresca el ciclo de cada base
  avanzar() {
    this.conector.sondear();
    for (const b of this.conector.bases()) this._infos.set(b.base, b);
  }

  // Eventos del ciclo desde la última llamada (con el id de ciclo y la base)
  tomarEventos() { return this.eventos.splice(0); }

  // ---- consulta ---------------------------------------------------------------------------------
  _interna(base) {
    const b = this.conector._bases.find((x) => x.base === base);   // detalle interno del conector (mismo repo)
    if (!b) throw new Error(`base desconocida: ${base}`);
    return b;
  }
  existe(base) { return this.nombres.includes(base); }
  info(base) { return this._infos.get(base); }          // { base, horno, nave, gas, ciclo: { id, fase, receta, carga, ... } }
  detalle(base) { const b = this._interna(base); return { c: b.c, horno: b.horno, gas: b.gas, i: b.i }; }
  fase(base) { return this._infos.get(base)?.ciclo?.fase; }
  activa(base) { return FASES_ACTIVAS.includes(this.fase(base)); }

  // ---- fallas ----------------------------------------------------------------------------------
  inyectarFalla(base, tipo) {
    if (!TIPOS_FALLA.includes(tipo)) throw new Error(`falla desconocida: ${tipo} (válidas: ${TIPOS_FALLA.join(', ')})`);
    if (!this.existe(base)) throw new Error(`base desconocida: ${base}`);
    const m = this.fallasActivas.get(base) || this.fallasActivas.set(base, new Map()).get(base);
    if (m.has(tipo)) return;
    m.set(tipo, { desde: this.ahoraReal() });
    if (tipo === 'ventilador_detenido') {
      this.modeloCarga(base);   // el modelo se pone al día con el ventilador nominal hasta aquí
      (this.paradas.get(base) || this.paradas.set(base, []).get(base)).push({ desde: this.reloj.ahora(), hasta: Infinity });
    }
  }
  limpiarFalla(base, tipo) {
    if (!this.existe(base)) throw new Error(`base desconocida: ${base}`);
    const m = this.fallasActivas.get(base);
    if (!m) return 0;
    if ((!tipo || tipo === 'ventilador_detenido') && m.has('ventilador_detenido')) {
      this.modeloCarga(base);   // hasta aquí con el ventilador detenido
      for (const p of this.paradas.get(base) || []) if (p.hasta === Infinity) p.hasta = this.reloj.ahora();
    }
    const n = tipo ? (m.delete(tipo) ? 1 : 0) : m.size;
    if (!tipo) m.clear();
    return n;
  }
  tieneFalla(base, tipo) { return this.fallasActivas.get(base)?.has(tipo) === true; }
  listarFallas() {
    const sal = [];
    for (const [base, m] of this.fallasActivas) for (const [tipo, f] of m) sal.push({ base, tipo, desde: f.desde });
    return sal;
  }

  // ---- ventilador y modelo térmico de la carga --------------------------------------------------
  // rpm del ventilador en un instante simulado (sin ruido): 0 si estaba detenido, nominal si no
  rpmEn(base, t = this.reloj.ahora()) {
    const paro = (this.paradas.get(base) || []).some((p) => t >= p.desde && t < p.hasta);
    return paro ? 0 : VENT_NOMINAL;
  }
  // h / h_nom en un instante simulado (la misma función que usa el gemelo del gateway)
  factorH(base, t = this.reloj.ahora()) { return factorHVentilador(this.rpmEn(base, t), this.ventilador); }

  // Modelo térmico de la carga de una base (ciclo en curso), puesto al día al reloj simulado. Se crea la primera vez que se
  // pide; si cambia el ciclo, se rehace. { cicloN, gemelos: [motor incremental por rollo], params, tSim, tCalent, inicio }
  modeloCarga(base) {
    const { c } = this._interna(base);
    let m = this.modelos.get(base);
    if (!m || m.cicloN !== c.n) {
      const params = c.params.map((p) => ({ ...p, hCaras: [...p.hCaras] }));   // copia: el motor reescribe el h con el factor
      const tCalent = c.tInicioSat - params[0].tRampa;                            // h desde el inicio del ciclo
      m = { cicloN: c.n, params, gemelos: params.map((p) => crearGemelo(p, undefined, MALLA_CARGA)), tCalent, inicio: c.inicio, tSim: c.inicio + tCalent * H };
      this.modelos.set(base, m);
    }
    const ahora = Math.min(this.reloj.ahora(), c.inicio + c.dur);
    while (m.tSim < ahora - 1) {
      const dt = Math.min(PASO_CARGA_S * 1000, ahora - m.tSim), tm = m.tSim + dt / 2;
      const hProc = (tm - m.inicio) / H - m.tCalent, f = this.factorH(base, tm);
      for (let k = 0; k < m.gemelos.length; k++) m.gemelos[k].avanzar(dt / 1000, hProc < 0 ? T0 : gasPlan(hProc, m.params[k]), f);
      m.tSim += dt;
    }
    return m;
  }

  // T media de las caras de la pila (celdas del borde de cada rollo), °C
  superficieCarga(m) {
    let s = 0, n = 0;
    for (const g of m.gemelos) {
      for (let j = 0; j < g.Nz; j++) for (let i = 0; i < g.Nr; i++) {
        if (i === 0 || j === 0 || i === g.Nr - 1 || j === g.Nz - 1) { s += g.T[j * g.Nr + i]; n++; }
      }
    }
    return s / n;
  }

  detenerBase(base) { if (!this.existe(base)) throw new Error(`base desconocida: ${base}`); this.detenidas.add(base); }
  iniciarBase(base) { if (!this.existe(base)) throw new Error(`base desconocida: ${base}`); this.detenidas.delete(base); }
  detenida(base) { return this.detenidas.has(base); }

  // ---- instantánea: valores + calidad de todas las variables de una base --------------------------
  // Devuelve { base, detenida, ciclo, valores: { variable: { v, q } } }; q = 'good' | 'uncertain' | 'bad'.
  instantanea(base) {
    const info = this._infos.get(base), b = this._interna(base), u = this.ultimo.get(base);
    const c = b.c, fase = info.ciclo.fase, rng = this.rng;
    const n = Array.from({ length: 10 }, () => rng.normal());   // siempre las mismas extracciones
    const fl = this.fallasActivas.get(base) || new Map();
    const t = this.reloj.ahora(), hCiclo = (t - c.inicio) / H;
    const p = c.params[0], tCalent = c.tInicioSat - p.tRampa;
    const calent = fase === 'calentamiento', sat = fase === 'saturacion';
    const purgado = u.H2_pct > 0.5 && b.gas === 'H2' || u.H2_pct > 0.2 && b.gas !== 'H2';
    const V = {};
    const poner = (variable, v, q = 'good') => { V[variable] = { v: typeof v === 'number' ? r2(v) : v, q }; };

    // -- control y proceso (OPC UA) --
    let pv = u.T_gas_pv, pvCamp = u.T_campana_int, qPv = 'good';
    // Gas de retorno con la circulación reducida: se acerca a la superficie de la carga (modelo arriba), con inercia
    const fH = this.factorH(base, t), ret = this.retorno.get(base) || { f: 1, t };
    ret.f += (fH - ret.f) * (1 - Math.exp(-Math.max(0, t - ret.t) / TAU_RETORNO_MS)); ret.t = t;
    if (Math.abs(ret.f - fH) < 1e-4) ret.f = fH;
    this.retorno.set(base, ret);
    if (ret.f < 1 && FASES_ACTIVAS.includes(fase)) {
      const Ts = this.superficieCarga(this.modeloCarga(base));
      pv = Ts + ret.f * (pv - Ts);
    }
    if (fl.has('termopar_congelado')) {
      const f = fl.get('termopar_congelado');
      f.pv ??= pv; f.camp ??= pvCamp;
      pv = f.pv; pvCamp = f.camp;
    }
    if (fl.has('termopar_abierto')) { pv = 1370; qPv = 'bad'; }
    poner('T_gas_sp', u.T_gas_sp);
    poner('T_gas_pv', pv, qPv);
    poner('T_campana_int', pvCamp);

    const pendiente = (p.Tsat - 30) / p.tRampa;                  // °C/h de la rampa
    const quem = calent ? 55 + 0.4 * pendiente + 1.5 * n[0] : sat ? 24 + 2 * n[0] : 0;
    poner('quemadores_pct', r1(acotar(quem, 0, 100)));
    const camCal = u.campana_calentamiento === true;
    poner('T_calentamiento', r1(camCal ? u.T_gas_pv + (calent ? 90 : 35) + 3 * n[1] : T_AMBIENTE + n[1]));
    const rpm = fl.has('ventilador_detenido') ? 0 : u.vent_rpm;
    poner('vent_rpm', r1(rpm));
    poner('vent_A', rpm > 0 ? r1(62 * (rpm / VENT_NOMINAL) + 0.5 * n[2]) : 0);   // corriente ∝ rpm (ejemplo)
    poner('presion_campana', r2(u.H2_pct > 0.5 ? 12 + 0.3 * n[3] : rpm > 0 ? 3 + 0.2 * n[3] : 0.2 + 0.05 * Math.abs(n[3])));

    // -- atmósfera y estados (MQTT) --
    let h2 = u.H2_pct;
    if (fl.has('h2_bajo')) h2 = b.gas === 'H2' ? 60 + 0.3 * n[4] : 1 + 0.1 * n[4];
    let rocio = u.punto_rocio;
    if (fl.has('punto_rocio_alto')) rocio = Math.max(rocio, -15 + 0.4 * n[5]);
    const estabilizando = hCiclo < tCalent + 0.5 && purgado;     // el analizador se asienta tras la purga
    const qAn = estabilizando ? 'uncertain' : 'good';
    poner('H2_pct', r2(h2), qAn);
    let fH2 = 0, fN2 = 0;
    if (purgado) { fH2 = b.gas === 'H2' ? 6 + 0.3 * n[6] : 0.5 + 0.05 * n[6]; fN2 = b.gas === 'H2' ? 0 : 9.5 + 0.2 * n[7]; }
    else if (fase === 'carga') { fN2 = 35 + 0.8 * n[7]; }
    else if (fase === 'descarga') { fN2 = 12 + 0.4 * n[7]; }
    if (fl.has('h2_bajo')) fH2 *= 0.5;
    poner('flujo_H2', r2(Math.max(0, fH2)));
    poner('flujo_N2', r2(Math.max(0, fN2)));
    poner('punto_rocio', r2(rocio), qAn);
    poner('O2_ppm', r1(acotar(purgado ? 6 + 1.5 * Math.abs(n[8]) : fase === 'carga' ? 600 + 20 * n[8] : 120 + 10 * n[8], 0, 1000)), qAn);
    poner('campana_calentamiento', camCal);
    const camEnf = u.campana_enfriamiento === true;
    poner('campana_enfriamiento', camEnf);
    const hEnf = hCiclo - (c.tFinSat + 0.5);
    poner('enfriamiento_agua', camEnf && b.horno !== 'hnx' ? r1(2 + 16 * Math.exp(-Math.max(0, hEnf) / 3) + 0.3 * n[9]) : 0);

    if (this.detenidas.has(base)) for (const x of Object.values(V)) x.q = 'bad';
    return { base, detenida: this.detenidas.has(base), horno: info.horno, gas: info.gas, nave: info.nave, ciclo: info.ciclo, valores: V };
  }
}
