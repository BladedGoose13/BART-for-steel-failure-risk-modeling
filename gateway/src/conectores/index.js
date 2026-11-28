// Fábrica de conectores. config.fuente decide cuál se crea. Todos extienden ConectorBase (./interfaz.js).
// Los reales (opcua, mqtt, piwebapi y la compuesta `planta`) leen el mapeo de tags (config.rutaTags / GATEWAY_TAGS / config/tags.ejemplo.json)
// y son SOLO LECTURA.

import { ConectorSimulado } from './simulado.js';
import { ConectorOpcUa } from './opcua.js';
import { ConectorMqtt } from './mqtt.js';
import { ConectorPi } from './piwebapi.js';
import { ConectorPlanta } from './planta.js';

const FABRICAS = {
  simulado: (config) => new ConectorSimulado(config),
  opcua: (config) => new ConectorOpcUa(config),
  mqtt: (config) => new ConectorMqtt(config),
  piwebapi: (config) => new ConectorPi(config),
  planta: (config) => new ConectorPlanta(config),   // OPC UA + MQTT de la planta virtual (EJEMPLO)
};

export function crearConector(config = {}) {
  const fuente = config.fuente || 'simulado';
  const f = FABRICAS[fuente];
  if (!f) throw new Error(`Fuente "${fuente}" sin conector implementado. Disponibles: ${Object.keys(FABRICAS).join(', ')}`);
  return f(config);
}

export const fuentesDisponibles = () => Object.keys(FABRICAS);
