// La física de Paulina conectada a la app (worker, 3D, dashboard). No hay física nueva aquí: solo se traducen unidades,
// se llama a simularRollo/curvaGas/hDeLaPila de ./modelo.js y se reacomodan los resultados al formato que ya consumen
// la escena y las gráficas (campo con la celda (i, j) en j·Nr + i). docs/12_codigo_real.md §5.
import { K0, T_AMB, TAU_ENF, T_ENF_H, D_INT, POTENCIA_W, H_REF_LAT } from './constantes.js';
import { Rollo, curvaGas, hDeLaPila, hCanal, simularRollo, malla, pasoRollo, hDeCaras, interpolador, tCalDeLaPila, lambdaR, lamAcero, cpAcero, lamGas } from './modelo.js';
import { RHO } from './constantes.js';
import { DIAM_INT_MM } from '../furnace.js';

export const MALLA_APP = { Nr: 24, Nz: 16 };        // la fina de Paulina (la de las figuras)
export const MALLA_BARRIDO = { Nr: 16, Nz: 12 };    // la del optimizador y de dosis_historial (0.6 % de la fina)

/** Rollo de la app (espesor mm, ancho mm, peso t, reducción %, diamInt mm) → Rollo de Paulina (m, kg). Sin validar. */
export function rolloDeApp(r, id = '') {
  const red = Number.isFinite(r.reduccion) ? r.reduccion : null;
  const entrada = red == null ? null : (r.espesor / (1 - red / 100)) / 1000;
  return new Rollo(id, r.espesor / 1000, r.ancho / 1000, r.peso * 1000, entrada, { d_int: (r.diamInt || DIAM_INT_MM) / 1000, validar: false });
}
/** Errores de Rollo.validar() para un rollo de la app (lista vacía si está en los rangos de Ternium). */
export const erroresRollo = (r) => rolloDeApp(r).errores();

/** t de calentamiento de la carga (celda 20: balance de energía redondeado a 0.25 h). */
export const tCalDeCarga = (rollos, Tsat, potencia = POTENCIA_W) => tCalDeLaPila(rollos.reduce((s, r) => s + r.peso * 1000, 0), Tsat, potencia);

/** Parámetros por rollo para el worker. horno: { hRefLat, tauEnf, potencia }. receta: { Tsat, tSat }. */
export function paraFisica(rollos, horno, receta) {
  const n = rollos.length;
  const hRefLat = horno.hRefLat ?? H_REF_LAT, tauEnf = horno.tauEnf ?? TAU_ENF;
  const tCal = n ? tCalDeCarga(rollos, receta.Tsat, horno.potencia ?? POTENCIA_W) : 0;
  const caras = n ? hDeLaPila(n, hRefLat) : [];
  return rollos.map((r, k) => ({
    fisica: 'paulina', espesor: r.espesor, ancho: r.ancho, peso: r.peso, reduccion: r.reduccion, diamInt: r.diamInt,
    Tsat: receta.Tsat, tSat: receta.tSat, tRampa: tCal, tEnf: T_ENF_H, tauEnf, hRefLat, n, pos: k,
    caras: caras[k],
    // h por cara a la T de saturación, en el orden de la app [ojo, exterior, abajo, arriba] (solo para mostrar)
    hCaras: hCarasApp(caras[k], receta.Tsat),
  }));
}
export function hCarasApp(caras, Tsat) {
  const [hi, he, hs, hinf] = hDeCaras(caras, Tsat + K0);
  return [hi, he, hinf, hs].map((v) => Math.round(v * 10) / 10);
}

/** Curva del gas de la receta (celda 14), con el τ de enfriamiento del horno. */
export const curvaDe = (p, tSat = p.tSat) => curvaGas(p.Tsat, tSat, p.tRampa, p.tEnf ?? T_ENF_H, { tau_enf: p.tauEnf ?? TAU_ENF });

/** T del gas en t (h), la misma curva de curvaGas evaluada sin muestrear. */
export function gasDe(t, p) {
  const tc = p.tRampa, ts = p.tSat, Ts = p.Tsat, tau = Math.max(0.45 * tc, 1e-3);
  if (t <= tc) return T_AMB + (Ts - T_AMB) * (1 - Math.exp(-Math.max(0, t) / tau)) / (1 - Math.exp(-tc / tau));
  if (t <= tc + ts) return Ts;
  return T_AMB + (Ts - T_AMB) * Math.exp(-(t - tc - ts) / (p.tauEnf ?? TAU_ENF));
}
export const duracionCiclo = (p) => p.tRampa + p.tSat + (p.tEnf ?? T_ENF_H);

/** Simulación de un rollo para la app: el resultado de simularRollo (sin instantes: mismo cálculo que simular_pila)
 *  con cuadros cada dtCuadro h para animar, en el formato que usan la escena 3D y las gráficas. */
export function simular(p, { Nr = MALLA_APP.Nr, Nz = MALLA_APP.Nz, dtCuadro = 0.25 } = {}) {
  const rollo = rolloDeApp(p);
  const { t, Tg } = curvaDe(p);
  const s = simularRollo(rollo, t, Tg, p.caras, { Nr, Nz, cuadrosCada: dtCuadro, historia: true });
  const N = Nr * Nz, c = s.cuadros, nCuadros = c.t.length;
  const cuadrosT = new Float32Array(nCuadros * N), cuadrosD = new Float32Array(nCuadros * N);
  for (let f = 0; f < nCuadros; f++) {
    const Tf = c.T[f], Df = c.D[f], o = f * N;
    for (let i = 0; i < Nr; i++) for (let j = 0; j < Nz; j++) { const kp = i * Nz + j, ka = j * Nr + i; cuadrosT[o + ka] = Tf[kp]; cuadrosD[o + ka] = Df[kp]; }
  }
  const tiempos = Float32Array.from(c.t.map((_, f) => f * dtCuadro)), gasT = Float32Array.from(tiempos, (x) => gasDe(x, p));
  const aApp = (kp) => (kp % Nz) * Nr + Math.floor(kp / Nz);
  let kCal = 0;
  for (let k = 1; k < N; k++) if (s.D[k] > s.D[kCal]) kCal = k;
  const serie = (ka, arr) => Float32Array.from({ length: nCuadros }, (_, f) => arr[f * N + ka]);
  const kF = aApp(s.kFrio), kC = aApp(kCal);
  const frioT = serie(kF, cuadrosT);
  const iFinSat = Math.min(nCuadros - 1, Math.max(0, Math.round((p.tRampa + p.tSat) / dtCuadro)));
  const iIgual = frioT.findIndex((v) => v >= p.Tsat - 10);
  return {
    fisica: 'paulina', Nr, Nz, N, nCuadros, dtCuadro, t0: 0, tiempos, gasT, cuadrosT, cuadrosD,
    geo: { Ri: rollo.r1, Ro: rollo.r2, H: rollo.ancho }, nodal: true,
    frio: { k: kF, i: s.iFrio[0], j: s.iFrio[1], T: frioT, D: serie(kF, cuadrosD) },
    caliente: { k: kC, i: Math.floor(kCal / Nz), j: kCal % Nz, T: serie(kC, cuadrosT), D: serie(kC, cuadrosD) },
    dosisFrio: s.dosis, TmaxFrio: s.TFrioMax, TfrioFinSat: frioT[iFinSat], dTmax: s.spreadMax,
    tIgualacion: iIgual >= 0 ? tiempos[iIgual] : null,
    errores: rollo.errores(),
  };
}

/** Dosis del punto frío para varios tiempos de saturación. Optimización del CÁLCULO, no de la física: se calienta una
 *  vez (con la curva de la saturación más larga, idéntica hasta t_cal + c) y desde cada candidato c se bifurca el
 *  enfriamiento con la curva de curvaGas de ese candidato. Verificado contra la simulación completa en
 *  test/paridad_fisica.mjs (≤ 0.5 %). */
export function barrerSaturacion(p, candidatos, { Nr = MALLA_BARRIDO.Nr, Nz = MALLA_BARRIDO.Nz, seguridad = 0.8 } = {}) {
  const rollo = rolloDeApp(p), m = malla(rollo, Nr, Nz), N = m.N;
  const orden = [...candidatos].sort((a, b) => a - b), tMax = orden[orden.length - 1];
  const largo = curvaDe(p, tMax);
  const gasL = interpolador(Float64Array.from(largo.t, (x) => x * 3600), largo.Tg);
  const T = new Float64Array(N).fill(largo.Tg[0]), D = new Float64Array(N);
  const Tb = new Float64Array(N), Db = new Float64Array(N);
  const mb = malla(rollo, Nr, Nz);
  const salida = new Map();
  let t = 0;
  const avanzarHasta = (mm, TT, DD, gas, desde, hasta) => {
    let s = desde;
    while (s < hasta) { const Tg = gas(s); s += pasoRollo(mm, TT, DD, Tg, hDeCaras(p.caras, Tg + K0), hasta - s, seguridad); }
    return s;
  };
  for (const c of orden) {
    const fin = (p.tRampa + c) * 3600;
    t = avanzarHasta(m, T, D, gasL, t, fin);
    const cc = curvaDe(p, c);
    const gasC = interpolador(Float64Array.from(cc.t, (x) => x * 3600), cc.Tg);
    Tb.set(T); Db.set(D);
    avanzarHasta(mb, Tb, Db, gasC, t, cc.t[cc.t.length - 1] * 3600);
    let dmin = Infinity;
    for (let k = 0; k < N; k++) if (Db[k] < dmin) dmin = Db[k];
    salida.set(c, dmin);
  }
  return candidatos.map((c) => salida.get(c));
}

/** Propiedades termofísicas a una temperatura, con las funciones de Paulina (para la tabla del dashboard). */
export function termofisicas(p, T, Tgas = T) {
  const esp = p.espesor / 1000, cp = cpAcero(T), lz = lamAcero(T), lr = lambdaR(T, esp, Tgas + K0);
  return { cp, lz, lr, rho: RHO, az: lz / (RHO * cp), ar: lr / (RHO * cp), lgas: lamGas(T + K0) };
}
/** Geometría del rollo de la app con la de Paulina (celda 16). */
export function geometria(p) {
  const r = rolloDeApp(p);
  return { Ri: r.r1, Ro: r.r2, H: r.ancho, espiras: Math.round(r.n_vueltas), dExt: r.d_ext };
}
export { hCanal };
