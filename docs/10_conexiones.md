# Conexiones: planta, gateway y app

> **Todo lo de este documento es de referencia o EJEMPLO.** La arquitectura de planta de la sección 2 es una propuesta
> de referencia, **no describe equipos ni datos de Ternium**. Los nombres de tags, endpoints y puertos del repositorio
> son de ejemplo (`config/puertos.json` lleva `"ejemplo": true`).

## 1. Tabla de puertos

Fuente: `config/puertos.json`. Las variables de entorno del gateway (`GATEWAY_PORT`, `GATEWAY_INGESTA_PORT`) tienen prioridad.

| Puerto | Protocolo | Quién escucha | Quién conecta | Solo lectura | Nota |
|---|---|---|---|---|---|
| 4840 | OPC UA (`opc.tcp`), seguridad `None` | Planta virtual (`opcua`); en planta real, el servidor OPC UA del PLC/SCADA | Gateway (conector `opcua`, fuente `planta` o `opcua`) | Sí: el gateway solo crea suscripciones (monitored items) | Sin credenciales en la planta virtual. Ver sección 3 para servidores reales. |
| 1883 | MQTT con Sparkplug B | Planta virtual (`mqtt`, grupo `Recocido`); en planta real, el broker del UNS | Gateway (conector `mqtt`); nodos de borde | Sí: el gateway solo se suscribe (sin NCMD, sin publicar) | Sin TLS en la planta virtual. |
| 8883 | MQTT sobre TLS (puerto estándar) | Broker real con TLS (no lo usa la planta virtual) | Gateway con `GATEWAY_MQTT_URL=mqtts://…:8883` | Sí | Requiere CA y, si aplica, certificado de cliente (`GATEWAY_MQTT_CA`, `_CERT`, `_LLAVE`). |
| 8788 | HTTP | Gateway: `POST /ingesta`, `GET /historial`, `GET /salud` | Nodos Wi-Fi (ESP32), la app (historial), operadores (`curl`) | Sí para el gateway: `POST` solo agrega lecturas al gateway | Sin TLS. Token opcional `GATEWAY_INGESTA_TOKEN`; sin token queda abierta. |
| 8787 | WebSocket (`ws://`, JSON) + `GET /salud` | Gateway | App (modo Gateway) | Sí: del cliente solo se atiende `ver` (qué base observa, para el campo 3D); lo demás se ignora | Sin TLS ni autenticación hoy (ver sección 4). |
| 8765 | HTTP (estático) | `npm run serve` | Navegador | Sí | Sirve `dist/index.html` para desarrollo. No es parte del flujo de planta. |
| 443 | HTTPS (PI Web API) | Servidor PI (`https://servidor-pi/piwebapi`) | Gateway (conector `piwebapi`) | Sí: solo GET y canales de recepción | Con CA interna: `GATEWAY_PI_CA`. |

## 2. Cómo funciona en planta (arquitectura de referencia)

Propuesta de arquitectura, **no la de Ternium**. Sigue ISA-95 (niveles) e IEC 62443 (zonas y conductos): el gateway vive
en la DMZ y solo lee; la app solo habla con el gateway.

```mermaid
flowchart LR
  subgraph N12["Niveles 1-2: control"]
    PLC["PLC / lazos de control<br/>termopares de control"]
    SCADA["SCADA / HMI"]
    ANAL["Analizadores<br/>(H2, punto de rocío, O2)"]
  end
  subgraph N3["Nivel 3: adquisición e historiador"]
    PI["Historiador (p. ej. PI)"]
    UNS["Unified Namespace<br/>MQTT + Sparkplug B"]
  end
  PER["Perfilador por radio<br/>(solo pruebas, termopares en la carga)"]
  subgraph DMZ["DMZ (ISA-95 3.5, IEC 62443)"]
    GW["Gateway (solo lectura)<br/>normaliza, alarmas, gemelo"]
  end
  APP["App (navegador)"]
  PLC -- OPC UA --> SCADA
  SCADA -- OPC UA --> PI
  ANAL --> UNS
  PLC -. OPC UA .-> GW
  ANAL -. Sparkplug .-> UNS
  PER -. Sparkplug .-> UNS
  UNS -- "Sparkplug B (suscripción)" --> GW
  PI -- "PI Web API (GET)" --> GW
  GW -- "WebSocket 8787 / HTTP 8788" --> APP
```

Flechas punteadas: lecturas directas (OPC UA al PLC, Sparkplug desde analizadores y perfiladores). El camino preferido del gateway
es el UNS (MQTT Sparkplug B) y PI Web API; OPC UA directo al PLC solo con permiso del área de control.

**Variables canónicas → protocolo en la planta virtual** (`config/tags.planta-virtual.json`, EJEMPLO):

| Variable canónica | Protocolo en la planta virtual | Tag / nodo |
|---|---|---|
| `T_gas_sp`, `T_gas_pv`, `T_campana_int`, `T_calentamiento` | OPC UA | `ns=2;s=Recocido.Bxx.TC_*.SP/PV` |
| `quemadores_pct`, `vent_rpm`, `vent_A`, `presion_campana` | OPC UA | `ns=2;s=Recocido.Bxx.Quemadores.Potencia`, `…Ventilador.Velocidad`, `…Ventilador.Corriente`, `…Campana.Presion` |
| `H2_pct`, `flujo_H2`, `flujo_N2`, `punto_rocio`, `O2_ppm` | MQTT Sparkplug B | `spBv1.0/Recocido/DDATA/Nave1/Bxx`, métricas `Atmosfera/H2`, `Atmosfera/FlujoH2`, `Atmosfera/FlujoN2`, `Atmosfera/PuntoRocio`, `Atmosfera/O2` |
| `campana_calentamiento`, `campana_enfriamiento`, `enfriamiento_agua` | MQTT Sparkplug B | métricas `Estados/CampanaCalentamiento`, `Estados/CampanaEnfriamiento`, `Estados/EnfriamientoAgua` |
| `T_carga` | MQTT Sparkplug B (nodo del perfilador) | `spBv1.0/Recocido/DDATA/Perfilador1/Bxx`, métrica `TC_Carga/PuntoFrio` |
| Metadatos del ciclo (`id`, `receta`, `carga`, eventos) | MQTT Sparkplug B | métricas `Ciclo/Id`, `Ciclo/Receta`, `Ciclo/Carga`, `Ciclo/Evento` (strings JSON) |
| Cualquier variable del esquema (`docs/08_datos.md`, sección 3) | HTTP `POST /ingesta` | nodos simples por Wi-Fi, p. ej. un termopar con ESP32 |

El gateway une las tres vías en un solo flujo; la fuente `planta` abre OPC UA y MQTT a la vez.

## 3. Cómo apuntar a los servidores reales de Ternium

Nada de credenciales en archivos del repositorio: solo variables de entorno (`.env` fuera de git) o rutas a archivos del host.
Las variables salen de `gateway/src/conectores/*.js` y de `gateway/README.md`.

**OPC UA** (`GATEWAY_FUENTE=opcua`)

| Variable | Uso |
|---|---|
| `GATEWAY_OPCUA_ENDPOINT` | Endpoint real, p. ej. `opc.tcp://servidor:4840` (o `endpoint` en el JSON de tags). |
| `GATEWAY_OPCUA_SEGURIDAD` | `None` (predeterminado), `Sign` o `SignAndEncrypt`. Producción: al menos `SignAndEncrypt`. |
| `GATEWAY_OPCUA_POLITICA` | Política de seguridad, p. ej. `Basic256Sha256`. |
| `GATEWAY_OPCUA_CERT` / `GATEWAY_OPCUA_LLAVE` | Certificado y llave del cliente (rutas PEM del host). Hay que confiar el certificado en el servidor. |
| `GATEWAY_OPCUA_USUARIO` / `GATEWAY_OPCUA_CLAVE` | Usuario con permiso **de solo lectura** en los nodos del recocido. Anónimo si no se definen. |

**MQTT / Sparkplug B** (`GATEWAY_FUENTE=mqtt`)

| Variable | Uso |
|---|---|
| `GATEWAY_MQTT_URL` | `mqtts://broker:8883` (TLS). |
| `GATEWAY_MQTT_CA`, `GATEWAY_MQTT_CERT`, `GATEWAY_MQTT_LLAVE` | CA del broker y, si es TLS mutuo, certificado y llave del cliente (rutas PEM). |
| `GATEWAY_MQTT_USUARIO` / `GATEWAY_MQTT_CLAVE` | Credenciales del broker. |
| `GATEWAY_MQTT_CLIENT_ID` | Identificador del cliente (si no, aleatorio). |

En el JSON de tags, la sección `mqtt` lleva `grupo` y `nodo` (p. ej. `"grupo": "Recocido"`, `"nodo": "Nave1"`), y cada variable
`mqtt` es `<dispositivo>/<métrica>`. Los tags reales de Ternium se obtienen de su SCADA o historiador.

**PI Web API** (`GATEWAY_FUENTE=piwebapi`)

| Variable | Uso |
|---|---|
| `GATEWAY_PI_URL` | Raíz de la API, p. ej. `https://servidor-pi/piwebapi`. |
| `GATEWAY_PI_TOKEN` + `GATEWAY_PI_ESQUEMA` | Token; esquema `Bearer` (predeterminado) o `Negotiate`. Tiene prioridad sobre usuario y clave. |
| `GATEWAY_PI_USUARIO` / `GATEWAY_PI_CLAVE` | Autenticación básica, si no hay token. |
| `GATEWAY_PI_CA` | CA interna (ruta PEM). |
| `GATEWAY_PI_VERIFICAR_TLS=0` | Desactiva la verificación TLS. Solo pruebas locales. |

**Mapeo de tags**

- `config/tags.ejemplo.json` (EJEMPLO) y `config/tags.planta-virtual.json` (generado por `tools/planta-virtual/generar_tags.mjs`, no editar a mano).
- Para usar el mapeo real: copia el archivo fuera del repo (o a un archivo ignorado) con los tags de Ternium, marca `"ejemplo"` en
  falso y arranca con `GATEWAY_TAGS=/ruta/al/mapeo.json`. El gateway avisa al arrancar si sigue usando el mapeo de ejemplo.
- **Fuente `planta`** (predeterminada): usa `GATEWAY_PLANTA_HOST` (predeterminado `localhost`) y los puertos de `config/puertos.json`
  (4840 y 1883). Las variables `GATEWAY_OPCUA_ENDPOINT` y `GATEWAY_MQTT_URL` tienen prioridad si se definen.
  `GATEWAY_PLANTA_VELOCIDAD` debe ser `1` con una planta real (x60 solo con la planta virtual).

**Qué falta antes de producción** (tomado de `gateway/README.md`, sección Seguridad y Limitaciones):

- Autenticación de usuarios con OIDC o Active Directory del directorio de Ternium. Hoy ni el WebSocket ni `/historial` piden autenticación.
- WSS: el gateway habla HTTP y WS sin TLS; poner un proxy inverso TLS con certificado interno, restringido a la red del frontend.
- TLS en `POST /ingesta` (hoy el token viaja en claro: red de confianza o proxy TLS).
- Límites de la ingesta: sin límite de frecuencia por nodo.
- Historial: en memoria (20 000 puntos por base y variable) o TimescaleDB (`GATEWAY_DB_URL`); sin política de retención configurada.
- Pruebas contra los servidores reales: los conectores se probaron con servidores locales falsos, no con los sistemas de Ternium.

## 4. Ejemplo del ESP32 (termopar por Wi-Fi)

Archivo: [`gateway/ejemplos/esp32_termopar/esp32_termopar.ino`](../gateway/ejemplos/esp32_termopar/esp32_termopar.ino).
**No se compiló ni se probó en hardware.** Es un ejemplo marcado como tal.

- **Cableado** (pines de ejemplo): MAX31855 por SPI: VIN→3V3, GND→GND, CLK→GPIO 18, DO (MISO)→GPIO 19, CS→GPIO 5. Con MAX6675
  cambia la biblioteca y la lectura (lo indica el propio archivo).
- **Envío:** cada 5 s, `POST http://<IP del gateway>:8788/ingesta` con `Content-Type: application/json` y el cuerpo
  `{"base":"B07","variable":"T_carga","valor":412.5}`. No manda `t`: el gateway pone su hora. Reintenta 3 veces.
- **Token:** `TOKEN` debe coincidir con `GATEWAY_INGESTA_TOKEN` del gateway; vacío si el gateway no lo exige. Se manda como
  `Authorization: Bearer <token>`. El valor real nunca va en el repositorio.
- **Marcadores a reemplazar:** `CAMBIAR_SSID`, `CAMBIAR_CLAVE`, `CAMBIAR_IP_DEL_GATEWAY`, `CAMBIAR_TOKEN`, `CAMBIAR_BASE`.
- **Respuestas del gateway:** `202` aceptado; `400` dato inválido (revisa `BASE` y `VARIABLE`); `401` token; `413`/`415` formato.
- **Límite de la regla de datos viejos:** si el nodo deja de enviar, sus variables pasan a `uncertain` tras 15 s y se activa `SENSOR_CONGELADO`.

Prueba equivalente sin hardware (desde la misma red del gateway):

```bash
curl -i -X POST http://127.0.0.1:8788/ingesta \
  -H 'Content-Type: application/json' \
  -d '{ "base": "B07", "variable": "T_carga", "valor": 412.5 }'
# con token: -H "Authorization: Bearer $TOKEN"
```

## 5. Exponer el broker y la ingesta a la red Wi-Fi desde WSL

> **Hasta donde sabemos; verifica con la versión de Windows y de WSL que tengas.** Los pasos siguientes no se probaron en el
> equipo de la demo.

**Principio:** WSL2 tiene su propia red virtual. Para que un ESP32 (o otra máquina) llegue a 1883 y 8788, el servicio debe
escuchar en `0.0.0.0` y la red debe llegar a WSL.

1. **Modo espejado** (recomendado): en `%USERPROFILE%\.wslconfig` (en Windows, p. ej. `C:\Users\<usuario>\.wslconfig`):

   ```ini
   [wsl2]
   networkingMode=mirrored
   ```

   Después, desde PowerShell: `wsl --shutdown` (aplica el cambio al reabrir WSL).
2. **Servicios en `0.0.0.0`:**
   - planta virtual: `node tools/planta-virtual/index.js --host 0.0.0.0` (o `npm run planta -- --host 0.0.0.0`, que también
     alinea el gateway con `GATEWAY_PLANTA_HOST`);
   - gateway: `GATEWAY_HOST=0.0.0.0` (el predeterminado es `127.0.0.1`).
3. **Firewall de Windows** (PowerShell como administrador): permite 1883 y 8788 y, solo si otra máquina usa la app,
   el 8787:

   ```powershell
   New-NetFirewallRule -DisplayName "Recocido planta 1883 8788" -Direction Inbound -Protocol TCP -LocalPort 1883,8788 -Action Allow
   # solo si otra máquina abre la app contra este gateway:
   New-NetFirewallRule -DisplayName "Recocido gateway 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow
   ```

   Con Hyper-V (WSL2 lo usa) puede hacer falta permitir la entrada en la VM:

   ```powershell
   Set-NetFirewallHyperVVMSetting -Name '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -DefaultInboundAction Allow
   ```

4. **IP del PC en la red Wi-Fi** (la que pondrás en el ESP32 como `CAMBIAR_IP_DEL_GATEWAY`): en Windows, `ipconfig` y busca
   el adaptador Wi-Fi (IPv4). Con el modo espejado, WSL comparte esa IP.
5. **Sin token, la ingesta queda abierta.** Úsala solo en una red de confianza (hotspot propio o VLAN de planta). Si cruza otra red,
   pon un proxy TLS delante (ver sección 3).

**Alternativa sin modo espejado:** `netsh interface portproxy` reenvía desde Windows a la IP interna de WSL (que cambia al
reiniciar):

```powershell
# IP de WSL (dentro de WSL: hostname -I)
netsh interface portproxy add v4tov4 listenport=1883 listenaddress=0.0.0.0 connectport=1883 connectaddress=<IP_WSL>
netsh interface portproxy add v4tov4 listenport=8788 listenaddress=0.0.0.0 connectport=8788 connectaddress=<IP_WSL>
netsh interface portproxy show all
```

## 6. Referencias

| Referencia | Para qué se cita | Lectura realizada |
|---|---|---|
| IBA AG, *Digital process monitoring for batch annealing* (historia de éxito), https://www.iba-ag.com/en/success-stories/digital-process-monitoring-batch-annealing | Caso de referencia citado por el equipo sobre monitoreo digital del recocido en campana. | **No se pudo leer** (HTTP 403). Solo se cita por su tema. |
| USPTO, patente 8 280 531, https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8280531 | Patente citada en el reto; no se resume su contenido. | **No se pudo leer el texto**: el PDF son imágenes escaneadas sin OCR. Solo se cita el número; su contenido no se resume aquí. |
| Eclipse Tahu, *Sparkplug Specification*, https://www.eclipse.org/tahu/spec/sparkplug_spec.pdf | Especificación de Sparkplug B (tópicos, tipos de mensaje y ciclo de vida de nodos y dispositivos). | **No se leyó**: la URL redirige a la página del proyecto (`projects.eclipse.org/projects/iot.tahu`) y no se siguió. Se cita por su tema. |
| HiveMQ, *Smart manufacturing using ISA-95, MQTT, Sparkplug and UNS*, https://hivemq.com/resources/smart-manufacturing-using-isa95-mqtt-sparkplug-and-uns | Marco de arquitectura: ISA-95 + Sparkplug + Unified Namespace; modelo hub-and-spoke, brokers en el borde con bridge a la nube. | **Sí se leyó** (resumen): white paper de un proveedor de brokers, con enfoque comercial en algunas partes. |
