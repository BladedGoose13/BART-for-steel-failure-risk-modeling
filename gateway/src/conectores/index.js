// Fábrica de conectores. PUNTO DE EXTENSIÓN (parte 2): agregar aquí 'opcua', 'mqtt' y 'piwebapi'.
// Cada conector extiende ConectorBase (./interfaz.js), traduce sus tags con ../mapeo.js y emite lecturas
// normalizadas con emitirLectura(). config.fuente decide cuál se crea.

import { ConectorSimulado } from './simulado.js';

const FABRICAS = {
  simulado: (config) => new ConectorSimulado(config),
  // opcua:    (config) => new ConectorOpcUa(config),       // parte 2 (node-opcua)
  // mqtt:     (config) => new ConectorMqtt(config),        // parte 2 (Sparkplug B)
  // piwebapi: (config) => new ConectorPi(config),          // parte 2
};

export function crearConector(config = {}) {
  const fuente = config.fuente || 'simulado';
  const f = FABRICAS[fuente];
  if (!f) throw new Error(`Fuente "${fuente}" sin conector implementado. Disponibles: ${Object.keys(FABRICAS).join(', ')}`);
  return f(config);
}

export const fuentesDisponibles = () => Object.keys(FABRICAS);
