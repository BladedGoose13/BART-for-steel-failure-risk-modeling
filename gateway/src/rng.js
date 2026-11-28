// Generador pseudoaleatorio con semilla (mulberry32) y normales (Box-Muller).
export function crearRng(semilla) {
  let a = semilla >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, normal, entre: (a0, b0) => a0 + (b0 - a0) * u(), elegir: (arr) => arr[Math.floor(u() * arr.length)] };
}
