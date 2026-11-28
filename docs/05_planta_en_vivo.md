# Planta en vivo (sección nueva)

Sección aparte, **sin 3D**, con estética de hoja de cálculo de ingeniería: densa, alineada, números tabulares,
formato condicional. Muestra todas las bases de recocido y sus rollos en tiempo real, conectada a las señales de
los sensores de Ternium (o a datos simulados mientras no haya conexión), con fallas y riesgos en vivo.

## Distribución (cabe en pantalla, sin scroll)

```
┌ Barra lateral ┬───────────────────────────────────────────────────────────────────────────────────────────┐
│               │ Indicadores: bases activas · en calentamiento / saturación / enfriamiento · rollos en      │
│               │ riesgo · alarmas activas · sensores caídos · fuente: Demo ● / En vivo ● (latencia)         │
│               ├───────────────────────────────────────────────────────────────────────────────────────────┤
│               │ Filtros en una fila: nave/grupo · horno · fase · solo con alarma · solo en riesgo · buscar │
│               ├───────────────────────────────────────────────────────────────────────┬───────────────────┤
│               │ TABLA DE BASES (una fila por base; se expande a sus rollos)           │ DETALLE (cajón)    │
│               │ filas de 28 px; si no caben todas, paginar por nave o modo compacto   │ de la base elegida │
│               ├───────────────────────────────────────────────────────────────────────┴───────────────────┤
│               │ Registro de eventos y alarmas (últimos 6, desplegable desde la barra)                      │
└───────────────┴───────────────────────────────────────────────────────────────────────────────────────────┘
```

## Columnas de la tabla de bases

| Columna | Contenido | Formato condicional |
|---|---|---|
| Base | B01…B24 | — |
| Horno | tipo (H₂ / HNx) | — |
| Fase | carga · calentamiento · saturación · enfriamiento · descarga | chip de color por fase |
| t ciclo | horas desde el inicio | — |
| T gas PV / SP | medida / consigna (°C) | rojo si \|PV − SP\| > 15 °C por > 10 min (*ejemplo*, configurable) |
| Tendencia | mini-línea de T gas de las últimas 2 h dentro de la celda | — |
| T campana | °C (si existe la señal) | gris rayado si el dato está viejo |
| Atmósfera | H₂ % o flujo, punto de rocío | ámbar si el punto de rocío sube sobre el límite |
| Ventilador | rpm | rojo si se detiene con campana puesta |
| T frío est. | estimación del gemelo para el rollo crítico (°C) | — |
| Dosis / requerida | barra en la celda con la proporción | verde al llegar a 1.0 |
| ETA dosis | hora estimada en que el rollo crítico alcanza su dosis | ámbar si cae después del fin de saturación planeado |
| P(fuera) | media y barra P10–P90 en escala log | ámbar/rojo según umbral del destino |
| Acción | Enviar · A laboratorio · Extender N h · Listo para enfriar | texto corto, en tinta neutra con ícono de estado |
| Alarmas | número y la más severa | rojo si hay alguna alta activa |

Al expandir una base: una sub-fila por rollo (posición, rollo, familia, espesor × ancho, destino, T frío, dosis,
P(fuera), decisión).

## Cajón de detalle (base elegida)

- Tendencias (uPlot o el componente de gráficas propio): T gas PV vs SP, T campana, banda estimada del punto frío
  por rollo, dosis vs requerida, con las fases como bandas.
- Rollos de la carga con su riesgo (barras de intervalo) y la recomendación.
- Calidad de señales: cada variable con su última hora de llegada y su calidad (good/uncertain/bad).
- Botón "Abrir en el simulador": carga esta base (carga + receta real) en la vista Horno 3D.

## Reglas de alarma (configurables, valores de *ejemplo*)

| Código | Condición | Severidad |
|---|---|---|
| `SENSOR_CONGELADO` | sin cambio en > 3× el periodo esperado | alta |
| `SENSOR_FUERA_RANGO` | fuera del rango físico (p. ej. T < −20 o > 900 °C) | alta |
| `DESVIACION_CONSIGNA` | \|PV − SP\| > 15 °C por > 10 min | media |
| `VENTILADOR_DETENIDO` | rpm < 10 % con campana interior puesta | alta |
| `ATMOSFERA` | H₂ bajo o punto de rocío alto | media |
| `DOSIS_INSUFICIENTE` | la dosis estimada al fin de saturación planeado no alcanza la requerida de algún rollo | alta |
| `RIESGO_ALTO` | P90 de algún rollo > umbral de su destino | media |

## Interacción tipo Excel

- Ordenar por cualquier columna, filtrar, fijar columnas, densidad compacta/normal, navegación con teclado.
- Copiar selección como TSV (se pega directo en Excel); exportar la vista a **.xlsx** (SheetJS) y CSV.
- Selección de fila sincronizada con el cajón de detalle.

## Datos simulados (`FuenteDemo`)

- 24 bases (B01–B24) en 3 naves, mezcla de tipos de horno, ciclos escalonados para que siempre haya bases en
  cada fase; cargas aleatorias del patio (2–4 rollos que quepan).
- El motor r–z produce la T de cada rollo; los sensores se derivan de la curva del gas con ruido gaussiano
  (σ ≈ 1.5 °C), retardo y cuantización.
- Fallas inyectadas con probabilidad baja y semilla fija: termopar abierto (valor congelado), ventilador que se
  detiene 5 min, punto de rocío que sube, receta que se corta antes (para disparar `DOSIS_INSUFICIENTE`).
- Velocidad configurable (×1 tiempo real, ×60, ×600) para demostraciones.

## Criterios de aceptación

1. Con la fuente Demo, la sección se llena en < 2 s y se actualiza a 1 Hz sin congelar la UI.
2. Sin scroll en 1440×900 y 1280×720 (24 bases visibles con filas compactas o paginadas por nave).
3. Una falla inyectada aparece como alarma en < 5 s, con la celda marcada y el evento en el registro.
4. Cambiar la fuente a "Gateway" con una URL inválida muestra el estado de error y reintenta, sin romper nada.
5. Exportar a Excel produce un .xlsx con la tabla visible (bases y rollos) y las unidades en el encabezado.
6. "Abrir en el simulador" lleva la carga y la receta de la base a la vista Horno 3D.
