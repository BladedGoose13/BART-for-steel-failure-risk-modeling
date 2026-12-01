// Modelo de propiedades de DEMOSTRACIÓN: cinética de recristalización (JMAK) a partir de la dosis.
// Se reemplaza por el BART entrenado (árboles exportados a JSON). Los números son ilustrativos.

// El BART real es «acero general, sin familia ni sector» (su tabla solo trae la familia 'general'): toda la app usa una
// sola familia y una sola especificación. El modelo de demostración usa los parámetros del acero comercial.
export const FAMILIAS = {
  general: { nombre: 'Acero general', fReq: 1.0, ys: [31, 82], uts: [49, 90], el: [38, 6] },
};
const FAM = FAMILIAS.general;

const inf = Infinity;   // límites [mín, máx] de cedencia (ksi), resistencia (ksi) y elongación (%)
// Una sola especificación: cedencia ≤ 40 ksi y elongación ≥ 30 % (ASTM A1008, provisional); costo de reclamo de ejemplo.
export const SECTORES = {
  general: { nombre: 'Acero general · ASTM A1008 (provisional)', lo: [-inf, -inf, 30], hi: [40, inf, inf], reclamo: 200, ejemplo: true },
};
const spec = () => SECTORES.general;

export const PROPIEDADES = [
  { clave: 'ys', nombre: 'Cedencia', unidad: 'ksi' },
  { clave: 'uts', nombre: 'Resistencia', unidad: 'ksi' },
  { clave: 'el', nombre: 'Elongación', unidad: '%' },
];

export const HISTORIAL = { dMin: 0.3, dMax: 6 };   // dosis del punto frío (h-eq) vistas en los datos: BART no extrapola
const HISTORIAL_EJEMPLO = { ...HISTORIAL };          // con la tabla real se reemplaza por tabla.dominio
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

export const dosisRequerida = (p) => 0.5 * Math.pow(65 / p.reduccion, 1.5) * FAM.fReq;

// Propiedades medias para una dosis dada (y una dosis requerida dada)
function medias(p, dosis, tReq) {
  const f = FAM;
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

// ── Interfaz del modelo de propiedades ──────────────────────────────────────────────────────────
// predecir(rollo, dosis) → { mu: [draws ys, draws uts, draws el], sigma: [3] }   (ver docs/02, "Modelo")
// Dos implementaciones intercambiables con configurarModelo(): 'demo' (JMAK, por defecto) y 'tabla'
// (tabla de consulta exportada del BART, ver docs/02 y el notebook).
function predecirDemo(p, dosis) {
  const tReq = dosisRequerida(p), extra = 1 + 2.5 * fueraDelHistorial(dosis);
  const mu = [[], [], []];
  for (let d = 0; d < N_DRAWS; d++) {
    const m = medias(p, dosis, tReq * Math.exp(SD_CINETICA * extra * Z[4 * d]));
    for (let k = 0; k < 3; k++) mu[k].push(m[k] + SD_EPISTEMICO[k] * extra * Z[4 * d + 1 + k]);
  }
  return { mu, sigma: SD_ALEATORIO };
}

// Formato de la tabla (JSON):
// { ejemplo: bool, version: 1, ejes: { dosis: [...], espesor: [...], reduccion: [...] }, sigma: [3],
//   familias: { CS: { mu: [id][ie][ir][prop] → [draws...] }, ... } }
// Rejilla regular por familia; interpolación multilineal en dosis (log), espesor y reducción; los draws se
// interpolan índice a índice (cada draw es un modelo plausible). Fuera de la rejilla se sujeta al borde.
const posicion = (eje, x) => {   // → [índice inferior, fracción hacia el siguiente]
  const n = eje.length;
  if (n < 2 || x <= eje[0]) return [0, 0];
  if (x >= eje[n - 1]) return [n - 2, 1];
  let i = 0; while (eje[i + 1] < x) i++;
  return [i, (x - eje[i]) / (eje[i + 1] - eje[i])];
};
function predecirTabla(tabla, p, dosis) {
  // El BART real no separa por familia: trae una sola, 'general', que vale para todos los rollos
  const fam = tabla.familias.general || Object.values(tabla.familias)[0];
  if (!fam) throw new Error('La tabla del modelo no tiene la familia general');
  const { dosis: ed, espesor: ee, reduccion: er } = tabla.ejes;
  const ld = ed.map(Math.log);
  const dc = Math.min(Math.max(dosis, ed[0]), ed[ed.length - 1]);
  const [i, fd] = posicion(ld, Math.log(dc)), [j, fe] = posicion(ee, p.espesor), [l, fr] = posicion(er, p.reduccion);
  const K = fam.mu[0][0][0][0].length, mu = [0, 1, 2].map(() => new Float64Array(K));
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
    const w = (a ? fd : 1 - fd) * (b ? fe : 1 - fe) * (c ? fr : 1 - fr);
    if (w === 0) continue;
    const nodo = fam.mu[Math.min(i + a, ed.length - 1)][Math.min(j + b, ee.length - 1)][Math.min(l + c, er.length - 1)];
    for (let k = 0; k < 3; k++) for (let d = 0; d < K; d++) mu[k][d] += w * nodo[k][d];
  }
  // El BART no extrapola: fuera del historial se ensancha la dispersión de los draws alrededor de su media
  const extra = 1 + 2.5 * fueraDelHistorial(dosis);
  if (extra > 1) for (let k = 0; k < 3; k++) {
    const m = mu[k].reduce((x, y) => x + y, 0) / K;
    for (let d = 0; d < K; d++) mu[k][d] = m + extra * (mu[k][d] - m);
  }
  return { mu, sigma: tabla.sigma };
}

let implementacion = { tipo: 'demo', tabla: null };
export const modeloActual = () => implementacion.tipo;
// ¿Las propiedades vienen del BART real de Max (tabla con ejemplo: false)?
export const esBartReal = () => implementacion.tipo === 'tabla' && implementacion.tabla && implementacion.tabla.ejemplo === false;
// configurarModelo({ tipo: 'demo' }) | configurarModelo({ tipo: 'tabla', tabla: <objeto JSON> })
export function configurarModelo({ tipo = 'demo', tabla = null } = {}) {
  if (tipo === 'tabla' && !(tabla && tabla.ejes && tabla.familias && tabla.sigma)) throw new Error('Tabla del modelo inválida');
  if (tipo !== 'demo' && tipo !== 'tabla') throw new Error(`Modelo desconocido: ${tipo}`);
  implementacion = { tipo, tabla };
  // El dominio válido de la dosis (lo que vio el BART) sale de la tabla cuando lo trae: { dMin, dMax } en h-eq
  const dom = tipo === 'tabla' && tabla.dominio;
  if (dom && Number.isFinite(dom.dMin) && Number.isFinite(dom.dMax)) Object.assign(HISTORIAL, { dMin: dom.dMin, dMax: dom.dMax });
  else Object.assign(HISTORIAL, HISTORIAL_EJEMPLO);
}
// Carga la tabla desde una URL (JSON) y activa la implementación 'tabla'
export async function cargarTablaModelo(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo leer la tabla del modelo (${r.status})`);
  configurarModelo({ tipo: 'tabla', tabla: await r.json() });
}
export const predecir = (p, dosis) => implementacion.tipo === 'tabla' ? predecirTabla(implementacion.tabla, p, dosis) : predecirDemo(p, dosis);

// Predicción con incertidumbre y riesgo de salir de spec para un sector
const DOMINIOS = [[15, 100], [35, 110], [0, 50]];
export function evaluar(p, dosis, sector, { curvas = false } = {}) {
  const lim = spec(), tReq = dosisRequerida(p);
  const { mu, sigma } = predecir(p, dosis), N = mu[0].length;
  const pDraw = new Float64Array(N);
  // P(fuera) = máx. de las P por propiedad, NO 1 − Π(1 − p_k): en los datos cedencia y elongación fallan juntas
  // (6.0 % y 5.0 % por separado, 6.4 % en total); tratarlas como independientes contaba dos veces las fallas.
  for (let d = 0; d < N; d++) {
    let pMax = 0;
    for (let k = 0; k < 3; k++) {
      const v = mu[k][d], s = sigma[k];
      pMax = Math.max(pMax, Phi((lim.lo[k] - v) / s) + (1 - Phi((lim.hi[k] - v) / s)));
    }
    pDraw[d] = pMax;
  }
  const orden = Float64Array.from(pDraw).sort();
  const props = PROPIEDADES.map((pr, k) => {
    const v = Float64Array.from(mu[k]).sort();
    const media = v.reduce((a, b) => a + b, 0) / v.length;
    const sTot = Math.sqrt(sigma[k] ** 2 + (v[Math.floor(0.84 * v.length)] - v[Math.floor(0.16 * v.length)]) ** 2 / 4);
    const s = sigma[k], salida = { ...pr, media, p10: media - 1.2816 * sTot, p90: media + 1.2816 * sTot, lo: lim.lo[k], hi: lim.hi[k] };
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
    p: pDraw.reduce((a, b) => a + b, 0) / N,
    p10: orden[Math.floor(0.1 * N)], p50: orden[Math.floor(0.5 * N)], p90: orden[Math.floor(0.9 * N)], pDraws: pDraw,
    props, tReq, margen: dosis / tReq,
    recristalizado: 1 - Math.exp(-3 * Math.pow(Math.max(dosis, 0) / tReq, 1.5)),
    fuera: !dentroDelHistorial(dosis),
  };
}

// Costos de ejemplo, en unidades de "una prueba de tensión" (pr). Se reemplazan por los de Ternium.
export const COSTOS = { hora: 10, prueba: 1, interno: 85 };
export const umbral = (sector, c = COSTOS) => c.prueba / (spec().reclamo - c.interno);

// Cada rollo se prueba o se envía, lo que salga más barato con su P90
const calidadRollo = (p90, sector, c) => Math.min(c.prueba + p90 * c.interno, p90 * spec().reclamo);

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
  const ND = validos[0].evs[0].pDraws.length, tDraws = new Float64Array(ND);
  for (let d = 0; d < ND; d++) {
    let mejor = Infinity;
    for (const f of validos) {
      let cst = c.hora * f.t;
      for (let k = 0; k < rollos.length; k++) cst += calidadRollo(f.evs[k].pDraws[d], rollos[k].sector, c);
      if (cst < mejor - 1e-9) { mejor = cst; tDraws[d] = f.t; }
    }
  }
  const orden = Float64Array.from(tDraws).sort();
  const ventana = enHistorial.length ? [enHistorial[0].t, enHistorial[enHistorial.length - 1].t] : null;
  return { filas, opt, tDraws, ventana, tP10: orden[Math.floor(0.1 * ND)], tP50: orden[Math.floor(0.5 * ND)], tP90: orden[Math.floor(0.9 * ND)] };
}

// El rollo que manda: el de mayor P90 de falla; si todos están limpios, el de menor margen de dosis
export function rolloCritico(evs) {
  const limpios = evs.every((e) => e.p90 < 1e-4);
  let k = 0;
  evs.forEach((e, i) => { if (limpios ? e.margen < evs[k].margen : e.p90 > evs[k].p90) k = i; });
  return k;
}
