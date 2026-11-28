# Ideas y roadmap

Ideas para después de v0.4, en orden de prioridad propuesto. No son compromisos: cada una necesita datos de Ternium
o validación antes de implementarse. Las referencias se citan tal cual; no hay resultados de este proyecto aquí.

1. **Armado de cargas y planificador de bases con grúa, hornos y enfriadores compartidos.** Programar qué bases
   entran a qué horno, cuándo, y cómo las mueve la grúa, con los recursos compartidos. Importa porque el tiempo de
   horno y la logística definen el costo real de cada carga.
   Ref: Moon y Hrymak 1999, Comput. Chem. Eng. 23(9):1193-1208, doi 10.1016/s0098-1354(99)00285-9; estudio ASM con
   44 y 60 % menos rechazo y degradación: https://static.asminternational.org/amp/201403/files/assets/basic-html/page-45.html

2. **Riesgo de pegado entre espiras como segundo modo de falla.** Modelar el pegado entre vueltas del rollo además de
   la falla por propiedades mecánicas. Importa porque es un modo de falla distinto al de propiedades, que el modelo actual no cubre.
   Ref: ISIJ International 57(7):1221-1227 (2017); patente US4582546.

3. **Laboratorio de aceros.** Plantillas de grado (CS, DDS, IF, HSLA), alerta de zona intercrítica, microestructura 2D
   por autómata celular del punto frío contra el caliente, y la celda BCC en 3D como zoom educativo. Importa porque
   conecta el ciclo térmico con la microestructura que el laboratorio mide.
   Ref: https://link.springer.com/doi/10.1007/s12613-013-0763-y; Raabe 2002, Annu. Rev. Mater. Res. 32:53.

4. **Laminado en frío como proceso aparte, conectado al recocido.** Un proceso propio en el menú (el marcador
   «próximamente» ya existe), enlazado al recocido por la reducción real de cada rollo. Importa porque la reducción
   ya es una variable del rollo en el modelo, y el laminado en frío es lo que la produce.

5. **Energía y CO2 por carga.** Estimar energía y emisiones de cada carga y de cada tiempo de saturación, junto al
   costo. Importa porque permite comparar opciones de carga por energía, no solo por tiempo.
   Ref: https://repository.lboro.ac.uk/articles/Coil_batching_to_improve_productivity_and_energy_utilization_in_steel_production/9503393

6. **Hora estimada de apertura para planear la grúa.** Estimar cuándo se puede abrir cada campana, para que la grúa
   se planee con anticipación. Importa porque el tiempo de enfriamiento es el que más se desvía del plan.

7. **Cierre con laboratorio.** Comparar el riesgo predicho contra el resultado real de laboratorio, calibrar el modelo
   con esos datos, y generar una lista diaria de rollos a probar en Excel. Importa porque es la única forma de saber
   si el modelo de riesgo acierta, y de decidir qué rollos van a laboratorio con datos.
