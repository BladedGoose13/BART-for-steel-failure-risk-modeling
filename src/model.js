// Modelo de propiedades de DEMOSTRACIÓN: cinética de recristalización (JMAK) a partir de la dosis.
// Se reemplaza por el BART entrenado (árboles exportados a JSON). Los números son ilustrativos.

export const FAMILIAS = {
  CS:   { nombre: 'CS · comercial',        fReq: 1.0, ys: [31, 82],   uts: [49, 90],  el: [38, 6] },
  IF:   { nombre: 'IF · sin intersticiales', fReq: 1.6, ys: [24, 75],   uts: [44, 85],  el: [43, 6] },
  MS:   { nombre: 'MS · media resistencia', fReq: 1.4, ys: [44, 90],   uts: [58, 98],  el: [29, 5] },
  GR50: { nombre: 'GR50 · estructural',    fReq: 2.0, ys: [60, 95],   uts: [74, 105], el: [22, 4] },
};

const inf = Infinity;   // límites [mín, máx] de cedencia (ksi), resistencia (ksi) y elongación (%)
export const SECTORES = {
  general:      { nombre: 'Uso general',  lo: [-inf, -inf, 30], hi: [40, inf, inf], reclamo: 200, ejemplo: false },
  automotriz:   { nombre: 'Automotriz',   lo: [-inf, -inf, 34], hi: [35, inf, inf], reclamo: 500, ejemplo: true },
  construccion: { nombre: 'Construcción', lo: [50, 65, 12],     hi: [inf, inf, inf], reclamo: 300, ejemplo: true },
};

export const PROPIEDADES = [
  { clave: 'ys', nombre: 'Cedencia', unidad: 'ksi' },
  { clave: 'uts', nombre: 'Resistencia', unidad: 'ksi' },
  { clave: 'el', nombre: 'Elongación', unidad: '%' },
];

export const HISTORIAL = { dMin: 0.3, dMax: 6 };   // dosis del punto frío (h-eq) vistas en los datos: BART no extrapola
const SD_ALEATORIO = [2.6, 2.4, 1.9];              // ruido de proceso por propiedad
const SD_EPISTEMICO = [1.0, 1.0, 0.8];             // incertidumbre del modelo dentro del historial
const SD_CINETICA = 0.15;                          // incertidumbre (log) de la dosis requerida
const N_DRAWS = 200;

// Normales fijas (semilla) para que los resultados no "tiemblen" al mover parámetros
function normales(n, semilla) {
  let a = semilla >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Float64Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()));
}
const Z = normales(N_DRAWS * 4, 7);

export const dosisRequerida = (p) => 0.5 * Math.pow(65 / p.reduccion, 1.5) * FAMILIAS[p.familia].fReq;

// Propiedades medias para una dosis dada (y una dosis requerida dada)
function medias(p, dosis, tReq) {
  const f = FAMILIAS[p.familia];
  const x = 1 - Math.exp(-3 * Math.pow(Math.max(dosis, 0) / tReq, 1.5));       // fracción recristalizada
  const crecimiento = Math.log(1 + Math.max(0, dosis / tReq - 1));              // sobre-recocido
  const e = p.espesor, red = p.reduccion - 65;
  return [
    f.ys[0] + (f.ys[1] - f.ys[0]) * (1 - x) - 2.5 * crecimiento + 2.5 * (0.8 - e) + 0.06 * red,
    f.uts[0] + (f.uts[1] - f.uts[0]) * (1 - x) - 1.8 * crecimiento + 1.5 * (0.8 - e) + 0.05 * red,
    f.el[0] * x + f.el[1] * (1 - x) + 1.0 * crecimiento + 3 * Math.log(e / 0.8),
  ];
}

const fueraDelHistorial = (d) => 0.6 * Math.max(0, Math.log2(HISTORIAL.dMin / Math.max(d, 1e-4))) + 0.3 * Math.max(0, Math.log2(d / HISTORIAL.dMax));
export const dentroDelHistorial = (d) => d >= HISTORIAL.dMin && d <= HISTORIAL.dMax;

// Normal acumulada (Abramowitz–Stegun 7.1.26)
function Phi(z) {
  if (z === inf) return 1; if (z === -inf) return 0;
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Predicción con incertidumbre y riesgo de salir de spec para un sector
const DOMINIOS = [[15, 100], [35, 110], [0, 50]];
export function evaluar(p, dosis, sector, { curvas = false } = {}) {
  const lim = SECTORES[sector], tReq = dosisRequerida(p);
  const extra = 1 + 2.5 * fueraDelHistorial(dosis);
  const pDraw = new Float64Array(N_DRAWS), mu = [[], [], []];
  for (let d = 0; d < N_DRAWS; d++) {
    const m = medias(p, dosis, tReq * Math.exp(SD_CINETICA * extra * Z[4 * d]));
    let pasa = 1;
    for (let k = 0; k < 3; k++) {
      const v = m[k] + SD_EPISTEMICO[k] * extra * Z[4 * d + 1 + k];
      mu[k].push(v);
      const s = SD_ALEATORIO[k];
      pasa *= 1 - (Phi((lim.lo[k] - v) / s) + (1 - Phi((lim.hi[k] - v) / s)));
    }
    pDraw[d] = 1 - pasa;
  }
  const orden = Float64Array.from(pDraw).sort();
  const props = PROPIEDADES.map((pr, k) => {
    const v = Float64Array.from(mu[k]).sort();
    const media = v.reduce((a, b) => a + b, 0) / v.length;
    const sTot = Math.sqrt(SD_ALEATORIO[k] ** 2 + (v[Math.floor(0.84 * v.length)] - v[Math.floor(0.16 * v.length)]) ** 2 / 4);
    const s = SD_ALEATORIO[k], salida = { ...pr, media, p10: media - 1.2816 * sTot, p90: media + 1.2816 * sTot, lo: lim.lo[k], hi: lim.hi[k] };
    if (curvas) {   // densidad predictiva: mezcla de normales, una por draw del posterior
      const [a, b] = DOMINIOS[k], N = 120, curva = new Float64Array(N);
      let pf = 0;
      for (const m of mu[k]) {
        for (let i = 0; i < N; i++) { const z = (a + ((b - a) * i) / (N - 1) - m) / s; curva[i] += Math.exp(-0.5 * z * z); }
        pf += Phi((lim.lo[k] - m) / s) + (1 - Phi((lim.hi[k] - m) / s));
      }
      for (let i = 0; i < N; i++) curva[i] /= mu[k].length * s * Math.sqrt(2 * Math.PI);
      Object.assign(salida, { curva, dominio: [a, b], pFuera: pf / mu[k].length });
    }
    return salida;
  });
  return {
    p: pDraw.reduce((a, b) => a + b, 0) / N_DRAWS,
    p10: orden[Math.floor(0.1 * N_DRAWS)], p50: orden[Math.floor(0.5 * N_DRAWS)], p90: orden[Math.floor(0.9 * N_DRAWS)], pDraws: pDraw,
    props, tReq, margen: dosis / tReq,
    recristalizado: 1 - Math.exp(-3 * Math.pow(Math.max(dosis, 0) / tReq, 1.5)),
    fuera: !dentroDelHistorial(dosis),
  };
}

// Costos de ejemplo, en unidades de "una prueba de tensión" (pr). Se reemplazan por los de Ternium.
export const COSTOS = { hora: 10, prueba: 1, interno: 85 };
export const umbral = (sector, c = COSTOS) => c.prueba / (SECTORES[sector].reclamo - c.interno);

// Cada rollo se prueba o se envía, lo que salga más barato con su P90
const calidadRollo = (p90, sector, c) => Math.min(c.prueba + p90 * c.interno, p90 * SECTORES[sector].reclamo);

export function decision(ev, sector, c = COSTOS) {
  if (ev.p > 0.25) return { nivel: 'critico', texto: 'Riesgo alto', detalle: 'Re-recocer o alargar la saturación' };
  if (ev.p90 > umbral(sector, c)) return { nivel: 'aviso', texto: 'A laboratorio', detalle: 'El P90 supera el umbral de prueba' };
  return { nivel: 'ok', texto: 'Enviar', detalle: 'El P90 queda bajo el umbral de prueba' };
}

// Barrido de la carga completa: costo por tiempo de saturación, t* (con el P90) y la incertidumbre del óptimo.
// Los draws son los mismos para todos los rollos: cada draw es un modelo plausible que aplica a toda la carga.
export function optimizarCarga(rollos, candidatos, dosis, c = COSTOS) {
  const filas = candidatos.map((t, i) => {
    const evs = rollos.map((r, k) => evaluar(r, dosis[k][i], r.sector));
    const horno = c.hora * t, calidad = evs.reduce((s, ev, k) => s + calidadRollo(ev.p90, rollos[k].sector, c), 0);
    return { t, horno, calidad, total: horno + calidad, evs, dentro: evs.every((ev) => !ev.fuera) };
  });
  // Solo se recomienda donde todos los rollos quedan dentro del historial; si no hay, se avisa
  const enHistorial = filas.filter((f) => f.dentro), validos = enHistorial.length ? enHistorial : filas;
  const opt = validos.reduce((a, b) => (b.total < a.total ? b : a));
  const tDraws = new Float64Array(N_DRAWS);
  for (let d = 0; d < N_DRAWS; d++) {
    let mejor = Infinity;
    for (const f of validos) {
      let cst = c.hora * f.t;
      for (let k = 0; k < rollos.length; k++) cst += calidadRollo(f.evs[k].pDraws[d], rollos[k].sector, c);
      if (cst < mejor - 1e-9) { mejor = cst; tDraws[d] = f.t; }
    }
  }
  const orden = Float64Array.from(tDraws).sort();
  const ventana = enHistorial.length ? [enHistorial[0].t, enHistorial[enHistorial.length - 1].t] : null;
  return { filas, opt, tDraws, ventana, tP10: orden[Math.floor(0.1 * N_DRAWS)], tP50: orden[Math.floor(0.5 * N_DRAWS)], tP90: orden[Math.floor(0.9 * N_DRAWS)] };
}

// El rollo que manda: el de mayor P90 de falla; si todos están limpios, el de menor margen de dosis
export function rolloCritico(evs) {
  const limpios = evs.every((e) => e.p90 < 1e-4);
  let k = 0;
  evs.forEach((e, i) => { if (limpios ? e.margen < evs[k].margen : e.p90 > evs[k].p90) k = i; });
  return k;
}
