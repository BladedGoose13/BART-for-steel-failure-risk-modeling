# Bitácora

Una entrada por tarea: fecha y hora, tarea del backlog, qué cambió, decisiones y supuestos, pruebas, pendientes.

## 2026-11-28 — v0.3 (punto de partida)

- Vista Horno 3D (WebGL2 propio): carga de hasta 4 rollos con arrastrar y soltar, 3 tipos de horno de ejemplo,
  campanas, gases y animación del ciclo. Dashboard con t*, costo, riesgo, propiedades, ciclo, dosis y dos tablas.
- Motor con h por cara según la posición en la pila; worker con caché por rollo; barrido 2–40 h.
- El dominio del modelo pasó de horas a dosis del punto frío (como en el notebook).
- Comentarios del usuario después de ver v0.3: compactar la tabla termofísica; gráficas más contundentes; sin scroll
  dentro de las pestañas, con un menú lateral que despliegue todo; nueva sección tipo Excel conectada en tiempo
  real a los sensores de Ternium, con fallas y riesgos en vivo; arquitectura lista para tiempo real.
- Problemas conocidos: ver `docs/06_backlog.md`.

<!-- La sesión de la noche escribe debajo de esta línea -->

## 2026-11-28 — P1.1 Gateway on-prem de ejemplo (`gateway/`)

- **Qué cambió** (rama `worktree-gateway`, sin push; 3 partes, cada una con QA y veredicto PASA):
  1. Núcleo: servidor WebSocket con el contrato de `docs/02` (`estado_inicial`, `muestras`, `ciclo`, `estimacion`, `alarma`, `latido`), conector simulado que reusa `src/engine.js` y `src/furnace.js` (24 bases, semilla fija, fallas inyectadas), mapeo de tags (°F→°C), normalizador con datos viejos (>3× periodo), fuera de rango y desviación de consigna. 19 pruebas.
  2. Conectores OPC UA (node-opcua, monitored items), MQTT Sparkplug B y PI Web API (channels), solo lectura, probados contra servidores locales falsos; el mapeo ya está en el camino de ejecución. 38 pruebas.
  3. REST `GET /historial`, almacén TimescaleDB opcional (`GATEWAY_DB_URL`), `Dockerfile`, `docker-compose.yml` (TimescaleDB bajo profile `historial`) y `gateway/README.md`. 56 pruebas.
- **Supuestos** (todos de ejemplo y configurables): umbrales de alarma, rpm nominal 1480, H₂ mínimo por horno, rocío máximo −30 °C, tags de `config/tags.ejemplo.json` (se agregó `"ejemplo": true` y campos `mqtt`/`piwebapi`, retrocompatibles). Un termopar abierto se simula como 1370 °C marcado `bad` por rango.
- **Decisiones:** el simulador usa reloj inyectable; `estado_inicial` lleva campos opcionales `nave` y `alarmas`; el servidor escucha en 127.0.0.1 por defecto e ignora todo mensaje del cliente.
- **Incidencia:** la parte 2 se cortó por el límite de uso de la cuenta; su trabajo ya estaba en commits y se verificó con las pruebas y un QA aparte.
- **Pendiente / limitaciones:**
  - La estimación del gemelo del gateway usa la curva planeada, no la T medida, y `p/p10/p90` salen `null` (el riesgo vive en el navegador).
  - No hay OIDC/AD ni WSS: usar proxy inverso TLS.
  - Docker no está instalado aquí: imagen y compose sin construir.
  - Los conectores reales no se han probado contra equipos de Ternium.
  - El historial no pagina ni tiene retención.
  - `package-lock.json` de la raíz del repo sigue sin rastrear (no se tocó).
  - No se ejecutaron `npm run build`/`test:e2e` del frontend: no se modificó nada fuera de `gateway/` y `config/`.
