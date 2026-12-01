"""Dosis térmica del punto frío de cada rollo del historial de Ternium, con la física de Paulina (fisica/).

    python tools/dosis_historial.py ["Recocido -Tec (2).xlsx"]

Es un DRIVER, no física nueva: para cada carga del Excel arma la pila con sus rollos en su posición y la receta
histórica, y llama a `simular_pila` de fisica/modelo_termico.py (extraído tal cual del notebook). Escribe, SOLO en local
(datos/ está en .gitignore; nunca al repo):
    datos/dosis_historial.csv           Material, dosis              (lo que lee el notebook del BART de Max)
    datos/dosis_historial_detalle.csv   + carga, posición, receta, banderas (para revisar supuestos)

Supuestos — POR CONFIRMAR CON PAULINA (también en docs/12_codigo_real.md §7 y en la bitácora):
  1. `RH- Temperatura Saturacion` viene en °F y el faltante es 0 (Paulina lo dice en la celda 2) → °C con F2C. Si falta,
     se usa T_SAT = F2C(1241) = 671.7 °C, la mediana de las cargas con dato (bandera `T_sat_imputada`).
  2. `RH- Tiempo Saturacion ` viene en MINUTOS (mediana 479.6 → 8.0 h, igual a los 7.99 h que reporta Paulina). Se excluyen
     las cargas con t_sat ≤ 0 o > 40 h.
  3. Calentamiento: no hay curva registrada → t_cal = round(t_calentamiento(masa de la carga, T_sat)·4)/4, como la celda 20.
     Enfriamiento 8 h (T_ENF_H). h_ref_lat = 90 (el de su panel; abierto, 49–150).
  4. Carga = `RH- Carga`; posición = `RH- Posicion` (1 abajo). Se usan las cargas con posiciones 1..n sin huecos ni
     repetidas (n hasta 6: el reparto de caudal de Yang vale para n rollos) y que caben en la altura útil (cabe_la_pila).
     Las demás se excluyen y se cuentan.
  5. Rollo: espesor = `RH- Espesor`, ancho = `RH- Ancho`, peso = `RH- Peso Entrada`, espesor de entrada =
     `TDM- Espesor Entrada` (mm → m). Ø interior D_INT_HIST = 1.016 m (decisión de Max, 2026-12-01; antes 0.508 =
     D_INT del notebook, que NO se cambia: solo se pasa d_int=1.016 a Rollo; ver docs/CAMBIOS_FISICA.md 002). Una fila por Material (el Excel repite rollos por las
     muestras de laboratorio). Los rollos fuera de los rangos de Rollo.validar() se simulan igual y se marcan
     (`fuera_de_rango`): validar() es para cargas nuevas, el historial es lo que pasó en planta.
  6. Malla 16×12 (la del optimizador, a 0.6 % de la fina); se verifican 20 rollos contra 24×16.
"""
import math
import os
import pathlib
import sys
import time
import warnings
from multiprocessing import Pool

os.environ["MPLBACKEND"] = "Agg"
RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))

H_REF = 90.0
D_INT_HIST = 1.016   # m, Ø interior del rollo en planta (decisión de Max); el notebook usa D_INT = 0.508
NR, NZ = 16, 12


def cargar(ruta):
    import pandas as pd
    warnings.filterwarnings("ignore")
    df = pd.read_excel(ruta, header=1)
    d = df.drop_duplicates("Material").copy()
    num = ["RH- Espesor", "RH- Ancho", "RH- Peso Entrada", "TDM- Espesor Entrada", "RH- Posicion",
           "RH- Temperatura Saturacion", "RH- Tiempo Saturacion ", "RH- Carga"]
    for c in num:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    return d


def armar_cargas(d):
    """Lista de cargas simulables y conteo de exclusiones por motivo."""
    from fisica.modelo_termico import Rollo, cabe_la_pila, F2C, T_SAT
    cargas, excluidas = [], {}
    def excluir(motivo, n):
        excluidas[motivo] = excluidas.get(motivo, 0) + n
    for carga, g in d.groupby("RH- Carga"):
        g = g.sort_values("RH- Posicion")
        n = len(g)
        pos = list(g["RH- Posicion"])
        if g[["RH- Espesor", "RH- Ancho", "RH- Peso Entrada", "RH- Posicion"]].isna().any().any():
            excluir("datos faltantes del rollo", n); continue
        if pos != list(range(1, n + 1)):
            excluir("posiciones con huecos o repetidas", n); continue
        t_min = g["RH- Tiempo Saturacion "].iloc[0]
        if not (g["RH- Tiempo Saturacion "].nunique() == 1 and 0 < t_min <= 40 * 60):
            excluir("tiempo de saturación inválido o distinto en la carga", n); continue
        Tf = g["RH- Temperatura Saturacion"].iloc[0]
        imputada = not (Tf > 0)
        T_sat = T_SAT if imputada else F2C(Tf)
        rollos, fuera = [], []
        for _, r in g.iterrows():
            ent = r["TDM- Espesor Entrada"]
            ro = Rollo("x", r["RH- Espesor"] * 1e-3, r["RH- Ancho"] * 1e-3, r["RH- Peso Entrada"],
                       ent * 1e-3 if ent == ent and ent > 0 else None, d_int=D_INT_HIST, validar=False)
            try:
                ro.validar(); fuera.append(False)
            except ValueError:
                fuera.append(True)
            rollos.append(ro)
        if not cabe_la_pila(rollos):
            excluir("la pila no cabe en la altura útil", n); continue
        cargas.append({"carga": carga, "materiales": list(g["Material"]), "rollos": rollos, "fuera": fuera,
                       "d_ext": [ro.d_ext for ro in rollos], "T_sat": T_sat, "T_sat_imputada": imputada, "t_sat_h": t_min / 60.0})
    return cargas, excluidas


def simular_carga(c, Nr=NR, Nz=NZ):
    from fisica.modelo_termico import simular_pila, t_calentamiento
    masa = sum(r.peso for r in c["rollos"])
    t_cal = round(t_calentamiento(masa, c["T_sat"]) * 4) / 4
    _, _, res = simular_pila(c["rollos"], t_sat_h=c["t_sat_h"], t_cal_h=t_cal, t_enf_h=8.0, T_sat=c["T_sat"],
                             h_ref_lat=H_REF, Nr=Nr, Nz=Nz, verbose=False)
    return t_cal, [s["dosis"] for s in res]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    import pandas as pd
    ruta = sys.argv[1] if len(sys.argv) > 1 else next(
        (str(p) for p in [RAIZ / "Recocido -Tec (2).xlsx", RAIZ / "Recocido_-Tec.xlsx", RAIZ / "datos" / "Recocido_-Tec.xlsx"] if p.exists()), None)
    if not ruta:
        raise SystemExit("No encontré el Excel de Ternium (no está en el repo: pásalo como argumento)")
    t0 = time.time()
    d = cargar(ruta)
    cargas, excluidas = armar_cargas(d)
    n_rollos = sum(len(c["rollos"]) for c in cargas)
    print(f"{len(d)} rollos únicos en el Excel · {len(cargas)} cargas simulables con {n_rollos} rollos")
    for m, k in sorted(excluidas.items(), key=lambda x: -x[1]):
        print(f"  excluidos: {k:5d} rollos · {m}")
    with Pool(max(1, (os.cpu_count() or 2) - 1)) as pool:
        salida = pool.map(simular_carga, cargas, chunksize=4)
    filas = []
    for c, (t_cal, dosis) in zip(cargas, salida):
        for k, (mat, ds) in enumerate(zip(c["materiales"], dosis)):
            filas.append({"Material": mat, "dosis": ds, "carga": c["carga"], "posicion": k + 1, "n_rollos": len(c["rollos"]),
                          "T_sat_C": round(c["T_sat"], 2), "T_sat_imputada": c["T_sat_imputada"], "t_sat_h": round(c["t_sat_h"], 3),
                          "t_cal_h": t_cal, "fuera_de_rango": c["fuera"][k], "d_ext_m": round(c["d_ext"][k], 4)})
    det = pd.DataFrame(filas)
    (RAIZ / "datos").mkdir(exist_ok=True)
    det[["Material", "dosis"]].to_csv(RAIZ / "datos" / "dosis_historial.csv", index=False)
    det.to_csv(RAIZ / "datos" / "dosis_historial_detalle.csv", index=False)
    q = det["dosis"].quantile([0.05, 0.5, 0.95])
    print(f"dosis del punto frío: min {det.dosis.min():.3f} · p5 {q[0.05]:.3f} · mediana {q[0.5]:.3f} · p95 {q[0.95]:.3f} · max {det.dosis.max():.3f} h-eq")
    print(f"  dentro de 0.3–6 h-eq (HISTORIAL de la app): {100 * det.dosis.between(0.3, 6).mean():.1f} %")
    print(f"  T_sat imputada en {det.T_sat_imputada.mean() * 100:.1f} % de los rollos · fuera de rango (validar) {det.fuera_de_rango.mean() * 100:.1f} %")
    q_ext = det["d_ext_m"].quantile([0.01, 0.5, 0.99])
    print(f"  Ø exterior (d_int {D_INT_HIST} m): p1 {q_ext[0.01]:.3f} · mediana {q_ext[0.5]:.3f} · p99 {q_ext[0.99]:.3f} · max {det.d_ext_m.max():.3f} m")
    print(f"  cargas por n de rollos: {det.groupby('carga').n_rollos.first().value_counts().sort_index().to_dict()}")
    print(f"  simulación 16×12: {time.time() - t0:.0f} s")
    # verificación de malla: 20 rollos (de 5 cargas al azar con semilla fija) contra 24×16
    import random
    rnd = random.Random(1)
    muestra = rnd.sample(cargas, 5)
    errs = []
    for c in muestra:
        _, d16 = simular_carga(c)
        _, d24 = simular_carga(c, 24, 16)
        errs += [abs(a - b) / b for a, b in zip(d16, d24)]
        if len(errs) >= 20:
            break
    errs = errs[:20]
    print(f"  malla 16×12 vs 24×16 en {len(errs)} rollos: dif. relativa media {100 * sum(errs) / len(errs):.2f} %, máx {100 * max(errs):.2f} %")
    print(f"listo en {time.time() - t0:.0f} s → datos/dosis_historial.csv (local, no se sube)")


if __name__ == "__main__":
    main()
