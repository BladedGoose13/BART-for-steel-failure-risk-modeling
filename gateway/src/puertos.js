// Puertos del repositorio: salen de config/puertos.json (EJEMPLO, única fuente) y las variables de entorno
// tienen prioridad. Ningún otro archivo del gateway escribe un número de puerto a mano.
//   GATEWAY_PORT          puerto del WebSocket hacia la app   (config: websocket, 8787)
//   GATEWAY_INGESTA_PORT  puerto de POST /ingesta y GET /historial (config: ingesta, 8788)
//   Los de la planta virtual/OPC UA/MQTT se derivan en conectores/planta.js (opcua 4840, mqtt 1883).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RUTA_PUERTOS = fileURLToPath(new URL('../../config/puertos.json', import.meta.url));

export function leerPuertos(ruta = RUTA_PUERTOS) {
  return JSON.parse(readFileSync(ruta, 'utf8'));
}

const aPuerto = (texto, nombre) => {
  if (!/^\d{1,5}$/.test(String(texto)) || Number(texto) > 65535) throw new Error(`${nombre} inválido: "${texto}" (usa un entero de 0 a 65535)`);
  return Number(texto);
};

// { websocket, ingesta, opcua, mqtt } con las variables de entorno por encima del archivo.
export function resolverPuertos(env = process.env, puertos = leerPuertos()) {
  return {
    websocket: aPuerto(env.GATEWAY_PORT ?? puertos.websocket, 'GATEWAY_PORT'),
    ingesta: aPuerto(env.GATEWAY_INGESTA_PORT ?? puertos.ingesta, 'GATEWAY_INGESTA_PORT'),
    opcua: aPuerto(puertos.opcua, 'opcua'),
    mqtt: aPuerto(puertos.mqtt, 'mqtt'),
  };
}
