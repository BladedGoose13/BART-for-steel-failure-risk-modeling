# Prompt para la sesión de la noche (pégalo en Claude Code)

> Copia todo lo que está dentro del bloque y pégalo como primer mensaje en Claude Code, abierto en la raíz del repo.

```
Vas a trabajar solo toda la noche en este repo. Nadie va a contestar preguntas: decide lo razonable,
anótalo en docs/BITACORA.md y sigue.

1. Lee CLAUDE.md completo y después docs/01_producto.md, docs/04_diseno.md, docs/05_planta_en_vivo.md
   y docs/06_backlog.md. Consulta docs/02, docs/03, docs/07 y docs/08 cuando una tarea lo pida.
2. Si la carpeta no es un repo de git, haz git init y un commit inicial. Crea la rama noche/AAAA-MM-DD. Corre npm install, npm run build, npm test y npm run test:e2e para
   conocer el punto de partida (el e2e tiene una falla conocida: arrastrar del patio a la pila).
3. Haz las tareas de docs/06_backlog.md en orden (P0 primero). Para cada tarea:
   - plan corto en la bitácora,
   - implementación en commits pequeños,
   - npm run build + npm test + npm run test:e2e,
   - revisa las capturas de test/capturas/ a 1440×900, 1280×720 y 390×844 (léelas como imágenes),
   - marca la tarea como hecha en el backlog y anota decisiones en la bitácora.
4. Reglas duras: interfaz en español (es-MX); sin scroll dentro de las vistas en escritorio (menú lateral que
   despliega todo); paleta Ternium en modo oscuro sin blanco puro; no dibujes el logo de Ternium (usa el
   espacio para ternium-logo.svg); no inventes datos de Ternium (todo supuesto se marca como ejemplo);
   lo que no suma resta; el build nunca queda roto.
5. Si te quedas sin tareas P0/P1, sigue con P2. Si algo te bloquea más de 30 minutos, documenta el bloqueo
   y pasa a la siguiente.
6. Al terminar: actualiza README.md, deja capturas finales en docs/capturas/, y escribe al final de
   docs/BITACORA.md un resumen: qué quedó, qué falta, riesgos y próximos pasos.
```

## Hitos sugeridos (para revisar en la mañana)

1. Navegación con menú lateral y vistas sin scroll (Horno y Dashboard).
2. Bug de arrastrar del patio corregido, móvil sin traslapes.
3. Dashboard rediseñado: gráficas más contundentes, tabla termofísica compacta.
4. Capa de fuentes de datos + sección **Planta en vivo** funcionando con datos simulados.
5. Gateway de ejemplo (Node) con el contrato de mensajes y adaptadores OPC UA / MQTT Sparkplug B / PI Web API.
6. Pulido: pantalla de carga, accesibilidad, limpieza de CSS, README.
