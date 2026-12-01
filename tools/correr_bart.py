"""Ejecuta el notebook del BART de Max (notebooks/BART_recocido.ipynb) SIN editarlo, para producir datos/modelo_tabla.json.

    python tools/correr_bart.py [--hasta N]

- Corre las celdas de código en orden en un mismo espacio de nombres, con el directorio de trabajo en la raíz del repo,
  matplotlib en Agg y plt.show sin efecto. Las únicas líneas que no se ejecutan son las magias de IPython (`!…`, `%…`),
  que no son Python; se listan en el registro.
- Su markdown dice que la dosis viene «del modelo de MATLAB»: ahora es la de la física de Paulina
  (datos/dosis_historial.csv, de tools/dosis_historial.py).
- Lo que imprime cada celda va a datos/bart_corrida.log (local; puede traer datos de Ternium). En la consola solo sale el
  avance por celda y, si falla, el tipo de error y la celda.
"""
import contextlib
import io
import json
import os
import pathlib
import sys
import time
import traceback

os.environ["MPLBACKEND"] = "Agg"
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.show = lambda *a, **k: None

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NOTEBOOK = RAIZ / "notebooks" / "BART_recocido.ipynb"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    hasta = int(sys.argv[sys.argv.index("--hasta") + 1]) if "--hasta" in sys.argv else 10 ** 9
    nb = json.loads(NOTEBOOK.read_text(encoding="utf-8"))
    (RAIZ / "datos").mkdir(exist_ok=True)
    log = open(RAIZ / "datos" / "bart_corrida.log", "w", encoding="utf-8")
    # Como Jupyter: el directorio de trabajo es la carpeta del notebook (sus rutas son ../datos/…). El Excel tiene que estar
    # en datos/Recocido -Tec.xlsx (local; se copia ahí, no se edita la ruta del notebook).
    os.chdir(NOTEBOOK.parent)
    sys.path.insert(0, str(RAIZ))
    ns = {"__name__": "__main__"}
    t0 = time.time()
    errores = []
    for i, celda in enumerate(nb["cells"]):
        if celda["cell_type"] != "code" or i > hasta:
            continue
        src = "".join(celda["source"]) if isinstance(celda["source"], list) else celda["source"]
        lineas, magias = [], []
        for l in src.split("\n"):
            if l.lstrip().startswith(("!", "%")):
                magias.append(l.strip()); lineas.append("")
            else:
                lineas.append(l)
        buf = io.StringIO(); t = time.time()
        try:
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
                exec(compile("\n".join(lineas), f"<celda {i}>", "exec"), ns)
            estado = "ok"
        except Exception as e:  # noqa: BLE001
            estado = f"ERROR {type(e).__name__}: {str(e)[:300]}"
            buf.write(traceback.format_exc())
        plt.close("all")
        log.write(f"\n######## celda {i} · {estado} · {time.time() - t:.1f} s ########\n")
        if magias:
            log.write(f"(magias omitidas: {magias})\n")
        log.write(buf.getvalue()); log.flush()
        print(f"  celda {i:2d}: {estado} ({time.time() - t:.1f} s){'  · magias omitidas: ' + str(len(magias)) if magias else ''}", flush=True)
        if estado != "ok":
            if "--seguir" in sys.argv:   # registra el error y sigue con las demás celdas (no cambia ninguna)
                errores.append(i); continue
            print(f"se detuvo en la celda {i}; detalle en datos/bart_corrida.log")
            sys.exit(1)
    log.close()
    ok = (RAIZ / "datos" / "modelo_tabla.json").exists()
    print(f"listo en {time.time() - t0:.0f} s · celdas con error: {errores or 'ninguna'} · datos/modelo_tabla.json {'escrito' if ok else 'NO existe'}")


if __name__ == "__main__":
    main()
