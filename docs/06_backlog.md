# Backlog (en orden). Marca `[x]` al terminar y anota en `docs/BITACORA.md`.

## P0 — esta noche

- [x] **P0.1 Arrastrar del patio a la pila no agrega el rollo** (bug conocido; tocar la ficha sí agrega; reordenar
  y retirar arrastrando sí funcionan). Revisar `Pila` en `src/horno.jsx` (`empezar`, `indiceSobre`, `terminar`).
  *Acepta:* el paso "arrastrar del patio agrega el rollo" de `npm run test:e2e` pasa; también con touch.
- [x] **P0.2 Menú lateral y cero scroll** (`docs/04_diseno.md` → Navegación). Barra lateral colapsable con
  secciones; los controles del Horno pasan a paneles desplegables tipo acordeón; el dashboard se divide en
  sub-vistas que caben en pantalla.
  *Acepta:* `document.documentElement.scrollHeight <= innerHeight` y ningún contenedor con scroll visible en
  1440×900 y 1280×720 para todas las vistas (agregar esa revisión al e2e).
- [x] **P0.3 Tabla termofísica compacta** (fichas por rollo + mini-dibujo de `h` por cara + panel "Detalles").
  *Acepta:* cabe junto con el ciclo y la dosis en la sub-vista Térmico, sin scroll; todo el detalle sigue en la
  exportación.
- [x] **P0.4 Gráficas más contundentes**: mapa de riesgo rollo × tiempo, héroe de t* con cinta de rango, costo
  con anotación del óptimo, ciclo con la brecha térmica, dosis con llegada, *ridgeline* de propiedades
  (`docs/04_diseno.md`). *Acepta:* cada gráfica comunica una idea sin leer el texto; tooltips; leyendas.
- [x] **P0.5 Capa de fuentes de datos** (`src/datos/`): interfaz `FuenteDatos`, store en vivo fuera de React,
  `FuenteDemo` en un Worker (24 bases, fallas inyectadas, semilla fija), `FuenteGateway` (WebSocket con
  reconexión y latido), `FuenteRepeticion` (CSV). Contrato de mensajes de `docs/02_arquitectura.md`.
  *Acepta:* pruebas en Node del generador demo (fases, eventos, alarmas reproducibles con la semilla).
- [x] **P0.6 Sección Planta en vivo** (`docs/05_planta_en_vivo.md`): indicadores, tabla de bases con formato
  condicional y mini-tendencias, expansión a rollos, cajón de detalle, registro de alarmas, exportar a Excel.
  *Acepta:* los 6 criterios de aceptación de ese documento.
- [x] **P0.7 Gemelo digital en vivo:** API incremental del motor (`crearGemelo(rollo, h)` con
  `avanzar(dtSeg, Tgas)`), usada por la fuente demo y por el navegador cuando el gateway no manda estimaciones.
  *Acepta:* con la T del gas igual a la receta, el gemelo reproduce `simular()` (error < 1 °C en el punto frío).
- [x] **P0.8 Móvil:** título y logo sin cortarse, herramientas del visor sin encimarse con las pestañas y la escala,
  barra inferior con las secciones, paneles como hojas. *Acepta:* capturas a 390×844 sin traslapes.
- [x] **P0.9 Pruebas al día:** `npm test` (motor y modelo), e2e por vista (Horno, Dashboard, Planta en vivo,
  Datos), revisión de "sin scroll" y de errores de consola.

## P1 — si queda tiempo

- [x] **P1.1 Gateway on-prem de ejemplo** (`gateway/`, Node): servidor WebSocket con el contrato; conector
  **simulado** (reusa `FuenteDemo` en Node), conectores **OPC UA** (`node-opcua`, suscripción con *monitored
  items*), **MQTT Sparkplug B** y **PI Web API** (channels) detrás de la misma interfaz; mapeo de tags desde
  `config/tags.ejemplo.json`; REST de historial; `docker-compose.yml`. Solo lectura. Sin credenciales en el repo.
- [ ] **P1.2 Migrar a Vite + React** (TypeScript opcional) con `vite-plugin-singlefile`; carga diferida de la escena
  3D y de Planta en vivo; GitHub Action para publicar `dist/` en Pages. Mismo comportamiento, pruebas verdes.
- [x] **P1.3 Datos y conexión:** elegir fuente, URL del gateway, cargar mapeo de tags, editar costos y
  especificaciones por destino (persistir en `localStorage`), importar rollos desde Excel/CSV (SheetJS).
- [x] **P1.4 Interfaz del modelo de propiedades** `predecir(rollo, dosis)` con dos implementaciones: demo (JMAK
  actual) y **tabla de consulta del BART** (JSON exportado desde el notebook; agregar al notebook la celda que lo
  exporta). Ver `docs/02_arquitectura.md` → Modelo.
- [x] **P1.5 Pantalla de carga** con el estilo de la v2 (registro de pasos, sin milisegundos) y una animación
  del rollo calentándose; aparece < 2 s.
- [x] **P1.6 Accesibilidad:** pila operable con teclado (mover arriba/abajo, quitar), tabla alternativa para cada
  gráfica, foco visible, `aria-live` para avisos y alarmas.
- [x] **P1.7 Limpieza:** quitar reglas CSS de v2 que ya no se usan, componentes muertos, comentarios viejos.

## Navegación y modo en vivo (rama `navegacion`)

- [x] **N.1 Navegación en 3 niveles** (`docs/09_navegacion.md`): proceso (selector arriba del menú; Laminado en frío
  «próximamente»), vista (menú lateral, atajos `1`–`3`) y pestaña (fila arriba del contenido). Hash
  `#/proceso/vista/pestaña` con atrás/adelante, recuerdo de pestaña por vista y corrección de valores inválidos.
  *Acepta:* `npm test` (`test/navegacion.mjs`) y `test/e2e_navegacion.mjs` pasan: cambio de vista y pestañas, hash
  directo, atrás/adelante, teclado, móvil, y cero scroll en las 12 combinaciones a 1440×900 y 1280×720.
- [x] **N.2 En vivo → Horno 3D**: clic en el id de una base o en un rollo abre el horno en modo en vivo (carga,
  receta y tiempo del store, solo lectura); chip «En vivo · Bxx» de regreso; el simulador no se modifica.
  *Acepta:* `test/vivo.mjs` (Node) y `test/e2e_vivo3d.mjs` pasan, con cero errores de consola.

## Ideas (`docs/11_ideas.md`, pendientes)

- [ ] **I.1 Armado de cargas y planificador de bases** con grúa, hornos y enfriadores compartidos. Ref: Moon y Hrymak
  1999, Comput. Chem. Eng. 23(9):1193-1208, doi 10.1016/s0098-1354(99)00285-9; estudio ASM con 44 y 60 % menos
  rechazo y degradación: https://static.asminternational.org/amp/201403/files/assets/basic-html/page-45.html
- [ ] **I.2 Riesgo de pegado entre espiras** como segundo modo de falla. Ref: ISIJ International 57(7):1221-1227
  (2017); patente US4582546.
- [ ] **I.3 Laboratorio de aceros**: plantillas de grado (CS, DDS, IF, HSLA), alerta de zona intercrítica,
  microestructura 2D por autómata celular del punto frío contra el caliente, celda BCC en 3D como zoom educativo.
  Ref: https://link.springer.com/doi/10.1007/s12613-013-0763-y; Raabe 2002, Annu. Rev. Mater. Res. 32:53.
- [ ] **I.4 Laminado en frío** como proceso aparte, conectado al recocido por la reducción real de cada rollo.
- [ ] **I.5 Energía y CO2 por carga.** Ref: https://repository.lboro.ac.uk/articles/Coil_batching_to_improve_productivity_and_energy_utilization_in_steel_production/9503393
- [ ] **I.6 Hora estimada de apertura** para planear la grúa.
- [ ] **I.7 Cierre con laboratorio**: riesgo predicho contra resultado real, calibración y lista diaria de rollos a
  probar en Excel.

## Pendientes menores (QA de navegación)

- [x] **Q.1** Dashboard Optimización a 1280×720: la etiqueta «fuera del historial» se traslapa con la curva de costo.
- [x] **Q.2** Dashboard a 1280×720: el campo «pr = …» del encabezado se trunca («pr = costo de una prueba de ten…»).
- [x] **Q.3** En móvil 390×844 (En vivo → Horno 3D): «Bajando campanas» cae sobre la escena, y las etiquetas
  «600 720 °C» de la escala quedan muy juntas.

## P2 — después

- [ ] Optimizar también la temperatura de saturación (búsqueda 2D T × t) y comparar hornos lado a lado.
- [ ] Sugerir cómo armar cargas (qué rollos combinar y en qué posición) para minimizar el tiempo total.
- [ ] Vista de histórico: ciclos pasados, real vs estimado, resultados de laboratorio vs riesgo predicho
  (calibración del modelo, curva de confiabilidad).
- [ ] Migrar la escena a three.js solo si simplifica sin perder rendimiento (hoy WebGL2 propio, ~100 fps).
- [ ] Inglés como segundo idioma.

## Problemas conocidos (v0.3)

- Arrastrar del patio no agrega (P0.1). En móvil, título cortado y herramientas encimadas (P0.8).
- El dashboard hace scroll y la tabla termofísica es larga (P0.2, P0.3).
- Quedan reglas de CSS de v2 sin uso (P1.7). La pantalla de carga es mínima (P1.5).
- Las etiquetas de posición en 3D pueden quedar sobre la campana; la etiqueta "Punto frío" puede encimarse con
  el texto del rollo en ángulos raros.
- El cursor del ciclo en el dashboard se actualiza a ~8 Hz (suficiente, pero se puede mover al store en vivo).
- Fuentes Geist desde Google Fonts: sin internet cae a la fuente del sistema.

---

## Noche 2026-12-01 — código real, vista Modelo, Simulación/En vivo

Specs: `docs/12_codigo_real.md`, `docs/14_pestana_modelo.md`, `docs/13_simulacion_y_vivo.md`, `docs/CAMBIOS_FISICA.md`.
Progreso en `docs/ESTADO_NOCHE.md` (actualizar y commit después de cada tarjeta).

- [ ] **N1 (P0) Preparación.** Rama `noche/2026-12-01` desde main (`pull --ff-only`), commit de docs + notebook. Sin push.
- [ ] **N2 (P0) Física verbatim.** `tools/extraer_fisica.py` → `fisica/` + `MANIFIESTO.json`; `test/fisica_congelada.mjs`
  en `npm test`; `tools/referencia_fisica.py` reproduce TODAS las salidas de la tabla de `docs/12` §4.
- [ ] **N3 (P0) Traducción JS.** `src/fisica/` con paridad (dosis ≤ 0.5 %, T ≤ 0.5 °C) en `test/paridad_fisica.mjs`.
  Entrada 001 en `CAMBIOS_FISICA.md`.
- [ ] **N4 (P0) La app usa la física de Paulina.** Worker, barrido para t*, 3D y dashboard con `src/fisica/`; inferno en
  todo mapa de temperatura; aviso si un rollo no pasa `Rollo.validar()`. Pruebas con números viejos se actualizan y se anota.
- [ ] **N5 (P0) Vista Modelo.** Mapas animados (propia/común/déficit/diametral), Acomodo antes vs después (misma escala),
  Curva antes vs después (ahorro en minutos + advertencia de 715 °C), BART (≤ 2 gráficas). Capturas vs figuras del notebook.
- [ ] **N6 (P0) BART real local.** `datos/dosis_historial.csv` con la física de Paulina, `datos/modelo_tabla.json` con el
  notebook de Max; supuestos «por confirmar con Paulina». Nada de esto al repo.
- [ ] **N7 (P1) Simulación individual / En vivo.** Selector de modo, hashes viejos compatibles, tiempo en vivo = ahora + t*.
- [ ] **N8 (P1) Catálogo de hornos por sitio.** `config/hornos.json`; Pesquería sin cambio de campana (3D y física del enfriamiento).
- [ ] **N9 (P1) Gemelo con la física real.** Gateway y planta virtual con `src/fisica/`; t* automático con los dos criterios.
- [ ] **N10 (P1) Paneles de media pantalla**, más limpios; máx. 2 gráficas por vista.
- [ ] **N11 (P1) Planta.** Minimapa con etiquetas y alarmas, búsqueda por ID, mini mapas inferno, rollos a laboratorio resaltados.
- [ ] **N12 (P2)** Optimizador de Paulina en JS para cualquier carga (resultado ±0.1 h del Python); bases vecinas en el 3D;
  mapa provisional de sitios.
