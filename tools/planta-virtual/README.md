# Planta virtual de recocido (EJEMPLO)

Proceso Node que simula **24 bases de recocido en campana** con el motor térmico del repo (`src/engine.js`) y publica
sus datos por **protocolos reales**: un servidor **OPC UA** y un broker **MQTT con Sparkplug B**. Sirve para probar el
gateway (`gateway/`) y la sección *Planta en vivo* sin tocar equipos de Ternium.

> **Todo es EJEMPLO.** Los nombres de tags, rangos, recetas, cargas y fallas son inventados para la demostración; no son
> tags ni datos de Ternium. Es una simulación: no hay hornos detrás. El proceso no se conecta a nada externo y es de
> solo lectura hacia afuera.

## Cómo arrancarlo

```bash
cd tools/planta-virtual && npm install            # una vez
node tools/planta-virtual/index.js                # desde la raíz del repo (o: cd tools/planta-virtual && npm start)
```

- OPC UA: `opc.tcp://localhost:4840` (sin credenciales, seguridad `None`, solo lectura)
- MQTT: `mqtt://127.0.0.1:1883` (Sparkplug B, grupo `Recocido`, nodos `Nave1` y `Perfilador1`)
- Los puertos salen de `config/puertos.json` (única fuente de puertos del repo, marcado `ejemplo`).

### Banderas

| Bandera | Por defecto | Descripción |
|---|---|---|
| `--velocidad N` | 60 | Factor de tiempo simulado. Los **sellos de tiempo publicados son de reloj real** (el ciclo de unas 35 h simuladas dura ~35 min a ×60). |
| `--semilla N` | 42 | Semilla fija: mismas cargas, recetas y ciclos. |
| `--bases N` | 24 | Número de bases. |
| `--host H` | 127.0.0.1 | Interfaz de escucha (MQTT **y** OPC UA). `0.0.0.0` lo abre a la red. |
| `--puerto-opcua P`, `--puerto-mqtt P` | de `config/puertos.json` | Sobrescriben los puertos (las pruebas usan puertos efímeros). |
| `--perfilador B07` | automático | Base del perfilador de termopares (ver abajo). |
| `--falla B07:tipo` | — | Falla desde el arranque; repetible. |
| `--rebirth-cada S` | 30 | Segundos entre NBIRTH/DBIRTH de refresco (0 = nunca). Sirve a un gateway que arranca después. |

### Fallas

Por bandera al arrancar o en vivo por la entrada estándar (`falla B07 ventilador_detenido`):

| Tipo | Efecto |
|---|---|
| `termopar_congelado` | `T_gas_pv` (y `T_campana_int`) dejan de cambiar; la calidad sigue *Good* (el dato solo se queda pegado). |
| `ventilador_detenido` | `vent_rpm` y `vent_A` en 0; *h* = *h*_nom·(rpm/rpm_nom)^0.8 con piso de convección natural (15 % del nominal, **ejemplo**; `config/ventilador.json`, la misma función del gateway): la carga se calienta más lento (el perfilador lo ve) y `T_gas_pv` (gas de retorno, en la base) se acerca a la T de la superficie de la carga; `T_campana_int` sigue regulada. |
| `punto_rocio_alto` | el punto de rocío sube a ≈ −15 °C (sobre −30 °C). |
| `termopar_abierto` | `T_gas_pv` = 1370 °C con calidad *BadSensorFailure* . |
| `h2_bajo` | H₂ en 60 % (horno de H₂ puro) o 1 % (HNx). |

Comandos por stdin: `falla <base> <tipo>`, `limpiar <base> [tipo]`, `listar`, `detener <base>` (DDEATH y calidad *BadOutOfService*),
`iniciar <base>`, `perfilador <base|auto>`, `ayuda`, `salir`. Ctrl+C y SIGTERM también cierran limpio (NDEATH).

## Mapa de nodos OPC UA (control y proceso)

Namespace `urn:ejemplo:recocido:planta-virtual` (índice **2**). Objeto `Recocido` → `B01…B24` → grupo → variable. Todas
`Double`, `CurrentRead`. `sourceTimestamp` de reloj real; `StatusCode`: Good / `UncertainSensorNotAccurate` / `BadSensorFailure`
(`BadOutOfService` si la base está detenida).

| Variable canónica | NodeId (`B07` de ejemplo) | Unidad |
|---|---|---|
| `T_gas_sp` | `ns=2;s=Recocido.B07.TC_Control.SP` | °C |
| `T_gas_pv` | `ns=2;s=Recocido.B07.TC_Control.PV` | °C |
| `T_campana_int` | `ns=2;s=Recocido.B07.TC_Campana.PV` | °C |
| `T_calentamiento` | `ns=2;s=Recocido.B07.TC_Calentamiento.PV` | °C |
| `quemadores_pct` | `ns=2;s=Recocido.B07.Quemadores.Potencia` | % |
| `vent_rpm` | `ns=2;s=Recocido.B07.Ventilador.Velocidad` | rpm |
| `vent_A` | `ns=2;s=Recocido.B07.Ventilador.Corriente` | A |
| `presion_campana` | `ns=2;s=Recocido.B07.Campana.Presion` | mbar |

## Métricas Sparkplug B (grupo `Recocido`)

Tópicos `spBv1.0/Recocido/<NBIRTH|NDEATH>/<nodo>` y `spBv1.0/Recocido/<DBIRTH|DDATA|DDEATH>/<nodo>/<dispositivo>`.
El **dispositivo es la base** (`B01…B24`). Nombre completo para el mapeo del gateway: `<dispositivo>/<métrica>` (p. ej. `B07/Atmosfera/H2`).

**Nodo `Nave1`** (DDATA cada ~1 s reales, todas las métricas; DBIRTH con nombres y alias):

| Métrica | Variable canónica | Tipo |
|---|---|---|
| `Atmosfera/H2` | `H2_pct` | Double (%) |
| `Atmosfera/FlujoH2`, `Atmosfera/FlujoN2` | `flujo_H2`, `flujo_N2` | Double (Nm³/h) |
| `Atmosfera/PuntoRocio` | `punto_rocio` | Double (°C) |
| `Atmosfera/O2` | `O2_ppm` | Double (ppm) |
| `Estados/CampanaCalentamiento`, `Estados/CampanaEnfriamiento` | `campana_calentamiento`, `campana_enfriamiento` | Boolean |
| `Estados/EnfriamientoAgua` | `enfriamiento_agua` | Double (m³/h) |
| `Ciclo/Id`, `Ciclo/Evento`, `Ciclo/Receta`, `Ciclo/Carga` | metadatos del ciclo | String (JSON) |

**Nodo `Perfilador1`** (DDATA cada ~5 s, solo la base que se perfila): `TC_Carga/PuntoFrio` (= variable canónica `T_carga`),
`TC_Carga/Medio`, `TC_Carga/Borde` (estos dos no tienen variable canónica y el gateway los ignora).

**Calidad:** propiedad `Quality` de cada métrica: 192 buena, 64 dudosa, 0 mala (p. ej. los analizadores de atmósfera quedan
*dudosos* hasta media hora después de poner la campana de calentamiento (tras la purga), y toda la base en 0 si se detiene).

**Nacimiento y muerte:** NBIRTH (con `bdSeq` y `Node Control/Rebirth`) al conectar; DBIRTH por base; DDEATH al detener una
base; NDEATH como Last Will y al cerrar limpio. Un `NCMD` con `Node Control/Rebirth = true` (único mensaje que el broker
deja publicar a un externo) repite los nacimientos. Los DDATA llevan nombre **y** alias, para que un lector que llegue tarde
(sin haber visto el DBIRTH) pueda interpretarlos.

### Metadatos del ciclo (strings JSON)

Se publican en DBIRTH, cuando cambia el ciclo (`Id`, `Receta`, `Carga`) y en cada evento (`Evento`):

```jsonc
// Ciclo/Id
"C-2026-11-28-B07"
// Ciclo/Receta
{ "Tsat": 680, "tSat": 14 }
// Ciclo/Carga (rollos por posición, como el evento `ciclo` de docs/02)
[ { "posicion": 1, "rollo": "M123456", "familia": "CS", "espesor": 0.8, "ancho": 1270, "peso": 22, "reduccion": 65, "destino": "general" } ]
// Ciclo/Evento: hora de reloj real; "reconstruido": true solo en el DBIRTH (último evento aproximado según la fase)
{ "evento": "inicio_saturacion", "ciclo": "C-2026-11-28-B07", "base": "B07", "horno": "h2", "fase": "saturacion", "t": "2026-11-28T19:10:00.000Z" }
```

Eventos: `carga_lista · campana_interior_puesta · purga · campana_calentamiento_puesta · inicio_saturacion · fin_saturacion ·
campana_enfriamiento_puesta · fin_ciclo · descarga`. Fases: `carga · calentamiento · saturacion · enfriamiento · descarga`.
La fecha del `Id` sale del reloj **simulado** (a velocidades altas puede adelantarse a la fecha real).

## Perfilador de termopares de prueba

Simula 3 termopares dentro de la carga de **una base a la vez** (rollo de abajo de la pila): punto frío (celda de menor
dosis), medio (centro del rollo) y borde (esquina exterior de arriba). La T sale del motor r–z incremental (`crearGemelo`)
alimentado con la curva del gas del ciclo, más ruido de 0.5 °C. Es un nodo de borde aparte (`Perfilador1`) a 5 s.
Con `--perfilador B07` la base es fija (el dispositivo vive mientras el ciclo esté en calentamiento, saturación o enfriamiento);
sin la bandera elige una base en saturación (o calentamiento) y salta a otra cuando termina.

## Gateway y archivos de configuración

- `config/puertos.json`: puertos del repo (`opcua 4840, mqtt 1883, mqttTls 8883, ingesta 8788, websocket 8787, app 8765, pi 443`). `mqttTls` no se usa aquí: el broker no tiene TLS.
- `config/tags.planta-virtual.json`: mapeo para el gateway (24 bases; por variable el campo `opcua` **o** `mqtt`), generado con
  `node tools/planta-virtual/generar_tags.mjs` y marcado `"ejemplo": true, "planta_virtual": true`. Una prueba verifica que está al día.

```bash
# Terminal 1
node tools/planta-virtual/index.js --velocidad 600
# Terminal 2 (OPC UA: control y proceso)            # y por separado (MQTT: atmósfera, estados, T_carga)
cd gateway && GATEWAY_FUENTE=opcua GATEWAY_TAGS=../config/tags.planta-virtual.json npm start
cd gateway && GATEWAY_FUENTE=mqtt  GATEWAY_TAGS=../config/tags.planta-virtual.json npm start
```

**Verificado** (con los conectores `opcua` y `mqtt` por separado; con la fuente `planta` llegan juntos): con `opcua` el gateway conecta y envía `muestras` de `T_gas_sp, T_gas_pv,
T_campana_int, T_calentamiento, quemadores_pct, vent_rpm, vent_A, presion_campana`; con `mqtt`, de `H2_pct, flujo_H2, flujo_N2,
punto_rocio, O2_ppm, campana_calentamiento, campana_enfriamiento, enfriamiento_agua, T_carga`. Cada variable va por un solo
protocolo, así que **cada fuente por separado muestra solo su mitad**; la fuente `planta` del gateway abre las dos a la vez.

Cómo lo resuelve el gateway (parte 2, ya hecho):

- **Fuente `planta`** (`GATEWAY_FUENTE=planta`, la predeterminada de `npm start` en `gateway/`): abre OPC UA y MQTT a la vez, así que llegan las 17 variables.
- El conector MQTT ahora traduce `Ciclo/*`: eventos `ciclo` del contrato y `ciclo` en el `estado_inicial` (un `Ciclo/Evento` con `reconstruido: true` solo fija la fase).
- Los ceros exactos de `quemadores_pct`, `vent_A`, `flujo_N2`, `flujo_H2` y `enfriamiento_agua` ya no son `SENSOR_CONGELADO`.
- `termopar_congelado` -> `SENSOR_CONGELADO` de `T_gas_pv` (tarda ~15 s); `ventilador_detenido` -> `VENTILADOR_DETENIDO`; `punto_rocio_alto` -> `ATMOSFERA` (`punto_rocio`).
- El gateway calcula `estimacion` con la T medida; debe saber la velocidad de la planta: `GATEWAY_PLANTA_VELOCIDAD` (60 por defecto, igual que `--velocidad`).

## Pruebas

```bash
cd tools/planta-virtual && node --test      # 24 pruebas, ~19 s, puertos efímeros, sin procesos colgados
```

## Límites

- Simulación: fórmulas de quemadores, corriente, presión, flujos, O₂ y agua son ilustrativas (ver `src/fisica.js`).
- Física térmica real solo para la T del gas y la carga (motor r–z de `src/engine.js`); no modela retroalimentación del lazo de control.
- Sin seguridad: OPC UA con política `None` y MQTT sin credenciales ni TLS. Por eso escucha en 127.0.0.1 por defecto.
  Pasar `--host 0.0.0.0` solo en una red de pruebas.
- Los clientes no pueden escribir nodos OPC UA ni publicar en MQTT (salvo el NCMD de rebirth).
- Reutiliza `ConectorSimulado` del gateway leyendo su estado interno (`_bases`) para ciclos y parámetros del motor.
