# Bitácora

Una entrada por tarea: fecha y hora, tarea del backlog, qué cambió, decisiones y supuestos, pruebas, pendientes.

## 2026-11-28 — v0.3 (punto de partida)

- Vista Horno 3D (WebGL2 propio): carga de hasta 4 rollos con arrastrar y soltar, 3 tipos de horno de ejemplo,
  campanas, gases y animación del ciclo. Dashboard con t*, costo, riesgo, propiedades, ciclo, dosis y dos tablas.
- Motor con h por cara según la posición en la pila; worker con caché por rollo; barrido 2–40 h.
- El dominio del modelo pasó de horas a dosis del punto frío (como en el notebook).
- Comentarios del usuario después de ver v0.3: compactar la tabla termofísica; gráficas más contundentes; sin scroll
  dentro de las pestañas, con un menú lateral que despliegue todo; nueva sección tipo Excel conectada en tiempo
  real a los sensores de Ternium, con fallas y riesgos en vivo; arquitectura lista para tiempo real.
- Problemas conocidos: ver `docs/06_backlog.md`.

<!-- La sesión de la noche escribe debajo de esta línea -->

## 2026-11-28 — P0.1 Arrastrar del patio a la pila
- No había bug en `Pila`: la ficha del patio quedaba fuera de pantalla (riel con scroll) y el ratón de Playwright no la alcanzaba. Se corrigió la prueba (`scrollIntoViewIfNeeded`). El problema de fondo se resuelve con P0.2 (cero scroll).
- Touch no probado en dispositivo real (usa pointer events y `touch-action: none`). QA: cumple.
- Entorno: Node 22 instalado en `~/.local/node` (hay que agregarlo al PATH).

## 2026-11-28 — P0.2 Menú lateral y cero scroll
- Nuevo `src/lateral.jsx`: menú lateral con secciones (Horno 3D · Dashboard · Planta en vivo · Datos y conexión),
  sub-vistas del dashboard como sub-items y paneles en acordeón (uno abierto) para la vista Horno: *Horno*,
  *Receta*, *Carga* (pila + patio), *Rollo*. Cada cabecera de panel muestra un resumen (p. ej. «680 °C · 14 h»).
  Se quitaron la cabecera superior y el riel; el visor 3D ocupa todo el resto.
- Colapsable a 56 px (solo iconos) con el botón o la tecla `[`; se recuerda en `localStorage`. Teclas `1–4` cambian
  de sección. Elegir un rollo (pila o 3D) abre el panel *Rollo* (y expande el menú si estaba colapsado).
- Dashboard en sub-vistas que llenan la pantalla: Optimización (t*, costo, riesgo vs. tiempo) · Rollos (riesgo por
  rollo, propiedades) · Térmico (ciclo, dosis) · Tablas (mecánica y termofísica lado a lado). `Relleno` en
  `charts.jsx` mide el alto libre y se lo pasa a cada gráfica. Con el menú colapsado (y en móvil) aparece un control
  segmentado arriba.
- Tablas compactas: la unidad va junto al nombre, valores dobles en dos líneas (p. ej. Ø ext./int., k r/z),
  cabecera «Pos. n» + familia y espesor. Mismo contenido que antes (P0.3 las rediseña).
- Planta en vivo y Datos y conexión: vistas de espacio reservado («En construcción») que dicen qué contendrán.
- Decisiones: menú de 264 px (no 240) para que el patio quepa en dos columnas; el panel *Rollo* usa una rejilla
  2×2 para los deslizadores; el pie del menú muestra la fuente de datos (Demo) y el logo si existe.
- e2e: revisión «sin scroll» (página y cualquier contenedor con overflow auto/scroll) en todas las vistas, paneles
  y sub-vistas a 1440×900 y 1280×720; patio y pila visibles sin desplazar; atajos; móvil sin scroll horizontal.
  Todo pasa. Capturas revisadas a 1440×900, 1280×720 y 390×844.
- Pendiente (P0.8): en móvil las herramientas del visor se enciman con las pestañas Temperatura/Dosis.

## 2026-11-28 — P0.7 Gemelo digital
- `crearGemelo(p, h, {Nr,Nz})` en `src/engine.js`, con `avanzar(dtSeg, Tgas)`; reusa `preparar()` y `paso()` de `simular()`. Error máx 0.046 °C en el punto frío con gas = receta. Prueba en `test/carga.mjs`. QA: cumple.
- Nota: `Tfrio` del gemelo sigue la celda de menor dosis del momento; la prueba compara la celda final de `simular()`.

## 2026-11-28 — P0.5 Capa de fuentes de datos
- `src/datos/`: fuente.js (contrato + `FuenteBase`), store.js (store fuera de React, tope 2 Hz), generadorDemo.js (puro, con semilla), workerDemo.js/fuenteDemo.js (24 bases B01–B24, 5 fallas, 7 alarmas, gemelo), fuenteGateway.js (WebSocket, reconexión exponencial, latido), fuenteRepeticion.js (CSV de docs/08), index.js. Todo marcado `ejemplo`.
- Pruebas en `test/datos.mjs` (~17 s, dentro de `npm test`). No cubren el Worker ni el gateway. QA: cumple.
