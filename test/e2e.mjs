// Prueba de punta a punta en Chromium (Playwright): carga, quitar/agregar rollos, girar la cámara,
// reproducir, menú lateral, pestañas de cada vista, revisión "sin scroll" y móvil.
// La navegación en sí (hash, atrás/adelante, carga directa) se prueba en test/e2e_navegacion.mjs.
// Requiere `npm run build` y `npm run serve` en otra terminal.
// Variables: BASE_URL (por defecto http://localhost:8765), CHROME_PATH (opcional).
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'fs';
const BASE = process.env.BASE_URL || 'http://localhost:8765', out = 'test/capturas';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const errores = [], fallas = [];
const revisar = (ok, msg) => { if (!ok) fallas.push(msg); console.log(`${ok ? '✓' : '✗'} ${msg}`); };
const escuchar = (pg, pre = '') => {
  pg.on('console', (m) => { if (m.type() === 'error' && !/ternium-logo|favicon|fonts|ERR_TUNNEL|404/.test(m.text())) errores.push(pre + m.text()); });
  pg.on('pageerror', (e) => errores.push(`${pre}pageerror: ${e.message}`));
};

// Sin scroll: la página no desborda la ventana y ningún contenedor con overflow auto/scroll desborda
const desbordes = (pg) => pg.evaluate(() => {
  const d = document.documentElement, malos = [];
  if (d.scrollHeight > innerHeight) malos.push(`página: alto ${d.scrollHeight}px`);
  if (d.scrollWidth > innerWidth) malos.push(`página: ancho ${d.scrollWidth}px`);
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    const y = /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const x = /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (y || x) malos.push(`${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')} (${y ? `alto ${el.scrollHeight}/${el.clientHeight}` : `ancho ${el.scrollWidth}/${el.clientWidth}`})`);
  }
  return malos;
});
const sinScroll = async (pg, nombre) => {
  const m = await desbordes(pg), { width, height } = pg.viewportSize();
  revisar(m.length === 0, `${nombre} sin scroll a ${width}×${height}${m.length ? ': ' + m.join(' | ') : ''}`);
};
// Vistas del menú (horno, dashboard, en-vivo) y la conexión (botón del pie); pestañas arriba del contenido
const seccion = async (pg, id) => { await pg.click(`.lateral [data-vista=${id}]`); await pg.waitForTimeout(500); };
const panel = async (pg, id) => {
  if (!(await pg.$(`.pestanas [data-pestana=${id}][aria-selected=true]`))) await pg.click(`.pestanas [data-pestana=${id}]`);
  await pg.waitForTimeout(350);
};

// Elegir un rollo de la pila (pestaña Carga) abre la pestaña Rollo
const elegirRollo = async (pg) => {
  for (let i = 0; i < 2 && !(await pg.$('.horno-panel .ajustes-rollo')); i++) { await panel(pg, 'carga'); await (await pg.$$('.barra'))[0].click(); await pg.waitForTimeout(400); }
};


const CSV_ROLLOS = 'Material;RH- Espesor;RH- Ancho;RH- Peso Entrada;Reducción en frío;RH-Familia acero;Destino\nT1;1,0;1220;20;62;CS;general\nT2;0,8;1100;18;66;IF;automotriz\nT3;1,5;1000;22;55;MS;construccion\nXX;0;0;0;0;CS;general\n';
const datosFlujo = async (pg, w) => {
  // costos y especificaciones: se editan y persisten en localStorage
  await pg.fill('input[data-id=costo-hora]', '12'); await pg.fill('input[data-id=reclamo-automotriz]', '640');
  const g = await pg.evaluate(() => JSON.parse(localStorage.getItem('recocido.config') || '{}'));
  revisar(g.costos?.hora === 12 && g.sectores?.automotriz?.reclamo === 640, `Datos ${w}: costos y reclamo persisten en localStorage`);
  await pg.fill('input[data-id=costo-hora]', '10'); await pg.fill('input[data-id=reclamo-automotriz]', '500');
  // importar rollos desde CSV con ; y coma decimal
  await pg.setInputFiles('input[data-id=rollos]', { name: 'rollos.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV_ROLLOS) });
  await pg.waitForSelector('[data-id=rollos-resumen]');
  revisar(/3 rollos/.test(await pg.textContent('[data-id=rollos-resumen]')), `Datos ${w}: importa 3 rollos válidos del CSV`);
  await sinScroll(pg, 'Datos con importación'); await pg.screenshot({ path: `${out}/datos-importar-${w}.png` });
  // mapeo de tags
  await pg.setInputFiles('input[data-id=tags]', 'config/tags.ejemplo.json');
  await pg.waitForSelector('[data-id=tags-resumen]');
  revisar(/7 tags/.test(await pg.textContent("[data-id=tags-resumen]")), `Datos ${w}: carga el mapeo de tags`);
  await sinScroll(pg, 'Datos con mapeo');
  // fuentes: gateway y repetición de un CSV
  await pg.click('[data-tarjeta=fuente] .switch button:has-text("Gateway")'); await pg.waitForTimeout(300);
  revisar(!!(await pg.$('input[aria-label="URL del gateway"]')), `Datos ${w}: la fuente Gateway pide la URL`);
  await pg.click('[data-tarjeta=fuente] .switch button:has-text("Repetición")'); await pg.waitForTimeout(300);
  await pg.setInputFiles('input[data-id=csv-repeticion]', { name: 'hist.csv', mimeType: 'text/csv', buffer: Buffer.from('t_iso,base,variable,valor,calidad\n2026-11-01T08:00:00Z,B07,T_gas_pv,412.5,good\n2026-11-01T08:00:05Z,B07,T_gas_pv,413,good\n') });
  await pg.click('button:has-text("Reproducir")'); await pg.waitForTimeout(600);
  revisar(/Repetición CSV/.test(await pg.textContent('.dt-estado')), `Datos ${w}: reproduce un CSV histórico`);
  await sinScroll(pg, 'Datos con repetición');
  await pg.click('[data-tarjeta=fuente] .switch button:has-text("Demo")'); await pg.waitForTimeout(300);
};

const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
escuchar(pg);
await pg.goto(`${BASE}/dist/index.html`);
await pg.waitForSelector('.carga', { state: 'detached', timeout: 20000 });
await pg.waitForTimeout(6000);
await pg.screenshot({ path: `${out}/horno.png` });
revisar((await pg.$$('.barra')).length === 4, 'carga inicial con 4 rollos');

// Retirar el rollo de arriba arrastrándolo fuera de la pila
let barras = await pg.$$('.barra'), bb = await barras[barras.length - 1].boundingBox();
await pg.mouse.move(bb.x + 20, bb.y + 10); await pg.mouse.down(); await pg.mouse.move(bb.x + 600, bb.y + 10, { steps: 8 }); await pg.mouse.up();
await pg.waitForTimeout(400);
revisar((await pg.$$('.barra')).length === 3, 'arrastrar fuera retira el rollo');

// Arrastrar una ficha del patio a la pila: todo está a la vista, sin desplazar nada
const f = await (await pg.$$('.ficha'))[4].boundingBox(), m = await (await pg.$('.marco-pila')).boundingBox();
revisar(f.y + f.height <= 900 && m.y >= 0, 'patio y pila visibles sin scroll');
await pg.mouse.move(f.x + 10, f.y + 10); await pg.mouse.down();
for (let i = 1; i <= 12; i++) await pg.mouse.move(f.x + 10 + ((m.x + 120 - f.x - 10) * i) / 12, f.y + 10 + ((m.y + 60 - f.y - 10) * i) / 12);
await pg.mouse.up(); await pg.waitForTimeout(400);
revisar((await pg.$$('.barra')).length === 4, 'arrastrar del patio agrega el rollo');
await (await pg.$$('.ficha'))[1].click(); await pg.waitForTimeout(300);

// Elegir un rollo de la pila abre su panel
await elegirRollo(pg);
revisar(!!(await pg.$('.pestanas [data-pestana=rollo][aria-selected=true]')) && !!(await pg.$('.horno-panel .ajustes-rollo')), 'elegir un rollo abre la pestaña «Rollo»');
await panel(pg, 'carga');

// ---------- Accesibilidad (P1.6) ----------
await seccion(pg, 'horno'); await panel(pg, 'carga');
const ids = () => pg.$$eval('.marco-pila .barra:not(.fantasma)', (l) => l.map((e) => e.dataset.id));
const ant = await ids();
await pg.focus('.marco-pila .barra[data-id]'); await pg.keyboard.press('Shift+Tab'); await pg.keyboard.press('Tab');
revisar(await pg.evaluate(() => { const e = document.activeElement; return e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'; }), 'a11y: la barra de la pila enfocada muestra el foco');
await pg.keyboard.press('Alt+ArrowUp'); await pg.waitForTimeout(300);
const mov = await ids();
revisar(ant.length > 1 && mov[1] === ant[0] && mov[0] === ant[1], 'a11y: Alt+↑ en la pila cambia la posición del rollo con el teclado');
await pg.keyboard.press('Delete'); await pg.waitForTimeout(300);
revisar((await ids()).length === ant.length - 1, 'a11y: Supr quita el rollo enfocado de la pila');
revisar(!!(await pg.$('[role=status][aria-live=polite]')), 'a11y: los avisos van en una región aria-live');
await seccion(pg, 'dashboard');
await panel(pg, 'optimizacion'); await pg.waitForTimeout(300);
const nTablas = (await pg.$$('.grafica .ver-tabla')).length;
revisar(nTablas >= 3, `a11y: cada gráfica de Optimización tiene «Ver como tabla» (${nTablas})`);
await pg.focus('.grafica .ver-tabla'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(250);
revisar(!!(await pg.$('[role=dialog][aria-modal=true] table tbody tr')), 'a11y: «Ver como tabla» abre un diálogo con una tabla');
await sinScroll(pg, 'Dashboard con la tabla abierta');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
revisar(!(await pg.$('[role=dialog]')) && (await pg.evaluate(() => document.activeElement.classList.contains('ver-tabla'))), 'a11y: Esc cierra la tabla y devuelve el foco al botón');
await seccion(pg, 'en-vivo'); await pg.waitForSelector('.planta');
revisar(!!(await pg.$('.planta [aria-live=polite]')), 'a11y: En vivo anuncia las alarmas con aria-live');
await seccion(pg, 'horno'); await panel(pg, 'carga');

// Girar la cámara y reproducir
const c = await (await pg.$('.lienzo')).boundingBox();
await pg.mouse.move(c.x + c.width / 2, c.y + 300); await pg.mouse.down(); await pg.mouse.move(c.x + c.width / 2 + 420, c.y + 330, { steps: 12 }); await pg.mouse.up();
await pg.keyboard.press('Space'); await pg.waitForTimeout(5000);
await pg.screenshot({ path: `${out}/giro.png` });

// Colapsar y expandir el menú con «[»
await pg.keyboard.press('['); await pg.waitForTimeout(450);
const ancho = (await (await pg.$('.lateral')).boundingBox()).width;
revisar(ancho <= 60, `«[» colapsa el menú (${Math.round(ancho)} px)`);
await pg.screenshot({ path: `${out}/horno-colapsado.png` });
await pg.keyboard.press('['); await pg.waitForTimeout(450);

// ---------- Planta en vivo (criterios de docs/05_planta_en_vivo.md) ----------
const filas = (pg) => pg.$$eval('.pv-fila', (f) => f.length);
// Todas las bases a la vista: suma las páginas (si la tabla está paginada) y revisa que ninguna fila quede recortada
const revisarTabla = async (pg, nombre) => {
  const { width, height } = pg.viewportSize();
  const corte = await pg.evaluate(() => { const t = document.querySelector('.pv-tabla'), f = t && [...t.querySelectorAll('tr')].at(-1); return t ? [Math.round(f.getBoundingClientRect().bottom - t.getBoundingClientRect().bottom), t.scrollWidth - t.clientWidth] : [0, 0]; });
  revisar(corte[0] <= 0 && corte[1] <= 1, `${nombre}: tabla sin filas ni columnas recortadas a ${width}×${height} (${corte.join(', ')})`);
  let total = await filas(pg), paginas = 1;
  while (await pg.$('.pv-pag button:last-child:not([disabled])')) { await pg.click('.pv-pag button:last-child'); await pg.waitForTimeout(150); total += await filas(pg); paginas++; }
  while (await pg.$('.pv-pag button:first-child:not([disabled])')) await pg.click('.pv-pag button:first-child');
  revisar(total === 24, `${nombre}: 24 bases visibles en ${paginas} página(s) a ${width}×${height}`);
};
const t0Planta = Date.now();
await seccion(pg, 'en-vivo'); await panel(pg, 'bases');
await pg.waitForFunction(() => document.querySelectorAll('.pv-fila').length >= 20, null, { timeout: 5000 });
const msLlenado = Date.now() - t0Planta;
revisar(msLlenado < 2000, `Planta en vivo: la tabla se llena en ${msLlenado} ms (< 2 s)`);
// Se actualiza a ~1 Hz y la interfaz no se congela
const pvB01 = () => pg.$eval('.pv-fila[data-base=B01] td[data-col=tgas]', (e) => e.textContent);
const v1 = await pvB01();
const hueco = await pg.evaluate(() => new Promise((res) => { let ult = performance.now(), max = 0, k = 0; const f = (t) => { max = Math.max(max, t - ult); ult = t; if (++k < 150) requestAnimationFrame(f); else res(max); }; requestAnimationFrame(f); }));
revisar(v1 !== (await pvB01()), 'Planta: los valores se actualizan en vivo');
revisar(hueco < 250, `Planta: interfaz fluida mientras llegan datos (máx. ${Math.round(hueco)} ms entre cuadros)`);
await revisarTabla(pg, 'Planta');
// Ordenar, desplegar rollos y navegar con el teclado
await pg.click('.hoja th.c-p button'); await pg.waitForTimeout(200);
revisar(!!(await pg.$('.hoja th.c-p[aria-sort]')), 'Planta: ordenar por columna');
await pg.click('.hoja th.c-base button'); await pg.waitForTimeout(200);
await pg.click('.pv-fila[data-base=B01] .pv-expandir'); await pg.waitForTimeout(200);
revisar((await pg.$$('.pv-sub')).length >= 1, 'Planta: la base se despliega en sus rollos');
await pg.click('.pv-fila[data-base=B01] td[data-col=tgas]'); await pg.waitForSelector('.pv-detalle');
await pg.focus('.pv-tabla'); await pg.keyboard.press('ArrowDown'); await pg.waitForTimeout(200);
revisar(!!(await pg.$('.pv-fila[data-base=B02].sel')), 'Planta: flecha abajo elige la siguiente base');
await sinScroll(pg, 'Planta · cajón y rollos');
await revisarTabla(pg, 'Planta con rollos desplegados');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
revisar(!(await pg.$('.pv-detalle')), 'Planta: Esc cierra el cajón');
await pg.click('.pv-fila[data-base=B01] .pv-expandir');
// Falla inyectada → alarma en < 5 s, con la celda marcada y el evento en el registro
const baseFalla = await pg.$$eval('.pv-fila', (fs) => fs.filter((f) => /Calent|Satur/.test(f.querySelector('td[data-col=fase]').textContent) && !f.querySelector('td[data-col=vent].m-critico')).map((f) => f.dataset.base)[0]);
await pg.click(`.pv-fila[data-base=${baseFalla}] td[data-col=tgas]`); await pg.waitForSelector('.pv-detalle .pv-falla');
await pg.selectOption('.pv-falla select', 'ventilador_detenido');
const t0Falla = Date.now();
await pg.click('.pv-falla button[type=submit]');
const msCelda = await pg.waitForSelector(`.pv-fila[data-base=${baseFalla}] td[data-col=vent].m-critico`, { timeout: 5000 }).then(() => Date.now() - t0Falla, () => null);
revisar(!!(await pg.$(`.pv-fila[data-base=${baseFalla}] td[data-col=alarmas].m-critico`)), 'Planta: la columna Alarmas marca la alarma alta');
// La alarma aparece en las pestañas Alarmas y Eventos; tocar la base lleva de vuelta a Bases con su detalle
await panel(pg, 'eventos');
const msReg = await pg.waitForFunction((b) => [...document.querySelectorAll('.pv-registro li')].some((l) => l.textContent.includes(b) && l.textContent.includes('VENTILADOR_DETENIDO')), baseFalla, { timeout: 5000, polling: 50 }).then(() => Date.now() - t0Falla, () => null);
revisar(msReg !== null && msCelda !== null && msReg < 5000, `Planta: falla inyectada en ${baseFalla} → celda marcada (${msCelda} ms) y evento en la pestaña Eventos (${msReg} ms), < 5 s`);
await sinScroll(pg, 'En vivo · Eventos');
await panel(pg, 'alarmas');
revisar(!!(await pg.$(`.hoja-alarmas tr[data-base=${baseFalla}]`)), `En vivo: la pestaña Alarmas lista la alarma de ${baseFalla}`);
await pg.screenshot({ path: `${out}/planta-falla.png` });
await sinScroll(pg, 'En vivo · Alarmas');
await pg.click(`.hoja-alarmas tr[data-base=${baseFalla}] .pv-reg-base`); await pg.waitForTimeout(300);
revisar(!!(await pg.$('.pestanas [data-pestana=bases][aria-selected=true]')) && !!(await pg.$(`.pv-fila[data-base=${baseFalla}].sel`)), 'En vivo: tocar la base de una alarma abre Bases con esa base elegida');
await panel(pg, 'tendencias'); await pg.waitForTimeout(400);
revisar((await pg.$eval('.pv-tend select', (e) => e.value)) === baseFalla && !!(await pg.$('.pv-tend-lado .pv-det-rollos')), 'En vivo: Tendencias muestra la base elegida con sus rollos');
await sinScroll(pg, 'En vivo · Tendencias');
await panel(pg, 'bases'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
// Exportar: .xlsx (bases y rollos, unidades en el encabezado) y CSV UTF-8 con BOM
const bajar = async (sel, nombre) => { const [d] = await Promise.all([pg.waitForEvent('download'), pg.click(sel)]); const ruta = `${out}/${nombre}`; await d.saveAs(ruta); return readFileSync(ruta); };
const xlsx = await bajar('button[data-exportar=xlsx]', 'planta.xlsx'), tx = xlsx.toString('utf8');
revisar(xlsx[0] === 0x50 && xlsx[1] === 0x4b && tx.includes('name="Bases"') && tx.includes('name="Rollos"') && tx.includes('T gas PV (°C)') && tx.includes('Espesor (mm)') && tx.includes('>B01<') && tx.includes('>B24<'),
  `Planta: exporta .xlsx con bases, rollos y unidades (${xlsx.length} bytes)`);
const csv = await bajar('button[data-exportar=csv]', 'planta.csv');
revisar(csv[0] === 0xef && csv[1] === 0xbb && csv[2] === 0xbf && csv.toString('utf8').includes('Dosis / requerida (–)'), 'Planta: exporta CSV UTF-8 con BOM');
// Gateway con URL inválida: estado de error y reintento, sin romper nada
await pg.click('.pv-fuente-sup .switch button:has-text("Gateway")');
await pg.fill('.pv-url input', 'esto no es una url');
await pg.click('.pv-url button');
await pg.waitForSelector('.pv-fuente-error', { timeout: 3000 });
const err1 = await pg.textContent('.pv-fuente-error'); await pg.waitForTimeout(3200);
const err2 = await pg.textContent('.pv-fuente-error');
revisar(/reintento/.test(err1) && /reintento/.test(err2) && err1 !== err2 && !!(await pg.$('.pv-vacio')), `Planta: gateway inválido muestra el error y reintenta («${err2}»)`);
await sinScroll(pg, 'Planta · gateway con error');
await pg.screenshot({ path: `${out}/planta-gateway.png` });
await pg.click('.pv-fuente-sup .switch button:has-text("Demo")');
await pg.waitForFunction(() => document.querySelectorAll('.pv-fila').length >= 20, null, { timeout: 5000 });
revisar(true, 'Planta: de vuelta a la fuente Demo');
// «Abrir en el simulador» lleva la carga y la receta de la base a la vista Horno 3D
await pg.waitForTimeout(1500);
const baseSim = await pg.$$eval('.pv-fila', (fs) => fs.find((f) => /Satur|Enfr/.test(f.querySelector('td[data-col=fase]').textContent))?.dataset.base);
await pg.click(`.pv-fila[data-base=${baseSim}] .pv-expandir`); await pg.waitForTimeout(200);
const nRollos = (await pg.$$('.pv-sub')).length;
await pg.click(`.pv-fila[data-base=${baseSim}] td[data-col=tgas]`); await pg.waitForSelector('.pv-detalle');
const recetaTxt = (await pg.textContent('.pv-det-sub')).match(/receta ([\d,]+) °C · ([\d.,]+) h/);
await pg.screenshot({ path: `${out}/planta-detalle.png` });
await pg.click('.pv-detalle button:has-text("Abrir en el simulador")');
await pg.waitForSelector('.lat-item[data-vista=horno][aria-current=page]'); await pg.waitForTimeout(800);
const resumen = await pg.textContent('.pestanas [data-pestana=receta] small');
revisar((await pg.$$('.barra')).length === nRollos && recetaTxt && resumen.includes(`${recetaTxt[1]} °C`) && resumen.includes(`${recetaTxt[2]} h`),
  `Planta: «Abrir en el simulador» lleva ${baseSim} (${nRollos} rollos, ${recetaTxt && recetaTxt[0]}) a Horno 3D («${resumen}»)`);
await pg.waitForSelector('.carga', { state: 'detached', timeout: 20000 }); await pg.waitForTimeout(1500);

// Sin scroll en todas las vistas, a 1440×900 y 1280×720
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(400);
  await seccion(pg, 'horno');
  await pg.keyboard.press('Escape');
  for (const p of ['receta', 'rollo', 'carga']) { await panel(pg, p); await sinScroll(pg, `Horno · pestaña ${p}`); }
  await elegirRollo(pg);
  await sinScroll(pg, 'Horno · pestaña rollo con un rollo elegido');
  await pg.screenshot({ path: `${out}/horno-rollo-${w}.png` });
  await panel(pg, 'carga');
  await pg.screenshot({ path: `${out}/horno-${w}.png` });
  await seccion(pg, 'dashboard');
  for (const s of ['optimizacion', 'rollos', 'termico', 'tablas']) {
    await panel(pg, s); await pg.waitForTimeout(350);
    await sinScroll(pg, `Dashboard · ${s}`);
    await pg.screenshot({ path: `${out}/dashboard-${s}-${w}.png` });
  }
  await seccion(pg, 'en-vivo'); await panel(pg, 'bases'); await pg.waitForSelector('.pv-fila');
  await sinScroll(pg, 'Planta en vivo'); await revisarTabla(pg, 'Planta en vivo');
  await pg.screenshot({ path: `${out}/planta-${w}.png` });
  await pg.click('.pv-fila[data-base=B03] .pv-expandir'); await pg.click('.pv-fila[data-base=B05] td[data-col=tgas]'); await pg.waitForTimeout(2500);
  await sinScroll(pg, 'Planta en vivo · cajón'); await revisarTabla(pg, 'Planta en vivo · rollos de B03');
  await pg.screenshot({ path: `${out}/planta-detalle-${w}.png` });
  await pg.keyboard.press('Escape'); await pg.click('.pv-fila[data-base=B03] .pv-expandir');
  for (const p of ['alarmas', 'tendencias', 'eventos']) { await panel(pg, p); await pg.waitForTimeout(300); await sinScroll(pg, `En vivo · ${p}`); }
  await panel(pg, 'bases');
  await seccion(pg, 'conexion'); await sinScroll(pg, 'Sección datos');
  await pg.screenshot({ path: `${out}/datos-${w}.png` });
  await datosFlujo(pg, w);
}
await pg.screenshot({ path: `${out}/datos.png` });
// Usar los rollos importados en el simulador
await seccion(pg, 'conexion');
await pg.setInputFiles('input[data-id=rollos]', { name: 'rollos.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV_ROLLOS) });
await pg.click('[data-id=usar-rollos]'); await pg.waitForTimeout(800);
revisar(!!(await pg.$('.vista-horno')) && (await pg.$$('.barra')).length >= 2, 'importar: los rollos del CSV pasan a la pila del simulador');

// Atajos 1–3
await pg.keyboard.press('2'); await pg.waitForTimeout(300);
revisar(!!(await pg.$('.lat-item[data-vista=dashboard][aria-current=page]')), 'la tecla 2 abre el dashboard');
await pg.keyboard.press('4'); await pg.waitForTimeout(300);
revisar(!!(await pg.$('.lat-item[data-vista=en-vivo][aria-current=page]')), 'la tecla 4 abre En vivo');

// Móvil
const mv = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
escuchar(mv, 'móvil: ');
await mv.goto(`${BASE}/dist/index.html`);
await mv.waitForSelector('.carga', { state: 'detached', timeout: 20000 }); await mv.waitForTimeout(5000);
await mv.screenshot({ path: `${out}/movil.png` });
const anchoMv = await mv.evaluate(() => document.documentElement.scrollWidth);
revisar(anchoMv <= 390, `móvil sin scroll horizontal (${anchoMv}px)`);
await mv.click('.pestanas [data-pestana=receta]'); await mv.waitForTimeout(600);
const orden = await mv.evaluate(() => { const v = document.querySelector('.visor').getBoundingClientRect(), p = document.querySelector('.horno-panel').getBoundingClientRect(); return v.bottom <= p.top + 1; });
revisar(orden && !!(await mv.$('.horno-panel input[type=range]')), 'móvil: la pestaña Receta muestra sus controles debajo del visor');
await mv.screenshot({ path: `${out}/movil-receta.png` });
await mv.click('.lat-item[data-vista=dashboard]'); await mv.waitForTimeout(1200);
await mv.screenshot({ path: `${out}/movil-dashboard.png` });
await mv.click('.lat-item[data-vista=en-vivo]'); await mv.waitForSelector('.pv-fila', { timeout: 5000 }); await mv.waitForTimeout(1500);
await mv.screenshot({ path: `${out}/movil-planta.png` });
const anchoPl = await mv.evaluate(() => document.documentElement.scrollWidth);
revisar(anchoPl <= 390 && (await mv.$$('.pv-fila')).length === 24, `móvil: Planta en vivo con 24 bases y sin scroll horizontal de página (${anchoPl}px)`);
await mv.click('.pv-fila[data-base=B02] td[data-col=tgas]'); await mv.waitForSelector('.pv-detalle'); await mv.waitForTimeout(1200);
await mv.screenshot({ path: `${out}/movil-planta-detalle.png` });
await mv.keyboard.press('Escape'); await mv.click('.lat-conexion'); await mv.waitForTimeout(500);
revisar((await mv.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'móvil: Datos y conexión sin scroll horizontal');
await mv.screenshot({ path: `${out}/movil-datos.png`, fullPage: true });
await b.close();
revisar(errores.length === 0, `sin errores de consola${errores.length ? ': ' + errores.join(' | ') : ''}`);
console.log(fallas.length ? `\n${fallas.length} revisión(es) fallaron` : '\nTodo bien');
process.exit(fallas.length ? 1 : 0);
