# Estado de la noche 2026-12-01 (para retomar)

Si una sesión se corta (créditos, contexto, error), la siguiente sesión **retoma desde aquí**: `git checkout
noche/2026-12-01`, lee CLAUDE.md y este archivo, y sigue con la primera tarjeta sin marcar. Actualiza este archivo y
haz commit al terminar CADA tarjeta (y a la mitad de las largas, con «en curso: …»).

- [x] N1 Preparación (rama, commit de docs, pruebas base)
- [x] N2 `fisica/` extraída + manifiesto + referencia del notebook
- [x] N3 Traducción JS con paridad en `npm test`
- [x] N4 La app corre con la física de Paulina + inferno (+ gráfica de Rollos más simple, pedido de Max)
- [x] N5 Vista Modelo (pedidos de Paulina)
- [ ] N6 BART real local (dosis_historial → modelo_tabla)
- [ ] N7 Simulación individual / En vivo
- [x] N8 Catálogo de hornos por sitio (Pesquería sin cambio de campana) — 3D listo; física del enfriamiento sin cambio (sin dato)
- [ ] N9 Gemelo con la física real + t* automático
- [ ] N10 Paneles de media pantalla
- [ ] N11 Planta: minimapa, búsqueda por ID, laboratorio
- [ ] N12 P2: optimizador en JS, vecinos en 3D, mapa de sitios

En curso: —
Última nota: N1 listo. Ojo: el puerto 8765 lo ocupaba otro servidor; los e2e se corren con `BASE_URL=http://localhost:8766`
(servir el repo con `PORT=8766 npm run serve`). `dist/index.html` no se incluye en commits intermedios.
