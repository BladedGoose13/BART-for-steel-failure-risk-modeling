# Diseño

## Principios

1. **Lo que no suma resta.** Cada número, etiqueta o adorno tiene que cambiar una decisión. Si no, se quita.
2. **Sin scroll en escritorio.** Cada vista cabe en la pantalla (≥ 1280×720). Lo que no cabe se mueve a un
   panel desplegable del menú lateral o a una sub-vista.
3. **Producto para Ternium.** Paleta y tono corporativos, sobrio, industrial; nada de "juguete".
4. **Primero lo mecánico.** Cedencia, resistencia, elongación, riesgo y decisión van arriba; lo termofísico es
   de soporte.

## Navegación en 3 niveles (proceso → vista → pestaña)

- **Barra lateral izquierda** fija: 56 px colapsada (solo iconos) / 232 px expandida. Arriba, el logo y el
  **selector de proceso** (Recocido activo; Laminado en frío deshabilitado, «próximamente»). Luego las **3 vistas**
  separadas por líneas: **Horno 3D · Dashboard · En vivo**. Abajo, **Conexión**: punto verde/ámbar/rojo con el estado
  de la fuente; abre la vista Datos y conexión.
- **Pestañas arriba del contenido** de cada vista (nivel 3). Horno 3D: *Carga*, *Receta* (incluye el tipo de horno),
  *Rollo*; el visor 3D queda visible a la derecha del panel en las tres. Dashboard: *Optimización*, *Rollos*,
  *Térmico*, *Tablas* (los costos y el CSV van a la derecha de las pestañas). En vivo: *Bases*, *Alarmas*,
  *Tendencias*, *Eventos* (los indicadores y la fuente quedan arriba en las cuatro).
- **URL:** el hash guarda proceso/vista/pestaña (`#/recocido/dashboard/termico`). Se lee al cargar, reacciona a
  atrás/adelante y a ediciones a mano; un valor inválido cae al de por defecto (`#/recocido/horno/carga`). Lógica en
  `src/navegacion.js`.
- **En vivo → Horno 3D:** clic en el id de una base o en un rollo de la tabla de En vivo abre Horno 3D en modo en vivo
  (carga y tiempo del store, solo lectura). Un chip «En vivo · Bxx» junto a las pestañas regresa a la fila. Lo medido va con color; el
  resto del ciclo, proyectado con la receta de la base, va atenuado y rayado en la pista, con la marca «ahora». El simulador queda intacto.
- Atajos de teclado: `1–3` vistas, `[` colapsa/expande la barra, espacio reproduce el ciclo, `←/→` en la fila de
  pestañas cambia de pestaña.
- Móvil (< 860 px): cabecera con logo, proceso y punto de conexión; barra inferior con las 3 vistas; la fila de
  pestañas desliza a lo ancho (solo ella); en Horno 3D el panel de la pestaña va debajo del visor.

## Marca Ternium (guía de marca oficial)

- **Colores primarios:** naranja `#FF9900`, gris `#666666`, rojo `#FF3300`.
- **Secundarios** (nunca deben dominar): cian `#01688A`, azul `#003399`, azul oscuro `#003366`, naranja medio
  `#FF8300`, verde `#00B451`, verde oscuro `#006600`, gris pálido `#D4D4D4`, gris acero `#485458`.
- **Modo oscuro sin blanco:** fondo `#040506`; superficies `#0b0d0e` / `#101314` / `#161b1d`; líneas `#1a2023`;
  texto `#d4d4d4` (máximo), `#a3a3a3`, `#7d8487`, `#5f676a`. Acento `#ff9900`.
- **Logo:** no se dibuja ni se recrea. Se usa el archivo oficial `assets/ternium-logo.png` (642×223, PNG con
  fondo transparente, sin el blanco exterior ni la caja oscura: símbolo y texto en blanco, como la versión para fondos oscuros; el original con fondo blanco queda en
  `assets/ternium-logo-fondo-blanco.png` y `tools/logo_transparente.py` regenera el transparente) incrustado en el
  build, arriba del menú lateral, con margen libre. Nunca estirar, recolorear ni poner sombra. El blanco del
  símbolo y del texto es parte del logo oficial.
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
