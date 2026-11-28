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
// El gateway (fuentes reales) la calcula con la T medida; campos opcionales: "degradada", "motivo", "fuente_T", "ejemplo" y, en el
// rollo 1, "T_carga" y "dif_T_carga" (contraste con el termopar del perfilador). p = media del posterior; p10/p90 = percentiles.

// Alarmas
{ "tipo": "alarma", "base": "B07", "t": "…", "codigo": "SENSOR_CONGELADO", "severidad": "alta",
  "variable": "T_gas_pv", "mensaje": "Sin cambio en 90 s", "activa": true }

{ "tipo": "latido", "t": "…" }
```

## Seguridad y red (planta)

- Ubicar el gateway según el modelo de niveles **ISA-95** (control nivel 1–2, MES nivel 3, corporativo nivel 4) y
  zonas/conductos de **IEC 62443**: el gateway vive en la DMZ industrial y solo lee.
- Sin credenciales en el frontend; el navegador solo habla con el gateway (WSS con certificado interno).

## Presupuestos de rendimiento

- 3D: ≥ 50 fps en una laptop con GPU integrada a 1440×900; la escena se pausa si no está visible.
- Recalcular una carga completa: < 600 ms en el worker; editar un rollo: < 200 ms (caché).
- Planta en vivo: 24 bases × 20 variables a 1 Hz sin bajar de 50 fps; la tabla se repinta a ≤ 2 Hz.
