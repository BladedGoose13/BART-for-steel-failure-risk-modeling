// Tipos de horno de campana y la física de la pila de rollos.
// Los rollos van de pie (ojo vertical) sobre la placa difusora, separados por placas convectoras.
// El ventilador de la base sopla la atmósfera protectora hacia afuera por la placa difusora; el gas sube
// entre la pila y la campana interior, entra por las placas convectoras y por arriba, y baja por los ojos
// de los rollos de vuelta al ventilador. Por las placas de abajo pasa más gas que por las de arriba.

// Valores típicos e ilustrativos por tipo de horno (no son los de una planta en particular)
export const HORNOS = {
  h2: {
    nombre: 'H₂ · alta convección', descripcion: '100 % H₂, ventilador de alta convección y enfriamiento rápido',
    gas: 'H2', h: 160, tRampa: 7, tauEnf: 4, alturaMax: 5.8,
  },
  hnxAlta: {
    nombre: 'HNx · alta convección', descripcion: 'N₂ con 5 % H₂ y ventilador de alta convección',
    gas: 'HNx', h: 120, tRampa: 9, tauEnf: 6, alturaMax: 5.4,
  },
  hnx: {
    nombre: 'HNx · convencional', descripcion: 'N₂ con 5 % H₂, ventilador convencional',
    gas: 'HNx', h: 70, tRampa: 11, tauEnf: 8, alturaMax: 5.0,
  },
};

export const DIAM_CAMPANA = 2.5;            // m, diámetro interior de la campana interior
export const OD_MAX = DIAM_CAMPANA - 0.2;   // m, deja paso al gas entre la pila y la campana
export const PLACA_BASE = 0.12, PLACA = 0.08, MAX_ROLLOS = 4;

// Rollos típicos para armar la carga. Cada uno lleva su destino (spec del cliente).
export const PATIO = [
  { modelo: 'cs08', familia: 'CS', espesor: 0.8, ancho: 1270, peso: 22, reduccion: 65, diamInt: 508, sector: 'general' },
  { modelo: 'if07', familia: 'IF', espesor: 0.7, ancho: 1070, peso: 18, reduccion: 75, diamInt: 508, sector: 'automotriz' },
  { modelo: 'cs10', familia: 'CS', espesor: 1.0, ancho: 1220, peso: 20, reduccion: 62, diamInt: 508, sector: 'general' },
  { modelo: 'cs15', familia: 'CS', espesor: 1.5, ancho: 1070, peso: 24, reduccion: 55, diamInt: 610, sector: 'general' },
  { modelo: 'gr20', familia: 'GR50', espesor: 2.0, ancho: 1000, peso: 26, reduccion: 50, diamInt: 610, sector: 'construccion' },
  { modelo: 'ms12', familia: 'MS', espesor: 1.2, ancho: 1150, peso: 20, reduccion: 60, diamInt: 508, sector: 'construccion' },
];
export const nombreRollo = (r) => `${r.familia} ${r.espesor.toFixed(2)} × ${r.ancho}`;

// Altura de cada rollo en la pila (y de su cara de abajo) y altura total de la carga
export function pila(rollos) {
  let y = PLACA_BASE;
  const ys = rollos.map((r, k) => { if (k > 0) y += PLACA; const y0 = y; y += r.ancho / 1000; return y0; });
  return { ys, altura: y };
}

// Flujo relativo por la placa q (0 = difusora, n−1 = la de más arriba). Arriba del último rollo queda la cúpula.
export const flujoPlaca = (q, n) => 1.3 - 0.5 * q / Math.max(1, n - 1);
export const FLUJO_CUPULA = 0.8;

// h de cada cara del rollo k de n: [ojo, exterior, abajo, arriba]
export function carasDe(k, n, h) {
  return [0.55 * h, h, flujoPlaca(k, n) * h, (k === n - 1 ? FLUJO_CUPULA : flujoPlaca(k + 1, n)) * h];
}

// Peso máximo para que el rollo quepa en la campana con ese ancho y diámetro interior
export function pesoMax(ancho, diamInt) {
  const Ro = OD_MAX / 2, Ri = diamInt / 2000;
  return Math.floor(7850 * Math.PI * (ancho / 1000) * (Ro * Ro - Ri * Ri) / 1000 * 2) / 2;
}

// Parámetros térmicos de cada rollo para el motor
export function paraMotor(rollos, horno, receta, Q) {
  const H = HORNOS[horno];
  return rollos.map((r, k) => ({
    Tsat: receta.Tsat, tSat: receta.tSat, tRampa: H.tRampa, tauEnf: H.tauEnf, gas: H.gas, Q,
    espesor: r.espesor, ancho: r.ancho, peso: r.peso, diamInt: r.diamInt,
    hCaras: carasDe(k, rollos.length, H.h).map((v) => Math.round(v * 10) / 10),
  }));
}
