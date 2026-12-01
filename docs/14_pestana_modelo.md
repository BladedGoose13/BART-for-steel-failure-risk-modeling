# Vista «Modelo» — lo que pidió Paulina

## Lo que pidió (WhatsApp, textual)

> «mira yo lo unico que pido es que el modelo tenga una pestaña con mis mapas de calor y mis curvas todas salen del
> codigo»
> «si pueden salir tipo animaciones de los mapas de calor está super»
> «y lo que es como antiguo acomodo v.s. nuevo acomodo»
> «y antigua curva v.s. nueva curva»
> «ya las graficas que quieras poner con BART, están cm»
> «y que sigan con el colormap inferno ajsdjas, es q me gusta mucho»

Traducido a requisitos:

1. Una sección propia con **sus** mapas de calor y **sus** curvas, calculados con **su** código (la traducción JS con
   paridad de `docs/12_codigo_real.md`, o las curvas exportadas de su Python). Nada de la física v0.3.
2. Mapas de calor **animados**.
3. **Antiguo acomodo vs. nuevo acomodo.**
4. **Antigua curva vs. nueva curva.**
5. Gráficas del BART: las que decidamos (pocas).
6. Colormap **inferno**.

## Dónde va

- Vista nueva **Modelo** dentro de «Simulación individual» (ver `docs/13_simulacion_y_vivo.md`), con pestañas
  **Mapas de calor**, **Acomodo**, **Curva** y **BART**. Hash `…/modelo/<pestaña>`; atajo y pruebas según
  `docs/09_navegacion.md` §5.
- Selector arriba: **Carga de referencia (notebook de Paulina)** o **Carga del simulador** (la que está armada en
  Horno 3D). Con la del simulador, Acomodo y Curva necesitan el optimizador: hasta que exista en JS (N12), muestran
  «solo disponible para la carga de referencia» en vez de inventar.
- Sin scroll en escritorio. Créditos visibles y discretos: «Modelo térmico y optimización: Paulina · Yang et al. 2025».

## Pestaña «Mapas de calor»

- La pila completa, cada rollo con su campo r–z en el corte (como `figura_pila`), **escala real** (`aspect equal`),
  placas y base en negro, punto frío marcado, barra de color con unidades.
- **Animación:** reproducir/pausa, velocidad (×1, ×4, ×16 de horas de ciclo por segundo), deslizador de tiempo, y
  marcas en los hitos del ciclo (los mismos `INSTANTES` de la celda 20: 0.25·t_cal, 0.7·t_cal, t_cal, fin de
  saturación, mitad del enfriamiento, fin). Los cuadros se calculan en el worker (cada 0.25 h) y se cachean.
- Modos de color, los mismos tres de Paulina: **propia** (cada rollo con su escala), **común** (una escala para la
  pila) y **déficit** (dosis contra `D_REF`, divergente `RdBu_r` centrado en cero).
- Modo **corte diametral** (celda 25): la pila reflejada en r = 0 con el gas pintado a su temperatura y **la misma
  escala** que el acero; el ancho del canal de gas es esquemático (su nota lo dice, ponla como leyenda).
- Debajo, una sola gráfica: historias del punto frío y del punto caliente por rollo con la curva del gas
  (`figura_historias`), con el cursor de la animación.

## Pestaña «Acomodo» (antiguo vs nuevo)

- Dos pilas lado a lado: **antes** = acomodo de partida y receta actual; **después** = orden óptimo (maximin) y
  receta con potencia real. **Misma escala de color** en ambas (como la celda 51: si no, la comparación engaña).
- Mismo instante absoluto en las dos; la nueva termina antes: cuando pasa su fin, se congela con la etiqueta
  «terminó · 30.1 h».
- Encima, tres números: dosis del peor rollo antes/después, margen (×1.12) y ciclo antes/después.
- Su lista «QUÉ MIRAR» (celda 51) como texto corto de ayuda.

## Pestaña «Curva» (antigua vs nueva)

- Gas: **práctica actual** contra **receta con potencia real**; la **cota teórica** punteada y tenue. Con la
  receta escrita como la imprime `Receta.__str__`.
- Punto frío de cada rollo con cada curva (lado derecho de `figura_recetas`), con un selector de rollo para no
  saturar.
- Ahorro **en minutos**, no en porcentaje (su sección 10.6): 69 min por control a la misma temperatura; 252 min si
  Ternium confirma 715 °C (183 min, el 73 %, dependen de ese supuesto). Esa advertencia va visible, no en una nota al pie.

## Pestaña «BART»

Máximo dos gráficas, mecánicas primero (Ternium I+D prioriza propiedades mecánicas):

1. Cedencia y elongación esperadas por rollo con intervalo del 90 % y los límites (40 ksi, 30 %), **antes vs
   después** de la optimización.
2. P(fuera de especificación) por rollo, media y P90, antes vs después, con la decisión de laboratorio.

Si no hay `datos/modelo_tabla.json` (público), se usa la tabla de ejemplo y todo se marca «ejemplo».

## Colormap inferno

- `src/colormap.js`: LUT de 256 colores de matplotlib `inferno` (copiar los valores, no aproximarlos con pocas
  paradas) y `RdBu_r` para déficit. Inferno reemplaza `PARADAS_T` en **todo** mapa de temperatura, incluido el 3D.
  Dosis conserva su mapa actual.
- En fondo oscuro el extremo frío de inferno es casi negro: resolverlo con contorno o bordes del rollo, no
  alterando el mapa. Revisar la regla de marca (sin blanco puro): el extremo claro de inferno (#fcffa4) es parte del
  dato, no texto; anotarlo en la bitácora.

## Verificación

- Extraer a `test/referencia/` las 8 figuras PNG guardadas en las salidas del notebook (pila_propia, pila_comun,
  pila_deficit, pila_historias, pila_diametral, optimizacion, pila_partida, pila_optima) y comparar a ojo contra
  capturas de la vista en los mismos instantes. Anotar diferencias.
- Prueba e2e: la animación avanza, los tres modos cambian el mapa, Acomodo usa una sola escala, cero scroll.
