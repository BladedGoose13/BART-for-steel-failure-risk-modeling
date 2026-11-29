// Configuración del ventilador (h ∝ rpm^0.8 con piso de convección natural, src/ventilador.js) desde config/ventilador.json
// (EJEMPLO). La usan el gateway (gemelo) y la planta virtual, así los dos leen el mismo archivo. GATEWAY_VENTILADOR cambia la
// ruta; si el archivo no existe se usan los valores de ejemplo del código (los mismos: test/ventilador en gateway/test).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { configVentilador } from '../../src/ventilador.js';

export const RUTA_VENTILADOR = fileURLToPath(new URL('../../config/ventilador.json', import.meta.url));

export function leerVentilador(ruta = process.env.GATEWAY_VENTILADOR || RUTA_VENTILADOR) {
  if (!existsSync(ruta)) return configVentilador({});
  let crudo;
  try { crudo = JSON.parse(readFileSync(ruta, 'utf8')); } catch (e) { throw new Error(`ventilador: no se pudo leer ${ruta}: ${e.message}`); }
  return configVentilador(crudo);
}
