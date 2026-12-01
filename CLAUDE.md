# CLAUDE.md — Recocido en campana (reto Ternium F2007B)

Lee este archivo completo antes de tocar código. Después lee, en orden: `docs/01_producto.md`, `docs/06_backlog.md`
y lo que pida cada tarea (`docs/02` a `docs/08`). La bitácora de la noche va en `docs/BITACORA.md`.

## Qué es

Un simulador web para el reto de Ternium (curso F2007B, Tec de Monterrey). Tiene dos objetivos, conectados:

1. **Reducir el tiempo de recocido en campana** (la solicitud oficial de Ternium I+D).
2. **Modelo de riesgo por rollo** (objetivo del equipo): con las características previas al recocido y la dosis
   térmica del punto frío, estimar la probabilidad de que cada rollo salga de especificación, para decidir
   qué rollos van a laboratorio. El tiempo óptimo `t*` minimiza horno + pruebas + reclamos usando el P90 del riesgo.

Hoy existe un **mockup funcional (v0.3)**: vista 3D del horno con la carga y la animación del recocido, un
dashboard con t*, riesgo, propiedades y tablas. Esta noche hay que convertirlo en un producto pulido y agregar
la sección **Planta en vivo** con arquitectura lista para conectarse a los sensores de Ternium.

## Cómo correrlo

```bash
npm install
npm run build        # → dist/index.html (un solo archivo, listo para GitHub Pages)
npm run serve        # → http://localhost:8765/dist/index.html
npm test             # motor térmico + modelo de la carga en Node (sin navegador)
npm run test:e2e     # Playwright: flujo completo, dashboard y móvil (requiere build + serve)
npm run test:escena  # escena 3D aislada y capturas (requiere serve)
npx playwright install chromium   # si Playwright no encuentra navegador
```

## Reglas de trabajo para la sesión sin supervisión

- Trabaja en una rama (`noche/<fecha>`), en commits pequeños con mensajes en español. No reescribas la historia.
- Sigue el orden de `docs/06_backlog.md` (P0 → P1 → P2). Si algo te bloquea más de ~30 min, anótalo en
  `docs/BITACORA.md`, deja el código compilando y pasa a la siguiente tarea.
- No hay nadie para responder preguntas: toma la decisión razonable, escríbela en la bitácora y sigue.
- Después de cada tarea: `npm run build`, `npm test`, `npm run test:e2e`, y **mira las capturas** de
  `test/capturas/` (con la herramienta de lectura de imágenes). El build nunca se deja roto.
- Al final de la noche: bitácora completa (qué se hizo, qué falta, decisiones), capturas finales en
  `docs/capturas/`, y `README.md` actualizado.

## Reglas del producto (no negociables)

- **Idioma:** toda la interfaz en español de México. Números con `toLocaleString('es-MX')`. Identificadores del
  código en español, como el código actual.
- **Sin scroll dentro de las vistas** en escritorio (≥ 1280×720): todo cabe en la pantalla. La navegación es un
  **menú lateral** que despliega secciones y paneles (ver `docs/04_diseno.md`). En móvil se usan cajones y hojas.
- **Lo que no suma resta:** nada de números o adornos sin propósito. No sobrediseñar.
- **Marca Ternium:** paleta oficial en modo oscuro, sin blanco puro (texto máximo `#d4d4d4`). **No dibujes ni
  recrees el logo de Ternium**: el menú lateral usa `assets/ternium-logo.png` (versión para fondos oscuros: PNG transparente, solo símbolo y texto en blanco),
  incrustada como data URI en el build, sin pastilla. Iconos propios de línea, no los de Ternium.
- **No inventes datos de Ternium.** Todo valor supuesto (costos, especificaciones por sector, tipos de horno,
  nombres de tags) se marca como "ejemplo" en la UI y en el código, y se puede configurar.
- **Ternium I+D prefiere herramientas prácticas y amigables con Excel**, y le importan más las propiedades
  mecánicas que las termofísicas: prioriza eso en la jerarquía visual.
- El motor térmico corre en un **Web Worker**; la interfaz nunca se bloquea. La escena 3D no usa librerías
  (WebGL2 propio); si decides migrar a three.js, que sea con la misma funcionalidad y sin perder rendimiento.
- Despliegue de demo **estático** (GitHub Pages). El modo en vivo funciona sin backend con datos simulados y se
  conecta a un gateway real solo si se configura su URL.

## Mapa del código (v0.3)

| Archivo | Qué hace |
|---|---|
| `fisica/` | Física de Paulina extraída **tal cual** de su notebook (`tools/extraer_fisica.py`, `MANIFIESTO.json`). Se genera; nunca se edita (`test/fisica_congelada.mjs`). |
| `src/fisica/` | Traducción JS de la física de Paulina con paridad (`modelo.js`, `constantes.js`; `test/paridad_fisica.mjs`), su conexión a la app (`simulacion.js`) y los cálculos de la vista Modelo (`vistamodelo.js`). La usa el **simulador**. |
| `src/modelo.jsx` | Vista Modelo (pedidos de Paulina): mapas de calor animados, acomodo y curva antes vs después, BART. Datos de su optimización en `src/datos_modelo/optimizacion_referencia.json` (de `tools/referencia_fisica.py`). |
| `tools/dosis_historial.py`, `tools/correr_bart.py` | BART real en local: dosis del historial con `fisica/` → `datos/` y corrida del notebook de Max sin editarlo. Nada de `datos/` entra al repo. |
| `src/engine.js` | Motor térmico v0.3. Solo lo usan el modo **En vivo**, el gateway y la planta virtual (hasta migrarlos a `src/fisica/`, N9). |
| `src/furnace.js` | Tipos de horno, rollos del patio, geometría de la pila, h por cara según la posición, parámetros para el motor. |
| `src/worker.js` | Web Worker: simula cada rollo y el barrido de 77 tiempos (2–40 h), con caché por rollo. |
| `src/model.js` | Modelo de propiedades **de demostración** (JMAK), incertidumbre (200 draws), riesgo por sector, costo, `t*` de la carga. |
| `src/colormap.js` | Mapas de color del campo (temperatura y dosis) y normalización. |
| `src/scene3d.js` | Escena WebGL2: rollos con el campo r–z, corte, placas, ventilador, campanas, gases, selección por rayo, cámara orbital. |
| `src/navegacion.js` | Navegación en 3 niveles (proceso → vista → pestaña) en el hash `#/proceso/vista/pestaña`; lógica pura y hook `useNavegacion`. Ver `docs/09_navegacion.md`. |
| `src/lateral.jsx` | Menú lateral (selector de proceso, vistas, Conexión) y fila de pestañas (`Pestanas`, `panelDe`). |
| `src/vivo.js` | Modo En vivo del Horno 3D: carga, receta y tiempo de una base desde el store en vivo (lógica pura y hook `useBaseVivo`). |
| `src/campovivo.js` | Contrato `ver` → `campo` (campo térmico del gemelo del gateway): validación, historia, muestreo y avisos; lo usan el gateway y la app. Ver `docs/02_arquitectura.md`. |
| `src/vivopaneles.jsx` | Paneles de solo lectura del Horno 3D en modo en vivo (Carga, Receta, Rollo). |
| `test/navegacion.mjs`, `test/vivo.mjs`, `test/datos.mjs`, `test/modelo_tabla.mjs` | Pruebas en Node (en `npm test`): hash y navegación, modo en vivo, capa de datos, tabla del modelo. |
| `test/e2e_navegacion.mjs`, `test/e2e_vivo3d.mjs` | Pruebas Playwright (en `npm run test:e2e`): navegación y hash, y En vivo → Horno 3D. |
| `assets/ternium-logo.png` | Logo oficial del menú lateral (PNG transparente; el original con fondo blanco está en `assets/ternium-logo-fondo-blanco.png`, se regenera con `tools/logo_transparente.py`); el build lo incrusta como data URI. |
| `src/horno.jsx` | Vista Horno: riel (horno, receta, carga con arrastrar y soltar), panel del rollo, visor 3D y reproductor. |
| `src/tablero.jsx` | Dashboard: t* y su distribución, costo, riesgo, propiedades, ciclo, dosis, tablas mecánica y termofísica. |
| `src/charts.jsx` | Gráficas SVG propias (`Grafica`, `Histograma`, `Densidad`). |
| `src/ui.jsx` | Formato, deslizadores, switch, iconos. |
| `src/app.jsx` | Estado global, hook del motor, modelo de la carga, reproducción del ciclo, cabecera y secciones. |
| `src/styles.css` | Estilos (tokens de color al inicio; reglas v3 al final; hay reglas viejas de v2 por limpiar). |
| `build.mjs` | Empaqueta todo en `dist/index.html` con esbuild. |
| `notebooks/PCA_extendido_v11.ipynb` | Notebook del equipo: PCA + BART por propiedad (entrada → salida) y t* de una carga. |

## Detalles que muerden

- `evaluar(rollo, dosis, sector, { curvas })` ya **no** recibe el tiempo: el dominio válido del modelo se mide en
  **dosis del punto frío** (`HISTORIAL = { dMin: 0.3, dMax: 6 }` h-eq), igual que en el notebook.
- El riesgo a la receta actual se toma del **barrido** (`completo.barridos[k][iRec]`), no de la simulación
  principal, para que todas las gráficas sean consistentes entre sí.
- La caché del worker usa `JSON.stringify` de los parámetros; el barrido no depende de `tSat`.
- La escena 3D lee `escena.estado` en cada cuadro; React solo asigna valores (no re-renderiza la escena).
  `estado.proceso.abierto()` decide si las campanas están puestas; la reproducción espera `estado.cerrado`.
- Los draws del posterior son los mismos para todos los rollos (cada draw es un modelo plausible de toda la carga).

## Definición de terminado (cada tarea)

1. Cumple los criterios de aceptación de su tarjeta en `docs/06_backlog.md`.
2. `npm run build` sin errores; `npm test` y `npm run test:e2e` pasan; cero errores de consola.
3. Revisaste las capturas a 1440×900, 1280×720 y 390×844: sin scroll en escritorio, sin traslapes, texto legible.
4. Anotaste en `docs/BITACORA.md` qué cambió y cualquier supuesto nuevo.

## Git remoto
- `origin` es GitHub (BladedGoose13/BART-for-steel-failure-risk-modeling). Al terminar cada parte: `git push -u origin <tu-rama>`.
  Nunca a `main`, nunca con `--force`.

## Noche 2026-12-01 — reglas nuevas (prioridad sobre lo anterior)

- Lee además: `docs/00_PROMPT_NOCHE.md`, `docs/ESTADO_NOCHE.md` (retomar desde ahí si una sesión se cortó),
  `docs/12_codigo_real.md`, `docs/CAMBIOS_FISICA.md`, `docs/14_pestana_modelo.md`, `docs/13_simulacion_y_vivo.md`.
- **Física congelada:** la referencia es `notebooks/modelo_termico_y_optimizacion_FINAL.ipynb` (Paulina). No se cambia
  salvo que sea indispensable; todo cambio va antes en `docs/CAMBIOS_FISICA.md`. `fisica/` se genera, no se edita.
  El BART de Max (`notebooks/BART_recocido.ipynb`, `test.py`) tampoco se edita.
- La app debe correr con el código real: física de Paulina traducida a JS con paridad, tabla del BART de Max.
- Mapas de calor de temperatura: **inferno**.
- **Sin push esta noche** (repo público). Commits locales en `noche/2026-12-01`.
- Nunca al repo: `*.xlsx`, `datos/`, `dosis_historial.csv`, `modelo_tabla.json` real, IDs de Ternium.
- Si una sesión se corta, la siguiente sigue sola: rama `noche/2026-12-01` + `docs/ESTADO_NOCHE.md`.
