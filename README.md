# Recocido en campana — simulador y modelo de riesgo

Prototipo académico del reto Ternium (F2007B, Tec de Monterrey). Simula el recocido en campana de una carga de
hasta 4 rollos, estima la dosis térmica del punto frío de cada rollo, la probabilidad de que salga de
especificación según su destino y el tiempo de saturación óptimo `t*` con su incertidumbre. Incluye una sección
**Planta en vivo** que funciona con datos simulados y se conecta a un gateway real si se configura su URL.

> Estado: **v0.3**. Los tipos de horno, costos, especificaciones por destino, nombres de tags y umbrales de
> alarma son **ejemplos** (marcados así en la interfaz y el código) y se pueden configurar. El modelo de
> propiedades es de demostración (JMAK) hasta conectar los BART del notebook.

## Capturas

| Horno 3D (Carga, Receta, Rollo) | Dashboard (Optimización) |
|---|---|
| ![Horno 3D](docs/capturas/v4_horno.png) | ![Dashboard](docs/capturas/v4_dashboard.png) |
| **En vivo → Horno 3D** (base B01, en modo en vivo) | **Móvil** (390×844) |
| ![En vivo → Horno 3D](docs/capturas/v4_en_vivo_3d.png) | ![Móvil](docs/capturas/v4_movil.png) |

## Navegación

Tres niveles: **proceso** (arriba del menú lateral: Recocido; Laminado en frío aparece como «próximamente»),
**vista** (menú lateral, atajos `1`–`3`) y **pestaña** (arriba del contenido). La URL guarda los tres en el hash,
por ejemplo `#/recocido/dashboard/termico`, así que se puede compartir un enlace directo y usar atrás/adelante.

- **Horno 3D** (`horno`): pestañas Carga (pila y patio, arrastrar y soltar), Receta (temperatura, tiempo y tipo de
  horno) y Rollo (ajustes del rollo elegido). El visor 3D y la animación del ciclo quedan visibles en las tres.
- **Dashboard** (`dashboard`): Optimización (t*, costo, mapa de riesgo), Rollos, Térmico y Tablas.
- **En vivo** (`en-vivo`): Bases (tabla y detalle con gemelo digital), Alarmas (activas), Tendencias (una base) y
  Eventos (registro).
- **En vivo → Horno 3D:** clic en el id de una base o en un rollo de la tabla abre el horno en modo en vivo (carga,
  receta y tiempo de la planta, solo lectura). El chip «En vivo · Bxx» regresa a la tabla. Detalle en
  `docs/09_navegacion.md`.
- **Conexión** (pie del menú, `conexion`): punto verde/ámbar/rojo con el estado de la fuente; abre Datos y conexión
  (fuente demo, gateway o CSV histórico, mapeo de tags, costos y especificaciones de ejemplo, importar rollos).

## Correr

```bash
npm install
npm run build        # dist/index.html, un solo archivo para GitHub Pages
npm run serve        # http://localhost:8765/dist/index.html
npm test             # motor, modelo de la carga, capa de datos, tabla del modelo y contrato del campo 3D (Node)
npm run test:e2e     # Playwright: Horno, Dashboard, En vivo, Datos, navegación y móvil (requiere build + serve)
npm run test:escena  # escena 3D aislada y capturas
```

Para publicar: subir `dist/index.html` a GitHub Pages. El logo de Ternium (`assets/ternium-logo.png`) va incrustado
en el build como data URI, con fondo transparente (se generó del original con `tools/logo_transparente.py`).

El gateway de ejemplo (WebSocket, OPC UA, MQTT Sparkplug B, PI Web API, historial opcional) está en `gateway/`;
ver `gateway/README.md`.

### Datos en vivo: `npm run planta`

Arranca la planta virtual (datos simulados, EJEMPLO) y el gateway con la fuente `planta`, en un solo comando:

```bash
npm run planta:instalar    # una vez: instala las dependencias de gateway/ y tools/planta-virtual/
npm run planta             # planta virtual + gateway; Ctrl+C cierra ambos
# en la app: Datos y conexión → Gateway → ws://127.0.0.1:8787
```

Con la fuente Gateway, el Horno 3D en vivo de una base (clic en su id en En vivo → Bases) dibuja hasta «ahora» el campo
térmico del gemelo del gateway (calculado con la T medida) y después la proyección atenuada: el motor sigue con la receta
desde el estado del gemelo en «ahora» (sin salto de color). El ventilador entra con física (h ∝ rpm^0.8 con piso de
convección natural, valores de ejemplo en `config/ventilador.json`); un aviso en el
visor dice de dónde sale el campo y si está degradado. Con la demo, el 3D usa el modelo con la receta planeada. Contrato
(`ver` → `campo`) en `docs/02_arquitectura.md`.

Prueba de punta a punta con la planta virtual (arranca y cierra `npm run planta` sola; necesita los puertos de
`config/puertos.json` libres, `npm run planta:instalar`, `npm run build` y `npm run serve` en otra terminal):

```bash
npm run test:e2e:planta    # conecta la app al gateway, abre el 3D de una base, inyecta ventilador_detenido y compara su campo y su T medida con otra base
```

Arquitectura, variables de entorno, puertos y cómo apuntar a servidores reales en `docs/10_conexiones.md`.

## Estructura

```
src/            motor (engine), hornos y pila (furnace), worker, modelo de riesgo (model), escena 3D WebGL2
                (scene3d), vistas (horno, tablero, planta, datos, lateral), gráficas, UI, excel y estilos
src/datos/      capa de fuentes de datos: interfaz, store, demo, repetición de CSV, gateway, mapeo de tags
gateway/        gateway on-prem de ejemplo (Node, solo lectura) con su propio package.json y pruebas
test/           pruebas en Node y Playwright (capturas en test/capturas)
notebooks/      notebook del equipo: PCA + BART por propiedad y t* de una carga
config/         ejemplo de mapeo de tags de sensores (ejemplo, configurable)
docs/           producto, arquitectura, física y modelo, diseño, planta en vivo, backlog, datos, capturas
```

Capturas de la versión actual en `docs/capturas/v4_*` (Horno 3D, Dashboard, En vivo → 3D y móvil); las `final_*` y `v3_*` son de versiones anteriores.

## Documentación

- `CLAUDE.md`: instrucciones para Claude Code (empieza aquí).
- `docs/00_PROMPT_NOCHE.md`: prompt para la sesión autónoma.
- `docs/01_producto.md` … `docs/08_datos.md`: especificaciones.
- `docs/09_navegacion.md`: navegación en 3 niveles, hash, atajos, modo en vivo → 3D y cómo agregar un proceso o una vista.
- `docs/11_ideas.md`: roadmap de ideas con sus referencias.
- `docs/BITACORA.md`: registro de cambios y decisiones.
