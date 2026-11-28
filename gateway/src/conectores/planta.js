// Fuente `planta`: conector COMPUESTO para la planta virtual (tools/planta-virtual, EJEMPLO). Abre a la vez el
// ConectorOpcUa (control y proceso) y el ConectorMqtt (atmósfera, estados, T_carga y metadatos del ciclo) con el mismo
// mapeo (config/tags.planta-virtual.json) y mezcla sus lecturas y eventos en un solo flujo hacia el gateway.
// SOLO LECTURA: no escribe nada; los dos hijos solo se suscriben (ver test/solo_lectura.test.js).
//
// Si un hijo cae (o nunca conectó), el otro sigue y las variables del caído pasan a calidad `bad`.
//
// Endpoints (prioridad de mayor a menor):
//   1. variables de entorno existentes: GATEWAY_OPCUA_ENDPOINT, GATEWAY_MQTT_URL
//   2. configuración explícita: config.opcua.endpoint, config.mqtt.url
//   3. config/puertos.json (opcua 4840, mqtt 1883) con el host de GATEWAY_PLANTA_HOST (por defecto `localhost`),
//      solo si el archivo de tags es de la planta virtual o no trae endpoint propio
//   4. la sección opcua/mqtt del archivo de tags
import { fileURLToPath } from 'node:url';
import { ConectorBase } from './interfaz.js';
import { ConectorOpcUa } from './opcua.js';
import { ConectorMqtt } from './mqtt.js';
import { crearMapeo, cargarConfigTags } from '../mapeo.js';
import { leerPuertos } from '../puertos.js';

// Variables que solo existen en algunas bases (termopar de prueba del perfilador): si una fuente no conecta, no se marcan
// como `bad` en todas las bases, porque el resto nunca ha tenido ese sensor.
export const VARIABLES_OPCIONALES = ['T_carga'];

export const RUTA_TAGS_PLANTA = fileURLToPath(new URL('../../../config/tags.planta-virtual.json', import.meta.url));

export class ConectorPlanta extends ConectorBase {
  constructor(config = {}) {
    super();
    const e = process.env;
    const rutaTags = config.rutaTags || e.GATEWAY_TAGS || RUTA_TAGS_PLANTA;
    const configTags = config.configTags || cargarConfigTags(rutaTags);
    const mapeo = config.mapeo || crearMapeo(configTags);
    const puertos = config.puertos || leerPuertos();
    const host = config.host || e.GATEWAY_PLANTA_HOST || 'localhost';
    const usaPuertos = (seccion) => configTags.planta_virtual === true || !configTags[seccion]?.endpoint && !configTags[seccion]?.url;
    const opcua = { ...(usaPuertos('opcua') ? { endpoint: `opc.tcp://${host}:${puertos.opcua}` } : {}), ...config.opcua };
    const mqtt = { ...(usaPuertos('mqtt') ? { url: `mqtt://${host}:${puertos.mqtt}` } : {}), ...config.mqtt };

    this.mapeo = mapeo; this.configTags = configTags; this.ejemplo = mapeo.ejemplo;
    const comun = { ...config, configTags, mapeo };
    this.opcua = new ConectorOpcUa({ ...comun, opcua });
    this.mqtt = new ConectorMqtt({ ...comun, mqtt });
    this.hijos = [this.opcua, this.mqtt];
    // OPC UA solo reporta CAMBIOS y entrega con ~2.7 s de retraso (muestreo + publicación): un valor de dos decimales que
    // se repite una vez ya pasa de 3 x 2 s. Con 5 s el SENSOR_CONGELADO tarda ~15 s y no parpadea (EJEMPLO, configurable).
    this.periodoEsperadoMs = config.periodoEsperadoMs || Math.max(this.opcua.muestreoMs, 5000);
    for (const h of this.hijos) {
      h.alRecibir((l) => this.emitirLectura(l));
      h.alEvento((ev) => this.emitirEvento(ev));
      h.alEstadoBase((ev) => this.emitirEstadoBase(ev));
      h._malasIniciales = false;
    }
  }

  // Conectado = al menos un hijo vivo (la asignación del constructor base no hace nada)
  get conectado() { return this.hijos?.some((h) => h.conectado) ?? false; }
  set conectado(_) { /* derivado de los hijos */ }

  // Estado de cada fuente, para /salud y los registros
  estado() {
    return Object.fromEntries(this.hijos.map((h) => [h.fuente, { conectado: h.conectado, error: h.ultimoError || null }]));
  }

  async conectar() { await Promise.all(this.hijos.map((h) => h.conectar())); }
  async desconectar() { await Promise.all(this.hijos.map((h) => h.desconectar())); }

  // Un hijo que no logra conectar nunca emitió nada: sus variables mapeadas pasan a `bad` (una vez por caída).
  // Si cayó después de conectar, el propio ConectorReal ya re-emitió las suyas como `bad`.
  sondear() {
    for (const h of this.hijos) {
      h.sondear();
      if (h.conectado) { h._malasIniciales = false; continue; }
      if (h._malasIniciales || !h.ultimoError) continue;
      h._malasIniciales = true;
      for (const t of h.mapeo.tags(h.fuente)) {
        if (VARIABLES_OPCIONALES.includes(t.variable) || h._ultimo.has(`${t.base}|${t.variable}`)) continue;
        h._ingerirMala(t.tag);
      }
    }
  }

  bases() { return this.mqtt.bases(); }   // mapeo + ciclo (metadatos que llegan por MQTT)
}
