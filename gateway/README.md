# Gateway de Planta en vivo (Recocido en campana)

Servicio Node.js que lee los sensores del recocido (planta virtual, simulados, OPC UA, MQTT Sparkplug B o PI Web API), los
normaliza (calidad, rango, datos viejos, alarmas con histéresis) y los publica por WebSocket con el contrato de
`docs/02_arquitectura.md`. Además calcula el gemelo digital con la temperatura medida (riesgo por rollo), recibe
lecturas de nodos simples por Wi-Fi (`POST /ingesta`) y expone el historial por REST.

Todos los valores de configuración y de mapeo de tags en este repositorio son **de ejemplo** (`config/tags.ejemplo.json`):
los nombres reales de los tags de Ternium no se conocen y deben reemplazarse con los de su SCADA o historiador.

## Qué es y qué no es

- **Solo lectura.** El gateway nunca escribe en PLC, SCADA ni historiador: no hay `write`, `call`, `publish` ni
  peticiones HTTP distintas de GET en los conectores reales (lo verifica `test/solo_lectura.test.js`). De los mensajes
  que envía un cliente por WebSocket solo se atiende `{ "tipo": "ver", "base" }` (qué base observa la app, para mandarle el
  campo del gemelo de esa base: `docs/02_arquitectura.md`, «Campo del gemelo»); todo lo demás se ignora.
- La ingesta (`POST /ingesta`) solo **agrega** lecturas al gateway; nunca escribe en PLC, SCADA ni historiador.
- El riesgo (`p`, `p10`, `p90`) lo calcula el gemelo del gateway con el **mismo** modelo de propiedades que la app
  (`src/model.js`), que es de **demostración** (JMAK): ver la sección *Gemelo digital*.

## Arquitectura

```
 OPC UA ─┐
 MQTT ───┤                                                    ┌─> WebSocket :8787 (estado_inicial, muestras, ciclo,
 PI  ────┼─> conector ─> normalizador ─> núcleo (gateway.js) ─┤                    estimacion, alarma, latido)
 planta ─┤   (mapeo de    (calidad, rango,        ▲           └─> almacén de historial ─> GET /historial :8788
 simulado┘    tags)        viejo, alarmas)        │               memoria (por defecto) o TimescaleDB (GATEWAY_DB_URL)
                                                  ├── POST /ingesta :8788 (nodos Wi-Fi)
   planta = OPC UA + MQTT a la vez                └── gemelo: motor r–z con la T medida + modelo -> estimacion
                                                       y `campo` (rejilla r–z) solo para la base que la app observa
```

| Archivo | Función |
|---|---|
| `src/conectores/planta.js` | Fuente `planta` (predeterminada): abre `opcua.js` y `mqtt.js` a la vez contra la planta virtual y mezcla su flujo. |
| `src/conectores/simulado.js` | Planta simulada con el motor térmico del repo (`../src/engine.js`). `GATEWAY_FUENTE=simulado`. |
| `src/conectores/opcua.js` | OPC UA (`node-opcua`): suscripción con monitored items, lectura y calidad del `StatusCode`. |
| `src/conectores/mqtt.js` | MQTT Sparkplug B (`spBv1.0/<grupo>/DDATA/<nodo>/<dispositivo>`), NBIRTH/NDEATH para saber si el nodo vive; metadatos del ciclo (`Ciclo/*`). |
| `src/conectores/piwebapi.js` | PI Web API: resolución de rutas a WebId con GET y channels por WebSocket (solo recepción). |
| `src/conectores/real.js` | Base común de los reales: mapeo de tags, reconexión con espera exponencial, calidad `bad` al perder el origen. |
| `src/mapeo.js` | Tag del origen -> variable canónica, unidad, factor y offset (°F -> °C). |
| `src/normalizador.js` | Calidad, rango físico, datos sin cambio (> 3× el periodo) y alarmas con histéresis. |
| `src/gateway.js` | Núcleo: no sabe de red; publica mensajes JSON a los suscriptores. |
| `src/servidor.js` | Dos servidores: WebSocket (8787) y HTTP sin WebSocket (8788). Hook `rutas`: `(req, res, ctx) => true | false`. |
| `src/historial.js` | Ruta REST `GET /historial` (solo GET, CORS opcional), en el puerto de ingesta. |
| `src/ingesta.js` | Ruta `POST /ingesta` para nodos Wi-Fi (validación estricta, token opcional). |
| `src/gemelo.js` | Gemelo digital: motor r–z con la T medida + modelo de propiedades (`p`, `p10`, `p90`). |
| `src/puertos.js` | Lee `config/puertos.json` (única fuente de puertos); las variables de entorno tienen prioridad. |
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
npm start          # fuente `planta`: WebSocket en ws://127.0.0.1:8787; ingesta e historial en http://127.0.0.1:8788
npm test           # pruebas node:test (sin red externa; usan servidores falsos o la planta virtual con puertos efímeros)
```

Con la fuente predeterminada (`planta`) primero hay que arrancar la planta virtual (`node tools/planta-virtual/index.js`,
desde la raíz del repo; OPC UA 4840 y MQTT 1883). Sin planta, el gateway arranca igual: reintenta con espera
exponencial y mientras tanto las variables de la fuente caída salen con calidad `bad`. Para la planta simulada interna:
`GATEWAY_FUENTE=simulado npm start`.

### Variables de entorno

Nada de esto tiene credenciales por defecto. Las rutas de certificados son archivos del host.

**Gateway y simulado**

| Variable | Por defecto | Descripción |
|---|---|---|
| `GATEWAY_HOST` | `127.0.0.1` | Interfaz de escucha. Dentro de Docker se usa `0.0.0.0`. |
| `GATEWAY_PORT` | `8787` (`websocket` de `config/puertos.json`) | Puerto del WebSocket hacia la app. |
| `GATEWAY_INGESTA_PORT` | `8788` (`ingesta` de `config/puertos.json`) | Puerto de `POST /ingesta`, `GET /historial` y `GET /salud`. |
| `GATEWAY_FUENTE` | `planta` | `planta`, `simulado`, `opcua`, `mqtt` o `piwebapi`. |
| `GATEWAY_VELOCIDAD` | `1` | Factor de tiempo del simulado (x60, x600...). Solo aplica a `simulado`; con otras fuentes se usa x1. |
| `GATEWAY_BASES` | `24` | Número de bases (rollos en el patio) del simulado. |
| `GATEWAY_SEMILLA` | `42` | Semilla del simulado (reproducible). |
| `GATEWAY_TAGS` | `config/tags.ejemplo.json` (`config/tags.planta-virtual.json` con `planta`) | Ruta al JSON de mapeo de tags para los conectores reales (EJEMPLO si no se define). |
| `GATEWAY_INGESTA_TOKEN` | (vacía) | Token OPCIONAL de `POST /ingesta` (`Authorization: Bearer ...`). Vacía = ingesta abierta. |
| `GATEWAY_REFRESCO_MS` | `5000` (`0` en `simulado`) | Cada cuántos ms se reenvían en `muestras` los valores sin cambio (OPC UA solo reporta cambios). `0` lo apaga. |
| `GATEWAY_DB_URL` | (vacía) | Si se define, historial en TimescaleDB (`postgres://usuario:clave@host:5432/historial`). Vacía = memoria. |
| `GATEWAY_CORS_ORIGEN` | (vacía) | Orígenes permitidos para `GET /historial` (puerto 8788), separados por comas. Para que la app (`http://localhost:8765`) lea el historial: `GATEWAY_CORS_ORIGEN=http://localhost:8765`. Vacía = sin cabeceras CORS. |

**Fuente `planta` y gemelo** (solo con fuentes reales)

| Variable | Por defecto | Descripción |
|---|---|---|
| `GATEWAY_PLANTA_HOST` | `localhost` | Host de la planta virtual; los puertos salen de `config/puertos.json` (`opcua` 4840, `mqtt` 1883). |
| `GATEWAY_PLANTA_VELOCIDAD` | `60` | Factor de tiempo de la planta que ve el gemelo. **Debe coincidir** con `--velocidad` de la planta virtual (x60 por defecto); con una planta real es `1`. |
| `GATEWAY_GEMELO` | `1` | `0` apaga el gemelo (no hay `estimacion`). |
| `GATEWAY_GEMELO_T` | `T_gas_pv` | Variable de la frontera del motor: `T_gas_pv` o `T_campana_int`. Si la elegida no es buena se usa la otra. |
| `GATEWAY_ESTIMACION_MS` | `5000` (`60000` en `simulado`) | Periodo de los mensajes `estimacion`. |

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

## Fuente `planta` (OPC UA + MQTT de la planta virtual)

`GATEWAY_FUENTE=planta` (predeterminada) abre a la vez el conector OPC UA (control y proceso: `T_gas_sp`, `T_gas_pv`,
`T_campana_int`, `T_calentamiento`, `quemadores_pct`, `vent_rpm`, `vent_A`, `presion_campana`) y el MQTT Sparkplug B
(atmósfera, estados, `T_carga` del perfilador y los metadatos del ciclo) con `config/tags.planta-virtual.json`
(EJEMPLO), y mezcla las dos en un solo flujo. Son las 17 variables del esquema canónico.

- **Endpoints:** variables de entorno existentes (`GATEWAY_OPCUA_ENDPOINT`, `GATEWAY_MQTT_URL`) > configuración explícita >
  `config/puertos.json` con el host de `GATEWAY_PLANTA_HOST` (solo si el archivo de tags es de la planta virtual o no
  trae endpoint) > sección del archivo de tags.
- **Una fuente cae, la otra sigue.** Cada conector reconecta solo (espera exponencial); mientras tanto sus variables salen con
  calidad `bad`. `GET /salud` muestra `fuentes: { opcua: { conectado }, mqtt: { conectado } }`. `T_carga` (solo existe en la
  base que se perfila) no se marca `bad` en todas las bases.
- **Solo lectura estricta:** únicamente suscripciones (OPC UA *monitored items*, MQTT `subscribe`). El conector MQTT no publica
  nada, ni siquiera un NCMD de *rebirth*; por eso el ciclo de una base se conoce cuando llega su DBIRTH (la planta virtual lo
  repite cada 30 s). `test/solo_lectura.test.js` audita `planta.js`, `opcua.js`, `mqtt.js` y `piwebapi.js`.
- **Metadatos del ciclo por MQTT** (métricas string JSON de cada dispositivo/base: `Ciclo/Id`, `Ciclo/Receta`, `Ciclo/Carga`,
  `Ciclo/Evento`). El conector emite los eventos `ciclo` del contrato (con `fase`, `receta` y `carga`) y rellena `ciclo` en
  `estado_inicial` con el mismo formato que el simulado: `{ id, fase, inicio, receta, carga, t_horas }` (`inicio` y `t_horas`
  son `null` si el gateway llegó con el ciclo ya en curso). Un `Ciclo/Evento` con `reconstruido: true` (DBIRTH de un ciclo
  en curso) solo fija la fase y el horno: no genera un evento nuevo. Un evento que llega antes que la receta y la carga de su
  ciclo espera al DBIRTH (hasta 35 s) y entonces sale completo.
- **Datos viejos:** OPC UA solo reporta cambios y llega con ~2.7 s de retraso; por eso aquí el periodo esperado es de 5 s
  y un valor que no cambia en 15 s es `SENSOR_CONGELADO` (`T_gas_pv` pegado, p. ej. la falla `termopar_congelado`).
  Quedan exentos los ceros legítimos (`quemadores_pct`, `vent_rpm`, `vent_A`, `flujo_H2`, `flujo_N2`, `enfriamiento_agua`,
  `H2_pct` antes de la purga), las consignas y las booleanas de campanas. Los valores sin cambio se reenvían en `muestras`
  cada 5 s (`GATEWAY_REFRESCO_MS`) con su calidad vigente.
- **Alarmas con las fallas de la planta virtual:** `termopar_congelado` -> `SENSOR_CONGELADO` (`T_gas_pv`),
  `ventilador_detenido` -> `VENTILADOR_DETENIDO`, `punto_rocio_alto` -> `ATMOSFERA` (`punto_rocio`). Las dos últimas
  requieren conocer la fase del ciclo (campana puesta), por eso dependen de los metadatos del ciclo.

```bash
# Terminal 1 (raíz del repo)                              # Terminal 2
node tools/planta-virtual/index.js                       cd gateway && npm start
```

## Ingesta HTTP (`POST /ingesta`)

Para nodos simples por Wi-Fi (p. ej. un ESP32 con un termopar). Puerto `ingesta` (8788). El gateway solo **agrega** lo que
recibe; nunca escribe en PLC/SCADA. Las lecturas pasan por el mismo normalizador (calidad, rango físico, datos viejos,
alarmas) y el mismo almacén de historial que las de los conectores, con origen `ingesta` (el historial en memoria las
devuelve con `"o": "ingesta"`; TimescaleDB no guarda el origen).

```bash
curl -i -X POST http://127.0.0.1:8788/ingesta \
  -H 'Content-Type: application/json' \
  -d '{ "base": "B07", "variable": "T_carga", "valor": 412.5, "t": "2026-11-28T09:00:05Z" }'
# con token (si el gateway tiene GATEWAY_INGESTA_TOKEN): -H "Authorization: Bearer $TOKEN"
# varias lecturas: -d '[ { "base": "B07", "variable": "T_carga", "valor": 412.5 }, { "base": "B07", "variable": "T_calentamiento", "valor": 530 } ]'
```

| Campo | Regla |
|---|---|
| `base` | Obligatoria. Formato `B07` y presente en el mapeo del gateway. |
| `variable` | Obligatoria. Del esquema canónico (`docs/08_datos.md`, sección 3). |
| `valor` | Obligatorio. Número finito; `true`/`false` en `campana_calentamiento` y `campana_enfriamiento`. |
| `t` | Opcional. ISO 8601 (con `Z`) o ms epoch; por defecto la hora del gateway. Se rechaza más de 5 min al futuro o 24 h al pasado (ejemplo). |
| `calidad` | Opcional. `good` (por defecto), `uncertain` o `bad`. |

Cualquier otro campo se rechaza. El cuerpo puede ser un objeto o un arreglo (hasta 100); si una lectura es inválida no se
acepta **ninguna** del arreglo y la respuesta indica su `indice`.

| Respuesta | Cuándo |
|---|---|
| `202 { "aceptadas": n }` | Todas las lecturas válidas. |
| `400 { "error": "...", "indice"?: i }` | JSON inválido, arreglo vacío o con más de 100, o una lectura inválida. |
| `401` | Hay token configurado y falta o es incorrecto (`WWW-Authenticate: Bearer`). |
| `405` | Método distinto de POST (`Allow: POST`). |
| `413` | Cuerpo mayor de 16 KB. |
| `415` | `Content-Type` distinto de `application/json`. |

- **Token opcional:** `GATEWAY_INGESTA_TOKEN` exige `Authorization: Bearer <token>` (comparación en tiempo constante). **Si la
  variable no está definida, la ingesta queda abierta.** Hoy no hay TLS: el token viaja en texto claro, así que usa la
  ingesta **solo en una red de confianza** (VLAN de planta o Wi-Fi aislado) y pon un proxy inverso TLS si cruza otra red.
  Nunca pongas un token en el repositorio. Para que los nodos lleguen, el gateway debe escuchar en la red (`GATEWAY_HOST=0.0.0.0`).
- **Si un nodo deja de enviar**, sus variables caen por la regla de datos viejos: sin cambio en 15 s (3 x 5 s) pasan a
  calidad `uncertain` y se activa `SENSOR_CONGELADO`. Un termopar con poca resolución que repita la misma lectura más de
  15 s también se marcará (es el comportamiento esperado de un dato pegado).
- **Ejemplo de ESP32** con termopar (MAX31855 por SPI, Wi-Fi y `HTTPClient`, envío cada 5 s con reintentos):
  [`ejemplos/esp32_termopar/esp32_termopar.ino`](ejemplos/esp32_termopar/esp32_termopar.ino). SSID, clave, IP del gateway,
  token y base son marcadores `CAMBIAR_*`; no pongas valores reales en un repositorio.

## Gemelo digital (`estimacion`)

Con una fuente real el gateway corre, por cada base con ciclo activo, el motor térmico r–z del repo (`src/engine.js`, malla
8 x 8) usando la **temperatura medida** como condición de frontera (`T_gas_pv`; si no es buena, `T_campana_int`). Con la
dosis Arrhenius del punto frío de cada rollo calcula, con `evaluar()` de `src/model.js` (el mismo que la app, así los números
coinciden), la probabilidad `p` de salir de especificación (media del posterior) y los percentiles `p10` y `p90`. Cada ~5 s
publica:

```jsonc
{ "tipo": "estimacion", "base": "B07", "t": "…", "degradada": false, "motivo": null, "fuente_T": "T_gas_pv", "ejemplo": true,
  "rollos": [ { "posicion": 1, "T_frio": 641.2, "dosis": 0.62, "dosis_req": 0.5, "eta_dosis": "…",
                "p": 0.004, "p10": 0.001, "p90": 0.011, "T_carga": 639.8, "dif_T_carga": 1.4 } ] }
```

- La receta y la carga salen de los metadatos del ciclo (sin ellos no hay estimación). El diámetro del ojo no viaja en el
  ciclo: se toma del patio de ejemplo si el rollo coincide, o 508 mm.
- `degradada: true` (con `motivo`) cuando no hay una medida buena de la T del gas (se mantiene el último valor) o cuando el
  gateway llegó con el ciclo ya en curso (**arranque en caliente**: la historia anterior se reconstruye con la curva
  planeada; en saturación se supone que acaba de empezar, así que la dosis queda subestimada y el riesgo, sobrestimado).
- `T_carga` y `dif_T_carga` (rollo 1) aparecen si el perfilador mide esa base: es un contraste con el termopar de prueba; no
  corrige el motor (no hay asimilación de datos todavía).
- `p` es la **media** del posterior: con un posterior muy sesgado (p cerca de 0 o de 1) puede quedar fuera de
  `[p10, p90]`; siempre vale `0 ≤ p10 ≤ p90 ≤ 1`.
- **El tiempo de planta:** el motor avanza con `GATEWAY_PLANTA_VELOCIDAD` (60 por defecto, igual que la planta virtual;
  1 para una planta real). Si no coincide con la planta, las dosis salen mal.
- **⚠ EJEMPLO / DEMOSTRACIÓN:** el modelo de propiedades de `src/model.js` es el JMAK de demostración (no el BART del
  notebook), y las especificaciones por destino y los costos son de ejemplo. Los valores de `p` no son de Ternium.
- Con `GATEWAY_FUENTE=simulado` las estimaciones siguen siendo las del conector simulado (curva planeada, `p` nulo).

## Puertos

Todos salen de `config/puertos.json` (EJEMPLO, única fuente en el repositorio); las variables de entorno tienen prioridad.

| Servicio | Puerto | Archivo / variable |
|---|---|---|
| WebSocket hacia la app | 8787 | `websocket` / `GATEWAY_PORT` |
| Ingesta e historial HTTP | 8788 | `ingesta` / `GATEWAY_INGESTA_PORT` |
| OPC UA de la planta virtual | 4840 | `opcua` (o `GATEWAY_OPCUA_ENDPOINT`) |
| MQTT de la planta virtual | 1883 | `mqtt` (o `GATEWAY_MQTT_URL`) |
| App (servidor estático) | 8765 | `app` |

Los dos servidores del gateway son independientes: `/historial` e `/ingesta` solo existen en el 8788 (en el 8787 dan 404);
ambos atienden `GET /salud`.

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

`GET http://<gateway>:8788/historial?base=B07&desde=<ISO|ms>&hasta=<ISO|ms>&variable=T_gas_pv&limite=500`

- `base` es obligatoria. `desde`, `hasta`, `variable` y `limite` son opcionales.
- `desde` y `hasta` aceptan milisegundos epoch o texto ISO 8601.
- `limite` devuelve los puntos **más recientes** del rango, en orden cronológico. Por defecto son 1000 y el tope es 5000.
- Respuesta `200`: `{ "base": "B07", "variable": "T_gas_pv", "puntos": [{ "t": "…ISO…", "variable": "T_gas_pv", "v": 676.2, "q": "good" }] }`
  (`"o": "ingesta"` en los puntos que llegaron por `POST /ingesta`, solo con el historial en memoria).
- `400` si falta `base`, si una base o variable tiene caracteres no válidos, si una fecha es inválida, si `desde` es
  posterior a `hasta` o si `limite` no es un entero positivo.
- `405` con cualquier método distinto de GET (`Allow: GET`). El historial no se puede escribir por aquí.

```bash
curl -s 'http://127.0.0.1:8788/historial?base=B07&variable=T_gas_pv&desde=2026-11-28T06:00:00Z&limite=200'
```

CORS: solo si `GATEWAY_CORS_ORIGEN` tiene orígenes (la app corre en el puerto 8765 y el historial en el 8788: son orígenes
distintos, así que hay que configurarlo). Se refleja el origen de la petición **solo si** está en la lista;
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
- Se publican dos puertos, ambos ligados a `127.0.0.1` (`GATEWAY_BIND`, `GATEWAY_PUERTO` para el 8787 y `GATEWAY_INGESTA_PUERTO` para el 8788 los cambian). Para usarlo desde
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
  WebSocket ni `/historial` piden autenticación; `POST /ingesta` solo tiene el token opcional (sin TLS: red de confianza).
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
- El gemelo no asimila datos (no corrige el estado con `T_carga`), reconstruye con la curva planeada si llega con el ciclo en
  curso y usa un modelo de propiedades de demostración. `plan` (horas planeadas del ciclo) no se envía: la app no puede calcular
  la ETA tardía con el gateway.
- El conector MQTT nunca pide *rebirth* (no publica): el ciclo de una base se conoce al llegar su DBIRTH o un cambio de ciclo.
- La ingesta no tiene límite de frecuencia por nodo ni TLS.
