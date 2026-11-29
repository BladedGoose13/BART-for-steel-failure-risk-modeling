# Referencias

**U** = se usó para construir la v0.3 · **P** = recomendada para lo que sigue. Verifica cada fuente antes de citarla
en el reporte del equipo.

## Ternium

| | Fuente | Para qué |
|---|---|---|
| U | Ternium Brand Guidelines v2.4 — https://ar.ternium.com/media/jsafltgb/tx_brand_guidelines_eng_v2-4.pdf | Paleta oficial, tipografía (Trade Gothic / Sabon), reglas del logo (margen, tamaño mínimo, versión invertida sobre fondo oscuro, no recrear). |
| U | Centro Industrial Ternium, Pesquería (ficha) — https://mx.ternium.com/media/w0jfhke2/factsheet_cit.pdf | Contexto de plantas en Nuevo León. |
| U | Ternium, acero automotriz (folleto) — https://mx.ternium.com/media/rfjbrk3g/ternium-acero-automotriz-20dic2017.pdf | Contexto de mercados (automotriz). |
| — | No se encontró públicamente qué proveedor o tipo de horno de campana usa Ternium. **Preguntar a Ternium** (tipo, atmósfera, número de bases, altura de carga, señales disponibles, historiador). | |

## Hornos de campana (equipo y flujo de gas)

| | Fuente | Para qué |
|---|---|---|
| U | EBNER, HICON/H₂ para tira de acero — https://ebner.cc/?p=3842 | Tipo "H₂ · alta convección" (100 % hidrógeno). |
| U | EBNER, HICON/H₂ para acero eléctrico (BAF) — https://www.ebner.cc/?p=3933 | Alta convección + 100 % H₂ = tiempos cortos; placas convectoras. |
| U | EBNER, HICONSABER — https://www.ebner.cc/en/bell-annealer-hiconsaber-en | Manejo automático de campanas y cargas. |
| U | EBNER HICON/H₂ en DirectIndustry — https://www.directindustry.com/prod/ebner/product-21815-2620949.html | Rango de temperatura del equipo. |
| U | US3053523A, campana interior — https://patents.google.com/patent/US3053523 | Ventilador de base, placa difusora, separadores entre rollos, sello de arena. |
| U | US4846675A — https://patents.google.com/patent/US4846675 | Ventilador de base durante calentamiento y enfriamiento; campana de enfriamiento. |
| U | US4445852, difusores — https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4445852 | Rollos sobre placas convectoras; el gas baja por el centro y sale por la base. |
| U | US6177044, horno de campana — https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/6177044 | Cambio de campana de calentamiento por la de enfriamiento; más flujo en los rollos de abajo. |
| U | US5295822, chorros en cascada — https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/5295822 | Ventilador radial, atmósfera N₂ + H₂, placas convectoras. |
| P | US4165868A — https://patents.google.com/patent/US4165868A | Soportes convectores con canales. |
| P | US3832129A — https://patents.google.com/patent/US3832129A | Circulación de atmósfera e intercambiador. |
| P | US5388809 y US5380378 (recocido en lote con H₂) — https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/5388809 · https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/5380378 | Duración típica de ciclos, manejo de atmósfera. |

## Transferencia de calor en rollos (modelo térmico)

| | Fuente | Para qué |
|---|---|---|
| P | Zhang, Yu, Wu et al. (2003), *Int. J. Thermophysics* 24, 1395–1405 — https://doi.org/10.1023/A:1026115521232 | Conductividad radial efectiva con contacto, gas y radiación (mejora de `λr`). |
| P | Wu, Yu, Zhang, Zuo (2002), *J. Thermal Science* 11, 134–137 — doi:10.1007/s11630-002-0033-1 | Mismo tema, horno HPH. |
| P | Yang, Dai, Bao et al. (2025), *Scientific Reports* — https://doi.org/10.1038/s41598-025-97422-4 | Modelo de horno de campana con prueba de termopar enterrado; flujo de gas por canal. ¿Es el "Yang" del modelo MATLAB del equipo? Confirmar. |
| P | Yang, Y.J. (modelo de resistencia térmica), citado en *Metals* 15(2):111 — https://mdpi.com/2075-4701/15/2/111 | Alternativa para el "Yang" del equipo; acople temperatura–esfuerzo. |
| P | Sahay, Kumar, Chatterjee (2004), *Ironmaking & Steelmaking* 31, 144–151 — doi:10.1179/030192304225010990 | Modelo integrado térmico + microestructura en recocido en lote. |
| P | Rovito, Aiello, Voss (1991), *Iron and Steel Engineer* 68, 31–37 | Predicción en línea del punto frío (antecedente directo del gemelo digital). |
| P | McGuinness et al., "Modelling heat transfer in steel coils", ANZIAM J. — https://journal.austms.org.au/ojs/index.php/ANZIAMJ/article/view/1429 | Modelo analítico y retardo térmico. |
| P | Cardiff (2023), *Energies*, recocido en lote de hojalata — https://orca.cardiff.ac.uk/163137/1/231011%20Annealing%20Batch%202023%20Energies.pdf | CFD + análisis técnico-económico; punto frío a media altura. |
| P | Mo et al. (2012), multi-rollo en horno de campana, *Advanced Materials Research* | Diferencias entre rollos de la pila. |
| P | Haouam & Bigerelle (2015), *Heat and Mass Transfer* 51, 265–276 | Distribución de flujo, convección y radiación. |
| U | Eurocódigo 3, EN 1993-1-2 | `c(T)` y `λ(T)` del acero. |
| U | Dittus y Boelter (1930), *Univ. Calif. Publ. Eng.* 2:443 · Incropera, DeWitt, Bergman y Lavine, *Fundamentals of Heat and Mass Transfer* (cap. 8, flujo interno) | `Nu ∝ Re^0.8`: `h ∝ rpm^0.8` del ventilador (`src/ventilador.js`). Aproximación: la pila no es un tubo liso. |
| U | Leyes de afinidad de ventiladores (p. ej. ASHRAE Handbook — HVAC Systems and Equipment, cap. «Fans») | Caudal ∝ rpm con el mismo sistema de ductos. |

## Estadística y modelo

| | Fuente | Para qué |
|---|---|---|
| U | PyMC-BART (documentación y ejemplo "BART introduction", bicicletas) — https://www.pymc.io/projects/bart/en/latest/ | Patrón `pm.Data` + `pmb.BART` + `set_data` del notebook. |
| P | Ecuación JMAK (Johnson–Mehl–Avrami–Kolmogorov) para recristalización | Modelo demo; reemplazar por el BART. |

## Tiempo real e integración con planta

| | Fuente | Para qué |
|---|---|---|
| P | OPC UA Parte 4, MonitoredItem Service Set — https://reference.opcfoundation.org/Core/Part4/docs/5.13 | Suscripciones a variables de PLC/SCADA. |
| P | node-opcua — https://github.com/node-opcua/node-opcua | Cliente OPC UA en Node para el gateway. |
| P | Sparkplug 3.0 (Eclipse) — https://www.eclipse.org/tahu/spec/sparkplug_spec.pdf · ISO/IEC 20237: https://newsroom.eclipse.org/node/39754 | MQTT industrial: espacio de tópicos, carga útil, estado de nodos. |
| P | AVEVA PI Web API, channels — https://docs.aveva.com/bundle/pi-web-api-reference/page/help/topics/channels.html | Valores en vivo por WebSocket desde el historiador PI. |
| P | PI Web API, stream updates — https://docs.aveva.com/en-US/bundle/pi-web-api-reference/page/help/topics/stream-updates.html | Actualizaciones sin WebSocket. |
| P | Ejemplos oficiales de PI Web API — https://github.com/aveva/sample-pi_web_api-common_actions-python | Lecturas de histórico. |
| P | ISA-95 (niveles de integración) e IEC 62443 (zonas y conductos) | Dónde va el gateway y cómo protegerlo. |
| P | Eclipse Mosquitto — https://mosquitto.org/ | Broker MQTT para pruebas. |
| P | TimescaleDB — https://github.com/timescale/timescaledb | Series de tiempo sobre PostgreSQL para el historial del gateway. |

## Frontend

| | Fuente | Para qué |
|---|---|---|
| U | Geist (Vercel) — https://vercel.com/geist/introduction | Estética: rejilla de 1 px, Geist Sans/Mono, componentes sobrios. |
| U | React — https://react.dev/ · esbuild — https://esbuild.github.io/ · Playwright — https://playwright.dev/ | App, build y pruebas. |
| U | WebGL2 (MDN) — https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext | Escena 3D propia. |
| P | Vite — https://vite.dev/ · vite-plugin-singlefile — https://github.com/richardtallent/vite-plugin-singlefile | Migración manteniendo un solo `index.html`. |
| P | uPlot — https://github.com/leeoniya/uPlot | Tendencias en vivo de alto rendimiento. |
| P | Glide Data Grid — https://github.com/glideapps/glide-data-grid · TanStack Table — https://tanstack.com/table · AG Grid — https://www.ag-grid.com/ | Tabla tipo Excel de Planta en vivo. |
| P | SheetJS — https://sheetjs.com/ | Importar/exportar Excel. |
| P | Zustand — https://github.com/pmndrs/zustand | Store en vivo fuera de React. |
| P | three.js — https://threejs.org/ | Solo si se decide migrar la escena 3D. |
