// Catálogo de variables de la planta virtual (EJEMPLO, nada de Ternium) y de cómo se publica cada una.
// Es la ÚNICA fuente: de aquí salen los nodos OPC UA, las métricas Sparkplug y config/tags.planta-virtual.json.
//
//   protocolo 'opcua': NodeId = ns=2;s=Recocido.<base>.<ruta>   (control y proceso)
//   protocolo 'mqtt' : métrica Sparkplug <metrica> del dispositivo <base> del nodo de borde <nodo>
//                      (atmósfera, estados y T_carga del perfilador); nombre completo = <base>/<metrica>
//
// Los nombres de variable son los del esquema canónico de docs/08_datos.md.

export const GRUPO = 'Recocido';
export const NODO_NAVE = 'Nave1';
export const NODO_PERFILADOR = 'Perfilador1';
export const NAMESPACE_OPCUA = 'urn:ejemplo:recocido:planta-virtual';
export const INDICE_NAMESPACE = 2;           // el gateway usa ns=2 en config/tags.ejemplo.json

export const VARIABLES = [
  // ---- OPC UA: control y proceso ----
  { variable: 'T_gas_sp', protocolo: 'opcua', ruta: 'TC_Control.SP', unidad: '°C', desc: 'Consigna de la temperatura de control' },
  { variable: 'T_gas_pv', protocolo: 'opcua', ruta: 'TC_Control.PV', unidad: '°C', desc: 'Temperatura medida de control (atmósfera)' },
  { variable: 'T_campana_int', protocolo: 'opcua', ruta: 'TC_Campana.PV', unidad: '°C', desc: 'Temperatura de la campana interior' },
  { variable: 'T_calentamiento', protocolo: 'opcua', ruta: 'TC_Calentamiento.PV', unidad: '°C', desc: 'Cámara de la campana de calentamiento' },
  { variable: 'quemadores_pct', protocolo: 'opcua', ruta: 'Quemadores.Potencia', unidad: '%', desc: 'Potencia de quemadores' },
  { variable: 'vent_rpm', protocolo: 'opcua', ruta: 'Ventilador.Velocidad', unidad: 'rpm', desc: 'Velocidad del ventilador de la base' },
  { variable: 'vent_A', protocolo: 'opcua', ruta: 'Ventilador.Corriente', unidad: 'A', desc: 'Corriente del motor del ventilador' },
  { variable: 'presion_campana', protocolo: 'opcua', ruta: 'Campana.Presion', unidad: 'mbar', desc: 'Sobrepresión en la campana interior' },
  // ---- MQTT Sparkplug B (nodo Nave1): atmósfera y estados ----
  { variable: 'H2_pct', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Atmosfera/H2', tipo: 'Double', unidad: '%', desc: 'Hidrógeno en la atmósfera' },
  { variable: 'flujo_H2', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Atmosfera/FlujoH2', tipo: 'Double', unidad: 'Nm³/h', desc: 'Flujo de H₂' },
  { variable: 'flujo_N2', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Atmosfera/FlujoN2', tipo: 'Double', unidad: 'Nm³/h', desc: 'Flujo de N₂' },
  { variable: 'punto_rocio', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Atmosfera/PuntoRocio', tipo: 'Double', unidad: '°C', desc: 'Punto de rocío de la atmósfera' },
  { variable: 'O2_ppm', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Atmosfera/O2', tipo: 'Double', unidad: 'ppm', desc: 'Oxígeno residual' },
  { variable: 'campana_calentamiento', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Estados/CampanaCalentamiento', tipo: 'Boolean', unidad: null, desc: 'Campana de calentamiento puesta' },
  { variable: 'campana_enfriamiento', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Estados/CampanaEnfriamiento', tipo: 'Boolean', unidad: null, desc: 'Campana de enfriamiento puesta' },
  { variable: 'enfriamiento_agua', protocolo: 'mqtt', nodo: NODO_NAVE, metrica: 'Estados/EnfriamientoAgua', tipo: 'Double', unidad: 'm³/h', desc: 'Rocío de agua de la campana de enfriamiento' },
  // ---- MQTT Sparkplug B (nodo Perfilador1): termopar de prueba en la carga (punto frío) ----
  { variable: 'T_carga', protocolo: 'mqtt', nodo: NODO_PERFILADOR, metrica: 'TC_Carga/PuntoFrio', tipo: 'Double', unidad: '°C', desc: 'Termopar de prueba en el punto frío de la carga' },
];

export const VARIABLES_OPCUA = VARIABLES.filter((v) => v.protocolo === 'opcua');
export const VARIABLES_NAVE = VARIABLES.filter((v) => v.protocolo === 'mqtt' && v.nodo === NODO_NAVE);

// Metadatos del ciclo (strings, nodo Nave1). Formato en README.md. No son variables canónicas.
export const METRICAS_CICLO = [
  { metrica: 'Ciclo/Id', tipo: 'String' },
  { metrica: 'Ciclo/Evento', tipo: 'String' },
  { metrica: 'Ciclo/Receta', tipo: 'String' },
  { metrica: 'Ciclo/Carga', tipo: 'String' },
];

// Termopares de prueba del perfilador (nodo Perfilador1). Solo PuntoFrio tiene variable canónica (T_carga).
export const METRICAS_PERFILADOR = [
  { metrica: 'TC_Carga/PuntoFrio', tipo: 'Double' },
  { metrica: 'TC_Carga/Medio', tipo: 'Double' },
  { metrica: 'TC_Carga/Borde', tipo: 'Double' },
];

export const nodeIdOpcUa = (base, ruta) => `ns=${INDICE_NAMESPACE};s=Recocido.${base}.${ruta}`;
export const idTextoOpcUa = (base, ruta) => `Recocido.${base}.${ruta}`;
export const nombreBase = (i) => `B${String(i + 1).padStart(2, '0')}`;
