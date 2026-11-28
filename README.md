# Recocido en campana — simulador y modelo de riesgo

Prototipo académico del reto Ternium (F2007B, Tec de Monterrey). Simula el recocido en campana de una carga de
hasta 4 rollos, estima la dosis térmica del punto frío de cada rollo, la probabilidad de que salga de
especificación según su destino y el tiempo de saturación óptimo `t*` con su incertidumbre. Incluye una sección
**Planta en vivo** que funciona con datos simulados y se conecta a un gateway real si se configura su URL.

> Estado: **v0.3**. Los tipos de horno, costos, especificaciones por destino, nombres de tags y umbrales de
> alarma son **ejemplos** (marcados así en la interfaz y el código) y se pueden configurar. El modelo de
> propiedades es de demostración (JMAK) hasta conectar los BART del notebook.

![Horno 3D](docs/capturas/final_horno-1440.png)

## Secciones

- **Horno 3D:** vista 3D con la carga, animación del ciclo, panel de horno, receta, carga (arrastrar y soltar) y rollo.
- **Dashboard:** Optimización (t*, costo, mapa de riesgo), Rollos, Térmico y Tablas (mecánica y termofísica).
- **Planta en vivo:** indicadores, tabla de bases, detalle con gemelo digital, alarmas y registro.
- **Datos y conexión:** fuente (demo, gateway, CSV/Excel histórico), URL del gateway y mapeo de tags.

## Correr

```bash
npm install
npm run build        # dist/index.html, un solo archivo para GitHub Pages
npm run serve        # http://localhost:8765/dist/index.html
npm test             # motor, modelo de la carga, capa de datos y tabla del modelo (Node)
npm run test:e2e     # Playwright: Horno, Dashboard, Planta en vivo, Datos y móvil (requiere build + serve)
npm run test:escena  # escena 3D aislada y capturas
```

Para publicar: subir `dist/index.html` a GitHub Pages. Para mostrar el logo, poner el archivo oficial invertido
de Ternium como `ternium-logo.svg` junto al `index.html` (si no existe, no se muestra nada).

El gateway de ejemplo (WebSocket, OPC UA, MQTT Sparkplug B, PI Web API, historial opcional) está en `gateway/`;
ver `gateway/README.md`.

### Datos en vivo: `npm run planta`

Arranca la planta virtual (datos simulados, EJEMPLO) y el gateway con la fuente `planta`, en un solo comando:

```bash
npm run planta:instalar    # una vez: instala las dependencias de gateway/ y tools/planta-virtual/
npm run planta             # planta virtual + gateway; Ctrl+C cierra ambos
# en la app: Datos y conexión → Gateway → ws://127.0.0.1:8787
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

Capturas finales en `docs/capturas/` (`final_*`: Horno, Dashboard, Planta en vivo y Datos a 1440 y 1280, y móvil).

## Documentación

- `CLAUDE.md`: instrucciones para Claude Code (empieza aquí).
- `docs/00_PROMPT_NOCHE.md`: prompt para la sesión autónoma.
- `docs/01_producto.md` … `docs/08_datos.md`: especificaciones.
- `docs/BITACORA.md`: registro de cambios y decisiones.
