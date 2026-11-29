# Física y modelo (tal como están implementados en v0.3)

Todo lo de aquí se puede verificar en `src/engine.js`, `src/furnace.js` y `src/model.js`. Los valores marcados
como *ejemplo* son supuestos razonables, no datos de Ternium.

## 1. Motor térmico de un rollo (`engine.js`)

**Geometría.** El rollo es un cilindro hueco: `Ri = Ø interior / 2`, `H = ancho de la tira`, y
`Ro = √(Ri² + m / (ρ π H))` con `ρ = 7850 kg/m³`. Espiras ≈ `(Ro − Ri) / (espesor + holgura)`.

**Ecuación.** Conducción transitoria axisimétrica, anisótropa:

```
ρ c(T) ∂T/∂t = (1/r) ∂/∂r ( r λr(T) ∂T/∂r ) + ∂/∂z ( λz(T) ∂T/∂z )
```

- **Axial (a lo ancho de la tira):** conduce el acero sólido, `λz = λacero(T)`.
- **Radial:** capas de acero y holguras de gas en serie →
  `λr = (ds + g) / (ds/λacero + g/λgas)`, con `ds` = espesor de la tira y `g = 42.7 µm · e^(−0.05·8)` ≈ 28.6 µm
  (holgura a 8 MPa de presión de bobinado). Es el modelo de capas en serie; la literatura agrega contacto por
  rugosidad y radiación entre espiras (Zhang et al. 2003; Park; ver `docs/07_referencias.md`).
- **Acero (Eurocódigo 3, EN 1993-1-2):** `c(T)` por tramos con el pico cerca de 735 °C; `λacero = 54 − 0.0333·T` W/m·K.
- **Gas:** `λH₂ = 0.18 (T/300 K)^0.75`, `λHNx = 0.03 (T/300 K)^0.75` W/m·K.

**Fronteras.** Cada cara intercambia calor con el gas por convección con su propio `h`
(`hCaras = [ojo, exterior, abajo, arriba]`), en serie con la resistencia de media celda.

**Ventilador → h (`src/ventilador.js`, la misma función en el gemelo del gateway y en la planta virtual).** El `h`
nominal de cada horno supone el ventilador de recirculación a sus rpm nominales. Con otras rpm:

```
h / h_nom = max( piso, min( 1, (rpm / rpm_nom)^0.8 ) )      rpm_nom = 1480 rpm (ejemplo) · piso = 0.15 (ejemplo)
```

- **Exponente 0.8:** convección forzada turbulenta, `Nu = 0.023 Re^0.8 Pr^n` (Dittus y Boelter 1930, *Univ. Calif. Publ.
  Eng.* 2:443; también en Incropera, DeWitt, Bergman y Lavine, *Fundamentals of Heat and Mass Transfer*, cap. 8). A
  propiedades del gas fijas, `h ∝ Re^0.8 ∝ v^0.8`.
- **Caudal ∝ rpm:** leyes de afinidad de ventiladores (caudal ∝ N, presión ∝ N², potencia ∝ N³) con el mismo sistema
  de ductos; la velocidad del gas en los canales de la pila es ∝ caudal.
- **Piso de convección natural:** con el ventilador lento o detenido no se llega a cero: quedan la convección natural del
  gas y la radiación desde la campana interior, que no dependen del ventilador. Se expresa como fracción del `h` nominal
  (0.15, **ejemplo**). El factor se topa en 1 (arriba de las rpm nominales no sube; el paso estable del motor se calcula con
  el `h` nominal) y por debajo de 0.95 (**ejemplo**) la circulación se considera reducida.
- **Por qué es una aproximación:** Dittus–Boelter es para flujo desarrollado en tubos lisos con Re > 10⁴; en una pila de
  rollos el gas corre por canales anulares (ojo y exterior), entre placas convectoras y entre espiras, con entradas y
  cambios de dirección; el exponente efectivo puede ser otro (típicamente 0.6–0.8) y a rpm bajas el flujo deja de ser
  turbulento. El exponente, `rpm_nom` y el piso se configuran en `config/ventilador.json` y deberían ajustarse con
  termopares de prueba (perfilador) en una carga real.
- **Gemelo del gateway:** con `vent_rpm` bueno usa ese factor; con la circulación reducida toma la T de la campana
  interior (alimentación) como frontera, porque la T de retorno (`T_gas_pv`, en la base) ya no representa el gas que baña
  la carga. Sin la señal de rpm, `T_gas_pv` con `h` nominal.
- **Planta virtual (ejemplo):** su modelo de la carga usa el mismo factor con el gas de alimentación = la receta, y publica
  la T de retorno como `T_gas_pv = T_sup + f · (T_alim − T_sup)` (T_sup = T media de las caras de la pila; mezcla lineal con
  5 min de inercia, ejemplo). Así `h_nom · (T_gas_pv − T_sup) = f · h_nom · (T_alim − T_sup)`: un gemelo que no lee rpm recibe
  en promedio el mismo calor que la carga, es decir, ve la falla en la temperatura medida.

**Curva del gas (receta).** Rampa lineal de 30 °C a `Tsat` en `tRampa` h; meseta en `Tsat` durante `tSat` h;
enfriamiento exponencial hacia 40 °C con constante `τ` (por horno). Se simulan 12 h de enfriamiento.

**Numérica.** Volúmenes finitos, Euler explícito con `dt = 0.9 ×` límite de estabilidad. Malla 18×18 para la
simulación con cuadros (cada 0.25 h, para animar) y 14×14 para el barrido. Tablas por temperatura cada 0.5 °C.
`simular(p, { inicial: { t, T, D } })` arranca desde un estado dado (la proyección del 3D en vivo desde el gemelo).

**Dosis térmica (Arrhenius).** Por celda, horas equivalentes a 700 °C:

```
D = ∫ exp( −Q/R · (1/T − 1/T_ref) ) dt     Q = 250 kJ/mol (ajustable), T_ref = 973.15 K
```

**Punto frío / caliente.** Celda con la menor / mayor dosis al final del ciclo.

**Barrido de tiempos de saturación.** Se calienta una sola vez hasta la saturación más larga (40 h) y desde cada
candidato (2–40 h, cada 0.5 h) se bifurca un enfriamiento de 5 h; se guarda la dosis mínima de cada candidato.

## 2. La pila y los hornos (`furnace.js`)

- Placa difusora de 0.12 m sobre la base; placas convectoras de 0.08 m entre rollos; hasta 4 rollos; la altura de la
  carga no puede pasar la altura máxima del horno. Ø interior de la campana 2.5 m; Ø exterior máximo de rollo 2.3 m.
- **h por cara según la posición** (más flujo por las placas de abajo, como describen las patentes):
  `flujoPlaca(q, n) = 1.3 − 0.5·q/(n−1)` (q = 0 es la placa difusora); arriba del último rollo, 0.8 (cúpula).
  `hCaras(k) = [0.55·h, 1.0·h, flujoPlaca(k)·h, (k = n−1 ? 0.8 : flujoPlaca(k+1))·h]`.
- **Tipos de horno** (*ejemplo*, valores típicos e ilustrativos, no de Ternium):

| Clave | Nombre | Gas | h (W/m²K) | Rampa (h) | τ enfriamiento (h) | Altura máx. (m) |
|---|---|---|---|---|---|---|
| `h2` | H₂ · alta convección (tipo HICON/H₂) | H₂ 100 % | 160 | 7 | 4 | 5.8 |
| `hnxAlta` | HNx · alta convección | N₂ + 5 % H₂ | 120 | 9 | 6 | 5.4 |
| `hnx` | HNx · convencional | N₂ + 5 % H₂ | 70 | 11 | 8 | 5.0 |

- **Patio** (rollos típicos, *ejemplo*): CS 0.80×1270 (general), IF 0.70×1070 (automotriz), CS 1.00×1220, CS 1.50×1070,
  GR50 2.00×1000 (construcción), MS 1.20×1150 (construcción; ventana de dos lados, sirve para mostrar que no conviene
  mezclarlo con CS en la misma carga).

## 3. Modelo de propiedades de demostración (`model.js`)

- **Recristalización (JMAK):** `X = 1 − exp(−3 (D/D_req)^1.5)`, con
  `D_req = 0.5 · (65 / reducción)^1.5 · f_familia` h-eq (más reducción → recristaliza antes).
- **Propiedades medias:** interpolación entre "laminado en frío" (X = 0) y "recristalizado" (X = 1) por familia,
  con correcciones por espesor y reducción, y una caída por crecimiento de grano cuando `D ≫ D_req`.

| Familia | f | Cedencia ksi (X=1 → X=0) | Resistencia ksi | Elongación % |
|---|---|---|---|---|
| CS | 1.0 | 31 → 82 | 49 → 90 | 38 → 6 |
| IF | 1.6 | 24 → 75 | 44 → 85 | 43 → 6 |
| MS | 1.4 | 44 → 90 | 58 → 98 | 29 → 5 |
| GR50 | 2.0 | 60 → 95 | 74 → 105 | 22 → 4 |

- **Incertidumbre:** 200 draws con semilla fija. Epistémica (del modelo): σ = [1, 1, 0.8] y σ log de D_req = 0.15,
  multiplicadas fuera del historial. Aleatoria (proceso): σ = [2.6, 2.4, 1.9] ksi/ksi/%.
- **Dominio del modelo:** dosis del punto frío entre 0.3 y 6 h-eq (*ejemplo*; en el notebook se toma del
  historial: `dosis ≥ cuantil 1 %`). Fuera de ese rango crece la incertidumbre y no se recomienda t*.
- **Destinos (especificaciones, *ejemplo* salvo "general" que es el proxy CS del equipo):**

| Destino | Cedencia | Resistencia | Elongación | Reclamo (pr) |
|---|---|---|---|---|
| Uso general | ≤ 40 | — | ≥ 30 | 200 |
| Automotriz | ≤ 35 | — | ≥ 34 | 500 |
| Construcción | ≥ 50 | ≥ 65 | ≥ 12 | 300 |

## 4. Riesgo, decisión y t*

- `P(fuera)` por draw = `1 − Π_k (1 − P(propiedad k fuera))` con las normales de la parte aleatoria; se reporta
  media, P10, P50 y P90 sobre los draws.
- **Umbral de prueba:** `u = prueba / (reclamo − re-recocer)`. Decisión por rollo: `p > 25 %` → riesgo alto;
  `P90 > u` → a laboratorio; si no, enviar.
- **Costo de la carga** (en "pruebas de tensión", pr; *ejemplo*: hora de horno 10 pr, prueba 1 pr, re-recocer 85 pr):

```
C(t) = hora · t + Σ_rollos min( prueba + P90 · re-recocer ,  P90 · reclamo )
t*  = argmin C(t) sobre los t donde todos los rollos quedan dentro del dominio del modelo
```

- **Incertidumbre de t*:** para cada draw (un modelo plausible de toda la carga) se busca su propio mínimo; la
  distribución de esos óptimos da el rango del 80 % (P10–P90).
- **Rollo crítico:** el de mayor P90; si todos están limpios, el de menor margen de dosis.

Resultados de referencia (`npm test`, carga por defecto, 680 °C): t* ≈ 13 h con H₂, 21.5 h con HNx alta
convección y 27.5 h con HNx convencional.

## 5. Notebook del equipo (`notebooks/PCA_extendido_v11.ipynb`)

- Extiende el PCA de la profesora con un **BART por propiedad** (`pymc_bart`), entradas
  `['RH- Espesor', 'RH- Ancho', 'RH- Peso Entrada', 'Reducción en frío', 'familia', 'dosis']`.
- De MATLAB solo importa dos tablas: `dosis_historial.csv` (`Material, dosis`) y `dosis_carga.csv`
  (`Material, t, dosis`). La T de saturación del Excel está en °F.
- Las celdas de riesgo y t* usan exactamente la lógica de la sección 4 (umbral, P90, `min(probar, enviar)`).
- El modelo térmico de MATLAB del equipo es 2D (r, z) "basado en Yang" (confirmar la cita exacta con el equipo;
  candidatos en `docs/07_referencias.md`). El motor JS lo replica en forma simplificada.

## 6. Validación pendiente

- Prueba de estado estacionario y de balance de energía del motor; convergencia de malla (18 vs 36 celdas).
- Comparar con curvas de termopar enterrado si Ternium las tiene (punto frío medido vs simulado).
- Calibrar `h` por horno y por posición, y `Q`, contra datos de planta; calibrar el modelo de propiedades con el
  BART entrenado.
