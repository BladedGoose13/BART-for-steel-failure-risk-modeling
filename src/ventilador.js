// Ventilador de recirculación → coeficiente de convección de las caras del rollo. UNA sola función para el gateway (gemelo
// con la T medida, gateway/src/gemelo.js) y la planta virtual (su modelo térmico de la carga, tools/planta-virtual), así los
// dos lados usan la misma física (física y fuentes en docs/03_fisica_y_modelo.md §1).
//
//   h / h_nom = max( piso, min(1, (rpm / rpm_nom)^n ) ),   n = 0.8
//
// - Convección forzada turbulenta: Nu ∝ Re^0.8 (Dittus–Boelter) → h ∝ v^0.8 a propiedades del gas fijas.
// - Leyes de afinidad del ventilador: el caudal (y la velocidad del gas en los canales) es ∝ rpm.
// - Piso: con el ventilador lento o detenido queda la convección natural (y la radiación de la campana interior), que no
//   depende del ventilador: h no baja de `piso` · h_nom.
// - Tope en 1: arriba de las rpm nominales el h no sube (el paso estable del motor se calcula con el h nominal y la variación
//   normal de la velocidad no cambia la receta).
// Es una APROXIMACIÓN: en una pila de rollos el gas corre por canales anulares y entre espiras/placas convectoras, no por un
// tubo; el exponente real puede diferir y habría que ajustarlo con termopares de prueba (perfilador).
//
// ⚠ EJEMPLO: rpm_nom (1480) y el piso (0.15 · h_nom) son valores de ejemplo, NO datos de Ternium. Se configuran en
//   config/ventilador.json (gateway y planta virtual lo leen con gateway/src/ventilador.js) o al construir cada módulo.
export const VENTILADOR = Object.freeze({
  ejemplo: true,
  rpmNominal: 1480,          // rpm con las que se definió el h nominal de cada horno (EJEMPLO)
  exponente: 0.8,            // Dittus–Boelter (Re^0.8) con caudal ∝ rpm
  pisoNatural: 0.15,         // h mínimo / h nominal: convección natural + radiación sin ventilador (EJEMPLO)
  umbralReducido: 0.95,      // por debajo de este factor la circulación se considera reducida (aviso y T de frontera del gemelo)
});

// Combina una configuración parcial con la de ejemplo y la valida (lanza un Error con el campo inválido)
export function configVentilador(c = {}) {
  const v = { ...VENTILADOR, ...Object.fromEntries(Object.entries(c || {}).filter(([k, x]) => k in VENTILADOR && x !== undefined && x !== null)) };
  if (!(Number.isFinite(v.rpmNominal) && v.rpmNominal > 0)) throw new Error('ventilador: rpmNominal debe ser > 0');
  if (!(Number.isFinite(v.exponente) && v.exponente > 0 && v.exponente <= 2)) throw new Error('ventilador: exponente debe estar en (0, 2]');
  if (!(Number.isFinite(v.pisoNatural) && v.pisoNatural > 0 && v.pisoNatural <= 1)) throw new Error('ventilador: pisoNatural debe estar en (0, 1]');
  if (!(Number.isFinite(v.umbralReducido) && v.umbralReducido > 0 && v.umbralReducido <= 1)) throw new Error('ventilador: umbralReducido debe estar en (0, 1]');
  return Object.freeze(v);
}

// Factor h / h_nom para unas rpm (número ≥ 0). rpm no numéricas → null (quien llama decide qué suponer).
export function factorHVentilador(rpm, c = VENTILADOR) {
  if (typeof rpm !== 'number' || !Number.isFinite(rpm)) return null;
  const x = Math.max(0, rpm) / c.rpmNominal;
  return Math.max(c.pisoNatural, Math.min(1, x ** c.exponente));
}

// ¿Circulación reducida? (el factor está por debajo del umbral)
export const circulacionReducida = (f, c = VENTILADOR) => Number.isFinite(f) && f < c.umbralReducido;
