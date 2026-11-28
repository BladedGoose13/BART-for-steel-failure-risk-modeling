// Reglas de calidad y alarma. TODOS los valores son de EJEMPLO y configurables (docs/05_planta_en_vivo.md).

// Rango físico por variable (docs/08_datos.md, sección 3)
export const RANGOS = {
  T_gas_sp: [0, 800], T_gas_pv: [-20, 850], T_campana_int: [-20, 900], T_calentamiento: [-20, 1100],
  T_carga: [-20, 800], quemadores_pct: [0, 100], vent_rpm: [0, 3000], vent_A: [0, 200], H2_pct: [0, 100],
  flujo_H2: [0, 100], flujo_N2: [0, 100], punto_rocio: [-80, 20], O2_ppm: [0, 1000],
  presion_campana: [0, 100], enfriamiento_agua: [0, 50],
};

export const REGLAS = {
  periodoEsperadoMs: 2000,       // ejemplo; el conector puede fijarlo (opcua.intervaloMuestreoMs)
  factorCongelado: 3,            // sin cambio en > 3x el periodo -> viejo
  // Variables que pueden no cambiar legítimamente (consignas, booleanos): sin detección de congelado
  exentasCongelado: ['T_gas_sp', 'campana_calentamiento', 'campana_enfriamiento'],
  // Valores en los que una variable puede quedarse fija sin que sea falla (ventilador parado, aire antes de la purga)
  valoresEstables: { vent_rpm: [0], H2_pct: [0] },
  desviacion: { umbral: 15, histeresis: 3, duracionMs: 10 * 60 * 1000 },   // °C, °C, ms
  ventiladorMinRpm: 150,         // ~10 % de la velocidad nominal de ejemplo (1480 rpm)
  h2MinPct: { H2: 90, HNx: 3 },  // por tipo de gas del horno (ejemplo)
  puntoRocioMax: -30,            // °C (ejemplo)
  histeresisRangoPct: 0.02,      // fracción del ancho del rango para limpiar FUERA_RANGO
};

export const SEVERIDAD = {
  SENSOR_CONGELADO: 'alta', SENSOR_FUERA_RANGO: 'alta', DESVIACION_CONSIGNA: 'media',
  VENTILADOR_DETENIDO: 'alta', ATMOSFERA: 'media',
};
