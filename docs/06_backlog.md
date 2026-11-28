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
- [ ] **P0.9 Pruebas al día:** `npm test` (motor y modelo), e2e por vista (Horno, Dashboard, Planta en vivo,
  Datos), revisión de "sin scroll" y de errores de consola.

## P1 — si queda tiempo

- [ ] **P1.1 Gateway on-prem de ejemplo** (`gateway/`, Node): servidor WebSocket con el contrato; conector
  **simulado** (reusa `FuenteDemo` en Node), conectores **OPC UA** (`node-opcua`, suscripción con *monitored
  items*), **MQTT Sparkplug B** y **PI Web API** (channels) detrás de la misma interfaz; mapeo de tags desde
  `config/tags.ejemplo.json`; REST de historial; `docker-compose.yml`. Solo lectura. Sin credenciales en el repo.
- [ ] **P1.2 Migrar a Vite + React** (TypeScript opcional) con `vite-plugin-singlefile`; carga diferida de la escena
  3D y de Planta en vivo; GitHub Action para publicar `dist/` en Pages. Mismo comportamiento, pruebas verdes.
- [x] **P1.3 Datos y conexión:** elegir fuente, URL del gateway, cargar mapeo de tags, editar costos y
  especificaciones por destino (persistir en `localStorage`), importar rollos desde Excel/CSV (SheetJS).
- [ ] **P1.4 Interfaz del modelo de propiedades** `predecir(rollo, dosis)` con dos implementaciones: demo (JMAK
  actual) y **tabla de consulta del BART** (JSON exportado desde el notebook; agregar al notebook la celda que lo
  exporta). Ver `docs/02_arquitectura.md` → Modelo.
- [ ] **P1.5 Pantalla de carga** con el estilo de la v2 (registro de pasos, sin milisegundos) y una animación
  del rollo calentándose; aparece < 2 s.
- [ ] **P1.6 Accesibilidad:** pila operable con teclado (mover arriba/abajo, quitar), tabla alternativa para cada
  gráfica, foco visible, `aria-live` para avisos y alarmas.
- [ ] **P1.7 Limpieza:** quitar reglas CSS de v2 que ya no se usan, componentes muertos, comentarios viejos.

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
