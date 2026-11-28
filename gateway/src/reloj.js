// Relojes inyectables. Todo el gateway pregunta la hora a un reloj, nunca a Date.now() directamente,
// para que las pruebas sean deterministas y la demo se pueda acelerar.

export function crearRelojManual(t0 = Date.parse('2026-11-28T06:00:00Z')) {
  let t = t0;
  return { ahora: () => t, avanzar(ms) { t += ms; return t; }, fijar(v) { t = v; } };
}

// velocidad: x1 tiempo real, x60, x600... El tiempo simulado arranca en t0 (o la hora actual).
export function crearRelojReal({ velocidad = 1, t0 = Date.now() } = {}) {
  const inicio = Date.now();
  return { ahora: () => t0 + (Date.now() - inicio) * velocidad, velocidad };
}

export const iso = (ms) => new Date(ms).toISOString();
