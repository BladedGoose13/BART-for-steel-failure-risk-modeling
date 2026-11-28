// Lee config/puertos.json, la única fuente de puertos del repositorio (EJEMPLO).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RUTA_PUERTOS = fileURLToPath(new URL('../../../config/puertos.json', import.meta.url));

export function leerPuertos(ruta = RUTA_PUERTOS) {
  return JSON.parse(readFileSync(ruta, 'utf8'));
}
