# Prompt de la corrida de la noche — 2026-12-01

Copia el bloque completo en Claude Code, desde la raíz del repo. Es para **un** agente principal; al final viene qué
cambia si corren dos.

```text
Eres el agente de la noche del 2026-12-01 en este repo. No hay nadie para responder preguntas: decide, anota la
decisión en docs/BITACORA.md y sigue.

LEE, EN ESTE ORDEN, antes de tocar código:
  CLAUDE.md (completo, incluida la sección «Noche 2026-12-01»), docs/12_codigo_real.md, docs/CAMBIOS_FISICA.md,
  docs/14_pestana_modelo.md, docs/13_simulacion_y_vivo.md, la sección «Noche 2026-12-01» de docs/06_backlog.md.
  Después, lo que pida cada tarjeta (docs/02, 03, 04, 08, 09).

SI YA EXISTE LA RAMA noche/2026-12-01 (una sesión anterior se cortó): git checkout noche/2026-12-01, lee
  docs/ESTADO_NOCHE.md y sigue desde la primera tarjeta sin marcar; salta la PREPARACIÓN.

PREPARACIÓN:
  git status                                  (el árbol trae los docs nuevos y el notebook de Paulina sin commit)
  git pull --ff-only origin main              (origin/main solo trae cambios de README y LICENCE)
  git checkout -b noche/2026-12-01
  git add docs CLAUDE.md .gitignore notebooks/modelo_termico_y_optimizacion_FINAL.ipynb
  git commit -m "docs: plan de la noche 2026-12-01 y notebook de física de Paulina (sin IDs)"
  npm install && npm run build && npm test && npm run test:e2e     (anota en la bitácora si algo ya fallaba)
  REVISA con git status que NO entren al índice: *.xlsx, datos/, test.py, fig_*.png, modelo_propiedades.tex.

REGLAS DURAS DE ESTA NOCHE:
  1. La física de Paulina NO se cambia. Se extrae tal cual, se traduce a JS con paridad numérica y se conecta.
     Un cambio a la física solo si es INDISPENSABLE, y entonces va en docs/CAMBIOS_FISICA.md con antes/después,
     motivo y validación numérica, antes del commit que lo introduce. El código del BART de Max tampoco se edita.
  2. Esta noche NO hagas push (el repo es público y el notebook trae constantes del horno de Ternium; Max decide
     en la mañana qué se publica). Commits locales pequeños, en español, en la rama noche/2026-12-01.
  3. Nunca entran al repo: el Excel, datos/, dosis_historial.csv, modelo_tabla.json real, ni IDs de Ternium
     (Material, id de carga, códigos de producto TX). No inventes datos de Ternium: todo supuesto se marca «ejemplo».
  4. Todo mapa de calor de temperatura usa inferno (pedido de Paulina).
  5. El resto de las reglas de CLAUDE.md siguen: español de México, sin scroll en escritorio, worker, sin logo
     recreado, build nunca roto.

ORDEN: tarjetas de la sección «Noche 2026-12-01» del backlog, N1 → N12 (P0, luego P1, luego P2). Si algo te
bloquea más de ~30 min: anótalo, deja el build compilando y pasa a la siguiente.

DESPUÉS DE CADA TARJETA: marca docs/ESTADO_NOCHE.md y haz commit (así otra sesión puede retomar); npm run build, npm test, npm run test:e2e, cero errores de consola; mira las capturas
(1440×900, 1280×720, 390×844) con la herramienta de imágenes; anota en la bitácora qué cambió, supuestos y lo que
no verificaste; commit.

AL FINAL: bitácora completa (qué se hizo, qué falta, decisiones, números de paridad), capturas finales en
docs/capturas/, README actualizado, docs/CAMBIOS_FISICA.md al día (aunque sea para decir «sin cambios a la
física»), y un resumen corto al final de la bitácora para Max y Paulina con lo que deben confirmar.
```

## Si corren dos agentes

- **Agente A (principal):** el bloque de arriba, tarjetas N1 → N6 y luego N10 → N12.
- **Agente B:** el mismo bloque, pero en su propio worktree y rama `noche/2026-12-01-vivo`, solo las tarjetas
  N7, N8 y N9 (Simulación/En vivo, catálogo de hornos, gemelo). N9 necesita la traducción JS de N3: B arranca con
  N7 y N8 y no toca `src/fisica/`; cuando A tenga N3 en su rama, B la integra con `git merge noche/2026-12-01`.
- Ninguno hace push. En la mañana Max une `noche/2026-12-01-vivo` en `noche/2026-12-01`.

## Hitos sugeridos

| Hora aprox. | Hito |
|---|---|
| +1 h | N1–N2: rama, docs, `fisica/` extraída con manifiesto y la referencia del notebook reproducida. |
| +3 h | N3–N4: traducción JS con paridad en `npm test`; la app ya corre con la física de Paulina e inferno. |
| +5 h | N5: vista Modelo con los pedidos de Paulina. N6: tabla del BART real en local (si hay entorno). |
| +8 h | N7–N11 en lo que alcance. Cierre: bitácora, capturas, README. |
