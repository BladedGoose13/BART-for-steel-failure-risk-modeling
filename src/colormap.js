// Mapas de color secuenciales del campo. El térmico arranca en gris acero para que el rollo frío se vea sobre negro.
export const PARADAS_T = ['#2a353b', '#2e3550', '#6b1d33', '#c0261a', '#ff3300', '#ff6a00', '#ff9900', '#ffc266', '#ffe9c2'];   // acero → rojo → naranjas Ternium
export const PARADAS_D = ['#0d1a1f', '#003366', '#01688a', '#0a8fa3', '#00b451', '#7fd65a', '#d4f08a'];                         // azules, cian y verdes Ternium
export const ESCALA_T = [20, 720];
export const ESCALA_D = [-2, 1];          // log10 de la dosis en h-eq

// Posición (0–1) de un valor en el mapa. La temperatura usa gamma 2.2: la mitad del color se va arriba de ~500 °C.
export function posicion(modo, v) {
  const [a, b] = modo === 'T' ? ESCALA_T : ESCALA_D, u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return modo === 'T' ? Math.pow(u, 2.2) : u;
}
export const valorDosis = (d) => Math.log10(d + 1e-3);
export const normalizar = (modo, v) => posicion(modo, modo === 'T' ? v : valorDosis(v));

// Rampa de 256 colores RGBA para una textura
export function rampa(paradas) {
  const lut = new Uint8Array(256 * 4);
  const rgb = paradas.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  for (let n = 0; n < 256; n++) {
    const x = (n / 255) * (rgb.length - 1), a = Math.min(rgb.length - 2, Math.floor(x)), w = x - a;
    for (let c = 0; c < 3; c++) lut[n * 4 + c] = rgb[a][c] * (1 - w) + rgb[a + 1][c] * w;
    lut[n * 4 + 3] = 255;
  }
  return lut;
}
