# Datos

## 1. Excel de rollos de Ternium (lo que usa el notebook)

Columnas usadas en `notebooks/PCA_extendido_v11.ipynb` (escritas igual que en el Excel):

| Columna | Unidad | Uso |
|---|---|---|
| `Material` | id | Llave del rollo (une con las salidas de MATLAB). |
| `RH- Espesor` | mm | Entrada del modelo y del motor térmico. |
| `RH- Ancho` | mm | Entrada; altura del rollo en la pila. |
| `RH- Peso Entrada` | t | Entrada; define el diámetro exterior. |
| `Reducción en frío` | % | Entrada; define la dosis requerida. |
| `RH-Familia acero` | categoría | Entrada (codificada como `familia`). |
| `Tensión L - Punto de cedencia` | ksi | Salida (laboratorio). |
| `Tensión L - Resistencia` | ksi | Salida (laboratorio). |
| `Tensión L - Elongación` | % | Salida (laboratorio). |
| `Falla` | sí/no | Etiqueta de falla usada para validar. |
| T de saturación | **°F** | Ojo: viene en °F; convertir a °C. |

Salidas del modelo térmico de MATLAB que lee el notebook:

- `dosis_historial.csv` → `Material, dosis` (cada rollo histórico con su receta real).
- `dosis_carga.csv` → `Material, t, dosis` (rollos de una carga con cada tiempo de saturación candidato, en h).

## 2. Objetos de la app

```jsonc
// Rollo (furnace.js PATIO / estado de la app)
{ "id": "r3", "modelo": "cs10", "familia": "CS", "espesor": 1.0, "ancho": 1220, "peso": 20,
  "reduccion": 62, "diamInt": 508, "sector": "general" }
// Horno (furnace.js HORNOS) — ejemplo
{ "gas": "H2", "h": 160, "tRampa": 7, "tauEnf": 4, "alturaMax": 5.8 }
// Receta
{ "Tsat": 680, "tSat": 14 }
```

Exportación CSV del dashboard: `t_saturacion_h, costo_horno, costo_pruebas_reclamos, costo_total,
p_media_pos1, p90_pos1, …` con una línea de comentario inicial (horno, temperatura, t* y su rango).

## 3. Esquema canónico de sensores (a confirmar con Ternium)

Nombres internos que usa la app; el gateway traduce los tags reales con `config/tags.ejemplo.json`.
Periodo típico 1–5 s. Calidad `good | uncertain | bad` (de OPC UA `StatusCode` o del historiador).

| Variable | Unidad | Descripción | Rango físico |
|---|---|---|---|
| `T_gas_sp` | °C | Consigna de la temperatura de control | 0–800 |
| `T_gas_pv` | °C | Temperatura medida de control (atmósfera / gas) | −20–850 |
| `T_campana_int` | °C | Temperatura de la campana interior (si existe) | −20–900 |
| `T_calentamiento` | °C | Cámara de la campana de calentamiento | −20–1100 |
| `T_carga` | °C | Termopar en la carga (solo en pruebas) | −20–800 |
| `quemadores_pct` | % | Potencia de quemadores | 0–100 |
| `vent_rpm` | rpm | Ventilador de la base | 0–3000 |
| `vent_A` | A | Corriente del motor del ventilador | 0–200 |
| `H2_pct` | % | Hidrógeno en la atmósfera | 0–100 |
| `flujo_H2` / `flujo_N2` | Nm³/h | Flujos de gas de proceso | 0–100 |
| `punto_rocio` | °C | Punto de rocío de la atmósfera | −80–20 |
| `O2_ppm` | ppm | Oxígeno residual | 0–1000 |
| `presion_campana` | mbar | Sobrepresión en la campana interior | 0–100 |
| `campana_calentamiento` | bool | Campana de calentamiento puesta | — |
| `campana_enfriamiento` | bool | Campana de enfriamiento puesta | — |
| `enfriamiento_agua` | m³/h | Rocío de agua de la campana de enfriamiento (si existe) | 0–50 |

Metadatos por ciclo (del nivel 2 / MES): base, ciclo, receta (consignas y tiempos), carga (rollo por posición,
con sus datos del Excel), horas de cada evento (`docs/02_arquitectura.md` → contrato).

## 4. Formato para repetir históricos (`FuenteRepeticion`)

CSV largo, una fila por muestra:

```
t_iso,base,variable,valor,calidad
2026-11-01T08:00:00Z,B07,T_gas_pv,412.5,good
```

Más un JSON por ciclo con la carga y la receta. Los resultados de laboratorio llegan después y se unen por
`Material` para calibrar el modelo (P2).
