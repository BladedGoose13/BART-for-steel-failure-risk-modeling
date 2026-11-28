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

## 2026-11-28 — P0.1 Arrastrar del patio a la pila
- No había bug en `Pila`: la ficha del patio quedaba fuera de pantalla (riel con scroll) y el ratón de Playwright no la alcanzaba. Se corrigió la prueba (`scrollIntoViewIfNeeded`). El problema de fondo se resuelve con P0.2 (cero scroll).
- Touch no probado en dispositivo real (usa pointer events y `touch-action: none`). QA: cumple.
- Entorno: Node 22 instalado en `~/.local/node` (hay que agregarlo al PATH).
