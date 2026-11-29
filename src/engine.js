// Motor térmico de un rollo en recocido de campana.
// Conducción axisimétrica en (r, z) con volúmenes finitos y Euler explícito.
// - Axial (a lo ancho de la tira): conduce el acero sólido.
// - Radial: capas de acero y holguras de gas en serie -> conductividad efectiva.
// - Cada cara intercambia calor con el gas con su propio h: el ojo, el exterior y las dos placas
//   convectoras (la de abajo y la de arriba) dependen de la posición del rollo en la pila.
// - Dosis Arrhenius por celda: horas equivalentes a T_REF.

export const RHO = 7850;       // kg/m³
const R_GAS = 8.314;           // J/mol·K
const T_REF_K = 973.15;        // 700 °C
export const T0 = 30;          // °C, temperatura inicial del rollo y del gas
const T_FIN_GAS = 40;          // °C, hacia donde enfría el gas
export const T_ENFRIAMIENTO = 12;     // h de enfriamiento que se simulan
const HOLGURA = 42.7e-6 * Math.exp(-0.05 * 8);   // m, holgura entre espiras (8 MPa de bobinado)

// Propiedades del acero (Eurocódigo 3), T en °C
function cpAcero(T) {
  T = Math.min(Math.max(T, 20), 725);
  if (T < 600) return 425 + 0.773 * T - 1.69e-3 * T * T + 2.22e-6 * T * T * T;
  return 666 + 13002 / (738 - T);
}
const lamAcero = (T) => (T < 800 ? 54 - 0.0333 * Math.max(T, 20) : 27.3);
const lamGas = {
  H2: (T) => 0.18 * Math.pow((T + 273.15) / 300, 0.75),
  HNx: (T) => 0.03 * Math.pow((T + 273.15) / 300, 0.75),
};
const lamRadial = (T, espesor, gasNombre) => { const ds = espesor / 1000; return (ds + HOLGURA) / (ds / lamAcero(T) + HOLGURA / lamGas[gasNombre](T)); };

// Propiedades termofísicas a una temperatura (para la tabla del dashboard)
export function termofisicas(p, T) {
  const cp = cpAcero(T), lz = lamAcero(T), lr = lamRadial(T, p.espesor, p.gas);
  return { cp, lz, lr, rho: RHO, az: lz / (RHO * cp), ar: lr / (RHO * cp), lgas: lamGas[p.gas](T) };
}

// Tablas por temperatura (0–800 °C cada 0.5 °C) para no evaluar funciones en cada paso
const PASO_LUT = 0.5, N_LUT = 1601;
function tablas(p) {
  const Q = p.Q * 1000;
  const cp = new Float64Array(N_LUT), lz = new Float64Array(N_LUT), lr = new Float64Array(N_LUT), dosis = new Float64Array(N_LUT);
  for (let n = 0; n < N_LUT; n++) {
    const T = n * PASO_LUT;
    cp[n] = cpAcero(T);
    lz[n] = lamAcero(T);
    lr[n] = lamRadial(T, p.espesor, p.gas);
    dosis[n] = Math.exp(-(Q / R_GAS) * (1 / (T + 273.15) - 1 / T_REF_K)) / 3600;   // h-eq por segundo
  }
  return { cp, lz, lr, dosis };
}

export function geometria(p) {
  const Ri = p.diamInt / 2000, H = p.ancho / 1000;
  const Ro = Math.sqrt(Ri * Ri + (p.peso * 1000 / RHO) / (Math.PI * H));
  const espiras = Math.round((Ro - Ri) / (p.espesor / 1000 + HOLGURA));
  return { Ri, Ro, H, espiras };
}

export function gas(t, p) {   // t en h
  if (t < p.tRampa) return T0 + (p.Tsat - T0) * t / p.tRampa;
  if (t < p.tRampa + p.tSat) return p.Tsat;
  return T_FIN_GAS + (p.Tsat - T_FIN_GAS) * Math.exp(-(t - p.tRampa - p.tSat) / (p.tauEnf || 6));
}

// h de cada cara: [ojo, exterior, abajo, arriba]
const caras = (p) => p.hCaras || [p.h, p.h, p.h, p.h];

// Prepara malla, conductancias geométricas y paso de tiempo estable
function preparar(p, Nr, Nz) {
  const { Ri, Ro, H } = geometria(p);
  const dr = (Ro - Ri) / Nr, dz = H / Nz, N = Nr * Nz;
  const r = new Float64Array(Nr), V = new Float64Array(Nr);
  for (let i = 0; i < Nr; i++) { r[i] = Ri + (i + 0.5) * dr; V[i] = r[i] * dr * dz; }   // 2π se cancela
  const L = tablas(p), hMax = Math.max(...caras(p));
  // Paso estable: dt < ρ·c·V / ΣG con las conductividades más altas y el calor específico más bajo
  let lrMax = 0, lzMax = 0;
  for (let n = 0; n < N_LUT; n++) { lrMax = Math.max(lrMax, L.lr[n]); lzMax = Math.max(lzMax, L.lz[n]); }
  let dt = Infinity;
  for (let i = 0; i < Nr; i++) {
    const G = lrMax * ((r[i] - dr / 2) + (r[i] + dr / 2)) * dz / dr + 2 * lzMax * r[i] * dr / dz + 2 * hMax * r[i] * dr + hMax * Ro * dz;
    dt = Math.min(dt, RHO * cpAcero(20) * V[i] / G);
  }
  const g = {
    rm: r.map((ri) => (ri - dr / 2) * dz / dr), rp: r.map((ri) => (ri + dr / 2) * dz / dr), z: r.map((ri) => ri * dr / dz),
    cara: r.map((ri) => ri * dr), V, Gin: Ri * dz, Gout: Ro * dz, dr2: dr / 2, dz2: dz / 2,
  };
  return { Ri, Ro, H, dr, dz, N, Nr, Nz, r, V, L, g, LR: new Float64Array(N), LZ: new Float64Array(N), iCp: new Int32Array(N), dt: 0.9 * dt };
}

// Un paso de Euler explícito. T y D (dosis) se actualizan en sitio; Tn es el buffer de trabajo.
// La temperatura siempre queda entre 0 y 800 °C, así que el índice de las tablas no necesita recorte.
function paso(m, p, T, D, Tn, Tg, dt) {
  const { Nr, Nz, N, L, g, LR, LZ, iCp } = m;
  const [hIn, hOut, hBot, hTop] = caras(p);
  for (let k = 0; k < N; k++) { const n = (T[k] * 2 + 0.5) | 0; LR[k] = L.lr[n]; LZ[k] = L.lz[n]; iCp[k] = n; }
  for (let j = 0; j < Nz; j++) {
    for (let i = 0; i < Nr; i++) {
      const k = j * Nr + i, Tk = T[k], lr = LR[k], lz = LZ[k];
      let q = 0;
      // radial
      if (i > 0) q += 0.5 * (lr + LR[k - 1]) * g.rm[i] * (T[k - 1] - Tk);
      else q += g.Gin / (1 / hIn + g.dr2 / lr) * (Tg - Tk);
      if (i < Nr - 1) q += 0.5 * (lr + LR[k + 1]) * g.rp[i] * (T[k + 1] - Tk);
      else q += g.Gout / (1 / hOut + g.dr2 / lr) * (Tg - Tk);
      // axial
      if (j > 0) q += 0.5 * (lz + LZ[k - Nr]) * g.z[i] * (T[k - Nr] - Tk);
      else q += g.cara[i] / (1 / hBot + g.dz2 / lz) * (Tg - Tk);
      if (j < Nz - 1) q += 0.5 * (lz + LZ[k + Nr]) * g.z[i] * (T[k + Nr] - Tk);
      else q += g.cara[i] / (1 / hTop + g.dz2 / lz) * (Tg - Tk);
      const n = iCp[k];
      Tn[k] = Tk + dt * q / (RHO * L.cp[n] * g.V[i]);
      D[k] += L.dosis[n] * dt;
    }
  }
  T.set(Tn);
}

function avanzar(m, p, T, D, Tn, desde, hasta) {   // segundos
  let s = desde;
  while (s < hasta - 1e-9) {
    const h = Math.min(m.dt, hasta - s);
    paso(m, p, T, D, Tn, gas((s + h / 2) / 3600, p), h);
    s += h;
  }
}

// Simulación completa con cuadros para animar (cada dtCuadro horas)
// inicial (opcional): { t, T, D } — la simulación arranca en t (h de proceso) con T (°C) y dosis acumulada D (h-eq) por
// celda (Nr·Nz valores, celda k = j·Nr + i) y sigue con la receta de `p` desde ahí. Es la proyección del 3D en vivo desde el
// estado del gemelo (src/campovivo.js, estadoInicialDe). Los cuadros empiezan en t0 = inicial.t (tiempos[c] = t0 + c·dtCuadro).
export function simular(p, { Nr = 18, Nz = 18, dtCuadro = 0.25, inicial = null } = {}) {
  const m = preparar(p, Nr, Nz);
  const total = p.tRampa + p.tSat + T_ENFRIAMIENTO;
  const t0 = inicial ? Math.min(Math.max(0, inicial.t), total) : 0;
  if (inicial && (inicial.T?.length !== m.N || inicial.D?.length !== m.N)) throw new Error(`simular: el estado inicial debe traer ${m.N} valores de T y de D`);
  const T = inicial ? Float64Array.from(inicial.T, (v) => Math.min(800, Math.max(0, v))) : new Float64Array(m.N).fill(T0);
  const D = inicial ? Float64Array.from(inicial.D, (v) => Math.max(0, v)) : new Float64Array(m.N), Tn = new Float64Array(m.N);
  const nCuadros = Math.floor((total - t0) / dtCuadro + 1e-9) + 1;
  const cuadrosT = new Float32Array(nCuadros * m.N), cuadrosD = new Float32Array(nCuadros * m.N);
  const tiempos = new Float32Array(nCuadros), gasT = new Float32Array(nCuadros);
  let dTmax = 0;
  for (let c = 0; c < nCuadros; c++) {
    if (c > 0) avanzar(m, p, T, D, Tn, (t0 + (c - 1) * dtCuadro) * 3600, (t0 + c * dtCuadro) * 3600);
    cuadrosT.set(T, c * m.N); cuadrosD.set(D, c * m.N); tiempos[c] = t0 + c * dtCuadro; gasT[c] = gas(t0 + c * dtCuadro, p);
    let a = Infinity, b = -Infinity;
    for (let k = 0; k < m.N; k++) { a = Math.min(a, T[k]); b = Math.max(b, T[k]); }
    dTmax = Math.max(dTmax, b - a);
  }
  // Punto frío: menor dosis al final. Punto caliente: mayor dosis.
  let kFrio = 0, kCal = 0;
  for (let k = 1; k < m.N; k++) { if (D[k] < D[kFrio]) kFrio = k; if (D[k] > D[kCal]) kCal = k; }
  const serie = (k, arr) => Float32Array.from({ length: nCuadros }, (_, f) => arr[f * m.N + k]);
  const frioT = serie(kFrio, cuadrosT);
  const iFinSat = Math.min(nCuadros - 1, Math.max(0, Math.round((p.tRampa + p.tSat - t0) / dtCuadro)));
  const iIgual = frioT.findIndex((v) => v >= p.Tsat - 10);
  return {
    Nr, Nz, N: m.N, nCuadros, dtCuadro, t0, tiempos, gasT, cuadrosT, cuadrosD,
    geo: { Ri: m.Ri, Ro: m.Ro, H: m.H },
    frio: { k: kFrio, i: kFrio % Nr, j: (kFrio / Nr) | 0, T: frioT, D: serie(kFrio, cuadrosD) },
    caliente: { k: kCal, i: kCal % Nr, j: (kCal / Nr) | 0, T: serie(kCal, cuadrosT), D: serie(kCal, cuadrosD) },
    dosisFrio: D[kFrio], TmaxFrio: Math.max(...frioT), TfrioFinSat: frioT[iFinSat], dTmax,
    tIgualacion: iIgual >= 0 ? tiempos[iIgual] : null,
  };
}

// Gemelo incremental: mismo esquema que simular(), pero el gas lo dicta quien llama (sensores o receta).
// h: número o [ojo, exterior, abajo, arriba]; si se omite se usa p.hCaras / p.h.
// avanzar(dtSeg, Tgas, factorH): factorH (0–1] escala el h de las cuatro caras (p. ej. con el ventilador detenido);
// solo baja el h, así que el paso estable calculado con el h nominal sigue valiendo. Sin `h` el gemelo usa el MISMO objeto
// `p` (la planta virtual cambia p.hCaras desde afuera); con factorH ≠ 1 se reescribe p.hCaras.
export function crearGemelo(p, h, { Nr = 18, Nz = 18 } = {}) {
  const pp = h == null ? p : { ...p, hCaras: Array.isArray(h) ? h : [h, h, h, h] };
  const m = preparar(pp, Nr, Nz), hNominal = caras(pp).slice();
  const T = new Float64Array(m.N).fill(T0), D = new Float64Array(m.N), Tn = new Float64Array(m.N);
  let t = 0, kFrio = 0, factor = 1;
  const g = {
    avanzar(dtSeg, Tgas, factorH = 1) {
      const f = Math.min(1, Math.max(0.05, Number.isFinite(factorH) ? factorH : 1));
      if (f !== factor) { factor = f; pp.hCaras = hNominal.map((x) => x * f); }
      let resto = dtSeg;
      while (resto > 1e-9) { const dt = Math.min(m.dt, resto); paso(m, pp, T, D, Tn, Tgas, dt); resto -= dt; }
      t += dtSeg;
      kFrio = 0;
      for (let k = 1; k < m.N; k++) if (D[k] < D[kFrio] - 1e-12) kFrio = k;
      return g.estado();
    },
    estado() { return { t, Tfrio: T[kFrio], dosisFrio: D[kFrio], kFrio, factorH: factor }; },
    get T() { return T; }, get D() { return D; }, N: m.N, Nr, Nz,
  };
  return g;
}

// Dosis del punto frío para varios tiempos de saturación, compartiendo el calentamiento:
// se simula una sola vez hasta la saturación más larga y desde cada candidato se "bifurca" el enfriamiento.
export function barrerSaturacion(p, candidatos, { Nr = 14, Nz = 14, horasEnfriamiento = 5 } = {}) {
  const tMax = Math.max(...candidatos);
  const pLargo = { ...p, tSat: tMax };
  const m = preparar(pLargo, Nr, Nz);
  const T = new Float64Array(m.N).fill(T0), D = new Float64Array(m.N), Tn = new Float64Array(m.N);
  const orden = [...candidatos].sort((a, b) => a - b);
  const salida = new Map();
  let t = 0;
  for (const c of orden) {
    const fin = (p.tRampa + c) * 3600;
    avanzar(m, pLargo, T, D, Tn, t, fin); t = fin;
    const Tf = Float64Array.from(T), Df = Float64Array.from(D);
    avanzar(m, { ...p, tSat: c }, Tf, Df, Tn, fin, fin + horasEnfriamiento * 3600);
    let dmin = Infinity;
    for (let k = 0; k < m.N; k++) dmin = Math.min(dmin, Df[k]);
    salida.set(c, dmin);
  }
  return candidatos.map((c) => salida.get(c));
}
