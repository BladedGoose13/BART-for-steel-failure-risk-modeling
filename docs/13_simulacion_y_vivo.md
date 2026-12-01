# Simulación individual vs En vivo, gemelos digitales y catálogo de hornos

## 1. Dos modos (mismo 3D)
- Selector de modo arriba del menú lateral: **Simulación individual** | **En vivo**. Hash compatible: los hashes viejos
  (`horno`, `dashboard` → Simulación; `en-vivo` → En vivo) siguen funcionando. Documentar en `docs/09_navegacion.md`.
- **Simulación individual:** se arma la carga, se mueven parámetros y el tiempo libremente. Vistas: Horno 3D, Dashboard, Modelo.
- **En vivo:** rollos en proceso. El tiempo no se mueve a mano: el cursor está en «ahora» y el fin recomendado es **t\***,
  calculado solo desde el gemelo. Vistas: Planta (minimapa), Horno 3D de la base elegida (solo lectura), Laboratorio, Alarmas.
- El mismo componente 3D en ambos. En vivo se ven las bases vecinas como contexto, atenuadas y **sin interacción**.

## 2. Catálogo de hornos por sitio (`config/hornos.json`)
- Sitio → bases → tipo de horno: atmósfera, `hRefLat`, potencia, `tauEnf`, altura útil, Ø campana,
  `cambiaCampanaEnfriamiento` (bool), y `fuente` («Ternium vía notebook de Paulina» o «ejemplo»).
- **Confirmado por Max:** en **Pesquería** el horno **no cambia de campana para enfriar**; la campana se levanta solo al
  final. En el 3D: la campana de calentamiento se queda durante el enfriamiento (quemadores apagados) y se levanta al
  terminar. Todo lo demás de otros sitios va marcado «ejemplo». No inventes sitios ni datos: si no se sabe, «ejemplo».
- El horno del notebook de Paulina (planta por confirmar): Ø campana 2.451 m, altura útil 5.25 m, ventilador 52 000 cfm,
  potencia 369 kW (rango 369–574), placas 83 mm, base 49 mm, T sat de hoy 671.7 °C (1241 °F), `TAU_ENF` 8.5 h.

## 3. Gemelo digital con la física real
- `gateway/src/gemelo.js` y `tools/planta-virtual` pasan a la traducción JS de Paulina (`src/fisica/`): h por posición
  `hDeLaPila(n)` × factor del ventilador (`src/ventilador.js`, sin cambios), frontera = T del gas medida (reglas actuales
  de `fuente_T`), λr de Yang, dosis Arrhenius. Se conserva la API `crearGemelo/avanzar` y el contrato `campo`.
- Prueba: gemelo vs simulación con la misma curva de gas, error < 1 °C.
- **t\* en vivo:** desde el estado del gemelo, proyectar con la receta; mostrar dos criterios y cuál manda:
  dosis mínima ≥ `D_REF` (Paulina) y P90 de falla del BART bajo el umbral (equipo).

## 4. Planta (minimapa)
- Bases del sitio en un esquema (marcado «ejemplo» hasta tener el layout real). Cada base: id, fase con color **y**
  texto/icono, tiempo restante o t\*, alarma, mini mapa de calor inferno del rollo crítico.
- Clic en base → Horno 3D en vivo. Búsqueda por ID (base, carga, rollo).
- **Laboratorio:** rollos a probar (P90 sobre el umbral) con su motivo; sus bases se resaltan en el minimapa y se pueden filtrar.
- P2: mapa geográfico provisional de sitios (SVG esquemático, sin mapas externos, marcado «provisional»).

## 5. Paneles de detalle (pedido de Max)
- Al dar clic en un dato: panel de **media pantalla** en escritorio (50 % del ancho), hoja completa en móvil.
  Contenido: título, 3–5 números clave, **una** gráfica, una acción; lo demás en «Detalles» plegable. Esc o clic fuera cierra.
- No saturar: máximo 2 gráficas visibles por vista.
