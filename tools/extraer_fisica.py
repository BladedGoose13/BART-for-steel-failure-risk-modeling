"""Extrae TAL CUAL la física de Paulina del notebook a `fisica/` (Python).

    python tools/extraer_fisica.py               # regenera fisica/ y fisica/MANIFIESTO.json
    python tools/extraer_fisica.py --verificar   # regenera en memoria y compara (no escribe)

Reglas (docs/12_codigo_real.md §3):
- Copia, carácter por carácter, las sentencias de nivel superior elegidas de cada celda (imports,
  constantes, `def`, `class`). No copia las corridas de ejemplo ni los `print`.
- Se conservan las líneas completas de cada sentencia (de la primera a `end_lineno` del `ast`) y los
  comentarios y líneas en blanco que no pertenecen a ninguna sentencia descartada. Un comentario
  pegado arriba de una sentencia descartada (sin línea en blanco entre ellos) se descarta con ella.
- Cada bloque lleva arriba `# ── [extractor] celda N · líneas a-b ──` (líneas de la fuente de esa
  celda, contando desde 1). Las únicas líneas que no son de Paulina llevan `[extractor]`.
- Fin de línea LF. Los sha256 del manifiesto se calculan sobre el texto con fin de línea LF (así no
  cambian si git convierte a CRLF al hacer checkout en Windows).
"""
import ast
import hashlib
import json
import pathlib
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NOTEBOOK = RAIZ / "notebooks" / "modelo_termico_y_optimizacion_FINAL.ipynb"
DESTINO = RAIZ / "fisica"

# Selección por celda (índice 0 del .ipynb). "todo" = todas las sentencias; "sin_print" = todas menos
# las llamadas sueltas a print; una lista = solo las sentencias con esos nombres ("<import>" = imports).
PLAN = {
    "modelo_termico.py": {
        "enlace": [],
        "celdas": [
            (2, "sin_print"),
            (4, "sin_print"),          # panel de entradas: todas las asignaciones
            (8, "todo"),
            (10, ["lambda_r"]),
            (12, ["reparto_caudal", "h_canal", "h_de_la_pila"]),
            (14, ["curva_gas", "t_calentamiento"]),
            (16, ["Rollo", "altura_pila", "cabe_la_pila", "ancho_medio_maximo"]),
            (18, ["simular_rollo"]),
            (20, ["simular_pila"]),
        ],
    },
    "optimizacion.py": {
        "enlace": ["from fisica.modelo_termico import *  # [extractor] enlace entre módulos"],
        "celdas": [
            (35, "todo"),
            (37, "todo"),
            (39, "todo"),
            (44, "todo"),
            (53, ["<import>", "LIMITES", "ENTRADAS", "tabla_bart", "tabla_receta", "barrido_dosis"]),
        ],
    },
    "figuras.py": {
        "enlace": ["from fisica.modelo_termico import *  # [extractor] enlace entre módulos"],
        "celdas": [
            (6, "todo"),
            (22, ["NEGRO", "rollos_extremos", "figura_pila"]),
            (23, ["figura_historias"]),
            (25, ["figura_corte_diametral"]),
            (27, ["instante_mas_cercano"]),
            (32, ["HITOS_C", "DOSIS_OBJ", "_cruce", "fases_de_la_curva", "reporte"]),
            (41, ["figura_recetas"]),
        ],
    },
}

ENCABEZADO = [
    "# [extractor] ARCHIVO GENERADO por tools/extraer_fisica.py desde",
    "# [extractor] notebooks/modelo_termico_y_optimizacion_FINAL.ipynb (Paulina). NO SE EDITA A MANO:",
    "# [extractor] test/fisica_congelada.mjs lo vigila. Cambios a la física: docs/CAMBIOS_FISICA.md.",
]

INIT = "\n".join([
    "# [extractor] Paquete generado por tools/extraer_fisica.py: la física de Paulina, extraída tal cual",
    "# [extractor] del notebook. No se edita a mano (ver docs/CAMBIOS_FISICA.md).",
    "",
])


def sha(texto):
    return hashlib.sha256(texto.replace("\r\n", "\n").encode("utf-8")).hexdigest()


def fuente(celda):
    s = celda["source"]
    return "".join(s) if isinstance(s, list) else s


def nombres(nodo):
    """Nombres con los que se puede elegir una sentencia de nivel superior."""
    if isinstance(nodo, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return {nodo.name}
    if isinstance(nodo, (ast.Import, ast.ImportFrom)):
        return {"<import>"}
    if isinstance(nodo, ast.Assign):
        out = set()
        for t in nodo.targets:
            for n in ast.walk(t):
                if isinstance(n, ast.Name):
                    out.add(n.id)
        return out
    if isinstance(nodo, (ast.AnnAssign, ast.AugAssign)) and isinstance(nodo.target, ast.Name):
        return {nodo.target.id}
    return set()


def es_print(nodo):
    return (isinstance(nodo, ast.Expr) and isinstance(nodo.value, ast.Call)
            and isinstance(nodo.value.func, ast.Name) and nodo.value.func.id == "print")


def elegida(nodo, regla):
    if regla == "todo":
        return True
    if regla == "sin_print":
        return not es_print(nodo)
    ns = nombres(nodo)
    return bool(ns) and ns <= set(regla)


def bloques_de_celda(src, regla, indice):
    """Devuelve [(a, b, [líneas])] con los tramos de la celda que se conservan (1-indexado)."""
    lineas = src.split("\n")
    arbol = ast.parse(src)
    fuera = set()                                    # líneas descartadas
    elegidos = []
    for nodo in arbol.body:
        a = nodo.lineno
        if getattr(nodo, "decorator_list", None):
            a = min(a, *(d.lineno for d in nodo.decorator_list))
        b = nodo.end_lineno
        if elegida(nodo, regla):
            elegidos.append(nodo)
            continue
        # el comentario pegado arriba (sin línea en blanco) se va con la sentencia descartada
        k = a - 1
        while k >= 1 and lineas[k - 1].lstrip().startswith("#"):
            k -= 1
        for x in range(k + 1, b + 1):
            fuera.add(x)
    if not elegidos:
        raise SystemExit(f"celda {indice}: la regla {regla!r} no eligió nada")
    # nombres pedidos que no aparecieron: error (el notebook cambió de forma)
    if isinstance(regla, list):
        vistos = set().union(*(nombres(n) for n in elegidos))
        faltan = set(regla) - vistos
        if faltan:
            raise SystemExit(f"celda {indice}: no encontré {sorted(faltan)}")
    # tramos contiguos de líneas conservadas, sin blancos al principio ni al final
    tramos, actual = [], []
    for i, linea in enumerate(lineas, start=1):
        if i in fuera:
            if actual:
                tramos.append(actual); actual = []
        else:
            actual.append(i)
    if actual:
        tramos.append(actual)
    salida = []
    for t in tramos:
        while t and not lineas[t[0] - 1].strip():
            t = t[1:]
        while t and not lineas[t[-1] - 1].strip():
            t = t[:-1]
        if t:
            salida.append((t[0], t[-1], lineas[t[0] - 1:t[-1]]))
    return salida


def generar():
    texto_nb = NOTEBOOK.read_text(encoding="utf-8")
    nb = json.loads(texto_nb)
    archivos, celdas_usadas = {}, {}
    for nombre, plan in PLAN.items():
        partes = list(ENCABEZADO)
        if plan["enlace"]:
            partes += [""] + plan["enlace"]
        for indice, regla in plan["celdas"]:
            celda = nb["cells"][indice]
            if celda["cell_type"] != "code":
                raise SystemExit(f"celda {indice} no es de código")
            src = fuente(celda)
            celdas_usadas[indice] = sha(src)
            for a, b, lineas in bloques_de_celda(src, regla, indice):
                partes += ["", "", f"# ── [extractor] celda {indice} · líneas {a}-{b} ──"]
                partes += lineas
        texto = "\n".join(partes).rstrip("\n") + "\n"
        compile(texto, nombre, "exec")                # que al menos sea Python válido
        archivos[nombre] = texto
    archivos["__init__.py"] = INIT
    manifiesto = {
        "aviso": "Generado por tools/extraer_fisica.py. No editar fisica/ a mano.",
        "notebook": {
            "ruta": "notebooks/modelo_termico_y_optimizacion_FINAL.ipynb",
            "sha256": sha(texto_nb),
            "celdas": len(nb["cells"]),
        },
        "celdas_origen": {str(k): v for k, v in sorted(celdas_usadas.items())},
        "plan": {n: [[i, r] for i, r in p["celdas"]] for n, p in PLAN.items()},
        "archivos": {n: sha(t) for n, t in sorted(archivos.items())},
        "sha256": "sobre el texto con fin de línea LF, UTF-8",
    }
    return archivos, manifiesto


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    archivos, manifiesto = generar()
    ruta_man = DESTINO / "MANIFIESTO.json"
    texto_man = json.dumps(manifiesto, ensure_ascii=False, indent=2) + "\n"
    if "--verificar" in sys.argv:
        mal = []
        for n, t in archivos.items():
            p = DESTINO / n
            if not p.exists() or sha(p.read_text(encoding="utf-8")) != sha(t):
                mal.append(f"fisica/{n} no coincide con lo que sale del notebook")
        if not ruta_man.exists() or json.loads(ruta_man.read_text(encoding="utf-8")) != manifiesto:
            mal.append("fisica/MANIFIESTO.json no coincide")
        if mal:
            print("\n".join(mal)); sys.exit(1)
        print(f"ok: fisica/ coincide con el notebook ({len(archivos)} archivos, "
              f"notebook {manifiesto['notebook']['sha256'][:12]})")
        return
    DESTINO.mkdir(exist_ok=True)
    for n, t in archivos.items():
        (DESTINO / n).write_text(t, encoding="utf-8", newline="\n")
    ruta_man.write_text(texto_man, encoding="utf-8", newline="\n")
    for n, t in sorted(archivos.items()):
        print(f"fisica/{n:20s} {t.count(chr(10)):5d} líneas  {sha(t)[:12]}")
    print(f"notebook {manifiesto['notebook']['sha256'][:12]} · celdas de origen "
          f"{', '.join(manifiesto['celdas_origen'])}")


if __name__ == "__main__":
    main()
