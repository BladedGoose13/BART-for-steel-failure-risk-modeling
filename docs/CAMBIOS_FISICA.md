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

## 001 — Traducción a JS (pendiente, la escribe el agente de la noche)
Debe registrar: casos de paridad, error máximo de dosis y de T, y cualquier diferencia encontrada.
