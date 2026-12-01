# Registro de cambios a la física

Regla (Max): «NO LO CAMBIES A MENOS QUE SEA INDISPENSABLE Y DOCUMENTA TODOS LOS CAMBIOS AL CÓDIGO DE FÍSICA».

- Referencia: `notebooks/modelo_termico_y_optimizacion_FINAL.ipynb` (Paulina). `fisica/` se genera de ahí con
  `tools/extraer_fisica.py`; nunca se edita a mano (`test/fisica_congelada.mjs` lo vigila).
- **No son cambios** (pero se anotan): extracción tal cual, imports de enlace, traducción a JS con paridad, drivers que
  solo llaman sus funciones, optimizaciones de cálculo con resultado verificado igual.
- **Sí son cambios:** cualquier ecuación, constante, malla por defecto, criterio (punto frío, dosis), curva del gas.
  Solo si es indispensable, con esta entrada ANTES del commit que lo introduce.

## Plantilla

```
## NNN — título (fecha, autor/agente)
Archivo y función:            (celda del notebook si aplica)
Antes:                        (código o valor)
Después:
Por qué es indispensable:
Validación numérica:          (casos, antes vs después, tolerancia)
Quién debe confirmarlo:       (Paulina / Max)
```

## 000 — IDs de Ternium quitados de comentarios (2026-12-01, Claude en el chat)
Archivo: notebook, celda 4 (panel de entradas), **solo comentarios**.
Antes: códigos de producto TX…, id de la carga y fecha, ids de material. Después: `[código de producto omitido]`,
`[id de carga omitido]`, `[ids de material omitidos]`.
Por qué: el repo es público y esos IDs no se publican. Validación: los tokens de código (sin comentarios) son
idénticos antes y después (verificado con `tokenize`); salidas y figuras sin cambios.

## Estado al cierre de la noche 2026-12-01: **sin cambios a la física**

Ninguna ecuación, constante, malla por defecto, criterio ni curva del gas de Paulina se cambió. Las entradas de abajo
(E1, 001) registran la extracción y la traducción, que no son cambios. Cosas que se dejaron como están y van a
Paulina para que decida (no se tocaron):
- Celda 22: `T_CAL_H, T_SAT_H = 22.0, 8.0` pisa el `T_CAL_H = 18.25` de la celda 20, y la tabla de reparto de la celda 27
  parte la dosis en 18.2 h y 30.2 h. ¿Quería 18.25?
- Pesquería no cambia de campana para enfriar: su curva de enfriamiento (τ 8.5 h, medida sobre el horno de Yang) se usa
  igual porque no hay dato de cómo enfría con la campana de calentamiento puesta.
- `lam_gas`, `mu_gas`, `rho_gas` son de H₂: los hornos HNx de ejemplo de la app se simulan con propiedades del H₂.

## E1 — Extracción tal cual a `fisica/` (2026-12-01, agente de la noche) · NO es cambio a la física
Notebook de origen: sha256 `73578d9e2676…` (texto con fin de línea LF; completo en `fisica/MANIFIESTO.json`).
`tools/extraer_fisica.py` copia literal las sentencias de las celdas de `docs/12` §3 a `fisica/modelo_termico.py`,
`fisica/optimizacion.py` y `fisica/figuras.py`. Únicas líneas ajenas: encabezado, marcas `# ── [extractor] celda N ·
líneas a-b ──` y `from fisica.modelo_termico import *` (enlace), todas con `[extractor]`. Además de las líneas de cada
sentencia se conservan los comentarios sueltos de la celda; el comentario pegado arriba de una corrida de ejemplo se
descarta con ella. Verificado: `POTENCIA_W` 369 kW, `T_SAT_MAX` 715 °C, `DELTA_MAX` 130 °C y `TAU_ENF` 8.5 h valen lo mismo
que en la celda 4 con el `import *`; sin nombres libres (análisis con `symtable`). `test/fisica_congelada.mjs` comprueba
que cada bloque es copia literal de su celda y que esta línea registra la versión del notebook.

## 001 — Traducción a JS con paridad (2026-12-01, agente de la noche) · NO es cambio a la física
Archivos: `src/fisica/constantes.js` (celdas 2 y 4), `src/fisica/modelo.js` (celdas 8–20: `lamGas`, `muGas`, `rhoGas`,
`nuGas`, `lamAcero`, `cpAcero`, `lambdaR`, `repartoCaudal`, `hCanal`, `hDeLaPila`, `curvaGas`, `tCalentamiento`, `Rollo`,
`alturaPila`, `cabeLaPila`, `anchoMedioMaximo`, `simularRollo`, `simularPila`) y `src/fisica/simulacion.js` (unidades de
la app, cuadros para el 3D y barrido de saturación; sin física nueva).
Misma malla (`linspace` con medias celdas en los bordes), mismas conductancias (media aritmética), mismo paso
(`0.8·min(ρcV/ΣG)`, recortado a los instantes y al fin de la curva), `np.interp`, `np.arange`, dosis con `max(T+K0, 1)`,
punto frío = nodo con menor dosis final, `round()` de Python (mitades al par) en `round(t_cal·4)/4`, mismo orden de sumas.
Únicas adiciones de cálculo, ninguna cambia el resultado: (a) `cuadrosCada` guarda el campo cada 0.25 h para animar SIN
recortar el paso; (b) el barrido de tiempos de saturación calienta una vez y bifurca el enfriamiento en cada candidato.
Referencia: `python tools/referencia_fisica.py` corre el notebook sin modificarlo; **las 26 celdas de código imprimen
exactamente lo mismo que las salidas guardadas** (incluidas 10.5 y 10.5b: 252 min, 69 + 183 min).
Validación numérica (`test/paridad_fisica.mjs`, en `npm test`), tolerancia dosis 0.5 % y T 0.5 °C:
| Casos | Peor error |
|---|---|
| Carga del notebook 24×16 con `INSTANTES` (4 rollos), acomodo óptimo con la receta de potencia real (4), 6 pilas de ejemplo (1–4 rollos, 0.4 y 3.0 mm, h 49/90/150, mallas 24×16 y 16×12, T 700 °C, t_cal fijo) | dosis 0.0082 % · campo T 0.0050 °C (límite del redondeo de la referencia: 1e-5 h-eq y 0.01 °C) |
| Matriz de dosis 4×4 del orden (16×12) y sensibilidad a h de la celda 29 (20×14) | dosis 0.0013 % |
| Barrido (bifurcación) contra la simulación completa, t_sat 4 / 8 / 12.5 h | 0.0039 % |
Mismo punto frío (nodo) en todos los casos, mismo ciclo (34.25 h), mismo `t_cal` (18.25 h), curva del gas idéntica
(1 713 puntos, diferencia 0). Reparto de caudal (Tabla 1 de Yang), h por posición (celda 12) y λr (celda 10) reproducen
las salidas impresas. Quién debe confirmarlo: Paulina (que los nombres y el uso de sus funciones sean los que espera).
