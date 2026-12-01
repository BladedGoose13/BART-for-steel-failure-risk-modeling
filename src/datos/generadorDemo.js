// Generador de datos simulados de la planta (lógica pura: corre en Node y en el Worker).
// TODOS los valores de aquí son de EJEMPLO (periodos, umbrales, probabilidades de falla, naves): no son de Ternium.
// Reproducible: la misma semilla y la misma secuencia de avanzar(dt) dan exactamente los mismos mensajes.
import { HORNOS, HORNOS_VIVO, PATIO, MAX_ROLLOS, PLACA, PLACA_BASE, paraMotor } from '../furnace.js';
import { crearGemelo, gas, T_ENFRIAMIENTO } from '../engine.js';
import { evaluar, dosisRequerida } from '../model.js';

// Parámetros de ejemplo (configurables)
export const CONFIG_EJEMPLO = {
  nBases: 24, nNaves: 3, semilla: 2026,
  periodoS: 5,                 // periodo de muestreo de sensores
  periodoEstimacionS: 60,      // cada cuánto se recalcula el gemelo
  inicio: '2026-11-28T09:00:00Z',
  horasCarga: 0.5, horasDescarga: 0.5,   // fases de carga (campanas y purga) y de descarga
  sigmaT: 1.5, cuantizacionT: 0.1,       // ruido y cuantización del termopar de control
  probFalla: 0.18,             // probabilidad de que un ciclo traiga una falla inyectada
  congeladoS: 90,              // SENSOR_CONGELADO: sin cambio en 90 s
  desviacionC: 15, desviacionS: 600,     // DESVIACION_CONSIGNA: |PV−SP| > 15 °C por > 10 min
  rocioMax: -40, h2Min: 90,    // límites de atmósfera (ejemplo); en HNx el límite de H₂ es 4 % del de H₂ (3.6 %, 5σ bajo el 5 % nominal)
  umbralRiesgo: 0.05,          // RIESGO_ALTO: P90 > 5 % (ejemplo, el real depende del destino)
  // Rango de saturación (h) de las recetas de ejemplo por tipo de horno: con el motor r–z, un horno HNx necesita
  // mucho más tiempo que uno de H₂ para que el punto frío llegue a su dosis (ver BITACORA, P0.6)
  tSatPorHorno: { h2: [14, 18], hnxAlta: [26, 32], hnx: [32, 38] },
  Nr: 8, Nz: 8,                // malla del gemelo (más gruesa que el simulador, ya que corre para 24 bases)
};
export const FALLAS = ['termopar_congelado', 'ventilador_detenido', 'rocio_alto', 'receta_corta', 'h2_bajo'];

export function mulberry32(semilla) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const redondear = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

export function crearGenerador(opc = {}) {
  const C = { ...CONFIG_EJEMPLO, ...opc };
  const rng = mulberry32(C.semilla);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const t0 = Date.parse(C.inicio);
  const hornosKeys = HORNOS_VIVO;
  let tSeg = 0;                 // segundos simulados desde `inicio`
  let sinMuestra = 0;
  const bases = [];

  function nuevoCiclo(b, fase0) {
    const H = HORNOS[b.horno];
    // carga aleatoria del patio: 2–4 rollos que quepan en la altura máxima del horno
    const n = Math.min(MAX_ROLLOS, 2 + Math.floor(rng() * 3));
    let carga = [];
    for (let i = 0; i < n; i++) {
      const cand = [...carga, PATIO[Math.floor(rng() * PATIO.length)]];
      const alt = PLACA_BASE + cand.reduce((s, r) => s + r.ancho / 1000, 0) + PLACA * (cand.length - 1);
      if (alt <= H.alturaMax) carga = cand;
    }
    if (!carga.length) carga = [PATIO[0]];
    b.nCiclo = (b.nCiclo || 0) + 1;
    b.idCiclo = `C-${C.inicio.slice(0, 10)}-${b.base}-${b.nCiclo}`;
    const [ta, tb] = C.tSatPorHorno[b.horno] || [10, 18];
    b.receta = { Tsat: 670 + 5 * Math.floor(rng() * 5), tSat: ta + Math.floor(rng() * (tb - ta + 1)) };   // ejemplo
    b.carga = carga.map((r, i) => ({ posicion: i + 1, rollo: `M${String(100000 + Math.floor(rng() * 899999))}`, familia: 'general', espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion, destino: 'general', _r: r }));
    const falla = rng() < C.probFalla ? FALLAS[Math.floor(rng() * FALLAS.length)] : null;
    b.falla = falla;
    b.receta = { ...b.receta, tRampa: H.tRampa, tauEnf: H.tauEnf };
    b.real = { ...b.receta, tSat: falla === 'receta_corta' ? Math.max(1, Math.round(b.receta.tSat * 0.45)) : b.receta.tSat };
    b.tFalla = falla ? 0.25 + 0.5 * rng() : 0;     // fracción del tiempo de proceso en que arranca la falla
    b.pMotor = paraMotor(b.carga.map((c) => c._r), b.horno, b.real, 250);
    b.pPlan = { ...b.pMotor[0], ...H, ...b.receta };
    b.gemelos = b.pMotor.map((p) => crearGemelo(p, undefined, { Nr: C.Nr, Nz: C.Nz }));
    b.tProc = 0;            // horas de proceso (después de la fase de carga)
    b.fase = 'carga'; b.tFase = fase0 ?? 0;
    b.estim = null; b.prevD = null; b.eventos = new Set();
    b.estado = { pv: 30, congelado: null, ultimoCambio: tSeg, ultimoV: null, desvS: 0, vent: 1480, h2: H.gas === 'H2' ? 100 : 5, rocio: -55 };
  }

  const duracionProceso = (b) => b.real.tRampa + b.real.tSat + T_ENFRIAMIENTO;
  const FASES_ORDEN = ['carga', 'calentamiento', 'saturacion', 'enfriamiento', 'descarga'];

  for (let i = 0; i < C.nBases; i++) {
    const id = `B${String(i + 1).padStart(2, '0')}`;
    const b = { base: id, nave: `Nave ${1 + Math.floor(i * C.nNaves / C.nBases)}`, horno: hornosKeys[i % hornosKeys.length] };
    b.pPlan = null;
    nuevoCiclo(b);
    // ciclos escalonados: cada base arranca en un punto distinto de su ciclo
    const total = C.horasCarga + duracionProceso(b) + C.horasDescarga;
    b.offset = rng() * total;
    bases.push(b);
  }

  // Avanza el gemelo de una base hasta `horasProc` de proceso en pasos gruesos (arranque en caliente)
  function ponerAlCorriente(b, hastaH) {
    const paso = 120;
    while (b.tProc * 3600 < hastaH * 3600 - 1e-6) {
      const dt = Math.min(paso, hastaH * 3600 - b.tProc * 3600);
      const g = gas(b.tProc + dt / 7200, b.real);
      for (const gm of b.gemelos) gm.avanzar(dt, g);
      b.tProc += dt / 3600; b.gasReal = g;
    }
  }
  const faseDe = (b, tc) => {
    if (tc < C.horasCarga) return 'carga';
    const tp = tc - C.horasCarga;
    if (tp < b.real.tRampa) return 'calentamiento';
    if (tp < b.real.tRampa + b.real.tSat) return 'saturacion';
    if (tp < duracionProceso(b)) return 'enfriamiento';
    return 'descarga';
  };
  const tcDe = (b) => (b.fase === 'carga' ? b.tFase : C.horasCarga + b.tProc + (b.fase === 'descarga' ? b.tFase : 0));

  // Arranque escalonado: cada base se coloca en su desfase inicial
  for (const b of bases) {
    const tc = b.offset;
    if (tc < C.horasCarga) { b.fase = 'carga'; b.tFase = tc; }
    else if (tc - C.horasCarga < duracionProceso(b)) { ponerAlCorriente(b, tc - C.horasCarga); b.fase = faseDe(b, tc); }
    else { ponerAlCorriente(b, duracionProceso(b)); b.fase = 'descarga'; b.tFase = tc - C.horasCarga - duracionProceso(b); }
    b.eventos = new Set(['carga_lista', 'campana_interior_puesta', 'purga']);
    if (tc >= C.horasCarga) b.eventos.add('campana_calentamiento_puesta');
    if (['saturacion', 'enfriamiento', 'descarga'].includes(b.fase)) b.eventos.add('inicio_saturacion');
    if (['enfriamiento', 'descarga'].includes(b.fase)) { b.eventos.add('fin_saturacion'); b.eventos.add('campana_enfriamiento_puesta'); }
    b.alarmas = {};
  }

  const valoresDe = (b) => {
    const e = b.estado, v = {};
    const q = (x, c = 'good') => ({ v: x, q: c });
    v.T_gas_pv = q(redondear(e.pv, 1)); v.T_gas_sp = q(redondear(b.sp ?? 30, 1));
    v.vent_rpm = q(Math.round(e.vent)); v.H2_pct = q(redondear(e.h2, 1)); v.punto_rocio = q(redondear(e.rocio, 1));
    return v;
  };

  const alarma = (b, codigo, severidad, variable, mensaje, activa, t) => {
    const k = codigo + (variable || '');
    if (!!b.alarmas[k] === activa) return null;
    b.alarmas[k] = activa && { codigo, severidad, variable };
    return { tipo: 'alarma', base: b.base, t, codigo, severidad, variable, mensaje, activa, ejemplo: true };
  };
  // Plan del ciclo (horas planeadas, no las reales): inicio, inicio y fin de saturación. Permite calcular t ciclo y
  // si la dosis llega antes del fin de saturación planeado.
  const planDe = (b, tMs) => {
    const ini = tMs - tcDe(b) * 3600e3, h = (x) => iso(Math.round(ini + x * 3600e3));
    return { inicio_ciclo: h(0), inicio_saturacion: h(C.horasCarga + b.receta.tRampa), fin_saturacion: h(C.horasCarga + b.receta.tRampa + b.receta.tSat) };
  };
  const cicloMsg = (b, evento, t, extra = {}) => ({ tipo: 'ciclo', base: b.base, t, evento, ciclo: b.idCiclo, fase: b.fase, receta: { Tsat: b.receta.Tsat, tSat: b.receta.tSat }, plan: planDe(b, Date.parse(t)), carga: b.carga.map(({ _r, ...c }) => c), ...extra });

  function paso(b, dt, salida, ultimo) {
    const t = iso(t0 + (tSeg + dt) * 1000), E = b.estado;
    const h = dt / 3600;
    // 1) fases y eventos
    if (b.fase === 'carga') {
      b.tFase += h;
      const ev = (n, f) => { if (!b.eventos.has(n) && b.tFase >= f * C.horasCarga) { b.eventos.add(n); salida.push(cicloMsg(b, n, t)); } };
      ev('carga_lista', 0); ev('campana_interior_puesta', 0.3); ev('purga', 0.6);
      if (b.tFase >= C.horasCarga) { b.fase = 'calentamiento'; b.tProc = 0; b.gasReal = gas(0, b.real); b.eventos.add('campana_calentamiento_puesta'); salida.push(cicloMsg(b, 'campana_calentamiento_puesta', t)); }
    } else if (b.fase === 'descarga') {
      b.tFase += h;
      if (b.tFase >= C.horasDescarga) {
        salida.push(cicloMsg(b, 'descarga', t));
        // Las alarmas que sigan activas se normalizan con el fin del ciclo (si no, quedarían activas para siempre)
        for (const a of Object.values(b.alarmas)) if (a) salida.push(alarma(b, a.codigo, a.severidad, a.variable, 'Fin del ciclo', false, t));
        nuevoCiclo(b);
        b.fase = 'carga'; b.tFase = 0; b.eventos = new Set(['carga_lista']);
        salida.push(cicloMsg(b, 'carga_lista', t));
      }
    } else {
      // proceso: el gemelo avanza con la T real del gas
      const g = gas(b.tProc + h / 2, b.real);
      b.gasReal = g;
      for (const gm of b.gemelos) gm.avanzar(dt, g);
      b.tProc += h;
      const f = faseDe(b, C.horasCarga + b.tProc);
      if (f !== b.fase) {
        b.fase = f;
        const ev = { saturacion: ['inicio_saturacion'], enfriamiento: ['fin_saturacion', 'campana_enfriamiento_puesta'], descarga: ['fin_ciclo'] }[f] || [];
        for (const n of ev) { b.eventos.add(n); salida.push(cicloMsg(b, n, t)); }
        if (f === 'descarga') b.tFase = 0;
      }
    }
    // 2) sensores (derivados de la T del gas con retardo, ruido y cuantización)
    const enProceso = b.fase !== 'carga' && b.fase !== 'descarga';
    const gasObj = enProceso ? (b.gasReal ?? E.pv) : (b.fase === 'carga' ? 30 : E.pv);   // sin gasReal el PV sería NaN
    b.sp = enProceso ? gas(b.tProc, { ...b.pPlan, ...b.receta }) : (b.fase === 'carga' ? 30 : 40);
    const frac = b.tProc / duracionProceso(b);
    const falla = b.falla && enProceso && frac >= b.tFalla && frac < b.tFalla + 0.12 ? b.falla : null;
    E.pv += (gasObj - E.pv) * Math.min(1, dt / 20);                       // retardo ~20 s (ejemplo)
    let medido = Math.round((E.pv + C.sigmaT * gauss()) / C.cuantizacionT) * C.cuantizacionT;
    if (falla === 'termopar_congelado') { if (E.congelado == null) E.congelado = medido; medido = E.congelado; } else E.congelado = null;
    const calidad = (medido < -20 || medido > 850) ? 'bad' : 'good';
    const pvAnt = E.pvMedido; E.pvMedido = medido;
    if (pvAnt == null || Math.abs(medido - pvAnt) > 1e-9) E.ultimoCambio = tSeg + dt;
    E.vent = enProceso ? (falla === 'ventilador_detenido' ? 0 : 1480 + 8 * gauss()) : 0;
    E.h2 = (HORNOS[b.horno]?.gas === 'H2' ? 100 : 5) - (falla === 'h2_bajo' ? 0.1 * (HORNOS[b.horno]?.gas === 'H2' ? 100 : 5) * 4 : 0) + 0.2 * gauss();
    E.rocio = -55 + 2 * gauss() + (falla === 'rocio_alto' ? 25 : 0);
    const val = valoresDe(b); val.T_gas_pv = { v: redondear(medido, 1), q: calidad };
    b.valores = val;
    // 3) alarmas (reglas de ejemplo de docs/05)
    const A = (a) => { if (a) salida.push(a); };
    const congelado = enProceso && (tSeg + dt) - E.ultimoCambio >= C.congeladoS;
    A(alarma(b, 'SENSOR_CONGELADO', 'alta', 'T_gas_pv', `Sin cambio en ${C.congeladoS} s`, congelado, t));
    A(alarma(b, 'SENSOR_FUERA_RANGO', 'alta', 'T_gas_pv', 'Fuera del rango físico (−20 a 850 °C)', calidad === 'bad', t));
    const desv = enProceso && Math.abs(medido - b.sp) > C.desviacionC;
    E.desvS = desv ? E.desvS + dt : 0;
    A(alarma(b, 'DESVIACION_CONSIGNA', 'media', 'T_gas_pv', `|PV − SP| > ${C.desviacionC} °C por > ${C.desviacionS / 60} min`, E.desvS > C.desviacionS, t));
    A(alarma(b, 'VENTILADOR_DETENIDO', 'alta', 'vent_rpm', 'rpm < 10 % con campana interior puesta', enProceso && E.vent < 148, t));
    A(alarma(b, 'ATMOSFERA', 'media', 'punto_rocio', 'H₂ bajo o punto de rocío alto', enProceso && (E.rocio > C.rocioMax || val.H2_pct.v < C.h2Min * (HORNOS[b.horno]?.gas === 'H2' ? 1 : 0.04)), t));
    // 4) estimación del gemelo
    b.acumEst = (b.acumEst || 0) + dt;
    if (ultimo || b.acumEst >= C.periodoEstimacionS) {
      if (b.acumEst >= C.periodoEstimacionS && enProceso || !b.estim) {
        b.acumEst = 0;
        const tMs = t0 + (tSeg + dt) * 1000;
        const rollos = b.gemelos.map((gm, k) => {
          const c = b.carga[k], est = gm.estado(), req = dosisRequerida(c);
          const dos = Math.max(est.dosisFrio, 0);
          const ev = evaluar(c, Math.max(dos, 1e-3), c.destino);
          const prev = b.prevD?.[k];
          let eta = null;
          if (dos >= req) eta = iso(tMs); else if (prev && prev.d < dos && tMs > prev.t && b.fase !== 'enfriamiento') { const falta = (req - dos) / ((dos - prev.d) / (tMs - prev.t)); if (Number.isFinite(falta) && falta < 7 * 864e5) eta = iso(tMs + falta); };
          return { posicion: c.posicion, T_frio: redondear(est.Tfrio, 1), dosis: redondear(dos, 3), dosis_req: redondear(req, 3), eta_dosis: eta, p: redondear(ev.p, 5), p10: redondear(ev.p10, 5), p90: redondear(ev.p90, 5), _t: tMs };
        });
        b.prevD = rollos.map((r) => ({ d: r.dosis, t: r._t }));
        b.estim = rollos.map(({ _t, ...r }) => r);
        salida.push({ tipo: 'estimacion', base: b.base, t, rollos: b.estim, ejemplo: true });
        // DOSIS_INSUFICIENTE: al terminar la saturación real, algún rollo sigue por debajo de su requerida
        A(alarma(b, 'DOSIS_INSUFICIENTE', 'alta', null, 'La dosis estimada no alcanza la requerida de algún rollo', b.fase === 'enfriamiento' && b.tProc >= b.real.tRampa + b.real.tSat + 0.5 && b.estim.some((r) => r.dosis < r.dosis_req) , t));
        A(alarma(b, 'RIESGO_ALTO', 'media', null, `P90 > ${C.umbralRiesgo * 100} % (umbral de ejemplo)`, enProceso && b.estim.some((r) => r.p90 > C.umbralRiesgo) && b.tProc >= b.real.tRampa + b.real.tSat, t));
      }
    }
  }

  return {
    config: C,
    // Foto completa (al conectar y al reconectar)
    estadoInicial() {
      return {
        tipo: 'estado_inicial', t: iso(t0 + tSeg * 1000), ejemplo: true,
        bases: bases.map((b) => ({ base: b.base, nave: b.nave, horno: b.horno, fase: b.fase, ciclo: b.idCiclo, receta: { Tsat: b.receta.Tsat, tSat: b.receta.tSat }, plan: planDe(b, t0 + tSeg * 1000), carga: b.carga.map(({ _r, ...c }) => c), valores: b.valores || valoresDe(b) })),
      };
    },
    // Avanza dtSeg segundos simulados; devuelve los mensajes generados (muestras decimadas a la última del bloque).
    avanzar(dtSeg) {
      const salida = [];
      let resto = dtSeg;
      while (resto > 1e-9) {
        const dt = Math.min(C.periodoS, resto), ultimo = resto - dt <= 1e-9;
        for (const b of bases) paso(b, dt, salida, ultimo);
        tSeg += dt; resto -= dt;
      }
      const t = iso(t0 + tSeg * 1000);
      for (const b of bases) salida.push({ tipo: 'muestras', base: b.base, t, valores: b.valores, ejemplo: true });
      salida.push({ tipo: 'latido', t });
      return salida;
    },
    // Demostración: inyecta una falla en una base a partir de este momento (dura el 12 % del proceso, como las aleatorias)
    inyectar(base, falla) {
      const b = bases.find((x) => x.base === base);
      if (!b || !FALLAS.includes(falla) || falla === 'receta_corta') return false;
      b.falla = falla; b.tFalla = b.tProc / duracionProceso(b);
      return true;
    },
    get t() { return tSeg; },
  };
}
