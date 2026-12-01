// Traducción a JS, línea por línea, del modelo térmico de Paulina (notebooks/modelo_termico_y_optimizacion_FINAL.ipynb,
// copia literal en fisica/modelo_termico.py). Mismos nombres en camelCase, misma malla, mismo paso de tiempo, mismo
// criterio de punto frío. Paridad numérica contra el Python en test/paridad_fisica.mjs (docs/12_codigo_real.md §4).
// Funciones puras: corren en Node (pruebas, gateway) y en el worker. Sin lógica de interfaz.
//
// Convención de los campos: Float64Array de Nr·Nz en el orden de numpy (C): la celda (i, j) — i en r, j en z — es
// i·Nz + j. (La app dibuja con j·Nr + i; la conversión está en src/fisica/simulacion.js.)
import {
  K0, R_GAS, SIGMA, RHO, LAM_REF, C_REF, PHI, B_GAP, B_OX, LAM_OX, EPS, SIG_P, TAN_TH, ZETA_INV, RAZON_PLACA,
  H_REF_LAT, T_SAT, T_AMB, TAU_ENF, Q_ARRHENIUS, T_REF_DOSIS, D_INT, ESP_MIN, ESP_MAX, ANCHO_MIN, ANCHO_MAX, D_EXT_MAX,
  E_BASE, E_PLACA, N_PLACAS, H_UTIL,
} from './constantes.js';

// ── celda 8: propiedades físicas ─────────────────────────────────────────────────────────────────────────
/** Conductividad del H₂, W/(m K). Ley de potencia anclada en 300 K. */
export const lamGas = (T_K) => 0.186 * (T_K / 300.0) ** 0.80;
/** Viscosidad dinámica del H₂, Pa·s. */
export const muGas = (T_K) => 8.90e-6 * (T_K / 300.0) ** 0.70;
/** Densidad del H₂ por gas ideal, kg/m³. */
export const rhoGas = (T_K, p_abs = 1.05e5) => p_abs * 2.016e-3 / (R_GAS * T_K);
/** Viscosidad cinemática. */
export const nuGas = (T_K, p_abs = 1.05e5) => muGas(T_K) / rhoGas(T_K, p_abs);
/** Conductividad del acero, Eurocódigo 3 reescalada, W/(m K). */
export function lamAcero(T) {
  const base = T > 800.0 ? 27.3 : 54.0 - 0.0333 * T;
  return Math.max(base * (LAM_REF / 54.0), 1e-3);
}
/** Calor específico del acero, Eurocódigo 3 reescalada, J/(kg K). */
export function cpAcero(T_C) {
  const T = Math.min(Math.max(T_C, 0.0), 1200.0);
  let c;
  if (T < 600.0) c = 425 + 7.73e-1 * T - 1.69e-3 * (T * T) + 2.22e-6 * T ** 3;
  else if (T < 735.0) c = 666 + 13002 / Math.max(738 - T, 3.0);
  else if (T < 900.0) c = 545 + 17820 / Math.max(T - 731, 4.0);
  else c = 650;
  return Math.min(c, 5000.0) * (C_REF / 425.0);
}

// ── celda 10: conductividad radial equivalente, Yang ecs. (9)-(17) ───────────────────────────────────────
const PHI_094 = PHI ** 0.94;
/** λr del rollo para una celda a T_C (°C); T_gas_K decide la rama de la ec. (16) (null → usa T_C). */
export function lambdaR(T_C, espesor, T_gas_K = null, eta = 1.0, R_emulsion = 0.0) {
  const Tm = T_C + K0;
  const Tg = T_gas_K == null ? Tm : T_gas_K;
  const lam_s = lamAcero(T_C);
  const lam_g = lamGas(Tm);
  const g_rad = 4.0 * (1 - PHI) * EPS * SIGMA * Tm ** 3 / (2 - EPS);   // 1/R_R ec. (11)
  const g_gas = (1 - PHI) * lam_g / B_GAP;                            // 1/R_G ec. (12)
  const g_con = 1.13 * lam_s * TAN_TH * PHI_094 / SIG_P;              // 1/R_D ec. (13)
  const R_par = 1.0 / (g_rad + g_gas + g_con);
  const R_lam = espesor / lam_s;                                      // ec. (9)
  if (Tg >= 800.0) return (espesor + B_GAP + B_OX) / (R_lam + B_OX / LAM_OX + R_par);
  return eta * (espesor + B_GAP) / (R_lam + R_emulsion + R_par);
}

// ── celda 12: reparto de caudal y h por posición ─────────────────────────────────────────────────────────
/** Fracción del caudal por canal, de abajo hacia arriba. Yang, ecs. (5) y (6). Devuelve { anular, placa }. */
export function repartoCaudal(n_rollos, zeta_inv = ZETA_INV) {
  if (n_rollos < 1) throw new Error('n_rollos ≥ 1');
  const zeta = 1.0 / zeta_inv;
  const n_pl = n_rollos - 1;
  const fd = new Float64Array(Math.max(n_pl, 1));
  if (n_pl >= 1) {
    fd[fd.length - 1] = 1.0 / (2.0 + n_rollos);
    for (let i = n_pl - 2; i >= 0; i--) fd[i] = zeta * fd[i + 1];
  }
  const anular = new Array(n_rollos).fill(1), placa = new Array(n_rollos).fill(0);
  let resto = 1.0;
  for (let k = 0; k < n_rollos; k++) {
    anular[k] = resto;
    if (k < n_pl) { placa[k] = resto * fd[k]; resto -= placa[k]; } else placa[k] = resto;   // canal superior, Qtop
  }
  return { anular, placa };
}

const T_REF_H = T_SAT + K0;
/** h de un canal con la dependencia de la ec. (7): h_ref · frac^0.8 · [λg(T)/λg(Tref)] · [ν(Tref)/ν(T)]^0.8 · ξ */
export function hCanal(frac_caudal, T_gas_K, h_ref, T_ref_K = null, xi = 1.0) {
  const Tr = T_ref_K == null ? T_REF_H : T_ref_K;
  const T = T_gas_K;
  const razon_lam = lamGas(T) / lamGas(Tr);
  const razon_nu = (nuGas(Tr) / nuGas(T)) ** 0.8;
  const realce = T >= 800.0 ? xi : 1.0;
  return h_ref * (+frac_caudal) ** 0.8 * razon_lam * razon_nu * realce;
}

/** Fracciones de caudal de las 4 caras de cada rollo, de abajo hacia arriba: [[frac, h_ref] × 4] en el orden
 *  (interior, exterior, superior, inferior), lista para el motor. */
export function hDeLaPila(n_rollos, h_ref_lat = null, razon_placa = RAZON_PLACA) {
  const hl = h_ref_lat == null ? H_REF_LAT : h_ref_lat;
  const h_ref_pla = hl * razon_placa;
  const { anular, placa } = repartoCaudal(n_rollos);
  const salida = [];
  for (let k = 0; k < n_rollos; k++) {
    const f_lat = anular[k], f_sup = placa[k];
    const f_inf = k === 0 ? 1.0 : placa[k - 1];   // el de abajo recibe del difusor
    salida.push([[f_lat, hl], [f_lat, hl], [f_sup, h_ref_pla], [f_inf, h_ref_pla]]);
  }
  return salida;
}

// ── celda 14: la curva del gas desde la receta ───────────────────────────────────────────────────────────
// np.arange(start, stop, step) con la misma longitud y los mismos valores que numpy (start + i·delta).
function arange(start, stop, step) {
  const n = Math.max(0, Math.ceil((stop - start) / step));
  const out = new Float64Array(n);
  if (!n) return out;
  const delta = (start + step) - start;
  for (let i = 0; i < n; i++) out[i] = i === 0 ? start : (i === 1 ? start + step : start + i * delta);
  return out;
}
/** Programa de consigna del gas protector. Devuelve { t (h), Tg (°C) }. */
export function curvaGas(T_sat = null, t_sat_h = 8.0, t_cal_h = 22.0, t_enf_h = 8.0,
  { forma = 0.45, tau_enf = null, dt_h = 0.02, T_ini = T_AMB } = {}) {
  const Ts = T_sat == null ? T_SAT : T_sat;
  const tauE = tau_enf == null ? TAU_ENF : tau_enf;
  const tau = Math.max(forma * t_cal_h, 1e-3);
  const t_c = arange(0.0, t_cal_h + 0.5 * dt_h, dt_h);
  const den = 1 - Math.exp(-t_cal_h / tau);
  const Tg_c = t_c.map((t) => T_ini + (Ts - T_ini) * (1 - Math.exp(-t / tau)) / den);
  const t_s = arange(dt_h, t_sat_h + 0.5 * dt_h, dt_h).map((t) => t + t_cal_h);
  const t_e0 = arange(dt_h, t_enf_h + 0.5 * dt_h, dt_h);
  const Tg_e = t_e0.map((t) => T_AMB + (Ts - T_AMB) * Math.exp(-t / tauE));
  const t_e = t_e0.map((t) => t + t_cal_h + t_sat_h);
  const n = t_c.length + t_s.length + t_e.length;
  const t = new Float64Array(n), Tg = new Float64Array(n);
  t.set(t_c, 0); t.set(t_s, t_c.length); t.set(t_e, t_c.length + t_s.length);
  Tg.set(Tg_c, 0); Tg.fill(Ts, t_c.length, t_c.length + t_s.length); Tg.set(Tg_e, t_c.length + t_s.length);
  return { t, Tg };
}

/** Duración del calentamiento por balance de energía: t_cal = masa · c(T) · (T_sat − T_amb) / potencia útil. */
export function tCalentamiento(masa_kg, T_sat = null, potencia_util_W = 369e3, T_media_C = 350.0, t_min = 6.0) {
  const Ts = T_sat == null ? T_SAT : T_sat;
  const energia = +masa_kg * cpAcero(T_media_C) * (Ts - T_AMB);
  return Math.max(t_min, energia / potencia_util_W / 3600.0);
}

/** round() de Python (mitades al par), para reproducir `round(x * 4) / 4` de simular_pila. */
export function redondearPy(x) {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
/** El t_cal que usa simular_pila cuando no se da: el balance redondeado a 0.25 h. */
export const tCalDeLaPila = (masa_kg, T_sat = null, potencia_W = 369e3) => redondearPy(tCalentamiento(masa_kg, T_sat, potencia_W) * 4) / 4;

// ── celda 16: geometría del rollo ────────────────────────────────────────────────────────────────────────
/** Un rollo de acero (unidades SI: m, kg). Valida contra los rangos comerciales de Ternium. */
export class Rollo {
  constructor(id, espesor, ancho, peso, espesor_entrada = null,
    { destino = 'general', grado = 'SAE 1006', d_int = D_INT, validar = true } = {}) {
    this.id = id;
    this.espesor = +espesor;          // m, lámina ya laminada en frío
    this.ancho = +ancho;              // m, = altura del rollo en la pila
    this.peso = +peso;                // kg
    this.espesor_entrada = espesor_entrada;   // m, al tándem; da la reducción en frío
    this.destino = destino;
    this.grado = grado;
    this.r1 = d_int / 2;
    if (validar) this.validar();
  }
  get largo() { return this.peso / (RHO * this.espesor * this.ancho); }
  get r2() { return Math.sqrt(this.r1 ** 2 + this.espesor * this.largo / Math.PI); }
  get d_ext() { return 2 * this.r2; }
  get pared() { return this.r2 - this.r1; }
  get n_vueltas() { return this.pared / this.espesor; }
  get reduccion() { return this.espesor_entrada == null ? null : 1 - this.espesor / this.espesor_entrada; }
  /** Errores fuera de los rangos comerciales de Ternium (lista vacía si el rollo es válido). */
  errores() {
    const e = [];
    if (!(ESP_MIN <= this.espesor && this.espesor <= ESP_MAX)) e.push(`espesor ${(this.espesor * 1e3).toFixed(2)} mm fuera de [${(ESP_MIN * 1e3).toFixed(2)}, ${(ESP_MAX * 1e3).toFixed(2)}]`);
    if (!(ANCHO_MIN <= this.ancho && this.ancho <= ANCHO_MAX)) e.push(`ancho ${(this.ancho * 1e3).toFixed(0)} mm fuera de [${(ANCHO_MIN * 1e3).toFixed(0)}, ${(ANCHO_MAX * 1e3).toFixed(0)}]`);
    if (!(7645 <= this.peso && this.peso <= 23007)) e.push(`peso ${(this.peso / 1000).toFixed(1)} t fuera de [7.6, 23.0]`);
    if (this.d_ext > D_EXT_MAX) e.push(`la combinación da d_ext = ${this.d_ext.toFixed(3)} m, mayor que el máximo de ${D_EXT_MAX.toFixed(3)} m: baja el peso o sube el espesor`);
    const red = this.reduccion;
    if (red != null && !(0.40 <= red && red <= 0.81)) e.push(`reducción en frío ${red.toFixed(3)} fuera de [0.40, 0.81]`);
    return e;
  }
  /** Rechazo duro fuera de los rangos comerciales de Ternium. */
  validar() {
    const e = this.errores();
    if (e.length) throw new Error(`rollo ${this.id}: ` + e.join('; '));
  }
  /** Tiempo característico de difusión radial, h. */
  tauDifusionH(T_C = 600.0) {
    const lam = lambdaR(T_C, this.espesor, T_C + K0);
    const alfa = lam / (RHO * cpAcero(T_C));
    return this.pared ** 2 / alfa / 3600.0;
  }
}
/** Altura ocupada: base + láminas + placas entre rollos. */
export const alturaPila = (rollos) => E_BASE + rollos.reduce((s, r) => s + r.ancho, 0) + E_PLACA * N_PLACAS(rollos.length);
export const cabeLaPila = (rollos) => alturaPila(rollos) <= H_UTIL;
/** Ancho medio máximo que admite una pila de n rollos. */
export const anchoMedioMaximo = (n) => (H_UTIL - E_BASE - E_PLACA * N_PLACAS(n)) / n;

// ── celda 18: motor r–z por volúmenes finitos cilíndricos ────────────────────────────────────────────────
function linspace(a, b, n) {
  const out = new Float64Array(n), step = (b - a) / (n - 1);
  for (let i = 0; i < n; i++) out[i] = i * step + a;
  if (n > 1) out[n - 1] = b;
  return out;
}

/** Malla, volúmenes y áreas de un rollo (lo mismo que arma simular_rollo y _malla de la celda 35). */
export function malla(rollo, Nr = 24, Nz = 16) {
  const r = linspace(rollo.r1, rollo.r2, Nr), z = linspace(0.0, rollo.ancho, Nz);
  const dr = r[1] - r[0], dz = z[1] - z[0];
  const wr = new Float64Array(Nr).fill(dr); wr[0] = wr[Nr - 1] = dr / 2;
  const wz = new Float64Array(Nz).fill(dz); wz[0] = wz[Nz - 1] = dz / 2;
  const N = Nr * Nz, V = new Float64Array(N), A_rp = new Float64Array(N), A_rm = new Float64Array(N), A_z = new Float64Array(N);
  const dosPi = 2 * Math.PI;
  for (let i = 0; i < Nr; i++) {
    const r_mas = Math.min(r[i] + dr / 2, rollo.r2), r_menos = Math.max(r[i] - dr / 2, rollo.r1);
    for (let j = 0; j < Nz; j++) {
      const k = i * Nz + j;
      V[k] = (dosPi * r[i] * wr[i]) * wz[j];
      A_rp[k] = dosPi * r_mas * wz[j];
      A_rm[k] = dosPi * r_menos * wz[j];
      A_z[k] = dosPi * r[i] * wr[i] * 1;
    }
  }
  // buffers de trabajo del paso
  const b = () => new Float64Array(N);
  return { rollo, Nr, Nz, N, r, z, dr, dz, V, A_rp, A_rm, A_z, lr: b(), la: b(), rc: b(), flujo: b(), suma: b() };
}

/** h de las 4 caras (interior, exterior, superior, inferior) con el gas a TgK. */
export const hDeCaras = (caras_h, TgK) => caras_h.map(([f, hr]) => hCanal(f, TgK, hr));

/** Un paso de Euler explícito, idéntico al cuerpo del bucle de simular_rollo. T y D se actualizan en sitio.
 *  dtMax recorta el paso estable (instantes guardados y fin de la curva). Devuelve el dt usado (s). */
export function pasoRollo(m, T, D, Tg, hs, dtMax = Infinity, seguridad = 0.8) {
  const { Nr, Nz, N, V, A_rp, A_rm, A_z, dr, dz, lr, la, rc, flujo, suma } = m;
  const esp = m.rollo.espesor, TgK = Tg + K0;
  const [h_int, h_ext, h_sup, h_inf] = hs;
  for (let k = 0; k < N; k++) {
    const Tk = T[k];
    lr[k] = lambdaR(Tk, esp, TgK); la[k] = lamAcero(Tk); rc[k] = RHO * cpAcero(Tk);
    flujo[k] = 0; suma[k] = 0;
  }
  // conductancias radiales: (i, j)–(i+1, j)
  for (let i = 0; i < Nr - 1; i++) {
    for (let j = 0; j < Nz; j++) {
      const k = i * Nz + j, k2 = k + Nz;
      const G = 0.5 * (lr[k] + lr[k2]) * A_rp[k] / dr;
      flujo[k] += G * (T[k2] - T[k]); suma[k] += G;
    }
  }
  for (let i = 1; i < Nr; i++) {
    for (let j = 0; j < Nz; j++) {
      const k = i * Nz + j, k1 = k - Nz;
      const G = 0.5 * (lr[k1] + lr[k]) * A_rp[k1] / dr;
      flujo[k] += G * (T[k1] - T[k]); suma[k] += G;
    }
  }
  // conductancias axiales: (i, j)–(i, j+1)
  for (let i = 0; i < Nr; i++) {
    for (let j = 0; j < Nz - 1; j++) {
      const k = i * Nz + j;
      const G = 0.5 * (la[k] + la[k + 1]) * A_z[k] / dz;
      flujo[k] += G * (T[k + 1] - T[k]); suma[k] += G;
    }
    for (let j = 1; j < Nz; j++) {
      const k = i * Nz + j;
      const G = 0.5 * (la[k - 1] + la[k]) * A_z[k - 1] / dz;
      flujo[k] += G * (T[k - 1] - T[k]); suma[k] += G;
    }
  }
  // convección (mismo orden que numpy: interior, exterior, abajo, arriba) en un arreglo aparte que se suma al final
  const conv = m.conv || (m.conv = new Float64Array(N));
  conv.fill(0);
  for (let j = 0; j < Nz; j++) { const k = j; const hA = h_int * A_rm[k]; conv[k] += hA * (Tg - T[k]); suma[k] += hA; }
  for (let j = 0; j < Nz; j++) { const k = (Nr - 1) * Nz + j; const hA = h_ext * A_rp[k]; conv[k] += hA * (Tg - T[k]); suma[k] += hA; }
  for (let i = 0; i < Nr; i++) { const k = i * Nz; const hA = h_inf * A_z[k]; conv[k] += hA * (Tg - T[k]); suma[k] += hA; }
  for (let i = 0; i < Nr; i++) { const k = i * Nz + Nz - 1; const hA = h_sup * A_z[k]; conv[k] += hA * (Tg - T[k]); suma[k] += hA; }
  // paso estable: coeficiente de T positivo en todos los nodos
  let dtMin = Infinity;
  for (let k = 0; k < N; k++) { const v = rc[k] * V[k] / Math.max(suma[k], 1e-12); if (v < dtMin) dtMin = v; }
  const dt = Math.min(seguridad * dtMin, dtMax);
  const a = -(Q_ARRHENIUS / R_GAS), inv = 1.0 / T_REF_DOSIS;
  for (let k = 0; k < N; k++) {
    T[k] = T[k] + dt * (flujo[k] + conv[k]) / (rc[k] * V[k]);
    D[k] += dt * Math.exp(a * (1.0 / Math.max(T[k] + K0, 1.0) - inv)) / 3600.0;
  }
  return dt;
}

/** Interpolación lineal como np.interp, con un índice que avanza (t crece en el bucle). */
export function interpolador(xp, fp) {
  let j = 0;
  const n = xp.length;
  return (x) => {
    if (x <= xp[0]) return fp[0];
    if (x >= xp[n - 1]) return fp[n - 1];
    if (x < xp[j]) j = 0;
    while (j < n - 2 && x >= xp[j + 1]) j++;
    const slope = (fp[j + 1] - fp[j]) / (xp[j + 1] - xp[j]);
    return slope * (x - xp[j]) + fp[j];
  };
}

/** Resuelve el campo r–z de un rollo. Traducción de simular_rollo (celda 18).
 *  rollo: Rollo · t_h, Tg_C: curva del gas · caras_h: [[frac, h_ref] × 4] (interior, exterior, superior, inferior)
 *  opciones: Nr, Nz, seguridad, instantes (h; recortan el paso como en Python), historia (true),
 *  cuadrosCada (h; guarda el campo en una rejilla regular SIN recortar el paso: no altera el resultado). */
export function simularRollo(rollo, t_h, Tg_C, caras_h, { Nr = 24, Nz = 16, seguridad = 0.8, instantes = [], historia = true, cuadrosCada = 0 } = {}) {
  const m = malla(rollo, Nr, Nz), N = m.N;
  const T = new Float64Array(N).fill(+Tg_C[0]);   // arranca a la temperatura del gas
  const D = new Float64Array(N);
  const t_s = Float64Array.from(t_h, (x) => x * 3600.0);
  const gasEn = interpolador(t_s, Tg_C);
  const hist = { t: [], frio: [], caliente: [], superficie: [] };
  const cortes = new Map(), dosisEn = new Map();
  const pendientes = [...instantes].sort((a, b) => a - b);
  const cuadros = cuadrosCada > 0 ? { t: [], T: [], D: [], Tg: [] } : null;
  let proxCuadro = 0;
  const fin = t_s[t_s.length - 1];
  let t = t_s[0];
  const jMedio = Math.floor(Nz / 2);
  const guardarCuadro = (Tg) => { cuadros.t.push(t / 3600); cuadros.T.push(Float64Array.from(T)); cuadros.D.push(Float64Array.from(D)); cuadros.Tg.push(Tg); proxCuadro += cuadrosCada; };
  if (cuadros) guardarCuadro(+Tg_C[0]);
  while (t < fin) {
    const Tg = gasEn(t), TgK = Tg + K0;
    const hs = hDeCaras(caras_h, TgK);
    let dtMax = fin - t;
    if (pendientes.length) dtMax = Math.min(Math.max(pendientes[0] * 3600.0 - t, 1e-6), dtMax);
    const dt = pasoRollo(m, T, D, Tg, hs, dtMax, seguridad);
    t += dt;
    if (historia) {
      let a = Infinity, b = -Infinity;
      for (let k = 0; k < N; k++) { const v = T[k]; if (v < a) a = v; if (v > b) b = v; }
      hist.t.push(t / 3600.0); hist.frio.push(a); hist.caliente.push(b); hist.superficie.push(T[(Nr - 1) * Nz + jMedio]);
    }
    while (pendientes.length && t >= pendientes[0] * 3600.0 - 1e-6) {
      const ti = pendientes.shift();
      cortes.set(ti, Float64Array.from(T));
      dosisEn.set(ti, Float64Array.from(D));
    }
    if (cuadros) while (t / 3600 >= proxCuadro - 1e-9 && proxCuadro <= fin / 3600 + 1e-9) guardarCuadro(gasEn(t));
  }
  // El punto frío es el nodo con MENOS dosis acumulada al final (no el más frío en un instante).
  let kf = 0;
  for (let k = 1; k < N; k++) if (D[k] < D[kf]) kf = k;
  const i_frio = [Math.floor(kf / Nz), kf % Nz];
  const dosisFrio = new Map([...dosisEn].map(([ti, Dt]) => [ti, Dt[kf]]));
  let TFrioMax = -Infinity, spreadMax = -Infinity;
  for (let n = 0; n < hist.t.length; n++) { TFrioMax = Math.max(TFrioMax, hist.frio[n]); spreadMax = Math.max(spreadMax, hist.caliente[n] - hist.frio[n]); }
  return {
    r: m.r, z: m.z, Nr, Nz, T, D, hist, cortes, dosisEn, dosisFrio, cuadros,
    dosis: D[kf], kFrio: kf, iFrio: i_frio, puntoFrio: [m.r[i_frio[0]], m.z[i_frio[1]]],
    TFrioMax, spreadMax,
  };
}

// ── celda 20: la pila completa ───────────────────────────────────────────────────────────────────────────
/** Simula una pila completa. Devuelve { t_h, Tg_C, t_cal_h, resultados (de abajo hacia arriba) }. */
export function simularPila(rollos, { t_sat_h = 8.0, t_cal_h = null, t_enf_h = 8.0, T_sat = null, h_ref_lat = null, Nr = 24, Nz = 16, instantes = [], ...resto } = {}) {
  const Ts = T_sat == null ? T_SAT : T_sat;
  const tc = t_cal_h == null ? tCalDeLaPila(rollos.reduce((s, r) => s + r.peso, 0), Ts) : t_cal_h;
  const { t, Tg } = curvaGas(Ts, t_sat_h, tc, t_enf_h);
  const caras = hDeLaPila(rollos.length, h_ref_lat);
  const resultados = rollos.map((r, k) => simularRollo(r, t, Tg, caras[k], { Nr, Nz, instantes, ...resto }));
  return { t_h: t, Tg_C: Tg, t_cal_h: tc, resultados };
}
