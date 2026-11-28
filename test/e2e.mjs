// Prueba de punta a punta en Chromium (Playwright): carga, quitar/agregar rollos, girar la cámara,
// reproducir, menú lateral, sub-vistas del dashboard, revisión "sin scroll" y móvil.
// Requiere `npm run build` y `npm run serve` en otra terminal.
// Variables: BASE_URL (por defecto http://localhost:8765), CHROME_PATH (opcional).
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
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
const seccion = async (pg, id) => { await pg.click(`.lat-item[data-seccion=${id}]`); await pg.waitForTimeout(500); };
const panel = async (pg, id) => {
  const abierto = await pg.$(`.acordeon[data-panel=${id}].abierto`);
  if (!abierto) await pg.click(`.acordeon[data-panel=${id}] .ac-cab`);
  await pg.waitForTimeout(350);
};

const elegirRollo = async (pg) => {
  for (let i = 0; i < 2 && !(await pg.$('.acordeon[data-panel=rollo].abierto')); i++) { await (await pg.$$('.barra'))[0].click(); await pg.waitForTimeout(400); }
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
revisar(!!(await pg.$('.acordeon[data-panel=rollo].abierto .ajustes-rollo')), 'elegir un rollo abre el panel «Rollo»');
await panel(pg, 'carga');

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

// Sin scroll en todas las vistas, a 1440×900 y 1280×720
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(400);
  await seccion(pg, 'horno');
  for (const p of ['horno', 'receta', 'carga']) { await panel(pg, p); await sinScroll(pg, `Horno · panel ${p}`); }
  await panel(pg, 'carga'); await elegirRollo(pg);
  await sinScroll(pg, 'Horno · panel rollo');
  await pg.screenshot({ path: `${out}/horno-rollo-${w}.png` });
  await panel(pg, 'carga');
  await pg.screenshot({ path: `${out}/horno-${w}.png` });
  await seccion(pg, 'dashboard');
  for (const s of ['optimizacion', 'rollos', 'termico', 'tablas']) {
    await pg.click(`.lat-sub button[data-sub=${s}]`); await pg.waitForTimeout(700);
    await sinScroll(pg, `Dashboard · ${s}`);
    await pg.screenshot({ path: `${out}/dashboard-${s}-${w}.png` });
  }
  for (const id of ['planta', 'datos']) { await seccion(pg, id); await sinScroll(pg, `Sección ${id}`); }
}
await pg.screenshot({ path: `${out}/datos.png` });

// Atajos 1–4
await pg.keyboard.press('2'); await pg.waitForTimeout(300);
revisar(!!(await pg.$('.lat-item[data-seccion=dashboard][aria-current=page]')), 'la tecla 2 abre el dashboard');

// Móvil
const mv = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
escuchar(mv, 'móvil: ');
await mv.goto(`${BASE}/dist/index.html`);
await mv.waitForSelector('.carga', { state: 'detached', timeout: 20000 }); await mv.waitForTimeout(5000);
await mv.screenshot({ path: `${out}/movil.png` });
const anchoMv = await mv.evaluate(() => document.documentElement.scrollWidth);
revisar(anchoMv <= 390, `móvil sin scroll horizontal (${anchoMv}px)`);
await mv.click('.lat-item[data-seccion=dashboard]'); await mv.waitForTimeout(1200);
await mv.screenshot({ path: `${out}/movil-dashboard.png` });
await b.close();
revisar(errores.length === 0, `sin errores de consola${errores.length ? ': ' + errores.join(' | ') : ''}`);
console.log(fallas.length ? `\n${fallas.length} revisión(es) fallaron` : '\nTodo bien');
process.exit(fallas.length ? 1 : 0);
