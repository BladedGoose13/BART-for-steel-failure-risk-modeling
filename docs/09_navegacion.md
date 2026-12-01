# Navegación en 3 niveles

Estado: implementada (rama `navegacion`). Código: `src/navegacion.js` (lógica pura y hook `useNavegacion`),
`src/lateral.jsx` (menú lateral y fila de pestañas), `src/app.jsx` (render de cada vista y atajos) y
`src/vivo.js` + `src/vivopaneles.jsx` (modo En vivo → Horno 3D).

## 1. Estructura

| Nivel | Dónde aparece | Código | Valores actuales |
|---|---|---|---|
| **Proceso** | Selector arriba del menú lateral (grupo de radio) | `PROCESOS` | `recocido` (activo); `laminado` («Laminado en frío», «próximamente», deshabilitado) |
| **Vista** | Menú lateral, debajo del selector; atajos `1`–`4` | `VISTAS` | `horno` (Horno 3D), `dashboard` (Dashboard), `modelo` (Modelo), `en-vivo` (En vivo) |
| **Vista sin pestañas** | Pie del menú: punto de estado de la fuente | `CONEXION` | `conexion` (Datos y conexión) |
| **Pestaña** | Fila arriba del contenido de cada vista (`Pestanas`) | `VISTAS[].pestanas` | ver tabla siguiente |

Pestañas por vista:

| Vista (`id`) | Pestañas (`id`, en orden) |
|---|---|
| Horno 3D (`horno`) | Carga (`carga`), Receta (`receta`, incluye el tipo de horno), Rollo (`rollo`) |
| Dashboard (`dashboard`) | Optimización (`optimizacion`), Rollos (`rollos`), Térmico (`termico`), Tablas (`tablas`) |
| Modelo (`modelo`) | Mapas de calor (`mapas`), Acomodo (`acomodo`), Curva (`curva`), BART (`bart`) · ver `docs/14_pestana_modelo.md` |
| En vivo (`en-vivo`) | Bases (`bases`), Alarmas (`alarmas`), Tendencias (`tendencias`), Eventos (`eventos`) |
| Conexión (`conexion`) | ninguna |

El visor 3D de Horno 3D queda visible a la derecha del panel en sus tres pestañas. En Dashboard y En vivo, los
indicadores y la fuente quedan arriba en todas las pestañas.

## 2. Hash de la URL

Formato: `#/proceso/vista/pestaña`. Ejemplos:

- `#/recocido/dashboard/termico`
- `#/recocido/en-vivo/alarmas`
- `#/recocido/conexion`
- `#/recocido/horno/carga` (predeterminado; también es el hash vacío)

**Lectura** (`leerHash`): se separa por `/`, cada segmento se decodifica, se recorta y se pasa a minúsculas. Después
`normalizar` corrige cada nivel por separado:

- Proceso desconocido o «próximamente» (p. ej. `#/laminado/...` o `#/acero/...`) → `recocido`, y se conservan vista y pestaña.
- Vista desconocida → `horno`.
- Pestaña desconocida (o de otra vista) → la primera pestaña de la vista.
- Conexión no tiene pestaña: siempre `null`.
- Un segmento mal codificado no rompe la lectura; cae al valor por defecto.

Al cargar, si la URL no coincide con el estado corregido, se reemplaza con `history.replaceState`.

**Escritura** (`hashDe`): siempre `#/proceso/vista/pestaña` (sin pestaña para Conexión).

**Historial:** `ir(cambio, { reemplazar })` agrega una entrada con `pushState`, o la reemplaza con `replaceState` si
`reemplazar` es verdadero. Los cambios automáticos (p. ej. elegir un rollo pasa a la pestaña Rollo; quitarlo vuelve a
Carga) usan `reemplazar`, para no llenar el historial. Atrás y adelante disparan `popstate`/`hashchange` y el hook
vuelve a leer el hash. Al cambiar de vista sin indicar pestaña, se recuerda la última pestaña usada en esa vista
(`ultimas` en el hook).

Uso desde React:

```js
const { nav, ir } = useNavegacion();   // nav = { proceso, vista, pestana }
ir({ vista: 'dashboard', pestana: 'termico' });
ir({ pestana: 'alarmas' }, { reemplazar: true });
```

## 3. Selectores y atajos

Atajos de teclado (`src/app.jsx`, escucha global; los números de vista ignoran la combinación con Ctrl, Meta o Alt):

| Tecla | Acción |
|---|---|
| `1`, `2`, `3`, `4` | Vista Horno 3D, Dashboard, Modelo, En vivo (índice en `VISTAS`). Conexión no tiene atajo. |
| `[` | Colapsa o expande el menú lateral (se recuerda en `localStorage`). |
| Espacio | Reproduce o pausa el ciclo (no actúa si el foco está en un botón). |
| `←` / `→` | Mueven el cursor del ciclo 0.5 h. |
| `←` / `→`, `Inicio`, `Fin` con el foco en la fila de pestañas | Cambian de pestaña (patrón ARIA de tabs). |

Selectores estables para pruebas (`test/e2e_navegacion.mjs`):

| Elemento | Selector |
|---|---|
| Menú lateral | `aside.lateral` (colapsado: `.lateral.colapsada`) |
| Botón de colapsar | `.lat-alternar` |
| Botón de proceso | `.lat-proceso [data-proceso="recocido"]` (`aria-checked`, `disabled` si es «próximamente») |
| Vista en el menú | `.lat-nav [data-vista="dashboard"]` (`aria-current="page"`) |
| Conexión | `.lat-conexion` (`data-vista="conexion"`) |
| Fila de pestañas | `.pestanas[role=tablist]` |
| Pestaña | `[role=tab][data-pestana="termico"]` (`aria-selected`) |
| Panel de la pestaña | `#panel-pestana[data-pestana]` |
| Chip de regreso desde En vivo → 3D | `.chip-vivo[data-vivo="B01"]` |

En móvil (menos de 860 px) el menú se vuelve cabecera con logo, proceso y punto de conexión, y una barra inferior
con las tres vistas. La fila de pestañas se desliza a lo ancho; el resto de la página no tiene scroll horizontal.

## 4. Modo En vivo → Horno 3D

Permite ver el horno 3D de una base de la planta (datos del store en vivo, `src/datos/store.js`) sin tocar el
simulador de recetas.

**Entradas** (`abrirVivo` en `src/app.jsx`):

- Clic en el id de una base (celda «Base» de En vivo → Bases). Elige por defecto el rollo crítico (menor dosis/requerida)
  cuando el gemelo ya lo estima.
- Clic en una fila de rollo (sub-fila al desplegar la base). Abre la pestaña Rollo con ese rollo.
- Botón «Ver en 3D» del cajón de detalle (rollo crítico).

**Qué muestra:** las pestañas Carga, Receta y Rollo pasan a solo lectura (`CabVivo`, `ListaVivo`, `RecetaVivo`,
`RolloVivo` en `src/vivopaneles.jsx`). Los datos salen de `useBaseVivo` (`src/vivo.js`): carga, receta, fase y tiempo
transcurrido de la base. La pila editable y el patio no aparecen. El rótulo de cada tiempo indica «Medido ·» o
«Proyección ·»; la proyección se dibuja atenuada en el 3D y rayada en la pista del reproductor. El reproductor sigue
el instante actual («Ahora») hasta que el usuario lo mueve.

**Chip de regreso:** «En vivo · Bxx», junto a las pestañas. Lleva a En vivo · Bases con esa base elegida, sus rollos
desplegados y el rollo marcado.

**Salir:** cualquier cambio de vista (menú, atajos, atrás del navegador) cierra el modo en vivo. Si el destino es
En vivo, la base y el rollo quedan marcados en la tabla.

**Aislamiento:** el modo en vivo no escribe `rollos`, `receta`, `horno` ni `seleccion` del simulador. Solo guarda y
restaura el instante del reproductor: el simulador se pausa al entrar y recupera su instante al salir.

**Supuestos (de ejemplo):**

- Lo «medido» en el campo 3D es el modelo con la receta planeada. El store guarda 2 h de PV y T frío estimada, no el
  historial completo, así que el campo r–z no refleja una falla que cambie el gas real. Lo medido (T gas PV/SP, T frío
  estimada, dosis) se muestra como números en el panel.
- Diámetro interior de los rollos en vivo: 508 mm, o el del rollo del patio con la misma familia, espesor y ancho.
- Si la carga no cabe en el horno, se descartan los rollos de arriba (máximo 4).
- Con la fuente Demo, el panel se marca «ejemplo».

## 5. Agregar un proceso o una vista nueva

Hoy `VISTAS` es **una sola lista para todos los procesos**: `vistaDe` y `pestanasDe` no dependen del proceso. Un
proceso nuevo que comparta Horno 3D, Dashboard y En vivo solo necesita los pasos 1 a 3. Si necesita sus propias
vistas, primero hay que convertir `VISTAS` en un mapa por proceso (ver el paso 4 para qué funciones cambiar). Esa
decisión de diseño no está tomada.

**Paso 1. Declarar el proceso** (`src/navegacion.js`, `PROCESOS`):

```js
{ id: 'acero', nombre: 'Acero (ejemplo)', proximamente: true }
```

El `id` va en el hash. Con `proximamente: true` el botón aparece deshabilitado y `normalizar` manda cualquier hash
con ese proceso a `recocido`. Para habilitarlo, quitar el flag.

**Paso 2. Revisar la lectura del hash.** `normalizar` y `leerHash` aceptan cualquier proceso de `PROCESOS` que no sea
«próximamente»; no hace falta tocarlos mientras las vistas sean las mismas.

**Paso 3. Menú lateral** (`src/lateral.jsx`): el selector de proceso se pinta solo desde `PROCESOS`. Si el proceso
nuevo necesita su propio contenido, hoy el menú no lo distingue: las vistas siguen siendo las de `VISTAS`.

**Paso 4. Si hay vistas nuevas:**

1. Agregar la vista a `VISTAS` con sus `pestanas`. El orden define el atajo (`1`–`4`); el atajo acepta del `1` al número de vistas
   (`src/app.jsx`).
2. Agregar su ícono en `ICONOS` (`src/lateral.jsx`), con el mismo `id` de la vista. Si falta, `<Ic />` queda `undefined` y
   el menú no renderiza. Los íconos están en `Icono` (`src/ui.jsx`).
3. Si el proceso necesita vistas propias: `vistaDe`, `pestanasDe`, `normalizar`, `leerHash` y el arreglo de atajos
   deben leer las vistas del proceso activo.

**Paso 5. Render de la vista** (`src/app.jsx`, junto a los bloques de `horno`, `dashboard`, `en-vivo` y `conexion`):

```jsx
{nav.vista === 'acero-vista' && (
  <main className="vista-acero-vista">
    <Pestanas vista="acero-vista" pestana={nav.pestana} ir={ir} />
    <section className="..." {...panelDe(nav.pestana)}>{/* contenido según nav.pestana */}</section>
  </main>
)}
```

`Pestanas` y `panelDe` están en `src/lateral.jsx`. Para la estructura interna, ver `src/tablero.jsx` (recibe `pestana` e `ir`)
y `src/planta.jsx` (`PlantaEnVivo`). Dar estilos a la clase `vista-<id>` en `src/styles.css`, siguiendo `.vista-horno`
y `.vista-tablero`.

**Paso 6. Cero scroll.** Agregar las nuevas rutas a la lista `rutas` de `test/e2e_navegacion.mjs` (sección «Sin scroll
en escritorio»). Esa prueba revisa 1440×900 y 1280×720.

**Paso 7. Pruebas.**

- `test/navegacion.mjs` (Node, en `npm test`): el bucle sobre `VISTAS` ya prueba la ida y vuelta del hash de cada pestaña.
  Agregar casos para el proceso o la vista nuevos (lectura, inválidos, escritura).
- `test/e2e_navegacion.mjs` (en `npm run test:e2e`): clic en el proceso, en la vista y en las pestañas; atajos; hash
  directo; atrás y adelante; móvil.
- Ejecutar `npm run build`, `npm test` y `npm run test:e2e`; revisar las capturas de `test/capturas/` a 1440×900,
  1280×720 y 390×844.

**Paso 8. Documentación.** Actualizar `README.md` (sección Navegación), `docs/04_diseno.md` (Navegación),
este archivo, `CLAUDE.md` (mapa del código) y `docs/BITACORA.md`.
