# Arquitectura

## Hoy (v0.3)

```
src/app.jsx ── estado (horno, receta, rollos, costos, vista) ──► useMotor ──postMessage──► Worker (src/worker.js)
     │                                                                                   │ simular() por rollo
     │◄──────────── { sims } y luego { barridos, candidatos } ◄──────────────────────────┘ barrerSaturacion() 77 t
     │
     ├─ useMemo: optimizarCarga() + evaluar() + rolloCritico()   (src/model.js, hilo principal, ~50 ms)
     ├─ Vista Horno: Riel + Pila + Visor ──► escena.estado (src/scene3d.js lee en cada cuadro, WebGL2)
     └─ Dashboard: tablero.jsx (gráficas SVG de charts.jsx)
```

- Todo es estático: `dist/index.html` contiene CSS, React, la app y el código del worker (como `text/plain`,
  se carga con un Blob). Si no hay Worker, `calcular()` corre en el hilo principal.
- Tiempos medidos (Node, 4 rollos, horno H₂): simulaciones ~110 ms, barridos ~300 ms, modelo ~50 ms.

## Objetivo

```
                          ┌──────────────────────────── Navegador (GitHub Pages o servidor interno) ───────────────────────────┐
                          │                                                                                                    │
 Fuente de datos ───────► │  Almacén en vivo (store fuera de React, useSyncExternalStore) ─► Planta en vivo (tabla, tendencias) │
  (interfaz única)        │            │                                                                                       │
  · Demo (Worker)         │            └─► Gemelo digital por base (Worker: motor r–z con la T medida) ─► riesgo en vivo        │
  · Repetición (CSV)      │  Simulador de recetas (Horno 3D + Dashboard) ─► Worker del motor ─► modelo de propiedades           │
  · Gateway (WebSocket)   └────────────────────────────────────────────────────────────────────────────────────────────────────┘
          ▲
          │ WSS (JSON), solo lectura
 ┌────────┴──────────── Gateway on-prem (Node.js, en la DMZ de la planta) ─────────────┐
 │ Conectores: OPC UA (node-opcua) · MQTT Sparkplug B · PI Web API (channels/streams)   │
 │ Mapeo de tags → esquema canónico (config/tags.*.json) · calidad y sello de tiempo    │
 │ Buffer, submuestreo, detección de datos viejos · historial (TimescaleDB o similar)   │
 │ Opcional: servicio del modelo (Python/FastAPI con el BART del notebook)              │
 └──────────────────────────────────────────────────────────────────────────────────────┘
          ▲
   PLC / SCADA / historiador de los hornos (nivel 1–2)   ·   MES / base de rollos (nivel 3)   ·   laboratorio
```

### Frontend

- **Mantener** el despliegue estático (GitHub Pages). Recomendado (P1): migrar a **Vite + React** (TypeScript
  opcional) con `vite-plugin-singlefile` para seguir generando un solo `index.html`; cargar la escena 3D y la
  sección en vivo de forma diferida.
- **Estado en vivo fuera de React:** un store pequeño (por ejemplo con `useSyncExternalStore` o Zustand) que
  recibe mensajes a cualquier ritmo; la UI se refresca a ≤ 2 Hz para la tabla y a la tasa de cuadros para el 3D.
- **Interfaz única de fuentes de datos** (`src/datos/fuente.js`):

```js
// Toda fuente implementa lo mismo; la UI no sabe de dónde vienen los datos.
export interface FuenteDatos {
  nombre: 'demo' | 'repeticion' | 'gateway';
  conectar(opciones): Promise<void>;
  desconectar(): void;
  suscribir(alRecibir: (mensaje) => void): () => void;   // mensajes del contrato de abajo
  estado(): { conectado: boolean; ultimoMensaje: string | null; latenciaMs: number | null; error?: string };
}
```

  - `FuenteDemo`: Web Worker que simula N bases (por defecto 24) con ciclos escalonados, cargas tomadas del patio,
    el motor r–z con ruido de medición y fallas inyectadas (termopar abierto, ventilador detenido, H₂ bajo,
    punto de rocío alto, dato congelado). Semilla fija para que sea reproducible.
  - `FuenteRepeticion`: reproduce un CSV histórico (formato en `docs/08_datos.md`) a velocidad ×1…×600.
  - `FuenteGateway`: WebSocket al gateway, con reconexión exponencial, latido, y re-sincronización por
    `estado_inicial` al reconectar.

### Gemelo digital (estimación en vivo)

- Por cada base activa, el motor r–z corre con la **temperatura medida** del gas (o de la campana interior) como
  condición de frontera, en lugar de la curva planeada. Resultado: T y dosis del punto frío de cada rollo en vivo.
- Con la dosis estimada, el modelo de propiedades da P(fuera de spec) en vivo y la **hora estimada** en que cada
  rollo alcanza su dosis requerida → recomendación: "listo para enfriar", "extender saturación N h", "a laboratorio".
- Si hay termopares de carga (pruebas con termopar enterrado), se usan para corregir el estado del modelo
  (asimilación de datos: filtro de Kalman o ajuste de h por mínimos cuadrados).
- El paso del motor ya es incremental (`avanzar()` en `engine.js`); hay que exponer una API de estado:
  `crearGemelo(rollo, h) → { avanzar(dtSeg, Tgas), estado(): { T, D, frio } }`.

### Modelo de propiedades

- Hoy: demo JMAK en `src/model.js` (ilustrativo).
- Destino: los **BART por propiedad** del notebook (`notebooks/PCA_extendido_v11.ipynb`, entradas: espesor, ancho,
  peso, reducción, familia, dosis). Opciones para llevarlo al navegador:
  1. **Tabla de consulta** (recomendada para la demo estática): evaluar el posterior predictivo en una rejilla de
     dosis × rollos tipo y exportar JSON con media, P10, P90 y draws resumidos; interpolar en JS.
  2. **Árboles exportados a JSON** y evaluados en JS (verificar en la documentación de pymc-bart cómo extraer
     los árboles del posterior).
  3. **Servicio Python** (FastAPI) detrás del gateway para producción.
- Mantener una interfaz única: `predecir(rollo, dosis) → { draws por propiedad, sigma }`, para cambiar de modelo
  sin tocar la UI.
- **Implementado (P1.4):** `predecir(rollo, dosis) → { mu: [draws ys, uts, el], sigma: [3] }` en `src/model.js`;
  `configurarModelo({ tipo: 'demo' | 'tabla', tabla })` elige la implementación (demo por defecto) y
  `?tabla=<url>` en la página carga una tabla. Formato JSON: `{ ejemplo, version: 1, propiedades, sigma: [3],
  ejes: { dosis, espesor, reduccion }, familias: { CS: { mu: [id][ie][ir][prop] → [draws] } } }`; interpolación
  multilineal (log de dosis), sujeta al borde fuera de la rejilla y ensancha los draws fuera del historial.
  Ejemplo: `src/modelo_tabla_ejemplo.json` (generado del demo con `tools/generar_tabla_ejemplo.mjs`; marcado
  `ejemplo`). La última celda del notebook exporta la tabla real.

### Gateway (Node.js, on-prem) — `gateway/`

- Conectores intercambiables:
  - **OPC UA:** `node-opcua`, una suscripción con varios *monitored items* por base, intervalo de muestreo 1–5 s;
    conservar `sourceTimestamp` y `StatusCode` como calidad.
  - **MQTT Sparkplug B:** suscribirse a `spBv1.0/<grupo>/DDATA/<nodo>/<dispositivo>`; respetar NBIRTH/NDEATH
    para saber si un nodo está vivo.
  - **PI Web API:** *channels* (WebSocket `wss://…/piwebapi/streams/{webId}/channel`) o *stream updates*; lecturas
    de histórico con `streams/{webId}/recorded` o `interpolated`.
- **Mapeo de tags** configurable (`config/tags.ejemplo.json`): tag de Ternium → variable canónica, unidad y factor.
- Normaliza unidades (°F → °C si hace falta: el Excel de Ternium trae la T de saturación en °F), marca datos
  viejos (sin cambio en > 3× el periodo esperado) y fuera de rango.
- Publica por **WebSocket** (puerto 8787) el contrato de abajo; REST para historial (`GET :8788/historial?base=B07&desde=…`) y
  `POST :8788/ingesta` para nodos simples por Wi-Fi (puertos en `config/puertos.json`). Detalle en `gateway/README.md`.
- **Implementado:** fuente `planta` (OPC UA + MQTT Sparkplug B de la planta virtual), ciclo por MQTT, ingesta HTTP y gemelo con la T medida
  (modelo de propiedades de demostración).
- **Solo lectura**: nunca escribe en PLC/SCADA. Autenticación con el directorio de Ternium (OIDC/AD).
- Puertos, arquitectura de referencia en planta, variables de conexión a servidores reales y ESP32: `docs/10_conexiones.md`.
- Despliegue con Docker Compose: gateway + base de series de tiempo + frontend estático.

### Contrato de mensajes (WebSocket, JSON)

```jsonc
// Al conectar (y al reconectar): foto completa
{ "tipo": "estado_inicial", "t": "2026-11-28T09:00:00Z", "bases": [ { "base": "B07", "horno": "h2", "ciclo": {…}, "valores": {…} } ] }

// Muestras de sensores (por base), cada 1–5 s
{ "tipo": "muestras", "base": "B07", "t": "2026-11-28T09:00:05Z",
  "valores": { "T_gas_pv": { "v": 676.2, "q": "good" }, "T_gas_sp": { "v": 680, "q": "good" }, "vent_rpm": { "v": 1480, "q": "good" } } }

// Eventos del ciclo
{ "tipo": "ciclo", "base": "B07", "t": "…", "evento": "inicio_saturacion", "fase": "saturacion",   // fase: opcional, la del ciclo tras el evento
  "ciclo": "C-2026-11-28-B07", "receta": { "Tsat": 680, "tSat": 14 },
  "carga": [ { "posicion": 1, "rollo": "M123456", "familia": "CS", "espesor": 0.8, "ancho": 1270, "peso": 22, "reduccion": 65, "destino": "general" } ] }
// eventos: carga_lista · campana_interior_puesta · purga · campana_calentamiento_puesta · inicio_saturacion ·
//          fin_saturacion · campana_enfriamiento_puesta · fin_ciclo · descarga

// Estimaciones del gemelo (si las calcula el gateway; si no, el navegador)
{ "tipo": "estimacion", "base": "B07", "t": "…",
  "rollos": [ { "posicion": 1, "T_frio": 641, "dosis": 0.62, "dosis_req": 0.50, "eta_dosis": "…", "p": 0.004, "p10": 0.001, "p90": 0.011 } ] }
// El gateway (fuentes reales) la calcula con la T medida; campos opcionales: "degradada", "motivo", "causa", "fuente_T", "ejemplo",
// "t_proceso" (h desde el inicio del calentamiento, tiempo de planta), "factor_h" y, en el rollo 1, "T_carga" y "dif_T_carga"
// (contraste con el termopar del perfilador). p = media del posterior; p10/p90 = percentiles.

// Alarmas
{ "tipo": "alarma", "base": "B07", "t": "…", "codigo": "SENSOR_CONGELADO", "severidad": "alta",
  "variable": "T_gas_pv", "mensaje": "Sin cambio en 90 s", "activa": true }

{ "tipo": "latido", "t": "…" }
```

### Campo del gemelo para el 3D en vivo (`ver` → `campo`, opcional)

Con la fuente Gateway, el Horno 3D en vivo dibuja en la parte **transcurrida** del ciclo el campo térmico que calcula el gemelo
del gateway con la T medida del gas, y deja **atenuada** la proyección con la receta planeada (`uAtenuar`). Todo es opcional y
compatible hacia atrás: sin `campo` (demo, repetición, un gateway viejo o sin gemelo) el 3D sigue con el modelo y la receta
planeada, y el aviso del visor lo dice («Campo 3D: modelo con la receta planeada»). Código: `src/campovivo.js` (contrato,
validación, historia y muestreo, compartido por el gateway y la app), `gateway/src/gemelo.js` (`campo()`), `gateway/src/servidor.js`.

**App → gateway** (lo único que la app manda; no toca la planta ni el estado del gateway):

```jsonc
{ "tipo": "ver", "base": "B07" }     // la app abre el Horno 3D en vivo de B07 (y al reconectar lo repite)
{ "tipo": "ver", "base": null }      // la app sale del modo en vivo: deja de recibir campos
```

El gateway guarda la base por conexión y manda `campo` **solo de esa base y solo a ese cliente**. Un `ver` con una base
desconocida, de más de 256 bytes, binario o de otro tipo se ignora. Cambios seguidos de base se juntan (150 ms).

**Gateway → app:**

```jsonc
{ "tipo": "campo", "base": "B07", "t": "2026-11-28T09:00:05Z", "ciclo": "C-2026-11-28-B07",
  "t_proceso": 9.42,                 // h desde el inicio del calentamiento, tiempo de PLANTA (el del gemelo)
  "malla": { "Nr": 8, "Nz": 8 },     // celda k = j·Nr + i; i radial del ojo hacia afuera, j axial de abajo hacia arriba
  "historia": true,                  // true: los cuadros reemplazan lo que la app tenía; false: se agregan
  "periodo_s": 5,                    // cada cuánto llega (para marcar datos viejos)
  "degradada": true, "causa": "arranque_caliente",
  "motivo": "arranque en caliente: historia anterior reconstruida con la curva planeada",
  "fuente_T": "T_gas_pv", "ejemplo": true,
  "cuadros": [
    { "t_proceso": 0, "T_gas": 30, "factor_h": 1, "reconstruido": true,
      "rollos": [ { "posicion": 1, "T": [30, 30, …64 valores, °C enteros], "D": [0, 0, …64 valores, h-eq con 3 cifras] } ] },
    …,
    { "t_proceso": 9.42, "T_gas": 676.2, "factor_h": 0.15, "vent_rpm": 0, "rollos": [ … ] }
  ] }
```

- **Obligatorios:** `tipo`, `base`, `t`, `malla`, `cuadros` (cada uno con `t_proceso` y `rollos` con `posicion`, `T` y `D` de
  `Nr·Nz` valores). **Opcionales:** `ciclo`, `t_proceso`, `historia`, `periodo_s`, `degradada`, `causa`, `motivo`, `fuente_T`,
  `ejemplo`, y por cuadro `T_gas`, `factor_h`, `vent_rpm` y `reconstruido`. La app descarta el mensaje completo si no cumple (`errorCampo`).
- **Frecuencia:** al recibir `ver`, la historia completa (`historia: true`); después, con cada paso del gemelo
  (`GATEWAY_ESTIMACION_MS`, 5 s), solo el último cuadro, y a lo más **uno por segundo** por cliente. Si cambia el ciclo de la
  base, vuelve a mandar la historia.
- **Límites** (`CAMPO` en `src/campovivo.js`, ejemplo): ≤ 4 rollos por cuadro, ≤ 12 celdas por lado (el gemelo usa 8 × 8),
  ≤ 96 cuadros por mensaje y en memoria (uno por **media hora** de proceso: dentro del tramo actual se conserva el más reciente;
  el primero se conserva). Una historia de 33 h con 4 rollos pesa ~160 kB (68 cuadros); un incremento, ~3 kB. Con más de 1 MB pendiente hacia
  un cliente el gateway no le manda nada más (igual que el resto del contrato).
- **Degradación** (`degradada` + `causa` + `motivo`; el 3D muestra «Gemelo degradado» y el texto corto de la causa):
  `arranque_caliente` (el gateway empezó con el ciclo en curso: la parte previa es la curva planeada y sus cuadros van con
  `reconstruido`), `sin_T` (sin T de gas medida buena: se mantiene la última), `ventilador_sin_dato` (`vent_rpm` sin calidad
  buena). La app marca además **datos viejos** si no llega un `campo` en 3 × `periodo_s` (mínimo 15 s).
- **Ventilador:** con `vent_rpm` bueno el gemelo usa `h = h_nom · max(piso, min(1, (rpm/rpm_nom)^0.8))` (Dittus–Boelter
  con caudal ∝ rpm; `src/ventilador.js`, la misma función de la planta virtual; `rpm_nom` = 1480 y piso = 0.15 son
  **ejemplo**, en `config/ventilador.json`, ruta con `GATEWAY_VENTILADOR`). Cada cuadro trae el `factor_h` real (4
  decimales) y, opcional, las `vent_rpm` usadas; la app muestra «ventilador detenido: h al 15 % del nominal» cuando el factor
  baja de 0.95. Con la circulación reducida la frontera pasa a `T_campana_int` (`fuente_T` lo dice). Sin la señal, h
  nominal con `T_gas_pv` (física y supuestos en `docs/03_fisica_y_modelo.md` §1).
- **Tiempo del ciclo con el gateway:** el gateway no manda `plan` (inicio del ciclo y de la saturación) y la planta virtual
  sella en tiempo real aunque corra a ×60, así que el tiempo **de proceso** sale de `t_proceso` del gemelo (en `estimacion` y
  `campo`): el reproductor lo sigue y el panel muestra «t proceso» (desde el calentamiento) en vez de «t ciclo» (desde la carga,
  que el gateway no conoce). La columna «t ciclo» de la tabla sigue vacía con el gateway.
- **Proyección sin salto (después de «ahora»):** la app toma el **último cuadro** del campo de cada rollo (el instante «ahora»),
  lo interpola a la rejilla del motor del navegador (8 × 8 → 18 × 18, bilineal entre centros de celda con borde constante: lo
  mismo que la textura LINEAR + CLAMP de la escena; `estadoInicialDe` en `src/campovivo.js`) y corre en el **Web Worker**
  `simular(p, { inicial: { t, T, D } })`: desde ese T por celda y esa dosis acumulada sigue con la **receta planeada** y con el h
  del ventilador del último cuadro (`factor_h`: se supone que el ventilador sigue como está). La caché del worker usa
  `JSON.stringify` de los parámetros **más** el estado inicial. Los cuadros de la proyección empiezan en `t0 = t_proceso` del
  último cuadro. Se recalcula con cada `campo` nuevo (~50 ms por carga de 4 rollos). El salto en «ahora» queda acotado por el
  error de interpolación (cota por celda = |δ²_r T| + max|δ²_z T| vecinas, entre 9; `test/proyeccion.mjs`): con el ventilador
  detenido ~8 °C en las esquinas contra ~125 °C con el modelo desde t = 0. Sin campo del gemelo (demo, repetición, gateway sin
  gemelo o degradado sin campo) la proyección sigue siendo el modelo con la receta desde t = 0, como antes.

## Seguridad y red (planta)

- Ubicar el gateway según el modelo de niveles **ISA-95** (control nivel 1–2, MES nivel 3, corporativo nivel 4) y
  zonas/conductos de **IEC 62443**: el gateway vive en la DMZ industrial y solo lee.
- Sin credenciales en el frontend; el navegador solo habla con el gateway (WSS con certificado interno).

## Presupuestos de rendimiento

- 3D: ≥ 50 fps en una laptop con GPU integrada a 1440×900; la escena se pausa si no está visible.
- Recalcular una carga completa: < 600 ms en el worker; editar un rollo: < 200 ms (caché).
- Planta en vivo: 24 bases × 20 variables a 1 Hz sin bajar de 50 fps; la tabla se repinta a ≤ 2 Hz.
