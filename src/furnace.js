// Tipos de horno de campana y la geometría de la pila de rollos.
// Los rollos van de pie (ojo vertical) sobre la placa difusora, separados por placas convectoras.
// El ventilador de la base sopla la atmósfera protectora hacia afuera por la placa difusora; el gas sube
// entre la pila y la campana interior, entra por las placas convectoras y por arriba, y baja por los ojos
// de los rollos de vuelta al ventilador. Por las placas de abajo pasa más gas que por las de arriba.
//
// El SIMULADOR usa la física de Paulina (src/fisica/): de cada horno toma hRefLat (h de referencia lateral), potencia
// útil y τ de enfriamiento. El modo En vivo (demo, gateway y planta virtual) todavía usa el motor v0.3 (src/engine.js) con
// h, tRampa y tauEnf; se migra en N9 (docs/13_simulacion_y_vivo.md §3).
import { E_BASE, E_PLACA, H_UTIL, D_CAMPANA, D_EXT_MAX, D_INT, H_REF_LAT, POTENCIA_W, TAU_ENF, RHO } from './fisica/constantes.js';

// Un solo horno: el del notebook de Paulina ES el de Pesquería (corrección de Max, 2026-12-01). Sin cambio de campana
// para enfriar: la de calentamiento se queda puesta y se levanta al final.
export const HORNOS = {
  pesqueria: {
    nombre: 'H₂ · Pesquería (notebook de Paulina)', descripcion: 'h_ref 90 (abierto, 49–150), 369 kW, τ enfr. 8.5 h; sin cambio de campana para enfriar',
    gas: 'H2', hRefLat: H_REF_LAT, potencia: POTENCIA_W, tauEnfFisica: TAU_ENF, alturaMax: H_UTIL, cambiaCampanaEnfriamiento: false,
    fuente: 'Ternium vía notebook de Paulina · sin cambio de campana (Max)',
    notaFisica: 'Enfriamiento con la curva de Paulina (τ 8.5 h): no hay dato de cómo enfría este horno con la campana de calentamiento puesta.',
    h: 90, tRampa: 18, tauEnf: TAU_ENF,      // solo para el motor v0.3 (En vivo, hasta N9)
  },
};
export const HORNO_INICIAL = 'pesqueria';
// Tipos que usa el modo En vivo (demo, gateway, planta virtual; motor v0.3). Los de la física de Paulina son del simulador.
export const HORNOS_VIVO = Object.keys(HORNOS).filter((k) => !HORNOS[k].soloSimulador);

export const DIAM_CAMPANA = D_CAMPANA;      // m, campana del horno del notebook [TERNIUM]
export const OD_MAX = D_EXT_MAX;            // m, diámetro exterior máximo de un rollo [TERNIUM]
// m, Ø exterior mínimo: percentil 1 del historial de Ternium con Ø interior 1.016 m (1.590 m, tools/dosis_historial.py,
// 2026-12-01), redondeado a 1.59. Siempre mayor que DIAM_INT_MM.
export const OD_MIN = 1.59;
// Ø interior del rollo (mandril) en TODA la app: patio, pesoMax/pesoMin, 3D, En vivo y el Rollo de Paulina (d_int).
// Decisión de Max (2026-12-01): 1.016 m. El notebook de Paulina usa D_INT = 0.508 m y NO se cambia (su carga de referencia
// se queda así en la vista Modelo); ver docs/CAMBIOS_FISICA.md 002.
export const DIAM_INT_MM = 1016;
export const PLACA_BASE = E_BASE, PLACA = E_PLACA, MAX_ROLLOS = 4;   // [DERIVADO] por Paulina: base 49 mm, placas 83 mm

// Rollos de ejemplo para armar la carga (no son rollos de Ternium). Cada uno lleva su destino (spec del cliente).
// Dentro de los rangos de Rollo.validar() de Paulina: espesor 0.30–3.49 mm, ancho 720–1320 mm, peso 7.6–23.0 t,
// Ø exterior entre OD_MIN y 1.829 m con Ø interior 1.016 m (peso entre pesoMin y pesoMax del ancho), reducción 40–81 %.
export const PATIO = [
  { modelo: 'cs08', familia: 'general', espesor: 0.8, ancho: 1270, peso: 18, reduccion: 65, diamInt: DIAM_INT_MM, sector: 'general' },
  { modelo: 'if07', familia: 'general', espesor: 0.7, ancho: 1070, peso: 15, reduccion: 75, diamInt: DIAM_INT_MM, sector: 'general' },
  { modelo: 'cs10', familia: 'general', espesor: 1.0, ancho: 1220, peso: 17, reduccion: 62, diamInt: DIAM_INT_MM, sector: 'general' },
  { modelo: 'cs15', familia: 'general', espesor: 1.5, ancho: 1070, peso: 15, reduccion: 55, diamInt: DIAM_INT_MM, sector: 'general' },
  { modelo: 'gr20', familia: 'general', espesor: 2.0, ancho: 1000, peso: 14, reduccion: 50, diamInt: DIAM_INT_MM, sector: 'general' },
  { modelo: 'ms12', familia: 'general', espesor: 1.2, ancho: 1150, peso: 16, reduccion: 60, diamInt: DIAM_INT_MM, sector: 'general' },
];
export const nombreRollo = (r) => `${r.espesor.toFixed(2)} × ${r.ancho}`;

// Altura de cada rollo en la pila (y de su cara de abajo) y altura total de la carga (altura_pila de Paulina)
export function pila(rollos) {
  let y = PLACA_BASE;
  const ys = rollos.map((r, k) => { if (k > 0) y += PLACA; const y0 = y; y += r.ancho / 1000; return y0; });
  return { ys, altura: y };
}

// Flujo relativo por la placa q (0 = difusora, n−1 = la de más arriba). Arriba del último rollo queda la cúpula.
// Solo para el motor v0.3 (En vivo) y para dibujar el gas en 3D; el simulador usa reparto_caudal de Paulina.
export const flujoPlaca = (q, n) => 1.3 - 0.5 * q / Math.max(1, n - 1);
export const FLUJO_CUPULA = 0.8;

// h de cada cara del rollo k de n (motor v0.3): [ojo, exterior, abajo, arriba]
export function carasDe(k, n, h) {
  return [0.55 * h, h, flujoPlaca(k, n) * h, (k === n - 1 ? FLUJO_CUPULA : flujoPlaca(k + 1, n)) * h];
}

// Peso máximo para que el rollo no pase de Ø exterior 1.829 m ni de 23.0 t (Rollo.validar de Paulina).
// Con la geometría de Paulina el Ø exterior no depende del espesor: r2² = r1² + peso / (ρ·π·ancho).
export function pesoMax(ancho, diamInt) {
  const Ro = OD_MAX / 2, Ri = (diamInt || DIAM_INT_MM) / 2000;
  return Math.min(23.0, Math.floor(RHO * Math.PI * (ancho / 1000) * (Ro * Ro - Ri * Ri) / 1000 * 10) / 10);
}
// Peso mínimo para que el Ø exterior no baje de OD_MIN (percentil 1 del historial) ni de 7.6 t (Rollo.validar).
export function pesoMin(ancho, diamInt) {
  const Ro = OD_MIN / 2, Ri = (diamInt || DIAM_INT_MM) / 2000;
  return Math.max(7.6, Math.ceil(RHO * Math.PI * (ancho / 1000) * (Ro * Ro - Ri * Ri) / 1000 * 10) / 10);
}

// Parámetros térmicos de cada rollo para el motor v0.3 (En vivo, gateway, planta virtual)
export function paraMotor(rollos, horno, receta, Q) {
  const H = HORNOS[horno] || HORNOS[HORNO_INICIAL];
  return rollos.map((r, k) => ({
    Tsat: receta.Tsat, tSat: receta.tSat, tRampa: H.tRampa, tauEnf: H.tauEnf, gas: H.gas, Q,
    espesor: r.espesor, ancho: r.ancho, peso: r.peso, diamInt: r.diamInt,
    hCaras: carasDe(k, rollos.length, H.h).map((v) => Math.round(v * 10) / 10),
  }));
}
