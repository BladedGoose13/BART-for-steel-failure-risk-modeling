# Gateway de Planta en vivo (Recocido en campana)

Servicio Node.js que lee los sensores del recocido (simulados, OPC UA, MQTT Sparkplug B o PI Web API), los
normaliza (calidad, rango, datos viejos, alarmas con histéresis) y los publica por WebSocket con el contrato de
`docs/02_arquitectura.md`. Además expone el historial por REST.

Todos los valores de configuración y de mapeo de tags en este repositorio son **de ejemplo** (`config/tags.ejemplo.json`):
los nombres reales de los tags de Ternium no se conocen y deben reemplazarse con los de su SCADA o historiador.

## Qué es y qué no es

- **Solo lectura.** El gateway nunca escribe en PLC, SCADA ni historiador: no hay `write`, `call`, `publish` ni
  peticiones HTTP distintas de GET en los conectores reales (lo verifica `test/solo_lectura.test.js`). Los mensajes
  que envía un cliente por WebSocket se ignoran.
- No calcula el modelo de riesgo (vive en el navegador, `src/model.js`), salvo las estimaciones del conector simulado.

## Arquitectura

```
 OPC UA ─┐
 MQTT ───┼─> conector ─> normalizador ─> núcleo (gateway.js) ─┬─> WebSocket (estado_inicial, muestras, ciclo, alarma, latido)
 PI  ────┤   (mapeo de      (calidad,        │                 └─> almacén de historial ─> GET /historial
 simulado┘    tags)          rango, viejo,   │                      memoria (por defecto)
                             alarmas)        │                      o TimescaleDB (GATEWAY_DB_URL)
```

| Archivo | Función |
|---|---|
| `src/conectores/simulado.js` | Planta simulada con el motor térmico del repo (`../src/engine.js`). Predeterminado. |
| `src/conectores/opcua.js` | OPC UA (`node-opcua`): suscripción con monitored items, lectura y calidad del `StatusCode`. |
| `src/conectores/mqtt.js` | MQTT Sparkplug B (`spBv1.0/<grupo>/DDATA/<nodo>/<dispositivo>`), NBIRTH/NDEATH para saber si el nodo vive. |
| `src/conectores/piwebapi.js` | PI Web API: resolución de rutas a WebId con GET y channels por WebSocket (solo recepción). |
| `src/conectores/real.js` | Base común de los reales: mapeo de tags, reconexión con espera exponencial, calidad `bad` al perder el origen. |
| `src/mapeo.js` | Tag del origen -> variable canónica, unidad, factor y offset (°F -> °C). |
| `src/normalizador.js` | Calidad, rango físico, datos sin cambio (> 3× el periodo) y alarmas con histéresis. |
| `src/gateway.js` | Núcleo: no sabe de red; publica mensajes JSON a los suscriptores. |
| `src/servidor.js` | HTTP + WebSocket. Hook `rutas`: `(req, res, ctx) => true | false`. |
| `src/historial.js` | Ruta REST `GET /historial` (solo GET, CORS opcional). |
| `src/almacen.js` | Almacén en memoria (anillo de 20 000 puntos por base y variable). |
| `src/almacen-timescale.js` | Almacén TimescaleDB opcional (escritura por lotes, `pg` se importa solo si se usa). |
| `src/index.js` | Punto de entrada: lee la configuración de las variables de entorno. |

Contrato de mensajes (WebSocket, JSON): resumen y ejemplos en `docs/02_arquitectura.md`, sección *Gateway* y
*Contrato de mensajes*. Mensajes: `estado_inicial` (al conectar y al reconectar), `muestras` (cada ~1 s),
`ciclo` (eventos del ciclo), `estimacion`, `alarma` y `latido`.

## Cómo correrlo

Requiere Node.js 20 o superior (la imagen de Docker usa Node 22).

```bash
cd gateway
npm install
npm start          # http://127.0.0.1:8787 (WebSocket en ws://127.0.0.1:8787; REST en http://127.0.0.1:8787/historial)
npm test           # pruebas node:test (sin red externa; los conectores reales usan servidores locales falsos)
```

### Variables de entorno

Nada de esto tiene credenciales por defecto. Las rutas de certificados son archivos del host.

**Gateway y simulado**

| Variable | Por defecto | Descripción |
|---|---|---|
| `GATEWAY_HOST` | `127.0.0.1` | Interfaz de escucha. Dentro de Docker se usa `0.0.0.0`. |
| `GATEWAY_PORT` | `8787` | Puerto HTTP y WebSocket. |
| `GATEWAY_FUENTE` | `simulado` | `simulado`, `opcua`, `mqtt` o `piwebapi`. |
| `GATEWAY_VELOCIDAD` | `1` | Factor de tiempo del simulado (x60, x600...). |
| `GATEWAY_BASES` | `24` | Número de bases (rollos en el patio) del simulado. |
| `GATEWAY_SEMILLA` | `42` | Semilla del simulado (reproducible). |
| `GATEWAY_TAGS` | `config/tags.ejemplo.json` | Ruta al JSON de mapeo de tags para los conectores reales (EJEMPLO si no se define). |
| `GATEWAY_DB_URL` | (vacía) | Si se define, historial en TimescaleDB (`postgres://usuario:clave@host:5432/historial`). Vacía = memoria. |
| `GATEWAY_CORS_ORIGEN` | (vacía) | Orígenes permitidos para `GET /historial`, separados por comas. Vacía = sin cabeceras CORS. |

**OPC UA** (`GATEWAY_FUENTE=opcua`)

| Variable | Descripción |
|---|---|
| `GATEWAY_OPCUA_ENDPOINT` | Endpoint, p. ej. `opc.tcp://servidor:4840`. Obligatoria si no está en el JSON de tags. |
| `GATEWAY_OPCUA_SEGURIDAD` | Modo de seguridad: `None` (predeterminado), `Sign`, `SignAndEncrypt`. |
| `GATEWAY_OPCUA_POLITICA` | Política de seguridad, p. ej. `Basic256Sha256`. |
| `GATEWAY_OPCUA_USUARIO` / `GATEWAY_OPCUA_CLAVE` | Identidad usuario/contraseña. |
| `GATEWAY_OPCUA_CERT` / `GATEWAY_OPCUA_LLAVE` | Certificado y llave privada del cliente (rutas de archivo). |

**MQTT Sparkplug B** (`GATEWAY_FUENTE=mqtt`)

| Variable | Descripción |
|---|---|
| `GATEWAY_MQTT_URL` | Broker, p. ej. `mqtts://broker:8883`. Obligatoria si no está en el JSON de tags. |
| `GATEWAY_MQTT_USUARIO` / `GATEWAY_MQTT_CLAVE` | Credenciales del broker. |
| `GATEWAY_MQTT_CA` / `GATEWAY_MQTT_CERT` / `GATEWAY_MQTT_LLAVE` | TLS: CA, certificado y llave (rutas de archivo). |
| `GATEWAY_MQTT_CLIENT_ID` | Identificador del cliente (si no, se genera uno aleatorio). |

**PI Web API** (`GATEWAY_FUENTE=piwebapi`)

| Variable | Descripción |
|---|---|
| `GATEWAY_PI_URL` | Raíz de la API, p. ej. `https://servidor-pi/piwebapi`. |
| `GATEWAY_PI_TOKEN` / `GATEWAY_PI_ESQUEMA` | Token (por defecto esquema `Bearer`). Tiene prioridad sobre usuario y clave. |
| `GATEWAY_PI_USUARIO` / `GATEWAY_PI_CLAVE` | Autenticación básica, si no hay token. |
| `GATEWAY_PI_CA` | CA interna (ruta de archivo). |
| `GATEWAY_PI_VERIFICAR_TLS` | `0` desactiva la verificación TLS. **No usar en producción.** |

Los conectores reales toman además de `config/tags.*.json` la sección de su fuente (`opcua`, `mqtt`, `piwebapi`),
y la configuración explícita tiene prioridad.

## Mapeo de tags

`config/tags.ejemplo.json` relaciona cada variable canónica de una base con el tag de cada fuente:

```jsonc
"T_gas_pv_F": { "opcua": "ns=2;s=Recocido.B07.TC_Control.PV_F", "mqtt": "B07/TC_Control/PV_F",
                "piwebapi": "F1DP-EJEMPLO-B07-T_gas_pv_F", "unidad": "°F", "convertirA": "°C", "destino": "T_gas_pv" }
```

- `unidad` es la unidad en origen; `convertirA` (hoy solo `°C`, desde `°F` o `K`) y `destino` (la variable canónica)
  son opcionales; `factor` y `offset` aplican `valor * factor + offset` después de la conversión.
- El archivo lleva `"ejemplo": true`; el gateway avisa al arrancar si usa el mapeo de ejemplo.

## Historial REST

`GET /historial?base=B07&desde=<ISO|ms>&hasta=<ISO|ms>&variable=T_gas_pv&limite=500`

- `base` es obligatoria. `desde`, `hasta`, `variable` y `limite` son opcionales.
- `desde` y `hasta` aceptan milisegundos epoch o texto ISO 8601.
- `limite` devuelve los puntos **más recientes** del rango, en orden cronológico. Por defecto son 1000 y el tope es 5000.
- Respuesta `200`: `{ "base": "B07", "variable": "T_gas_pv", "puntos": [{ "t": "…ISO…", "variable": "T_gas_pv", "v": 676.2, "q": "good" }] }`.
- `400` si falta `base`, si una base o variable tiene caracteres no válidos, si una fecha es inválida, si `desde` es
  posterior a `hasta` o si `limite` no es un entero positivo.
- `405` con cualquier método distinto de GET (`Allow: GET`). El historial no se puede escribir por aquí.

```bash
curl -s 'http://127.0.0.1:8787/historial?base=B07&variable=T_gas_pv&desde=2026-11-28T06:00:00Z&limite=200'
```

CORS: solo si `GATEWAY_CORS_ORIGEN` tiene orígenes. Se refleja el origen de la petición **solo si** está en la lista;
las respuestas llevan `Vary: Origin`. Sin la variable no se envía ninguna cabecera CORS.

## Docker Compose

Desde `gateway/`:

```bash
cp .env.ejemplo .env        # reemplaza TODOS los marcadores CAMBIAR_* antes de usarlo
docker compose up -d --build                       # solo el gateway (historial en memoria)
docker compose --profile historial up -d --build   # gateway + TimescaleDB (historial persistente)
```

- El contexto de build es la **raíz del repo** (el gateway importa `src/` y `config/`). `Dockerfile.dockerignore`
  limita lo que se envía (requiere BuildKit, que es el predeterminado en Docker reciente).
- La imagen es `node:22-alpine`, corre como usuario `node` (no root), con sistema de archivos de solo lectura,
  sin capacidades de Linux y con `no-new-privileges`.
- El puerto del host queda ligado a `127.0.0.1` (`GATEWAY_BIND` y `GATEWAY_PUERTO` lo cambian). Para usarlo desde
  otra máquina pon un proxy inverso TLS delante; no abras el puerto directamente.
- `POSTGRES_PASSWORD` es obligatoria en el archivo (`${POSTGRES_PASSWORD:?…}`), también sin el profile.
- El profile `historial` levanta `timescale/timescaledb:latest-pg16` sin puerto publicado. El esquema
  (`sql/001_lecturas.sql`) se aplica solo en la primera inicialización del volumen `historial`.
  Para usarlo, define `GATEWAY_DB_URL=postgres://<usuario>:<clave>@timescaledb:5432/historial` en `.env`.
- Sin el profile, deja `GATEWAY_DB_URL` vacía: el gateway usa el historial en memoria.

## Seguridad

- El gateway vive en la **DMZ industrial** según ISA-95 (niveles 3.5) y las zonas y conductos de IEC 62443: lee de la
  red de control y sirve a la red corporativa o al navegador. No debe tener acceso de escritura a niveles 1-2.
- Las credenciales van en variables de entorno o en archivos de certificado del host, nunca en el repositorio ni en la
  imagen. `.env` está en `.gitignore`.
- **Pendiente:** autenticación de usuarios con OIDC o Active Directory del directorio de Ternium. Hoy ni el
  WebSocket ni `/historial` piden autenticación.
- **Pendiente:** WSS. El gateway habla HTTP y WS sin TLS. Pon un proxy inverso con TLS (certificado interno) delante,
  restringido a la red del frontend.

## Limitaciones conocidas

- Los conectores reales se probaron contra servidores locales falsos (OPC UA, MQTT y PI Web API), no contra los
  sistemas de Ternium. Los nombres de tags y la configuración son de ejemplo.
- Sin autenticación ni TLS en el propio gateway (ver Seguridad).
- `/historial` no pagina: con `limite` devuelve solo los puntos más recientes; no hay cursor.
- Historial en memoria: solo los últimos 20 000 puntos por base y variable, y se pierde al reiniciar.
- TimescaleDB: la escritura es asíncrona por lotes (si el proceso se cae, se pierden las lecturas del último lote).
  Si la base no responde, se conservan hasta 100 000 lecturas pendientes y después se descartan las más viejas.
  Los valores que no son números se guardan como `NULL` (la calidad sí se guarda). No hay política de retención ni
  compresión configurada.
- La imagen de Docker no se ha construido ni probado con un daemon real en este entorno; el archivo de compose se
  revisó a mano.
- Las estimaciones del gemelo (`tipo: estimacion`) solo las genera el conector simulado; los conectores reales no las calculan.
