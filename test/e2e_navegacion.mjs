// Prueba de la navegación en 3 niveles (Playwright): proceso → vista → pestaña, hash de la URL, atrás/adelante,
// carga directa por hash, valores inválidos, proceso «próximamente», logo, sin scroll en escritorio y barra
// inferior en móvil. Requiere `npm run build` y `npm run serve`. Variables: BASE_URL, CHROME_PATH (opcionales).
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
const BASE = process.env.BASE_URL || 'http://localhost:8765', URL0 = `${BASE}/dist/index.html`, out = 'test/capturas';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const errores = [], fallas = [];
const revisar = (ok, msg) => { if (!ok) fallas.push(msg); console.log(`${ok ? '✓' : '✗'} ${msg}`); };
const escuchar = (pg, pre = '') => {
  pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts|ERR_TUNNEL/.test(m.text())) errores.push(pre + m.text()); });
  pg.on('pageerror', (e) => errores.push(`${pre}pageerror: ${e.message}`));
};
const abrir = async (pg, hash = '') => {
  await pg.goto(URL0 + hash);
  await pg.waitForSelector('.carga', { state: 'detached', timeout: 20000 }); await pg.waitForTimeout(800);
};
const hash = (pg) => pg.evaluate(() => location.hash);
const esperarHash = (pg, h) => pg.waitForFunction((x) => location.hash === x, h, { timeout: 3000 }).then(() => true, () => false);
const pestana = (pg) => pg.$eval('.pestanas [aria-selected=true]', (e) => e.dataset.pestana).catch(() => null);
const vista = (pg) => pg.$eval('.lateral [aria-current=page]', (e) => e.dataset.vista).catch(() => null);
const desbordes = (pg) => pg.evaluate(() => {
  const d = document.documentElement, malos = [];
  if (d.scrollHeight > innerHeight) malos.push(`página: alto ${d.scrollHeight}px`);
  if (d.scrollWidth > innerWidth) malos.push(`página: ancho ${d.scrollWidth}px`);
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    const y = /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const x = /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (y || x) malos.push(`${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}`);
  }
  return malos;
});

const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
escuchar(pg);

// ---------- Hash por defecto, menú y pestañas ----------
await abrir(pg);
revisar((await hash(pg)) === '#/recocido/horno/carga', `sin hash → #/recocido/horno/carga (${await hash(pg)})`);
revisar((await vista(pg)) === 'horno' && (await pestana(pg)) === 'carga', 'arranca en Horno 3D · Carga');
revisar((await pg.$$('.lat-nav .lat-item')).length === 4, 'el menú tiene 4 vistas');
const pestanasHorno = await pg.$$eval('.pestanas [role=tab]', (l) => l.map((e) => e.dataset.pestana).join());
revisar(pestanasHorno === 'carga,receta,rollo', `pestañas de Horno 3D: ${pestanasHorno}`);

// El visor 3D es el mismo elemento en las tres pestañas de Horno 3D (no se recrea)
await pg.$eval('.visor canvas', (c) => { c.dataset.marca = 'uno'; });
let visorFijo = true;
for (const p of ['receta', 'rollo', 'carga']) {
  await pg.click(`.pestanas [data-pestana=${p}]`); await pg.waitForTimeout(250);
  visorFijo = visorFijo && (await pg.$eval('.visor canvas', (c) => c.dataset.marca === 'uno' && c.getBoundingClientRect().width > 300));
  revisar(await esperarHash(pg, `#/recocido/horno/${p}`), `pestaña ${p} → #/recocido/horno/${p}`);
}
revisar(visorFijo, 'el visor 3D sigue visible (el mismo lienzo) en Carga, Receta y Rollo');
revisar(!!(await pg.$('.horno-panel .marco-pila')) && !!(await pg.$('.horno-panel .patio .ficha')), 'Carga: pila y patio en el panel');
await pg.click('.pestanas [data-pestana=receta]'); await pg.waitForTimeout(250);
revisar((await pg.$$('.horno-panel input[type=range]')).length === 2 && (await pg.$$('.horno-panel .opcion[role=radio]')).length >= 3, 'Receta: temperatura, tiempo y tipo de horno');
await pg.click('.pestanas [data-pestana=carga]'); await pg.waitForTimeout(250);

// Elegir un rollo cambia a la pestaña Rollo sin agregar entradas al historial
const largo0 = await pg.evaluate(() => history.length);
await (await pg.$$('.barra'))[0].click(); await pg.waitForTimeout(400);
revisar((await hash(pg)) === '#/recocido/horno/rollo' && !!(await pg.$('.horno-panel .ajustes-rollo')), 'elegir un rollo abre la pestaña Rollo con sus ajustes');
revisar((await pg.evaluate(() => history.length)) === largo0, 'el cambio automático a Rollo reemplaza la entrada del historial');
await pg.click('.horno-panel .fantasma-btn'); await pg.waitForTimeout(400);
revisar((await hash(pg)) === '#/recocido/horno/carga', 'quitar el rollo elegido vuelve a la pestaña Carga');

// Dashboard y sus pestañas; atrás y adelante
await pg.click('.lat-item[data-vista=dashboard]');
revisar(await esperarHash(pg, '#/recocido/dashboard/optimizacion'), 'menú Dashboard → #/recocido/dashboard/optimizacion');
await pg.click('.pestanas [data-pestana=termico]'); await pg.waitForTimeout(400);
revisar((await hash(pg)) === '#/recocido/dashboard/termico' && !!(await pg.$('.sub-termico')), 'pestaña Térmico → hash y contenido');
await pg.goBack(); await pg.waitForTimeout(400);
revisar((await hash(pg)) === '#/recocido/dashboard/optimizacion' && (await pestana(pg)) === 'optimizacion' && !!(await pg.$('.sub-opt')), 'atrás → Optimización');
await pg.goForward(); await pg.waitForTimeout(400);
revisar((await pestana(pg)) === 'termico' && !!(await pg.$('.sub-termico')), 'adelante → Térmico');

// En vivo y sus pestañas; al volver a una vista se recuerda su última pestaña
await pg.click('.lat-item[data-vista=en-vivo]');
revisar(await esperarHash(pg, '#/recocido/en-vivo/bases'), 'menú En vivo → #/recocido/en-vivo/bases');
await pg.waitForSelector('.pv-fila', { timeout: 5000 });
for (const [p, sel] of [['alarmas', '.pv-alarmas'], ['tendencias', '.pv-tend'], ['eventos', '.pv-eventos'], ['bases', '.pv-bases']]) {
  await pg.click(`.pestanas [data-pestana=${p}]`); await pg.waitForTimeout(300);
  revisar((await hash(pg)) === `#/recocido/en-vivo/${p}` && !!(await pg.$(sel)), `En vivo · ${p}: hash y contenido`);
}
await pg.click('.lat-item[data-vista=dashboard]'); await pg.waitForTimeout(300);
revisar((await hash(pg)) === '#/recocido/dashboard/termico', 'volver a Dashboard recuerda la pestaña Térmico');

// Teclado: 1–3 cambian de vista; flechas recorren las pestañas
await pg.keyboard.press('1'); await pg.waitForTimeout(300);
revisar((await vista(pg)) === 'horno', 'la tecla 1 abre Horno 3D');
await pg.keyboard.press('4'); await pg.waitForTimeout(300);
revisar((await vista(pg)) === 'en-vivo', 'la tecla 4 abre En vivo');
await pg.keyboard.press('3'); await pg.waitForTimeout(300);
revisar((await vista(pg)) === 'modelo', 'la tecla 3 abre Modelo');
await pg.keyboard.press('4'); await pg.waitForTimeout(300);
await pg.focus('.pestanas [aria-selected=true]'); await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(300);
revisar((await hash(pg)) === '#/recocido/en-vivo/alarmas' && (await pg.evaluate(() => document.activeElement.dataset.pestana)) === 'alarmas', '→ en las pestañas pasa a la siguiente y la enfoca');

// Conexión (pie del menú): punto de estado y vista Datos y conexión
const punto = await pg.$eval('.lat-conexion .punto', (e) => e.className);
revisar(/punto (ok|aviso|critico|tenue)/.test(punto), `Conexión muestra el estado de la fuente (${punto})`);
await pg.click('.lat-conexion');
revisar(await esperarHash(pg, '#/recocido/conexion') && !!(await pg.$('.datos [data-tarjeta=fuente]')), 'Conexión → #/recocido/conexion con la vista Datos y conexión');

// Proceso: Recocido activo, Laminado en frío deshabilitado y marcado «próximamente»
revisar(!!(await pg.$('.lat-proceso [data-proceso=recocido][aria-checked=true]')), 'proceso Recocido activo');
const lam = await pg.$eval('.lat-proceso [data-proceso=laminado]', (e) => ({ dis: e.disabled, txt: e.textContent }));
revisar(lam.dis && /próximamente/.test(lam.txt), 'Laminado en frío deshabilitado y marcado «próximamente»');
await pg.click('.lat-proceso [data-proceso=laminado]', { force: true }); await pg.waitForTimeout(200);
revisar((await hash(pg)).startsWith('#/recocido/'), 'tocar Laminado en frío no cambia el proceso');

// Logo: PNG incrustado (data URI), sin deformar, con fondo transparente
const logo = await pg.$eval('.logo-pastilla img', (i) => ({ src: i.src.slice(0, 22), nw: i.naturalWidth, nh: i.naturalHeight, r: i.getBoundingClientRect().width / i.getBoundingClientRect().height, fondo: getComputedStyle(i.parentElement).backgroundColor }));
revisar(logo.src === 'data:image/png;base64,' && logo.nw === 642 && logo.nh === 223 && Math.abs(logo.r - 642 / 223) < 0.04 && logo.fondo === 'rgba(0, 0, 0, 0)', `logo incrustado, 642×223, proporción ${logo.r.toFixed(3)}, sin pastilla (${logo.fondo})`);
await pg.screenshot({ path: `${out}/nav-conexion.png` });

// ---------- Carga directa por hash e inválidos ----------
const directo = await b.newPage({ viewport: { width: 1440, height: 900 } });
escuchar(directo, 'directo: ');
for (const [h, esperado, sel] of [
  ['#/recocido/dashboard/tablas', '#/recocido/dashboard/tablas', '.sub-tablas'],
  ['#/recocido/en-vivo/eventos', '#/recocido/en-vivo/eventos', '.pv-eventos'],
  ['#/recocido/horno/receta', '#/recocido/horno/receta', '.horno-panel input[type=range]'],
  ['#/laminado/dashboard/rollos', '#/recocido/dashboard/rollos', '.sub-rollos'],
  ['#/recocido/dashboard/nada', '#/recocido/dashboard/optimizacion', '.sub-opt'],
  ['#/xyz/abc/def', '#/recocido/horno/carga', '.marco-pila'],
  ['#basura', '#/recocido/horno/carga', '.marco-pila'],
]) {
  await abrir(directo, h);
  revisar((await hash(directo)) === esperado && !!(await directo.$(sel)), `carga directa ${h} → ${esperado}`);
}
// Cambiar el hash a mano también navega (hashchange)
await directo.evaluate(() => { location.hash = '#/recocido/en-vivo/alarmas'; }); await directo.waitForTimeout(400);
revisar((await vista(directo)) === 'en-vivo' && (await pestana(directo)) === 'alarmas', 'editar el hash a mano cambia de vista y pestaña');
await directo.evaluate(() => { location.hash = '#/recocido/en-vivo/zzz'; }); await directo.waitForTimeout(400);
revisar((await hash(directo)) === '#/recocido/en-vivo/bases', 'un hash inválido escrito a mano se corrige');
await directo.close();

// ---------- Sin scroll en escritorio: todas las vistas y pestañas ----------
const rutas = ['horno/carga', 'horno/receta', 'horno/rollo', 'dashboard/optimizacion', 'dashboard/rollos', 'dashboard/termico', 'dashboard/tablas',
  'modelo/mapas', 'modelo/acomodo', 'modelo/curva', 'modelo/bart', 'en-vivo/bases', 'en-vivo/alarmas', 'en-vivo/tendencias', 'en-vivo/eventos', 'conexion'];
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(300);
  const malos = [];
  for (const r of rutas) {
    await pg.evaluate((x) => { location.hash = x; }, `#/recocido/${r}`); await pg.waitForTimeout(r.startsWith('en-vivo') ? 700 : 450);
    const m = await desbordes(pg); if (m.length) malos.push(`${r}: ${m.join(', ')}`);
  }
  revisar(!malos.length, `sin scroll en las ${rutas.length} vistas y pestañas a ${w}×${h}${malos.length ? ': ' + malos.join(' | ') : ''}`);
  await pg.evaluate(() => { location.hash = '#/recocido/horno/carga'; }); await pg.waitForTimeout(400);
  await pg.screenshot({ path: `${out}/nav-horno-${w}.png` });
}

// ---------- Móvil 390×844: barra inferior con las 3 vistas, pestañas deslizables ----------
const mv = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
escuchar(mv, 'móvil: ');
await abrir(mv, '#/recocido/horno/carga');
const barra = await mv.$eval('.lat-nav', (e) => { const r = e.getBoundingClientRect(); return { pos: getComputedStyle(e).position, bottom: Math.round(r.bottom), n: e.querySelectorAll('.lat-item').length }; });
revisar(barra.pos === 'fixed' && barra.bottom === 844 && barra.n === 4, `móvil: barra inferior fija con 4 vistas (${JSON.stringify(barra)})`);
const fila = await mv.$eval('.pestanas', (e) => ({ x: getComputedStyle(e).overflowX, y: getComputedStyle(e).overflowY }));
revisar(fila.x === 'auto' && fila.y === 'hidden', `móvil: la fila de pestañas desliza a lo ancho (${fila.x}/${fila.y})`);
revisar((await mv.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'móvil: sin scroll horizontal de página en Horno 3D');
revisar(await mv.$eval('.lat-proceso [data-proceso=laminado]', (e) => e.disabled && e.getBoundingClientRect().right <= 390), 'móvil: selector de proceso visible en la cabecera');
await mv.click('.lat-item[data-vista=dashboard]'); await mv.waitForTimeout(800);
revisar((await hash(mv)) === '#/recocido/dashboard/optimizacion', 'móvil: la barra inferior abre Dashboard');
await mv.click('.pestanas [data-pestana=tablas]'); await mv.waitForTimeout(600);
revisar((await hash(mv)) === '#/recocido/dashboard/tablas' && (await mv.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'móvil: pestaña Tablas sin scroll horizontal de página');
await mv.click('.lat-item[data-vista=en-vivo]'); await mv.waitForSelector('.pv-fila', { timeout: 5000 });
await mv.click('.pestanas [data-pestana=eventos]'); await mv.waitForTimeout(500);
revisar((await hash(mv)) === '#/recocido/en-vivo/eventos' && (await mv.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'móvil: En vivo · Eventos sin scroll horizontal');
await mv.click('.lat-item[data-vista=horno]'); await mv.waitForTimeout(800);
await mv.screenshot({ path: `${out}/nav-movil.png` });
await b.close();

revisar(errores.length === 0, `sin errores de consola${errores.length ? ': ' + errores.join(' | ') : ''}`);
console.log(fallas.length ? `\n${fallas.length} revisión(es) fallaron` : '\nNavegación: todo bien');
process.exit(fallas.length ? 1 : 0);
