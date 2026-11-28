// Mapeo de tags de Ternium -> variable canónica (docs/08_datos.md, sección 3).
// Formato: config/tags.*.json. Todo lo del archivo de ejemplo es EJEMPLO (nombres de tags inventados).
//
// Cada variable de una base puede traer, por fuente ('opcua' | 'mqtt' | 'piwebapi'), el tag real, y:
//   unidad     unidad del tag en origen ('°C', '°F', 'rpm', ...)
//   convertirA unidad canónica a la que se convierte ('°C'); hoy solo °F -> °C
//   destino    nombre de la variable canónica (si se omite, es la propia clave)
//   factor / offset   valor_canónico = valor * factor + offset (después de la conversión de unidad)

import { readFileSync } from 'node:fs';

export const FUENTES = ['opcua', 'mqtt', 'piwebapi'];

const CONVERSIONES = {
  '°F>°C': (v) => (v - 32) * 5 / 9,
  'K>°C': (v) => v - 273.15,
};

export function convertirUnidad(valor, de, a) {
  if (!a || de === a) return valor;
  const f = CONVERSIONES[`${de}>${a}`];
  if (!f) throw new Error(`conversión de unidad no soportada: ${de} -> ${a}`);
  return f(valor);
}

export function cargarConfigTags(ruta) { return JSON.parse(readFileSync(ruta, 'utf8')); }

export function crearMapeo(config) {
  const indice = new Map();   // `${fuente}|${tag}` -> entrada
  const porBase = new Map();
  for (const [base, def] of Object.entries(config.bases || {})) {
    porBase.set(base, { base, horno: def.horno, gas: def.gas, nave: def.nave });
    for (const [clave, v] of Object.entries(def.variables || {})) {
      for (const fuente of FUENTES) {
        const tag = v[fuente];
        if (!tag) continue;
        indice.set(`${fuente}|${tag}`, {
          fuente, tag, base, horno: def.horno,
          variable: v.destino || clave, unidad: v.unidad || null, convertirA: v.convertirA || null,
          factor: v.factor ?? 1, offset: v.offset ?? 0,
        });
      }
    }
  }
  const ejemplo = config.ejemplo === true || /EJEMPLO/i.test(config._nota || '');

  return {
    ejemplo,   // true: los tags son de ejemplo, no de Ternium
    fuente: config.fuente,
    bases: () => [...porBase.values()],
    tags: (fuente) => [...indice.values()].filter((e) => e.fuente === fuente),
    // Devuelve { base, horno, variable, valor } o null si el tag no está mapeado.
    traducir(fuente, tag, valorCrudo) {
      const e = indice.get(`${fuente}|${tag}`);
      if (!e) return null;
      let valor = valorCrudo;
      if (typeof valorCrudo === 'number') valor = convertirUnidad(valorCrudo, e.unidad, e.convertirA) * e.factor + e.offset;
      return { base: e.base, horno: e.horno, variable: e.variable, valor };
    },
  };
}
