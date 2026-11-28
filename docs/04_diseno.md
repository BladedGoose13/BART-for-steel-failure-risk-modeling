# Diseño

## Principios

1. **Lo que no suma resta.** Cada número, etiqueta o adorno tiene que cambiar una decisión. Si no, se quita.
2. **Sin scroll en escritorio.** Cada vista cabe en la pantalla (≥ 1280×720). Lo que no cabe se mueve a un
   panel desplegable del menú lateral o a una sub-vista.
3. **Producto para Ternium.** Paleta y tono corporativos, sobrio, industrial; nada de "juguete".
4. **Primero lo mecánico.** Cedencia, resistencia, elongación, riesgo y decisión van arriba; lo termofísico es
   de soporte.

## Navegación: menú lateral que despliega todo

- **Barra lateral izquierda** fija: 56 px colapsada (solo iconos) / 240 px expandida (iconos + texto).
  Secciones: **Horno 3D · Dashboard · Planta en vivo · Datos y conexión**. En la parte baja: estado de la fuente
  de datos (punto verde/ámbar/rojo) y el espacio del logo.
- **Paneles desplegables** (acordeón, solo uno abierto a la vez) dentro de la barra expandida para los controles
  de la vista actual. En Horno 3D: *Horno*, *Receta*, *Carga* (pila + patio), *Rollo seleccionado*. Así el riel
  actual desaparece y nunca hay scroll.
- **Dashboard en sub-vistas** que caben en pantalla, elegibles desde la barra (sub-items) o con un control
  segmentado arriba: *Optimización* (t*, costo, mapa de riesgo) · *Rollos* (riesgo por rollo, propiedades) ·
  *Térmico* (ciclo, dosis, ficha termofísica compacta) · *Tablas* (mecánica y termofísica).
- Atajos de teclado: `1–4` secciones, `[` colapsa/expande la barra, espacio reproduce el ciclo.
- Móvil (< 860 px): la barra se vuelve una barra inferior de 4 iconos; los paneles abren como hojas inferiores.

## Marca Ternium (guía de marca oficial)

- **Colores primarios:** naranja `#FF9900`, gris `#666666`, rojo `#FF3300`.
- **Secundarios** (nunca deben dominar): cian `#01688A`, azul `#003399`, azul oscuro `#003366`, naranja medio
  `#FF8300`, verde `#00B451`, verde oscuro `#006600`, gris pálido `#D4D4D4`, gris acero `#485458`.
- **Modo oscuro sin blanco:** fondo `#040506`; superficies `#0b0d0e` / `#101314` / `#161b1d`; líneas `#1a2023`;
  texto `#d4d4d4` (máximo), `#a3a3a3`, `#7d8487`, `#5f676a`. Acento `#ff9900`.
- **Logo:** no se dibuja ni se recrea. Espacio en la cabecera/barra para `ternium-logo.svg` (versión invertida
  oficial, la que usa la guía sobre fondos oscuros), con margen libre igual a la altura de la "T" y ancho mínimo
  del símbolo de 6.3 mm. Nunca estirar, recolorear ni poner sombra.
- **Tipografía:** la guía usa Trade Gothic (títulos) y Sabon (texto largo). Pila actual: títulos con
  `"Trade Gothic Next", "Trade Gothic", Geist`; interfaz con Geist; números con Geist Mono tabular.
- **Iconos:** propios, de línea de 1.5 px, esquinas redondeadas (ver `src/ui.jsx`). La guía de Ternium no define
  un estilo de iconos.

## Gráficas (reglas)

- Serie destacada en naranja (`#e06a00`) y el resto en gris (`#5f676a`); punto frío en cian (`#2394c4`), punto
  caliente en naranja. Paleta validada sobre el fondo oscuro; si agregas colores categóricos, valídalos.
- Leyenda siempre que haya ≥ 2 series; etiquetas directas en lo importante; tooltip con cursor en todas.
- Un solo eje Y por gráfica (nunca doble eje). Colores de estado (ok/aviso/crítico) reservados para estados.
- Texto en tinta neutra, nunca en el color de la serie.

## Gráficas más contundentes (lo que pidió el usuario)

Ideas concretas, en orden de impacto. No sobrediseñar: menos gráficas, más grandes y con una idea cada una.

1. **Mapa de riesgo rollo × tiempo** (reemplaza la gráfica de líneas de riesgo): filas = rollos (posición 4 arriba,
   1 abajo, como en el horno), columnas = tiempo de saturación 2–40 h, color = P90 de salir de spec (rampa
   secuencial de un solo tono), con línea vertical en t* y en la receta. Se lee de un vistazo cuál rollo limita y
   desde qué hora toda la carga queda segura.
2. **Héroe de t*:** número grande + una cinta horizontal en el eje del tiempo con el rango del 80 %, la receta y el
   ahorro (Δh y pr) como anotación. Transición animada cuando cambia.
3. **Curva de costo con anotación del óptimo:** área suave bajo el total, punto en t* con una llamada "−1 h, ahorra
   5 pr"; los tramos fuera del dominio del modelo sombreados.
4. **Ciclo térmico con la brecha térmica:** área rellena entre punto caliente y punto frío del rollo crítico, gas
   punteado, fases como bandas de fondo, cursor en vivo.
5. **Dosis con llegada:** una línea por rollo que sube hasta su dosis requerida, con un marcador "llega a las X h".
6. **Propiedades como *ridgeline*** (densidades apiladas por rollo, una fila por rollo) con los límites del destino
   como líneas verticales y la zona fuera de spec en rojo.

## Tabla termofísica compacta (lo que pidió el usuario)

Hoy son 11 filas × 4 rollos con números largos. Propuesta:

- **Una ficha por rollo** en una fila de 4 columnas, con solo 4 datos y barras en línea normalizadas entre rollos:
  conductividad radial efectiva, difusividad axial, T máx. del punto frío, margen de dosis (dosis/requerida).
- **h de las cuatro caras** como un mini-dibujo del corte del rollo con las 4 caras coloreadas por su `h`
  (sin números; tooltip con el valor).
- El resto (cp, ρ, diámetros, espiras, difusividad radial, ΔT máx.) en un panel "Detalles" que se despliega
  desde el menú lateral o con hover; también va completo en la exportación a Excel.

## Movimiento

- Transiciones de 300–450 ms con `cubic-bezier(.2,.75,.2,1)`; respetar `prefers-reduced-motion`.
- La animación del ciclo es el momento "wow": campanas que bajan, gases, el campo que se calienta. Todo lo demás,
  sobrio.

## Capturas de referencia

`docs/capturas/`: `v3_horno.png` (vista principal), `v3_dashboard.png` (dashboard actual, con scroll: a corregir),
`v3_giro.png` (cámara girada), `v3_movil.png` (móvil: título cortado y herramientas encimadas, a corregir),
`3d_horno_cerrado.png` y `3d_horno_abierto.png` (escena aislada).
