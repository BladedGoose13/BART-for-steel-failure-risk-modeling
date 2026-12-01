"""Referencia numérica de la física de Paulina (docs/12_codigo_real.md §4 y §6).

    python tools/referencia_fisica.py            # notebook + pilas de prueba (varios minutos)
    python tools/referencia_fisica.py --pilas    # solo las pilas de prueba

1. Corre las celdas de código del notebook EN ORDEN y SIN MODIFICARLAS (matplotlib en Agg, plt.show sin efecto,
   directorio de trabajo temporal para que savefig no ensucie el repo). Compara lo que imprime cada celda con la
   salida guardada en el notebook y exporta:
     test/referencia/notebook.json              pila, curvas, dosis, punto frío, historias, cortes, optimización
     test/referencia/figuras/*.png              las 8 figuras guardadas en las salidas del notebook
     src/datos_modelo/optimizacion_referencia.json   lo que necesita la vista Modelo (pequeño)
   Las curvas del gas que sirven de ENTRADA a la traducción JS se guardan con precisión completa; las salidas se
   redondean (T a 0.01 °C, dosis a 1e-5) y las historias se submuestrean a ≤ 600 puntos guardando el índice.
2. Pilas de prueba con fisica/ (rollos inventados, marcados «ejemplo») → test/referencia/pilas.json.

Decisión de la noche: el JSON de la app sale de ESTA corrida (el notebook ejecutado tal cual, con semilla=1) en
lugar de un tools/exportar_optimizacion.py aparte que repetiría la misma optimización con el mismo código.
"""
import base64
import contextlib
import io
import json
import math
import os
import pathlib
import sys
import tempfile
import time

os.environ["MPLBACKEND"] = "Agg"
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.show = lambda *a, **k: None
import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
NOTEBOOK = RAIZ / "notebooks" / "modelo_termico_y_optimizacion_FINAL.ipynb"
REF = RAIZ / "test" / "referencia"
DATOS_APP = RAIZ / "src" / "datos_modelo"

FIGURAS = {22: ["pila_propia", "pila_comun", "pila_deficit"], 23: ["pila_historias"],
           25: ["pila_diametral"], 45: ["optimizacion"], 51: ["pila_partida", "pila_optima"]}


def r2(x):  return None if x is None else round(float(x), 2)
def r5(x):  return round(float(x), 5)
def lst(a, f): return [f(v) for v in np.asarray(a, float).ravel()]


def submuestra(n, maximo=600):
    if n <= maximo:
        return list(range(n))
    return sorted(set(int(round(v)) for v in np.linspace(0, n - 1, maximo)))


def historia(h):
    t = np.asarray(h["t"]); idx = submuestra(len(t))
    out = {"n": int(len(t)), "idx": idx, "t": [round(float(t[i]), 5) for i in idx]}
    for k in ("frio", "caliente", "superficie", "dosis"):
        if k in h:
            v = np.asarray(h[k]); out[k] = [(r5 if k == "dosis" else r2)(v[i]) for i in idx]
    return out


def resultado(s, con_cortes=True):
    out = {"dosis": r5(s["dosis"]), "punto_frio": [round(float(v), 6) for v in s["punto_frio"]],
           "T_frio_max": r2(s["T_frio_max"]), "spread_max": r2(s["spread_max"]),
           "T_final": [lst(f, r2) for f in s["T"]], "hist": historia(s["hist"])}
    i = np.unravel_index(np.argmin(s["D"]), s["D"].shape)
    out["i_frio"] = [int(i[0]), int(i[1])]
    if con_cortes and "cortes" in s:
        out["cortes"] = {repr(float(k)): [lst(f, r2) for f in v] for k, v in sorted(s["cortes"].items())}
        out["dosis_frio"] = {repr(float(k)): r5(v) for k, v in sorted(s["dosis_frio"].items())}
    return out


def rollo_json(r):
    return {"id": r.id, "espesor": r.espesor, "ancho": r.ancho, "peso": r.peso,
            "espesor_entrada": r.espesor_entrada, "r1": r.r1, "r2": r.r2}


def curva_json(t, Tg):
    return {"t": [float(v) for v in t], "Tg": [float(v) for v in Tg]}


def correr_notebook():
    nb = json.loads(NOTEBOOK.read_text(encoding="utf-8"))
    ns = {"__name__": "__main__"}
    comparacion, figuras = {}, {}
    previo = os.getcwd()
    with tempfile.TemporaryDirectory() as tmp:
        os.chdir(tmp)
        try:
            for i, celda in enumerate(nb["cells"]):
                if celda["cell_type"] != "code":
                    continue
                src = "".join(celda["source"]) if isinstance(celda["source"], list) else celda["source"]
                buf = io.StringIO(); t0 = time.time()
                with contextlib.redirect_stdout(buf):
                    exec(compile(src, f"<celda {i}>", "exec"), ns)
                plt.close("all")
                esperado = "".join("".join(o["text"]) if isinstance(o["text"], list) else o["text"]
                                   for o in celda.get("outputs", [])
                                   if o.get("output_type") == "stream" and o.get("name") == "stdout")
                obtenido = buf.getvalue()
                comparacion[i] = {"igual": obtenido == esperado, "segundos": round(time.time() - t0, 1)}
                if obtenido != esperado:
                    comparacion[i]["diferencias"] = [
                        [a, b] for a, b in zip(esperado.splitlines(), obtenido.splitlines()) if a != b][:8]
                print(f"  celda {i:2d}: {'igual' if obtenido == esperado else 'DISTINTA'} "
                      f"({comparacion[i]['segundos']} s)", file=sys.__stdout__, flush=True)
                if i in FIGURAS:
                    pngs = [o["data"]["image/png"] for o in celda.get("outputs", [])
                            if "data" in o and "image/png" in o["data"]]
                    for nombre, b64 in zip(FIGURAS[i], pngs):
                        figuras[nombre] = base64.b64decode("".join(b64) if isinstance(b64, list) else b64)
        finally:
            os.chdir(previo)
    return ns, comparacion, figuras


def exportar_notebook(ns, comparacion, figuras):
    pila, res = ns["pila"], ns["res"]
    rec = ns["receta"]
    receta = {"rampa_1": rec.rampa_1, "T_quiebre": rec.T_quiebre, "rampa_2": rec.rampa_2, "T_sat": rec.T_sat,
              "t_quiebre": rec.t_quiebre, "t_calentamiento": rec.t_calentamiento, "texto": repr(rec)}
    t_cal_base = round(ns["t_calentamiento"](sum(r.peso for r in pila)) * 4) / 4
    salida = {
        "aviso": "Generado por tools/referencia_fisica.py corriendo el notebook de Paulina sin modificarlo.",
        "salidas_iguales": all(c["igual"] for c in comparacion.values()),
        "comparacion": comparacion,
        "base": {
            "rollos": [rollo_json(r) for r in pila], "t_cal_h": t_cal_base, "t_sat_h": 8.0, "t_enf_h": 8.0,
            "T_sat": ns["T_SAT"], "h_ref_lat": ns["H_REF_LAT"], "Nr": 24, "Nz": 16,
            "instantes": [float(x) for x in ns["INSTANTES"]],
            "curva": curva_json(ns["t_h"], ns["Tg_C"]),
            "resultados": [resultado(s) for s in res],
        },
        "opt": {
            "Nr": int(ns["NR_OPT"]), "Nz": int(ns["NZ_OPT"]), "D_REF": float(ns["D_REF"]),
            "t_off_lib": float(ns["t_off_lib"]), "curva_lib": curva_json(ns["t_lib"], ns["Tg_lib"]),
            "dosis_lib": [r5(s["dosis"]) for s in ns["res_lib"]],
            "receta": receta, "err_rms": float(ns["err_rms"]),
            "t_off_rec": float(ns["t_off_rec"]), "curva_rec": curva_json(ns["t_rec"], ns["Tg_rec"]),
            "dosis_rec": [r5(s["dosis"]) for s in ns["res_rec"]],
            "t_off_lim": float(ns["t_off_lim"]), "curva_lim": curva_json(ns["t_lim"], ns["Tg_lim"]),
            "dosis_lim": [r5(s["dosis"]) for s in ns["res_lim"]], "horas_al_tope": float(ns["h_tope"]),
            "hist_lim": [historia(s["hist"]) for s in ns["res_lim"]],
            "M": [[r5(v) for v in fila] for fila in ns["M"]],
            "orden_opt": [int(i) for i in ns["orden_opt"]], "peor_opt": r5(ns["peor_opt"]),
            "orden_conv": [int(i) for i in ns["orden_conv"]], "peor_conv": r5(ns["peor_conv"]),
            "descomp": {repr(float(k)): float(v) for k, v in ns["descomp"].items()},
            "instantes_opt": [float(x) for x in ns["INSTANTES_OPT"]],
            "res_opt": [resultado(s) for s in ns["res_opt"]],
            "VMIN": float(ns["VMIN"]), "VMAX": float(ns["VMAX"]),
        },
    }
    REF.mkdir(parents=True, exist_ok=True)
    (REF / "notebook.json").write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                                       encoding="utf-8", newline="\n")
    (REF / "figuras").mkdir(exist_ok=True)
    for nombre, datos in figuras.items():
        (REF / "figuras" / f"{nombre}.png").write_bytes(datos)
    exportar_app(ns, salida)


def exportar_app(ns, ref):
    """Lo que la vista Modelo necesita de la optimización (docs/12 §6). Sin campos de temperatura."""
    def curva_app(t, Tg, paso=0.1):
        t = np.asarray(t, float); Tg = np.asarray(Tg, float)
        tt = np.arange(0.0, t[-1] + 1e-9, paso)
        if tt[-1] < t[-1] - 1e-9: tt = np.append(tt, t[-1])
        return {"t": [round(float(v), 3) for v in tt], "Tg": [r2(v) for v in np.interp(tt, t, Tg)]}
    o = ref["opt"]; pila = ns["pila"]; th = ns["t_h"]
    base = float(th[-1])
    tope_hoy = float(ns["T_SAT"])
    desc = {float(k): v for k, v in ns["descomp"].items()}
    app = {
        "aviso": "Generado por tools/referencia_fisica.py (notebook de Paulina ejecutado tal cual, semilla=1).",
        "fuente": "Modelo térmico y optimización: Paulina · Yang et al. 2025",
        "carga": [{"id": r.id, "espesor_mm": r2(r.espesor * 1e3), "ancho_mm": round(r.ancho * 1e3),
                   "peso_kg": round(r.peso), "reduccion_pct": r2(100 * r.reduccion), "d_ext_m": round(r.d_ext, 3)}
                  for r in pila],
        "h_ref_lat": ns["H_REF_LAT"], "potencia_W": ns["POTENCIA_W"], "T_sat_hoy": tope_hoy,
        "T_sat_max": ns["T_SAT_MAX"], "delta_max": ns["DELTA_MAX"], "tau_enf_h": ns["TAU_ENF"],
        "practica": {"t_cal_h": ref["base"]["t_cal_h"], "t_sat_h": 8.0, "t_enf_h": 8.0, "ciclo_h": base,
                     "curva": curva_app(th, ns["Tg_C"]),
                     "dosis": [r["dosis"] for r in ref["base"]["resultados"]]},
        "cota": {"apagado_h": o["t_off_lib"], "ciclo_h": float(ns["t_lib"][-1]), "curva": curva_app(ns["t_lib"], ns["Tg_lib"])},
        "receta": dict(o["receta"], err_rms=o["err_rms"], apagado_h=o["t_off_rec"], ciclo_h=float(ns["t_rec"][-1]),
                       curva=curva_app(ns["t_rec"], ns["Tg_rec"])),
        "receta_potencia": {"apagado_h": o["t_off_lim"], "ciclo_h": float(ns["t_lim"][-1]),
                            "horas_al_tope": o["horas_al_tope"], "curva": curva_app(ns["t_lim"], ns["Tg_lim"]),
                            # la curva completa (cada 0.05 h, sin redondear): con ella la app recalcula los campos del
                            # acomodo óptimo con la traducción JS, igual que la celda 50
                            "curva_exacta": curva_json(ns["t_lim"], ns["Tg_lim"]),
                            "dosis": o["dosis_lim"]},
        "instantes": [float(x) for x in ns["INSTANTES"]], "instantes_opt": [float(x) for x in ns["INSTANTES_OPT"]],
        "escala_comun": [float(ns["VMIN"]), float(ns["VMAX"])],
        "dosis_opt": [r["dosis"] for r in ref["opt"]["res_opt"]],
        "D_REF": o["D_REF"],
        "orden_conv": o["orden_conv"], "peor_conv": o["peor_conv"],
        "orden_opt": o["orden_opt"], "peor_opt": o["peor_opt"],
        "ahorro_min": {"control": round((base - desc[tope_hoy]) * 60),
                       "total": round((base - desc[float(ns["T_SAT_MAX"])]) * 60),
                       "temperatura": round((base - desc[float(ns["T_SAT_MAX"])]) * 60) - round((base - desc[tope_hoy]) * 60)},
        "ciclo_tope_hoy_h": desc[tope_hoy], "ciclo_tope_max_h": desc[float(ns["T_SAT_MAX"])],
    }
    a = app["ahorro_min"]; a["pct_temperatura"] = round(100 * a["temperatura"] / a["total"]) if a["total"] else 0
    DATOS_APP.mkdir(parents=True, exist_ok=True)
    (DATOS_APP / "optimizacion_referencia.json").write_text(
        json.dumps(app, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


# ── 2. pilas de prueba (rollos inventados: «ejemplo») ─────────────────────────────────────────────────────
EJEMPLO = {   # id: (espesor m, ancho m, peso kg, espesor de entrada m) · dimensiones INVENTADAS (ejemplo)
    "E1": (0.60e-3, 0.750, 13000, 3.00e-3), "E2": (0.60e-3, 0.850, 16000, 2.40e-3),   # la pila de ejemplo
    "E3": (1.20e-3, 1.250, 18500, 3.00e-3), "E4": (2.20e-3, 1.200, 17500, 4.40e-3),   # comentada en la celda 4
    "DELGADO": (0.40e-3, 1.000, 12000, 1.20e-3), "GRUESO": (3.00e-3, 1.100, 20000, 5.50e-3),
}
CASOS = [
    {"nombre": "1 rollo delgado, h 90, 24x16", "ids": ["DELGADO"], "h": 90.0, "malla": (24, 16)},
    {"nombre": "2 rollos, grueso abajo, h 49, 24x16", "ids": ["GRUESO", "E2"], "h": 49.0, "malla": (24, 16)},
    {"nombre": "3 rollos, h 150, 16x12", "ids": ["E1", "GRUESO", "DELGADO"], "h": 150.0, "malla": (16, 12)},
    {"nombre": "4 rollos de ejemplo, h 90, 16x12", "ids": ["E1", "E2", "E3", "E4"], "h": 90.0, "malla": (16, 12)},
    {"nombre": "4 rollos de ejemplo, h 150, 24x16, T 700 °C, sat 5 h", "ids": ["E4", "E3", "E2", "E1"], "h": 150.0,
     "malla": (24, 16), "T_sat": 700.0, "t_sat_h": 5.0, "instantes": [3.0, 10.0, 21.5, 30.0]},
    {"nombre": "2 rollos, h 90, 24x16, t_cal fijo 12 h, enfr. 6 h", "ids": ["DELGADO", "E3"], "h": 90.0, "malla": (24, 16),
     "t_cal_h": 12.0, "t_enf_h": 6.0, "instantes": [6.0, 12.0, 20.0]},
]


def correr_pilas():
    from fisica import modelo_termico as m
    casos = []
    for c in CASOS:
        rollos = [m.Rollo(i, *EJEMPLO[i]) for i in c["ids"]]
        kw = dict(t_sat_h=c.get("t_sat_h", 8.0), t_cal_h=c.get("t_cal_h"), t_enf_h=c.get("t_enf_h", 8.0),
                  T_sat=c.get("T_sat"), h_ref_lat=c["h"], Nr=c["malla"][0], Nz=c["malla"][1],
                  instantes=tuple(c.get("instantes", ())), verbose=False)
        t0 = time.time()
        t_h, Tg, res = m.simular_pila(rollos, **kw)
        t_cal = kw["t_cal_h"] if kw["t_cal_h"] is not None else \
            round(m.t_calentamiento(sum(r.peso for r in rollos), kw["T_sat"] if kw["T_sat"] is not None else m.T_SAT) * 4) / 4
        casos.append({"nombre": c["nombre"], "ejemplo": True, "rollos": [rollo_json(r) for r in rollos],
                      "args": {k: v for k, v in kw.items() if k != "verbose" and k != "instantes"},
                      "instantes": list(kw["instantes"]), "t_cal_h": t_cal,
                      "curva": {"n": len(t_h), "t_fin": float(t_h[-1]), "Tg_muestra": [r2(v) for v in Tg[::50]]},
                      "resultados": [resultado(s) for s in res]})
        print(f"  {c['nombre']}: dosis {[round(s['dosis'], 3) for s in res]} ({time.time() - t0:.1f} s)", flush=True)
    # sensibilidad a h de la celda 29: carga del notebook, malla 20x14
    pila = [m.Rollo(*p) for p in m.PILA_ENTRADA]
    sens = []
    for h in (49.0, 90.0, 150.0):
        th, tg, rr = m.simular_pila(pila, t_sat_h=8.0, h_ref_lat=h, Nr=20, Nz=14, verbose=False)
        sens.append({"h": h, "ciclo": float(th[-1]), "dosis": [r5(s["dosis"]) for s in rr],
                     "spread_max": r2(max(s["spread_max"] for s in rr))})
        print(f"  sensibilidad h {h:.0f}: {[round(s['dosis'], 3) for s in rr]}", flush=True)
    salida = {"aviso": "Rollos INVENTADOS (ejemplo) dentro de los rangos de Rollo.validar(); solo para paridad.",
              "casos": casos, "sensibilidad_20x14": {"rollos": [rollo_json(r) for r in pila], "casos": sens}}
    REF.mkdir(parents=True, exist_ok=True)
    (REF / "pilas.json").write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                                    encoding="utf-8", newline="\n")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    t0 = time.time()
    if "--pilas" not in sys.argv:
        print("1. corriendo el notebook (sin modificarlo)…", flush=True)
        ns, comparacion, figuras = correr_notebook()
        exportar_notebook(ns, comparacion, figuras)
        malas = [i for i, c in comparacion.items() if not c["igual"]]
        print(f"   salidas impresas iguales al notebook: {'TODAS' if not malas else 'NO, celdas ' + str(malas)}")
        for i in malas:
            for a, b in comparacion[i].get("diferencias", []):
                print(f"     celda {i}: esperado «{a}» · obtenido «{b}»")
    print("2. pilas de prueba con fisica/…", flush=True)
    correr_pilas()
    print(f"listo en {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
