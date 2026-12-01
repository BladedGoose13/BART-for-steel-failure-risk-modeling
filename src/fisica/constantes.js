// Constantes de la física de Paulina, IDÉNTICAS a las celdas 2 (parámetros) y 4 (panel de entradas) de
// notebooks/modelo_termico_y_optimizacion_FINAL.ipynb. No se cambian aquí: todo cambio va antes en
// docs/CAMBIOS_FISICA.md y sale del notebook (fisica/modelo_termico.py es la copia literal).
// Las etiquetas [TERNIUM], [DERIVADO], [YANG], [ABIERTO], [EJEMPLO] son las de Paulina.

// ── constantes físicas (celda 2) ──
export const SIGMA = 5.670374419e-8;       // Stefan-Boltzmann, W/(m² K⁴)
export const R_GAS = 8.314462618;          // J/(mol K)
export const K0 = 273.15;
export const F2C = (f) => (f - 32) * 5 / 9;

// ── geometría del horno (celda 2) ──
export const D_INT = 0.508;                // [TERNIUM] diámetro interior del rollo (mandril), m
export const D_EXT_MAX = 1.829;            // [TERNIUM] diámetro exterior máximo, m
export const ANCHO_MIN = 0.720;            // [TERNIUM] ancho comercial mínimo, m
export const ANCHO_MAX = 1.320;            // [TERNIUM] ancho comercial máximo, m
export const ESP_MIN = 0.30e-3;            // [TERNIUM] espesor mínimo de lámina, m
export const ESP_MAX = 3.49e-3;            // [TERNIUM] espesor máximo, m
export const H_UTIL = 5.250;               // [TERNIUM] altura real de operación de la pila, m
export const D_CAMPANA = 2.451;            // [TERNIUM] diámetro de la campana, m
export const Q_TOTAL = 52000 * 0.028316846 / 60;   // [TERNIUM] 52 000 ft³/min → m³/s
export const E_PLACA = 0.083;              // [DERIVADO] placa convectora entre rollos, m
export const E_BASE = 0.049;               // [DERIVADO] difusor/base, m
export const N_PLACAS = (n) => n - 1;      // placas convectoras en una pila de n rollos

// ── receta (celda 2) ──
export const T_PROGRAMADA = F2C(1650);     // [TERNIUM] 898.9 °C — consigna de la CAMPANA, no del gas
export const T_SAT = F2C(1241);            // [TERNIUM] 671.7 °C — saturación del GAS (la que usa el modelo)
export const T_CONTACTO = F2C(1175);       // [TERNIUM] 635.0 °C — en el rollo
export const T_AMB = 40.0;                 // °C

// ── material (celda 2) ──
export const RHO = 7850.0;                 // kg/m³
export const LAM_REF = 51.9;               // W/(m K) a 20 °C — factor de escala del Eurocódigo 3
export const C_REF = 465.0;                // J/(kg K)

// ── red de resistencias radiales, Yang ecs. 9-17 (celda 2) ──
export const P_BOB = 8.0;                  // [YANG] presión de bobinado, MPa
export const H_CONT = 1133.86;             // [YANG] dureza de contacto, MPa
export const EPS = 0.08554;                // [YANG] emisividad de la superficie del rollo
export const SIG_P = 3.2215e-6;            // [YANG] rugosidad, m ([ABIERTO] Ternium no la tiene)
export const TAN_TH = 0.2001;              // pendiente media de asperezas
export const B_OX = 10e-6;                 // [YANG] espesor de la capa de óxido, m
export const LAM_OX = 3.0;                 // W/(m K)
export const PHI = P_BOB / (H_CONT + P_BOB);            // ec. (14): fracción de contacto real
export const B_GAP = 42.7e-6 * Math.exp(-5e-2 * P_BOB); // ec. (15): hueco entre capas

// ── convección (celdas 2 y 4) ──
export const ZETA_INV = 0.909;             // [YANG] coeficiente de atenuación de caudal 1/ζ
export const RAZON_PLACA = 1.2;            // [SUPUESTO] h de las caras planas respecto de las laterales (1.0–1.5)
export const H_REF_LAT = 90.0;             // [ABIERTO] h de referencia, W/(m²K). Rango razonable 49–150

// ── dosis térmica (celda 2) ──
export const Q_ARRHENIUS = 250e3;          // J/mol
export const T_REF_DOSIS = 700.0 + K0;     // K

// ── panel de entradas (celda 4) ──
export const POTENCIA_W = 369e3;           // [DERIVADO] potencia útil que llega al acero. Rango 369–574 kW
export const T_SAT_MAX = 715.0;            // [EJEMPLO] tope metalúrgico, °C. Rango 700–720 (Ternium debe confirmarlo)
export const DELTA_MAX = 130.0;            // [EJEMPLO] gradiente interno máximo al calentar, °C. Rango 110–160
export const T_SAT_HOY = 671.7;            // [TERNIUM] 1241 °F, mediana de 2276 cargas
export const T_SAT_H_HOY = 8.0;            // [TERNIUM] h, mediana observada en 809 cargas
export const T_ENF_H = 8.0;                // [DERIVADO] h, enfriamiento + maniobras
export const NR_OPT = 16, NZ_OPT = 12;     // malla del optimizador (24×16 es la fina)
export const TAU_ENF = 8.5;                // h · constante del enfriamiento newtoniano del gas [MEDIDO, Yang fig. 10]

// La carga real del panel (celda 4) NO se copia aquí: la app la lee de src/datos_modelo/optimizacion_referencia.json.
