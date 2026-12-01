# Código real: física de Paulina + BART de Max

Objetivo de Max: «que todo el software trabaje y funcione con nuestro código real». Regla: **no se cambia el código
de física salvo que sea indispensable, y todo cambio se documenta** en `docs/CAMBIOS_FISICA.md`.

## 1. Qué es «el código real»

| Pieza | Dónde | Dueño | Qué hace |
|---|---|---|---|
| Modelo térmico y optimización | `notebooks/modelo_termico_y_optimizacion_FINAL.ipynb` (54 celdas) | Paulina | Campo r–z por rollo (volúmenes finitos, Euler explícito con paso estable), conductividad radial y reparto de caudal/h por cara y posición de Yang et al. (2025), curva del gas, dosis Arrhenius (Q = 250 kJ/mol, T_ref 700 °C), punto frío = nodo con menor dosis final. Optimización: cota teórica, receta por tramos (recocido simulado), receta con potencia finita, orden de la pila por enumeración exacta (maximin). Entrega al BART (sección 12). |
| BART de propiedades | `notebooks/BART_recocido.ipynb` | Max | Un BART por propiedad (cedencia, resistencia, elongación; m = 50, PyMC-BART), entradas espesor, ancho, peso, reducción y **dosis**; exporta `datos/modelo_tabla.json` con el formato que ya lee `src/model.js` (`[dosis][espesor][reducción][propiedad][draw]`). |
| Modelos de la sección 5 | `test.py` (raíz, sin commit) | Max | Comparación BART/logística/XGBoost y métricas por propiedad para el reporte. No es parte de la app. No se edita ni se mueve; puede entrar al repo tal cual (no trae datos). Sus salidas (`fig_*.png`, `modelo_propiedades.tex`) no entran. |

La física de la app hoy (`src/engine.js`, v0.3) **no** es la de Paulina: tiene otro λr, otro h por cara y otra
curva del gas. Por eso hay que reemplazarla.

## 2. Por qué traducir a JS (y por qué no es «cambiar la física»)

- El sitio es estático (GitHub Pages, un solo `dist/index.html`) y el motor corre en un Web Worker: el navegador no
  corre Python.
- **Consistencia con el BART:** la dosis que calcula la app para una carga nueva tiene que salir del **mismo
  modelo** que calculó `dosis_historial.csv`, con la que se entrena el BART. Con el motor v0.3 el BART recibiría
  dosis en otra escala y sus predicciones no valdrían nada.
- La traducción es línea por línea, con los mismos nombres, la misma malla, el mismo paso de tiempo y el mismo
  criterio de punto frío. Se acepta solo con **paridad numérica** contra el Python (sección 4). Eso no es un
  cambio de física; se registra en `CAMBIOS_FISICA.md` como traducción.
- Descartado: Pyodide como motor principal (≈10 MB desde un CDN, rompe el archivo único y el uso sin red, y el
  barrido de 77 tiempos sería lento). Se puede usar después solo para verificar.

## 3. Extracción tal cual → `fisica/` (Python)

`tools/extraer_fisica.py` copia del notebook, **carácter por carácter**, las sentencias de nivel superior que se
listan abajo (imports, constantes, `def`, `class`). No copia las corridas de ejemplo ni los `print`. Cada bloque
lleva arriba `# ── [extractor] celda N ──`; las únicas líneas que no son de Paulina son esos marcadores y los
imports de enlace entre módulos, marcados `# [extractor]`.

| Módulo | Celdas (índice 0 del .ipynb) |
|---|---|
| `fisica/modelo_termico.py` | 2 (todo menos `print`), 4 (todas las asignaciones: panel de entradas, incluye `PILA_ENTRADA`), 8, 10 (`lambda_r`), 12 (`reparto_caudal`, `h_canal`, `h_de_la_pila`), 14 (`curva_gas`, `t_calentamiento`), 16 (`Rollo`, `altura_pila`, `cabe_la_pila`, `ancho_medio_maximo`), 18 (`simular_rollo`), 20 (`simular_pila`) |
| `fisica/optimizacion.py` | `from fisica.modelo_termico import *` [extractor]; 35 (todo: `globals().get(...)`, `_malla`, `curva_libre`, `buscar_apagado`, `curva_con_tope`, `apagado_con_tope`), 37 (`Receta`, `_distancia`, `ajustar_receta`, `evaluar_receta`), 39 (`matriz_dosis`, `mejor_orden`, `orden_convencional`), 44 (`exportar_resultados`), 53 (imports, `LIMITES`, `ENTRADAS`, `tabla_bart`, `tabla_receta`, `barrido_dosis`; sin `RUTA_XLSX`, `SALIDA` ni `os.makedirs`) |
| `fisica/figuras.py` | imports de enlace [extractor]; 6 (todo, incluye la llamada a `estilo_latex`), 22 (`NEGRO`, `rollos_extremos`, `figura_pila`), 23, 25, 27 (`instante_mas_cercano`), 32 (`HITOS_C`, `DOSIS_OBJ`, `_cruce`, `fases_de_la_curva`, `reporte`), 41 (`figura_recetas`) |

Detalles:

- Para cada sentencia elegida se copian sus líneas completas (de la primera a `end_lineno` del `ast`), así se
  conservan sangría y comentarios de esas líneas.
- `optimizacion.py` usa `globals().get('POTENCIA_W', 369e3)` etc.: con el `import *` de `modelo_termico` esos
  nombres existen y valen lo mismo que en el notebook (celda 4). Verifícalo.
- Busca nombres libres: alguna función puede leer un global que en el notebook solo existe después de una
  corrida de ejemplo (p. ej. `T_CAL_H`). Si pasa, **no edites la función**: pásale el valor desde el script que
  la llama, o anótalo como limitación.
- `fisica/MANIFIESTO.json`: sha256 del notebook, de cada celda de origen y de cada archivo generado.
  `python tools/extraer_fisica.py --verificar` regenera en memoria y compara.
- `test/fisica_congelada.mjs` (Node, en `npm test`, sin Python): recalcula los sha256 de las celdas desde el
  .ipynb y de los archivos de `fisica/`, y falla con un mensaje claro si alguien editó `fisica/` a mano o cambió
  el notebook sin regenerar y sin entrada en `CAMBIOS_FISICA.md`.
- Entorno Python: numpy y matplotlib (los de `requirements.txt`; si falta algo, `.venv` local). Nada de pip
  global.

## 4. Referencia numérica y paridad

`tools/referencia_fisica.py`:

1. **Corrida del notebook:** ejecuta las celdas de código del notebook en orden, sin modificarlas (matplotlib en
   `Agg`, `plt.show` como no-op, directorio de trabajo temporal para que `savefig` no ensucie el repo) y exporta
   `test/referencia/notebook.json`: pila, curva del gas, dosis y punto frío por rollo, historias (`hist`), cortes
   en `INSTANTES`, y los resultados de la optimización (curvas `t_lib/Tg_lib`, `t_rec/Tg_rec`, `t_lim/Tg_lim`,
   receta, `D_REF`, órdenes, `res_opt` en `INSTANTES_OPT`, descomposición control/temperatura). Redondeo: T a
   0.01 °C, dosis a 1e-5; submuestrea historias a ≤ 600 puntos guardando el índice.
2. **Pilas de prueba** con `fisica/`: 1, 2, 3 y 4 rollos; delgado (0.4 mm) y grueso (3.0 mm); `h_ref_lat` 49, 90 y
   150; mallas 24×16 y 16×12. Dimensiones inventadas dentro de los rangos de `Rollo.validar()`, marcadas «ejemplo».
   → `test/referencia/pilas.json`.

Salidas del notebook que la corrida debe reproducir (si no salen, para y anótalo: el problema es la extracción o el
entorno, no la física):

| Qué | Valor en el notebook |
|---|---|
| Pila de ejemplo, h_ref 90, malla 24×16, t_cal 18.25 h, t_sat 8 h, t_enf 8 h | ciclo 34.25 h; dosis 1# 0.754 · 2# 0.382 · 3# 0.711 · 4# 0.566 (de abajo hacia arriba); razón 1.97×; ΔT máx de la carga 158 °C |
| Reparto de la dosis del punto frío (celda 27) | 1#: 0.007 / 0.719 / 0.028; 2#: 0.001 / 0.350 / 0.030; 3#: 0.007 / 0.681 / 0.023; 4#: 0.004 / 0.537 / 0.024 (calent. / satur. / enfr.) |
| Sensibilidad a h, malla 20×14 (celda 29) | h 49: 0.167 / 0.055 / 0.116 / 0.081 · h 90: 0.757 / 0.383 / 0.713 / 0.566 · h 150: 1.454 / 0.929 / 1.541 / 1.326 |
| Optimización, malla 16×12 (celda 45) | D_REF 0.382; cota: apagado 21.23 h, ciclo 29.21 h; receta «rampa 90 °C/h hasta 339 °C (3.3 h), luego 36 °C/h hasta 714 °C (13.9 h)», 25.5 °C RMS, ciclo 29.34 h; con potencia real: apagado 22.07 h, ciclo 30.05 h, 13.4 h al tope; orden convencional 1#·2#·4#·3# (peor 0.385) → óptimo 2#·1#·3#·4# (peor 0.431, ×1.12); ahorro 252 min (12.3 %) |
| Control contra temperatura (celda 47) | tope 672 °C: ciclo 33.10 h, +69 min (3.4 %); tope 715 °C: 30.05 h, +252 min; 183 min (73 %) vienen de calentar 43 °C más |
| Acomodo óptimo, malla 24×16 (celda 50) | 2# 0.918 · 1# 0.431 · 3# 0.856 · 4# 0.630; razón 2.13×; escala común de color 138–698 °C (celda 51) |

Ojo: el recocido simulado usa el generador de numpy (`semilla=1`); JS no lo reproduce. Por eso la receta óptima se
toma del Python (sección 6) y no se exige paridad exacta del optimizador en JS.

**Paridad de la traducción JS** (`test/paridad_fisica.mjs`, en `npm test`): con cada caso de `pilas.json` y del
notebook, dosis del punto frío ≤ 0.5 % relativo, campo T ≤ 0.5 °C en cada corte, misma posición del punto frío,
mismo ciclo. float64 en ambos lados: solo deberían quedar diferencias por orden de sumas. Si no se alcanza, no
«ajustes» constantes: busca la diferencia de traducción y anota el resultado.

## 5. Traducción JS → `src/fisica/`

- Mismos nombres que Paulina en camelCase (`lambdaR`, `hCanal`, `hDeLaPila`, `repartoCaudal`, `curvaGas`,
  `tCalentamiento`, `Rollo`, `simularRollo`, `simularPila`, `lamGas`, `cpAcero`, …) y un comentario por función con
  la celda de origen. Constantes en un solo archivo, idénticas a las celdas 2 y 4.
- Mismo algoritmo: malla `linspace` en r y z con medias celdas en los bordes, conductancias con media aritmética,
  paso `dt = seguridad · min(ρc·V / Σ conductancias)` con `seguridad = 0.8`, recorte del paso para caer exacto en
  los instantes guardados, interpolación lineal del gas (`np.interp`), dosis con `max(T + K0, 1)`.
- Sin lógica de UI ni de formato dentro de `src/fisica/`: funciones puras que corren en Node (pruebas, gateway) y
  en el worker.
- **Barrido de tiempos de saturación** (el que usa el dashboard para t*): calentar una vez y bifurcar el
  enfriamiento desde cada candidato, como hoy hace `barrerSaturacion`, pero con la curva de `curvaGas` de Paulina.
  Es una optimización del cálculo, no de la física: verificar contra la simulación completa en 3 candidatos
  (≤ 0.5 %) y anotarlo.
- **Conexión con la app:** `src/worker.js` usa `src/fisica/`. Mapeo de un rollo de la app a `Rollo` de Paulina:
  espesor mm → m, ancho mm → m, peso t → kg, `espesor_entrada = espesor / (1 − reducción/100)`,
  `d_int` = diámetro interior del rollo (m). h por posición = `hDeLaPila(n, hRefLat)` (orden de caras de Paulina:
  interior, exterior, superior, inferior). Receta de la app → `curvaGas(Tsat, tSatH, tCalH, tEnfH)` con
  `tCalH = tCalentamiento(masa de la carga, …)` como en la celda 20 (redondeado a 0.25 h).
- Si `Rollo.validar()` rechaza un rollo de la app (diámetro exterior, ancho o espesor fuera de rango), **avisa en la
  UI**; no lo recortes en silencio.
- `src/engine.js` (v0.3) se queda solo mientras el gateway o la planta virtual lo necesiten (ver
  `docs/13_simulacion_y_vivo.md` §3); la interfaz no muestra dos físicas a la vez.

## 6. Resultados de la optimización para la app

`tools/exportar_optimizacion.py` corre la optimización con `fisica/` igual que la celda 45 (mismos argumentos,
`semilla=1`) para la carga de referencia del notebook y escribe `src/datos_modelo/optimizacion_referencia.json`
(pequeño): receta (rampas, T de quiebre, T de saturación, t de calentamiento, apagado), curvas del gas
(práctica actual, cota, receta, receta con potencia real), `D_REF`, órdenes convencional y óptimo, ahorros y la
descomposición 69/183/252 min. Los campos de temperatura **no** se guardan: la app los recalcula con la traducción
JS a partir de esas curvas (eso es lo que hace la celda 50).

## 7. BART real (local, nunca al repo)

1. `tools/dosis_historial.py` — *driver*, no física nueva: para cada carga del Excel arma la pila con los rollos de
   esa carga en su posición, la receta histórica y llama `simular_pila` de `fisica/` → `datos/dosis_historial.csv`
   (`Material, dosis`). Supuestos que tiene que escribir en la bitácora y en este archivo, marcados «por
   confirmar con Paulina»: T de saturación del Excel en °F → °C; unidades de `RH- Tiempo Saturacion ` (revísalas
   con los rangos); tiempo de calentamiento con `t_calentamiento(masa)` como la celda 20 (no hay curva registrada);
   cómo se identifica una carga y la posición; qué se hace con cargas de más de 4 rollos o que no caben (excluir y
   contar). `H_REF_LAT = 90` (el de su panel; ella reporta que sigue abierto, 49–150). Malla 16×12 por tiempo, con
   20 rollos verificados contra 24×16 (reportar la diferencia).
2. `notebooks/BART_recocido.ipynb` de Max sin editar su lógica (si hay que cambiar una ruta, se documenta) →
   `datos/modelo_tabla.json` con `ejemplo: false`. Entorno: `.venv` o conda `bart-recocido` (pymc 6.4, pymc-bart
   0.13.1; ver `environment.yml`). Si no existe el entorno o tarda más de ~1 h, anótalo y sigue con la tabla de ejemplo.
   Su markdown dice que la dosis viene «del modelo de MATLAB»: ahora viene de la física de Paulina; anótalo.
3. La app carga `datos/modelo_tabla.json` si existe al construir en local y si no la de ejemplo; el dominio válido de
   dosis (`HISTORIAL`) sale de `tabla.dominio`. El `dist/` que se construye con la tabla real **no se sube**.

### Estado al 2026-12-01 (noche)

- **Hecho:** `tools/dosis_historial.py` → `datos/dosis_historial.csv` (local): 822 cargas, 3 488 rollos, 13 excluidos
  (9 por tiempo de saturación inválido o distinto dentro de la carga, 4 por posiciones con huecos/repetidas); 620 cargas
  de 4 rollos, 201 de 5 y 1 de 3. Dosis del punto frío: mediana 0.59 h-eq (p5 0.24, p95 1.29); 89.9 % dentro de 0.3–6.
  Malla 16×12 contra 24×16 en 20 rollos: 0.73 % de diferencia media, 1.15 % máxima. 62 s en paralelo.
- **Supuestos — por confirmar con Paulina:** (1) T de saturación en °F, faltante = 0 → se usa T_SAT = 671.7 °C en el
  **35 %** de los rollos (bandera en `dosis_historial_detalle.csv`); (2) tiempo de saturación en **minutos** (mediana 479.6
  → 8.0 h, igual a sus 7.99 h); (3) t_cal por balance de energía de la carga (celda 20), enfriamiento 8 h; (4) carga =
  `RH- Carga`, posición = `RH- Posicion` (1 abajo); se aceptan cargas de 3 a 6 rollos si las posiciones son 1..n y cabe la
  pila (el reparto de caudal de Yang vale para n rollos); (5) Ø interior 508 mm; los rollos fuera de `Rollo.validar()`
  (0.8 %) se simulan igual y se marcan; (6) h_ref 90.
- **Bloqueado:** el notebook de Max (`tools/correr_bart.py`, sin editarlo; como Jupyter, con el directorio de trabajo en
  `notebooks/` y el Excel copiado a `datos/Recocido -Tec.xlsx`) **entrena** (celda 13, ~30 s, sin g++), pero fallan la
  predicción y la exportación: celda 22 `ValueError: operands could not be broadcast together with shapes (16000,162)
  (4000,1)` en `prob_falla`, y en cascada 24/26 (`cv` no definido), 30 (`cannot reshape array of size 3240000 into shape
  (350)`) y 31 (`sigma` no definido). Hay `ImplicitFreezeWarning` en la celda 15: con pymc 6.4 `sample_posterior_predictive`
  deja **congelado `mu`** cuando cambia el `x` (`pm.set_data`), así que la «predicción» sale con la forma del
  entrenamiento. Sugerencia para Max (en su notebook): pasar `sample_vars=["mu"]` (o `var_names`) a
  `sample_posterior_predictive`, o correrlo con la versión en que lo probó. Mientras tanto **no hay `modelo_tabla.json`
  real** y la app usa el modelo de ejemplo.

## 8. Datos y repo público

- El repo es público. El notebook de Paulina ya viene **sin IDs** (entrada 000 de `CAMBIOS_FISICA.md`), pero trae
  constantes del horno reportadas por Ternium y las dimensiones de una carga real. Por eso esta noche no hay push:
  Max decide qué se publica.
- Las salidas del notebook (figuras PNG) sirven como referencia visual para la vista Modelo
  (`docs/14_pestana_modelo.md`).
