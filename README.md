# Recocido en campana — simulador y modelo de riesgo

Prototipo académico del reto Ternium (F2007B, Tec de Monterrey). Simula el recocido en campana de una carga de
hasta 4 rollos, estima la dosis térmica del punto frío de cada rollo, la probabilidad de que salga de
especificación según su destino, y el tiempo de saturación óptimo `t*` con su incertidumbre.

> Estado: **v0.3 (mockup funcional)**. Los tipos de horno, costos y especificaciones por destino son ejemplos;
> el modelo de propiedades es de demostración hasta conectar los BART del notebook.

![Horno 3D](docs/capturas/v3_horno.png)

## Correr

```bash
npm install
npm run build      # dist/index.html, un solo archivo para GitHub Pages
npm run serve      # http://localhost:8765/dist/index.html
npm test           # motor térmico + modelo de la carga (Node)
npm run test:e2e   # flujo completo en Chromium (Playwright)
```

Para publicar: subir `dist/index.html` a GitHub Pages. Para mostrar el logo, poner el archivo oficial invertido
de Ternium como `ternium-logo.svg` junto al `index.html`.

## Estructura

```
src/            motor (engine), hornos y pila (furnace), worker, modelo de riesgo (model),
                escena 3D WebGL2 (scene3d), vistas (horno, tablero), gráficas, UI y estilos
test/           pruebas en Node y Playwright
notebooks/      notebook del equipo: PCA + BART por propiedad y t* de una carga
config/         ejemplo de mapeo de tags de sensores para el modo en vivo
docs/           producto, arquitectura, física y modelo, diseño, planta en vivo, backlog, referencias, datos
```

## Documentación

- `CLAUDE.md`: instrucciones para Claude Code (empieza aquí).
- `docs/00_PROMPT_NOCHE.md`: prompt para la sesión autónoma.
- `docs/01_producto.md` … `docs/08_datos.md`: especificaciones.
- `docs/BITACORA.md`: registro de cambios y decisiones.
