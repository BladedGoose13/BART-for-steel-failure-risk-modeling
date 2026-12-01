# [extractor] ARCHIVO GENERADO por tools/extraer_fisica.py desde
# [extractor] notebooks/modelo_termico_y_optimizacion_FINAL.ipynb (Paulina). NO SE EDITA A MANO:
# [extractor] test/fisica_congelada.mjs lo vigila. Cambios a la física: docs/CAMBIOS_FISICA.md.


# ── [extractor] celda 2 · líneas 1-70 ──
import math
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
import matplotlib.patheffects as pe

# ── constantes físicas ───────────────────────────────────────────────────────
SIGMA = 5.670374419e-8      # Stefan-Boltzmann, W/(m² K⁴)
R_GAS = 8.314462618         # J/(mol K)
K0    = 273.15
F2C   = lambda f: (f - 32) * 5 / 9

# ── geometría del horno ──────────────────────────────────────────────────────
D_INT      = 0.508      # [TERNIUM] diámetro interior del rollo (mandril), m
D_EXT_MAX  = 1.829      # [TERNIUM] diámetro exterior máximo, m
ANCHO_MIN  = 0.720      # [TERNIUM] ancho comercial mínimo, m
ANCHO_MAX  = 1.320      # [TERNIUM] ancho comercial máximo, m
ESP_MIN    = 0.30e-3    # [TERNIUM] espesor mínimo de lámina, m
ESP_MAX    = 3.49e-3    # [TERNIUM] espesor máximo, m
H_UTIL     = 5.250      # [TERNIUM] altura real de operación de la pila, m
D_CAMPANA  = 2.451      # [TERNIUM] diámetro de la campana, m
Q_TOTAL    = 52000 * 0.028316846 / 60   # [TERNIUM] 52 000 ft³/min → m³/s

# Placas: se resuelven de dos ecuaciones. Las pilas más altas observadas son
# 4952 mm de lámina con 4 rollos y 4869 mm con 5, y las dos llegan a 5250 mm:
#     4952 + base + 3·placa = 5250
#     4869 + base + 4·placa = 5250   →  placa = 83 mm, base = 49 mm
E_PLACA = 0.083         # [DERIVADO] placa convectora entre rollos, m
E_BASE  = 0.049         # [DERIVADO] difusor/base, m
N_PLACAS = lambda n: n - 1      # placas convectoras en una pila de n rollos

# ── receta ───────────────────────────────────────────────────────────────────
T_PROGRAMADA = F2C(1650)    # [TERNIUM] 898.9 °C — consigna de la CAMPANA, no del gas
T_SAT        = F2C(1241)    # [TERNIUM] 671.7 °C — saturación del GAS. Esta es la que usa el modelo.
                            # Mediana de las 2276 cargas del Excel que traen el dato. OJO: la columna
                            # RH- Temperatura Saturacion viene en °F y codifica el faltante como 0
                            # (1225 de 3501 filas). Antes aquí decía F2C(1265) = 685 °C, que no sale
                            # del Excel y queda por encima del p75 (1248 °F).
T_CONTACTO   = F2C(1175)    # [TERNIUM] 635.0 °C — en el rollo (ver celda de diagnóstico)
T_AMB        = 40.0         # °C

# ── material ─────────────────────────────────────────────────────────────────
RHO     = 7850.0   # kg/m³
LAM_REF = 51.9     # W/(m K) a 20 °C — factor de escala del Eurocódigo 3
C_REF   = 465.0    # J/(kg K)
# SAE 1006 y 1010 son los dos grados en estudio. Térmicamente difieren ~1 %
# (0.06 % vs 0.10 % de C), así que comparten estas curvas. Se distinguen en la
# dosis requerida y en la ventana de especificación, no aquí.

# ── red de resistencias radiales (Yang, ecs. 9-17) ───────────────────────────
P_BOB   = 8.0          # [YANG] presión de bobinado, MPa
H_CONT  = 1133.86      # [YANG] dureza de contacto, MPa
EPS     = 0.08554      # [YANG] emisividad de la superficie del rollo
SIG_P   = 3.2215e-6    # [YANG] rugosidad, m  ([ABIERTO] Ternium no la tiene)
TAN_TH  = 0.2001       # pendiente media de asperezas = 0.125·(σp/µm)^0.402
B_OX    = 10e-6        # [YANG] espesor de la capa de óxido, m
LAM_OX  = 3.0          # W/(m K)
PHI     = P_BOB / (H_CONT + P_BOB)              # ec. (14): fracción de contacto real = 0.0070
B_GAP   = 42.7e-6 * math.exp(-5e-2 * P_BOB)     # ec. (15): hueco entre capas = 28.6 µm

# ── convección ───────────────────────────────────────────────────────────────
ZETA_INV   = 0.909     # [YANG] coeficiente de atenuación de caudal 1/ζ
RAZON_PLACA = 1.2      # h de las caras planas respecto de las laterales
# [ABIERTO] h de referencia a caudal pleno, W/(m² K). Tres escenarios posibles
# según cómo se lean los 1175 °F de Ternium; ver la última celda.
H_REF_LAT = 90.0

# ── dosis térmica ────────────────────────────────────────────────────────────
Q_ARRHENIUS = 250e3            # J/mol
T_REF_DOSIS = 700.0 + K0       # K


# ── [extractor] celda 4 · líneas 1-109 ──
# ╔════════════════════════════════════════════════════════════════════════════╗
# ║  PANEL DE ENTRADAS · todo lo que se puede cambiar está aquí                ║
# ╚════════════════════════════════════════════════════════════════════════════╝
#
#  Cambia esta celda y vuelve a correr el notebook completo. Lo de abajo son los
#  únicos valores que el usuario elige: todo lo demás se calcula.
#
#  Cada parámetro trae su RANGO VÁLIDO y de dónde sale. Los marcados [ABIERTO] son
#  los que Ternium no nos dio: el resultado depende de ellos y conviene reportar una
#  banda en vez de un número único.
# ──────────────────────────────────────────────────────────────────────────────

# ── 1. LA CARGA ───────────────────────────────────────────────────────────────
#  Cada rollo: espesor y ancho de la lámina, peso, y el espesor con que entró al
#  tándem (que da la reducción en frío).
#
#  LÍMITES DUROS de Ternium, los verifica Rollo.validar():
#     espesor          0.30 a 3.49 mm
#     ancho            720  a 1320 mm   (= altura del rollo, va parado)
#     d_ext resultante         ≤ 1829 mm
#     reducción en frío 0.40 a 0.81     (= 1 − espesor/espesor_entrada)
#
#  LÍMITE QUE NO SE VERIFICA: las combinaciones. A 750 mm de ancho el rollo más
#  grueso que Ternium ha recocido mide 1.43 mm; un rollo angosto Y grueso pasa la
#  validación pero no existe en los datos.
#
#  Y la pila completa debe caber: base + Σanchos + placas ≤ 5250 mm.

PILA_ENTRADA = [
    #    id,   espesor m,  ancho m,  peso kg,  espesor entrada m
    ("1#",     2.73e-3,     1.225,    20495,    4.58e-3),   # [código de producto omitido] · reducción 40.3 %
    ("2#",     0.62e-3,     0.920,    14062,    2.32e-3),   # [código de producto omitido] · reducción 73.3 %
    ("3#",     1.23e-3,     1.224,    12543,    3.05e-3),   # [código de producto omitido] · reducción 59.6 %
    ("4#",     0.93e-3,     1.224,    12742,    2.64e-3),   # [código de producto omitido] · reducción 64.8 %
]
# Carga REAL [id de carga omitido] (Recocido_-Tec.xlsx), con las posiciones que
# ocupó en planta. Materiales: [ids de material omitidos].
# 59.8 t · pila de 4891 de 5250 mm · espesor de 0.62 a 2.73 mm · cuatro grados.
# Para volver a la pila inventada de ejemplo:
#   ("1#", 0.60e-3, 0.750, 13000, 3.00e-3), ("2#", 0.60e-3, 0.850, 16000, 2.40e-3),
#   ("3#", 1.20e-3, 1.250, 18500, 3.00e-3), ("4#", 2.20e-3, 1.200, 17500, 4.40e-3)

# ── 2. EL HORNO ───────────────────────────────────────────────────────────────

H_REF_LAT = 90.0      # W/(m²K) · [ABIERTO] coeficiente de película de referencia.
                      #   Es EL parámetro más influyente del modelo: cambia la razón
                      #   de dosis de la carga de 5.9× (con 49) a 1.7× (con 150).
                      #   Evidencia disponible:
                      #     · la medición de Ternium (1175 °F) implica 50 a 110
                      #     · su caudal con la geometría de la campana da 38 a 104
                      #     · el termopar de Yang calibra a ≈200, pero es OTRO horno
                      #   RANGO RAZONABLE: 49 a 150. Corre los tres y reporta la banda.

POTENCIA_W = 369e3    # W · [DERIVADO] potencia útil, la que llega AL ACERO.
                      #   No es la de placa de los quemadores: entre el combustible y
                      #   el rollo se pierde en la chimenea, la campana y la estructura.
                      #   Dos rutas independientes:
                      #     · regresión sobre 809 cargas → 392 a 574 kW (R² ≤ 0.27)
                      #     · balance del caudal con ΔT_gas = 50 °C → 530 kW
                      #   369 kW es el extremo BAJO: subestima el ahorro a propósito.
                      #   RANGO: 369 a 574 kW.

RAZON_PLACA = 1.2     # · [SUPUESTO] los canales de placa tienen h de referencia 20 %
                      #   mayor que los laterales, porque el paso es más estrecho.
                      #   Número inventado. RANGO PLAUSIBLE: 1.0 a 1.5.

# ── 3. LOS LÍMITES DE CALIDAD ─────────────────────────────────────────────────

T_SAT_MAX = 715.0     # °C · [EJEMPLO] tope metalúrgico, NO del horno.
                      #   El horno llega a 898.9 °C (1650 °F), pero arriba de ~727 °C
                      #   el acero entra en transformación austenítica y deja de ser
                      #   un recocido de recristalización. Sin este tope el optimizador
                      #   sube hasta el límite del equipo y arruina el producto.
                      #   También limita el pegado entre vueltas, peor en calibres finos.
                      #   SENSIBILIDAD: 0.08 h de ciclo por cada grado.
                      #   RANGO: 700 a 720 °C. Ternium debe confirmarlo para SAE 1006/1010.

DELTA_MAX = 130.0     # °C · [EJEMPLO] gradiente interno máximo durante el calentamiento.
                      #   Saboonchi dice que el límite existe y que depende de la calidad
                      #   deseada, pero NO da el número. Este lo pusimos nosotros.
                      #   OJO CON LA DEFINICIÓN: aquí es máximo − mínimo del rollo.
                      #   Saboonchi lo mide entre el hot spot y el PUNTO MEDIO, que da
                      #   la mitad. Un límite de planta sin aclarar entre qué dos puntos
                      #   se mide es inutilizable: factor 2 de diferencia.
                      #   RANGO: 110 a 160 °C.
                      #   NO se aplica al enfriamiento: ahí llega al doble, pero la
                      #   metalurgia ya está hecha y el riesgo pasa a ser mecánico.

# ── 4. LA RECETA DE PARTIDA (la práctica actual) ──────────────────────────────

T_SAT_HOY   = 671.7   # °C · [TERNIUM] 1241 °F, mediana de 2276 cargas con dato.
                      #     Antes decía 685 °C (1265 °F): no está en el Excel.
T_SAT_H_HOY = 8.0     # h  · [TERNIUM] mediana observada en 809 cargas: 7.99 h
T_ENF_H     = 8.0     # h  · [DERIVADO] enfriamiento + maniobras

# ── 5. NUMÉRICO ───────────────────────────────────────────────────────────────

NR_OPT, NZ_OPT = 16, 12   # malla del optimizador. 24×16 es la fina; 16×12 queda a
                          # 0.6 % en dosis por la mitad del costo. No bajes de 12×10.
TAU_ENF = 8.5             # h · constante del enfriamiento newtoniano del gas.
                          #     [MEDIDO] ajuste sobre el enfriamiento de la fig. 10 de Yang
                          #     (datos/curva_gas_yang_fig10.csv, 9.1 h de descenso): tau = 8.53 h.
                          #     Antes estaba en 4.0, que era un supuesto sin respaldo y enfriaba
                          #     el doble de rápido: a las 8 h daba 131 °C contra 267 °C medidos.
                          #     [ABIERTO] el ajuste exponencial es malo (34 °C RMS): la curva real
                          #     tiene tres etapas (caída al quitar la campana, meseta sostenida por
                          #     los rollos calientes, y descenso forzado). Durante el enfriamiento
                          #     el gas es consecuencia del balance, no consigna. Modelarlo así
                          #     sigue pendiente; tau = 8.5 es la mejor aproximación de un parámetro.


# ── [extractor] celda 8 · líneas 1-33 ──
def lam_gas(T_K):
    """Conductividad del H₂, W/(m K). Ley de potencia anclada en 300 K."""
    return 0.186 * (np.asarray(T_K, float) / 300.0) ** 0.80

def mu_gas(T_K):
    """Viscosidad dinámica del H₂, Pa·s."""
    return 8.90e-6 * (np.asarray(T_K, float) / 300.0) ** 0.70

def rho_gas(T_K, p_abs=1.05e5):
    """Densidad del H₂ por gas ideal, kg/m³."""
    return p_abs * 2.016e-3 / (R_GAS * np.asarray(T_K, float))

def nu_gas(T_K, p_abs=1.05e5):
    """Viscosidad cinemática. Entra en la ec. (7) de Yang como (µ/ρ)^-0.8."""
    return mu_gas(T_K) / rho_gas(T_K, p_abs)

def lam_acero(T_C):
    """Conductividad del acero, Eurocódigo 3 reescalada, W/(m K)."""
    T = np.asarray(T_C, float)
    base = np.where(T > 800.0, 27.3, 54.0 - 0.0333 * T)
    return np.maximum(base * (LAM_REF / 54.0), 1e-3)

def cp_acero(T_C):
    """Calor específico del acero, Eurocódigo 3 reescalada, J/(kg K)."""
    T = np.clip(np.asarray(T_C, float), 0.0, 1200.0)
    c = np.empty_like(T)
    m1 = T < 600.0; m2 = (T >= 600.0) & (T < 735.0)
    m3 = (T >= 735.0) & (T < 900.0); m4 = T >= 900.0
    c[m1] = 425 + 7.73e-1*T[m1] - 1.69e-3*T[m1]**2 + 2.22e-6*T[m1]**3
    c[m2] = 666 + 13002 / np.maximum(738 - T[m2], 3.0)
    c[m3] = 545 + 17820 / np.maximum(T[m3] - 731, 4.0)
    c[m4] = 650
    return np.minimum(c, 5000.0) * (C_REF / 425.0)


# ── [extractor] celda 10 · líneas 1-23 ──
def lambda_r(T_C, espesor, T_gas_K=None, eta=1.0, R_emulsion=0.0):
    """Conductividad radial equivalente del rollo. Yang et al. 2025, ecs. (9)-(17).

    T_C      temperatura de la celda, °C (escalar o arreglo)
    espesor  espesor de la lámina S, m
    T_gas_K  temperatura del gas; decide la rama de la ec. (16). None → usa T_C.
    """
    T  = np.asarray(T_C, float)
    Tm = T + K0
    Tg = Tm if T_gas_K is None else np.asarray(T_gas_K, float)

    lam_s = lam_acero(T)
    lam_g = lam_gas(Tm)

    g_rad = 4.0 * (1 - PHI) * EPS * SIGMA * Tm**3 / (2 - EPS)      # 1/R_R  ec. (11)
    g_gas = (1 - PHI) * lam_g / B_GAP                              # 1/R_G  ec. (12)
    g_con = 1.13 * lam_s * TAN_TH * PHI**0.94 / SIG_P              # 1/R_D  ec. (13)
    R_par = 1.0 / (g_rad + g_gas + g_con)

    R_lam = espesor / lam_s                                        # 2·R_S/2  ec. (9)
    lam_caliente = (espesor + B_GAP + B_OX) / (R_lam + B_OX/LAM_OX + R_par)
    lam_frio     = eta * (espesor + B_GAP) / (R_lam + R_emulsion + R_par)
    return np.where(Tg >= 800.0, lam_caliente, lam_frio)


# ── [extractor] celda 12 · líneas 1-58 ──
def reparto_caudal(n_rollos, zeta_inv=ZETA_INV):
    """Fracción del caudal por canal, de abajo hacia arriba. Yang, ecs. (5) y (6).

    Devuelve (anular, placa_superior):
      anular[k]  fracción por el canal interior+exterior del rollo k
      placa[k]   fracción por la placa encima del rollo k (canal superior para el último)
    """
    if n_rollos < 1:
        raise ValueError("n_rollos ≥ 1")
    zeta = 1.0 / zeta_inv
    n_pl = n_rollos - 1
    fd = np.zeros(max(n_pl, 1))
    if n_pl >= 1:
        fd[-1] = 1.0 / (2.0 + n_rollos)
        for i in range(n_pl - 2, -1, -1):
            fd[i] = zeta * fd[i + 1]
    anular = np.ones(n_rollos); placa = np.zeros(n_rollos); resto = 1.0
    for k in range(n_rollos):
        anular[k] = resto
        if k < n_pl:
            placa[k] = resto * fd[k]; resto -= placa[k]
        else:
            placa[k] = resto                      # canal superior, Qtop
    return anular, placa


def h_canal(frac_caudal, T_gas_K, h_ref, T_ref_K=None, xi=1.0):
    """Coeficiente de convección de un canal, con la dependencia de la ec. (7).

        h = h_ref · frac^0.8 · [λg(T)/λg(Tref)] · [ν(Tref)/ν(T)]^0.8 · ξ

    ξ es el realce por radiación de la ec. (8), activo solo arriba de 800 K.
    """
    T_ref_K = (T_SAT + K0) if T_ref_K is None else T_ref_K
    T = np.asarray(T_gas_K, float)
    razon_lam = lam_gas(T) / lam_gas(T_ref_K)
    razon_nu  = (nu_gas(T_ref_K) / nu_gas(T)) ** 0.8
    realce    = np.where(T >= 800.0, xi, 1.0)
    return h_ref * float(frac_caudal)**0.8 * razon_lam * razon_nu * realce


def h_de_la_pila(n_rollos, h_ref_lat=None, razon_placa=RAZON_PLACA):
    """Fracciones de caudal de las 4 caras de cada rollo, de abajo hacia arriba.

    Devuelve una lista de tuplas ((frac, h_ref) × 4) en el orden
    (interior, exterior, superior, inferior), lista para pasar al motor.
    """
    h_ref_lat = H_REF_LAT if h_ref_lat is None else h_ref_lat
    h_ref_pla = h_ref_lat * razon_placa
    anular, placa = reparto_caudal(n_rollos)
    salida = []
    for k in range(n_rollos):
        f_lat = anular[k]
        f_sup = placa[k]
        f_inf = 1.0 if k == 0 else placa[k - 1]      # el de abajo recibe del difusor
        salida.append(((f_lat, h_ref_lat), (f_lat, h_ref_lat),
                       (f_sup, h_ref_pla), (f_inf, h_ref_pla)))
    return salida


# ── [extractor] celda 14 · líneas 1-39 ──
def curva_gas(T_sat=None, t_sat_h=8.0, t_cal_h=22.0, t_enf_h=8.0,
              forma=0.45, tau_enf=None, dt_h=0.02, T_ini=T_AMB):
    """Programa de consigna del gas protector. Devuelve (t [h], Tg [°C])."""
    T_sat = T_SAT if T_sat is None else T_sat
    # el enfriamiento lo fija el PANEL (TAU_ENF), medido sobre la fig. 10 de Yang.
    # Antes había un 4.0 clavado aquí: cambiar el panel no tocaba al caso base y los
    # dos lados de la comparación enfriaban distinto.
    tau_enf = TAU_ENF if tau_enf is None else tau_enf
    tau = max(forma * t_cal_h, 1e-3)
    t_c = np.arange(0.0, t_cal_h + 0.5*dt_h, dt_h)
    Tg_c = T_ini + (T_sat - T_ini) * (1 - np.exp(-t_c/tau)) / (1 - math.exp(-t_cal_h/tau))
    t_s = np.arange(dt_h, t_sat_h + 0.5*dt_h, dt_h) + t_cal_h
    Tg_s = np.full(t_s.shape, float(T_sat))
    t_e = np.arange(dt_h, t_enf_h + 0.5*dt_h, dt_h)
    Tg_e = T_AMB + (T_sat - T_AMB) * np.exp(-t_e / tau_enf)
    t_e = t_e + t_cal_h + t_sat_h
    return np.concatenate([t_c, t_s, t_e]), np.concatenate([Tg_c, Tg_s, Tg_e])


def t_calentamiento(masa_kg, T_sat=None, potencia_util_W=369e3, T_media_C=350.0, t_min=6.0):
    """Duración del calentamiento por balance de energía del horno.

        t_cal = masa · c(T) · (T_sat - T_amb) / potencia_útil

    La potencia útil sale de regresar el tiempo de ciclo del historial contra la masa de la carga:

        t_cal + t_enf = 7.84 h + 0.3104 h/t · masa      (R² = 0.43, n = 534 cargas)

    La pendiente da t_cal y el intercepto da t_enf más maniobras. Despejando la potencia con
    el mismo c que usa este código, cp_acero(350 °C) = 639 J/(kg K), salen 369 kW. (Con c = 600
    salían 338 kW: esa incoherencia alargaba el ciclo 2 h de más.)
    [TERNIUM puede sustituirla por su dato de placa.]

    Sin este acoplamiento el ciclo no depende de qué rollos van juntos, y la optimización de la
    composición no tendría nada que optimizar.
    """
    T_sat = T_SAT if T_sat is None else T_sat
    energia = float(masa_kg) * float(cp_acero(T_media_C)) * (T_sat - T_AMB)
    return max(t_min, energia / potencia_util_W / 3600.0)


# ── [extractor] celda 16 · líneas 1-75 ──
class Rollo:
    """Un rollo de acero. Valida contra los rangos comerciales de Ternium."""

    def __init__(self, id, espesor, ancho, peso, espesor_entrada=None,
                 destino="general", grado="SAE 1006", d_int=D_INT, validar=True):
        self.id = id
        self.espesor = float(espesor)          # m, lámina ya laminada en frío
        self.ancho   = float(ancho)            # m, = altura del rollo en la pila
        self.peso    = float(peso)             # kg
        self.espesor_entrada = espesor_entrada # m, al tándem; da la reducción en frío
        self.destino = destino
        self.grado   = grado
        self.r1      = d_int / 2
        if validar:
            self.validar()

    # ── geometría derivada ───────────────────────────────────────────────────
    @property
    def largo(self):   return self.peso / (RHO * self.espesor * self.ancho)
    @property
    def r2(self):      return math.sqrt(self.r1**2 + self.espesor * self.largo / math.pi)
    @property
    def d_ext(self):   return 2 * self.r2
    @property
    def pared(self):   return self.r2 - self.r1
    @property
    def n_vueltas(self): return self.pared / self.espesor
    @property
    def reduccion(self):
        if self.espesor_entrada is None:
            return None
        return 1 - self.espesor / self.espesor_entrada

    def validar(self):
        """Rechazo duro fuera de los rangos comerciales de Ternium."""
        errores = []
        if not ESP_MIN <= self.espesor <= ESP_MAX:
            errores.append(f"espesor {self.espesor*1e3:.2f} mm fuera de "
                           f"[{ESP_MIN*1e3:.2f}, {ESP_MAX*1e3:.2f}]")
        if not ANCHO_MIN <= self.ancho <= ANCHO_MAX:
            errores.append(f"ancho {self.ancho*1e3:.0f} mm fuera de "
                           f"[{ANCHO_MIN*1e3:.0f}, {ANCHO_MAX*1e3:.0f}]")
        if not 7645 <= self.peso <= 23007:
            errores.append(f"peso {self.peso/1000:.1f} t fuera de [7.6, 23.0]")
        if self.d_ext > D_EXT_MAX:
            errores.append(f"la combinación da d_ext = {self.d_ext:.3f} m, mayor que el máximo "
                           f"de {D_EXT_MAX:.3f} m: baja el peso o sube el espesor")
        if self.reduccion is not None and not 0.40 <= self.reduccion <= 0.81:
            errores.append(f"reducción en frío {self.reduccion:.3f} fuera de [0.40, 0.81]")
        if errores:
            raise ValueError(f"rollo {self.id}: " + "; ".join(errores))

    def tau_difusion_h(self, T_C=600.0):
        """Tiempo característico de difusión radial, h. Sustituto barato para el optimizador."""
        lam = float(lambda_r(T_C, self.espesor, T_gas_K=T_C + K0))
        alfa = lam / (RHO * float(cp_acero(T_C)))
        return self.pared**2 / alfa / 3600.0

    def __repr__(self):
        return (f"<{self.id}: {self.espesor*1e3:.2f} mm × {self.ancho*1e3:.0f} mm, "
                f"{self.peso/1000:.1f} t, d_ext {self.d_ext:.3f} m, τ {self.tau_difusion_h():.0f} h>")


def altura_pila(rollos):
    """Altura ocupada: base + láminas + placas entre rollos."""
    return E_BASE + sum(r.ancho for r in rollos) + E_PLACA * N_PLACAS(len(rollos))


def cabe_la_pila(rollos):
    return altura_pila(rollos) <= H_UTIL


def ancho_medio_maximo(n):
    """Ancho medio máximo que admite una pila de n rollos."""
    return (H_UTIL - E_BASE - E_PLACA * N_PLACAS(n)) / n


# ── [extractor] celda 18 · líneas 1-95 ──
def simular_rollo(rollo, t_h, Tg_C, caras_h, Nr=24, Nz=16, seguridad=0.8, instantes=()):
    """Resuelve el campo r–z de un rollo.

    rollo     objeto Rollo
    t_h, Tg_C curva del gas
    caras_h   ((frac, h_ref) × 4) en orden (interior, exterior, superior, inferior)
    instantes tiempos [h] en los que guardar el campo completo, para las figuras

    Devuelve un dict con r, z, el campo final, la dosis, las historias y los cortes.
    """
    r  = np.linspace(rollo.r1, rollo.r2, Nr)
    z  = np.linspace(0.0, rollo.ancho, Nz)
    dr = r[1] - r[0]; dz = z[1] - z[0]

    # semiancho de cada volumen de control (la mitad en los bordes)
    wr = np.full(Nr, dr); wr[0] = wr[-1] = dr / 2
    wz = np.full(Nz, dz); wz[0] = wz[-1] = dz / 2
    V  = (2*np.pi*r[:, None]*wr[:, None]) * wz[None, :]

    # áreas de las caras de cada celda
    r_mas   = np.minimum(r + dr/2, rollo.r2)
    r_menos = np.maximum(r - dr/2, rollo.r1)
    A_rp = 2*np.pi*r_mas[:, None]   * wz[None, :]
    A_rm = 2*np.pi*r_menos[:, None] * wz[None, :]
    A_z  = 2*np.pi*r[:, None]*wr[:, None] * np.ones((1, Nz))

    T = np.full((Nr, Nz), float(Tg_C[0]))      # arranca a la temperatura del gas
    D = np.zeros((Nr, Nz))                     # dosis Arrhenius acumulada

    t_s  = np.asarray(t_h, float) * 3600.0
    Tg_v = np.asarray(Tg_C, float)
    hist = {"t": [], "frio": [], "caliente": [], "superficie": []}
    cortes = {}
    dosis_en = {}; pendientes = sorted(instantes)
    t = t_s[0]

    while t < t_s[-1]:
        Tg  = float(np.interp(t, t_s, Tg_v)); TgK = Tg + K0
        h_int, h_ext, h_sup, h_inf = [float(h_canal(f, TgK, hr)) for f, hr in caras_h]

        lam_rad = lambda_r(T, rollo.espesor, T_gas_K=TgK)
        lam_ax  = lam_acero(T)
        rc      = RHO * cp_acero(T)

        # conductancias entre celdas vecinas (malla uniforme → media aritmética)
        G_r = 0.5*(lam_rad[:-1, :] + lam_rad[1:, :]) * A_rp[:-1, :] / dr
        G_z = 0.5*(lam_ax[:, :-1] + lam_ax[:, 1:])   * A_z[:, :-1]  / dz

        flujo = np.zeros_like(T)
        flujo[:-1, :] += G_r*(T[1:, :] - T[:-1, :]);  flujo[1:, :] += G_r*(T[:-1, :] - T[1:, :])
        flujo[:, :-1] += G_z*(T[:, 1:] - T[:, :-1]);  flujo[:, 1:] += G_z*(T[:, :-1] - T[:, 1:])

        conv = np.zeros_like(T)
        conv[0, :]  += h_int * A_rm[0, :]  * (Tg - T[0, :])     # cara interior (ojo del rollo)
        conv[-1, :] += h_ext * A_rp[-1, :] * (Tg - T[-1, :])    # cara exterior
        conv[:, 0]  += h_inf * A_z[:, 0]   * (Tg - T[:, 0])     # cara de abajo
        conv[:, -1] += h_sup * A_z[:, -1]  * (Tg - T[:, -1])    # cara de arriba

        # paso estable: coeficiente de T positivo en todos los nodos
        suma = np.zeros_like(T)
        suma[:-1, :] += G_r; suma[1:, :] += G_r
        suma[:, :-1] += G_z; suma[:, 1:] += G_z
        suma[0, :]  += h_int*A_rm[0, :];  suma[-1, :] += h_ext*A_rp[-1, :]
        suma[:, 0]  += h_inf*A_z[:, 0];   suma[:, -1] += h_sup*A_z[:, -1]
        dt = seguridad * float(np.min(rc*V / np.maximum(suma, 1e-12)))
        if pendientes:                       # no pasarse del instante que hay que guardar
            dt = min(dt, max(pendientes[0]*3600.0 - t, 1e-6))
        dt = min(dt, t_s[-1] - t)

        T = T + dt * (flujo + conv) / (rc * V)
        D += dt * np.exp(-(Q_ARRHENIUS/R_GAS) *
                         (1.0/np.maximum(T + K0, 1.0) - 1.0/T_REF_DOSIS)) / 3600.0
        t += dt

        hist["t"].append(t/3600.0)
        hist["frio"].append(float(T.min()))
        hist["caliente"].append(float(T.max()))
        hist["superficie"].append(float(T[-1, Nz//2]))
        while pendientes and t >= pendientes[0]*3600.0 - 1e-6:
            ti = pendientes.pop(0)
            cortes[ti] = T.copy()
            dosis_en[ti] = D.copy()   # la dosis acumulada hasta aquí, no solo la temperatura

    for k in hist:
        hist[k] = np.array(hist[k])
    # El punto frío es el nodo con MENOS dosis acumulada al final, no el más frío en un
    # instante dado: durante el enfriamiento el nodo más frío se muda del núcleo a la cara.
    i_frio = np.unravel_index(np.argmin(D), D.shape)
    # Historia de la dosis en ese nodo, para repartirla por fase del ciclo.
    dosis_frio = {ti: float(Dt[i_frio]) for ti, Dt in dosis_en.items()}
    return dict(r=r, z=z, T=T, D=D, hist=hist, cortes=cortes,
                dosis_en=dosis_en, dosis_frio=dosis_frio,
                dosis=float(D[i_frio]), punto_frio=(float(r[i_frio[0]]), float(z[i_frio[1]])),
                T_frio_max=float(hist["frio"].max()),
                spread_max=float(np.max(hist["caliente"] - hist["frio"])))


# ── [extractor] celda 20 · líneas 1-26 ──
def simular_pila(rollos, t_sat_h=8.0, t_cal_h=None, t_enf_h=8.0, T_sat=None,
                 h_ref_lat=None, Nr=24, Nz=16, instantes=(), verbose=True):
    """Simula una pila completa. Devuelve (t_h, Tg_C, [resultados de abajo hacia arriba])."""
    T_sat = T_SAT if T_sat is None else T_sat
    if t_cal_h is None:
        t_cal_h = round(t_calentamiento(sum(r.peso for r in rollos), T_sat) * 4) / 4
    t_h, Tg_C = curva_gas(T_sat, t_sat_h, t_cal_h, t_enf_h)
    caras = h_de_la_pila(len(rollos), h_ref_lat)
    salida = [simular_rollo(r, t_h, Tg_C, c, Nr=Nr, Nz=Nz, instantes=instantes)
              for r, c in zip(rollos, caras)]
    if verbose:
        print(f"receta: T_sat = {T_sat:.0f} °C · calentamiento {t_cal_h:.2f} h · "
              f"saturación {t_sat_h:.1f} h · enfriamiento {t_enf_h:.0f} h "
              f"→ ciclo {t_h[-1]:.1f} h")
        print(f"pila:   {len(rollos)} rollos · {altura_pila(rollos)*1e3:.0f} mm de "
              f"{H_UTIL*1e3:.0f} · {sum(r.peso for r in rollos)/1000:.1f} t · "
              f"{'cabe' if cabe_la_pila(rollos) else 'NO CABE'}")
        print(f"\n{'pos':>4s} {'id':>4s} {'esp mm':>7s} {'d_ext':>6s} {'τ h':>6s} "
              f"{'T_frío max':>11s} {'ΔT max':>7s} {'dosis':>7s}")
        for k, (r, s) in enumerate(zip(rollos, salida)):
            print(f"{k+1:4d} {r.id:>4s} {r.espesor*1e3:7.2f} {r.d_ext:6.3f} "
                  f"{r.tau_difusion_h():6.0f} {s['T_frio_max']:11.1f} "
                  f"{s['spread_max']:7.1f} {s['dosis']:7.3f}")
        d = [s["dosis"] for s in salida]
        print(f"\nrazón de dosis dentro de la carga: {max(d)/min(d):.2f}×")
    return t_h, Tg_C, salida
