# Producto

## Contexto

- **Reto:** curso F2007B (Tec de Monterrey) con Ternium como socio formador. El entregable es para Ternium I+D.
- **Proceso:** recocido en campana (batch annealing) de rollos laminados en frío. Los rollos se apilan de pie
  (ojo vertical) sobre la base, separados por placas convectoras; una campana interior sellada contiene la
  atmósfera protectora (H₂ o HNx), que recircula un ventilador en la base; una campana de calentamiento con
  quemadores calienta desde afuera y después se cambia por una campana de enfriamiento.
- **El problema:** el punto frío de cada rollo (centro del espesor radial, a media altura) llega tarde a la
  temperatura. La receta (temperatura y tiempo de saturación) se fija con margen de seguridad: horas de horno
  de más. Si se acorta sin cuidado, algunos rollos no recristalizan y salen de especificación.
- **Lo que pidió Ternium:** reducir el tiempo de recocido.
- **Lo que agrega el equipo:** un modelo de riesgo por rollo que dice qué rollos mandar a laboratorio, y que
  convierte la reducción de tiempo en una decisión económica con incertidumbre.
- **Lo que sabemos de Ternium I+D:** son muy prácticos, prefieren herramientas fáciles y amigables con Excel, y les
  importan más las propiedades mecánicas que las termofísicas.

## Cadena de cálculo

```
Rollo (espesor, ancho, peso, Ø interior, familia, reducción, destino)
  + Horno (atmósfera, convección, rampa, enfriamiento, altura máxima)
  + Posición en la pila (h de cada cara)
  + Receta (temperatura y tiempo de saturación)
        │
        ▼
Motor térmico r–z  →  campo T(r, z, t) y dosis Arrhenius por celda  →  dosis del punto frío
        │
        ▼
Modelo de propiedades (hoy: demo JMAK; después: BART del notebook)  →  cedencia, resistencia, elongación con incertidumbre
        │
        ▼
Especificación del destino  →  P(fuera de spec) por rollo (media, P10, P90)
        │
        ▼
Costo de la carga C(t) = hora·t + Σ min(prueba + P90·re-recocer, P90·reclamo)  →  t* y su distribución
```

## Usuarios

| Usuario | Necesita |
|---|---|
| Ingeniero de proceso de recocido | Elegir receta por carga, ver por qué un rollo limita, comparar hornos, ver el ciclo en vivo. |
| Calidad / laboratorio | Saber qué rollos probar y por qué, con probabilidad e incertidumbre. |
| Operación de hornos | Ver todas las bases en vivo, alarmas, cuándo se puede terminar la saturación. |
| I+D de Ternium | Entender el modelo, validar contra datos, exportar a Excel. |

## Vistas

La app tiene un **menú lateral** (colapsable) con estas secciones. Ninguna vista tiene scroll en escritorio.

### 1. Horno (3D) — existe, pulir

Vista principal: solo el esquema visual y el mapa de calor.

- Escena 3D giratoria 360° (arrastrar), zoom (rueda o pellizco), doble clic reinicia.
- Rollos con el campo de temperatura o de dosis en un corte de un cuarto; placas convectoras; base con ventilador;
  campana interior translúcida; campanas de calentamiento y enfriamiento; gases como partículas (atmósfera
  protectora, combustión, aire de enfriamiento).
- Animación en vivo del ciclo: bajan campanas → calentamiento → saturación → cambio de campana → enfriamiento.
- Carga con arrastrar y soltar (hasta 4 rollos, limitada por la altura del horno); cada rollo con su destino.
- Selector de tipo de horno (3 tipos genéricos) y receta con la marca de t*.
- Panel del rollo seleccionado (clic en el 3D o en la pila).
- **Pendiente:** pasar el riel izquierdo al menú lateral con secciones desplegables (Horno / Receta / Carga) para
  que nada haga scroll; corregir el arrastre desde el patio; móvil sin traslapes.

### 2. Dashboard — existe, rediseñar

Dashboard compacto de los modelos y el riesgo, con las gráficas pertinentes y sin ruido.

- t* con su rango (80 % de los modelos plausibles) y botón para aplicarlo.
- Costo de la carga contra el tiempo de saturación.
- Riesgo contra el tiempo, por rollo.
- Riesgo por rollo con la receta (intervalos y decisión: enviar / laboratorio / riesgo alto).
- Propiedades predichas (densidades con la zona fuera de spec).
- Ciclo térmico y dosis del punto frío.
- Tablas **separadas**: propiedades mecánicas y parámetros termofísicos.
- **Comentarios del usuario a resolver:**
  - "Me gustó todo menos los parámetros termofísicos": **compactar** esa tabla (ideas en `docs/04_diseno.md`).
  - "Que las gráficas sean más impactantes visualmente" (ideas concretas en `docs/04_diseno.md`).
  - "No me gusta que haya scrolling dentro de la pestaña; prefiero un menú lateral que despliegue todo": dividir
    el dashboard en sub-vistas que caben en pantalla (por ejemplo Optimización · Rollos · Térmico · Tablas),
    navegables desde el menú lateral.

### 3. Planta en vivo — nueva

Sección aparte, **sin 3D**, tipo Excel/ingenieril: todas las bases y sus rollos en una tabla densa conectada a las
señales de los sensores de Ternium, con fallas y riesgos en vivo. Especificación completa en
`docs/05_planta_en_vivo.md`; arquitectura de conexión en `docs/02_arquitectura.md`.

### 4. Datos y conexión — nueva (mínima)

- Fuente de datos: Demo (simulada) · Repetición de histórico (CSV) · En vivo (gateway).
- URL del gateway y estado de la conexión; carga del mapeo de tags (JSON/YAML).
- Costos y especificaciones por destino editables (hoy son ejemplos).
- Importar rollos desde Excel/CSV y exportar resultados a Excel.

## Fuera de alcance esta noche

- Entrenar el BART con los datos reales (están con el equipo, no en el repo). Se deja la interfaz lista.
- Conectarse a la red de Ternium. Se deja el gateway con adaptadores, mapeo configurable y un simulador.
