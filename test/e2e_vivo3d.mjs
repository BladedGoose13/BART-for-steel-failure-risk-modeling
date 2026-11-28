// Prueba del paso En vivo → Horno 3D (Playwright): clic en una base o en un rollo de la tabla abre el Horno 3D en modo en
// vivo (chip «En vivo · Bxx», carga y tiempo del store, rollo elegido con la cámara enfocada), el chip regresa a la fila,
// y el simulador conserva su receta y su carga. Requiere `npm run build` y `npm run serve`. Variables: BASE_URL, CHROME_PATH.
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
const desbordes = (pg) => pg.evaluate(() => {
  const d = document.documentElement, malos = [];
  if (d.scrollHeight > innerHeight) malos.push(`página: alto ${d.scrollHeight}px`);
  if (d.scrollWidth > innerWidth) malos.push(`página: ancho ${d.scrollWidth}px`);
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    if ((/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) || (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1)) malos.push(`${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}`);
  }
  return malos;
});
const filasListas = (pg) => pg.waitForFunction(() => document.querySelectorAll('.pv-fila').length >= 20, null, { timeout: 8000 });
// Resumen del simulador: lo que dicen las pestañas (carga, receta) y los rollos de la pila
const resumenSim = async (pg) => {
  await pg.click('.lat-item[data-vista=horno]'); await pg.click('.pestanas [data-pestana=carga]'); await pg.waitForTimeout(300);
  const carga = await pg.$eval('.pestanas [data-pestana=carga] small', (e) => e.textContent).catch(() => '');
  const receta = await pg.$eval('.pestanas [data-pestana=receta] small', (e) => e.textContent).catch(() => '');
  const pila = await pg.$$eval('.horno-panel .barra .nom', (l) => l.map((e) => e.textContent).join('|'));
  return { carga, receta, pila };
};
const lectura = (pg) => pg.evaluate(() => ({ t: parseFloat(document.querySelector('.lectura-t b').textContent.replace(',', '.')), fase: document.querySelector('.lectura-t span').textContent }));

const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
escuchar(pg);
await abrir(pg);

// El simulador arranca con una receta propia; la cambio para distinguirla de las de la planta
await pg.click('.pestanas [data-pestana=receta]'); await pg.waitForTimeout(200);
await pg.evaluate(() => {
  const r = [...document.querySelectorAll('.horno-panel input[type=range]')][1];
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '23');
  r.dispatchEvent(new Event('input', { bubbles: true }));
});
await pg.waitForTimeout(300);
const antes = await resumenSim(pg);
revisar(/23/.test(antes.receta) && !!antes.pila, `simulador antes: carga «${antes.carga}», receta «${antes.receta}»`);
// Pauso el simulador en un instante conocido (su animación de arranque sigue corriendo si no)
await pg.evaluate(() => { const r = document.querySelector('.pista input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '5'); r.dispatchEvent(new Event('input', { bubbles: true })); });
await pg.waitForTimeout(300);
const t0Sim = (await lectura(pg)).t;

// ---------- Clic en una base ----------
await pg.click('.lat-item[data-vista=en-vivo]'); await pg.waitForSelector('.pestanas [data-pestana=bases][aria-selected=true]'); await filasListas(pg);
const base = await pg.$$eval('.pv-fila', (fs) => fs.find((f) => /Satur/.test(f.querySelector('td[data-col=fase]').textContent))?.dataset.base);
revisar(!!base, `hay una base en saturación para probar (${base})`);
await pg.click(`.pv-fila[data-base=${base}] .pv-expandir`); await pg.waitForTimeout(200);
const nRollosTabla = await pg.evaluate((id) => { let n = 0, tr = document.querySelector(`.pv-fila[data-base=${id}]`)?.nextElementSibling; while (tr && tr.classList.contains('pv-sub')) { n++; tr = tr.nextElementSibling; } return n; }, base);
const tTabla = await pg.$eval(`.pv-fila[data-base=${base}] td[data-col=tciclo]`, (e) => parseFloat(e.textContent.replace(',', '.')));
await pg.click(`.pv-fila[data-base=${base}] .pv-ver3d`); await pg.waitForTimeout(1500);
revisar((await hash(pg)) === '#/recocido/horno/carga', `clic en la base abre Horno 3D (${await hash(pg)})`);
revisar((await pg.$eval('.chip-vivo', (e) => e.textContent.trim()).catch(() => null)) === `En vivo · ${base}`, `chip «En vivo · ${base}» en Horno 3D`);
const nLista = (await pg.$$('.horno-panel .vivo-lista .opcion-rollo')).length;
revisar(nLista === nRollosTabla && nLista > 0, `la carga es la real de la base: ${nLista} rollos (tabla: ${nRollosTabla}), no la del simulador (${antes.pila.split('|').length})`);
revisar(!(await pg.$('.horno-panel .marco-pila')) && !(await pg.$('.horno-panel .patio')), 'en vivo no aparecen la pila editable ni el patio del simulador');
await pg.waitForSelector('.horno-panel .opcion-rollo.sel', { timeout: 8000 }).catch(() => {});
const sel0 = await pg.$eval('.horno-panel .opcion-rollo.sel', (e) => e.dataset.posicion).catch(() => null);
revisar(!!sel0, `se elige el rollo crítico por defecto (pos. ${sel0})`);
const l1 = await lectura(pg);
revisar(Math.abs(l1.t - tTabla) < 1.2 && l1.t > 0, `el tiempo viene del store: ${l1.t} h en el reproductor vs ${tTabla} h de t ciclo (la carga dura 0.5 h)`);
revisar(/^Medido/.test(l1.fase), `la animación muestra lo medido: «${l1.fase}»`);
revisar(!!(await pg.$('.pista .marca-ahora')) && !!(await pg.$('.pista .proyeccion')), 'el reproductor marca «ahora» y la parte proyectada');
await pg.waitForFunction(() => document.querySelector('.e3d.pos.sel'), null, { timeout: 4000 }).catch(() => {});
const enfoque = await pg.evaluate(() => {
  const el = document.querySelector('.e3d.pos.sel'), lz = document.querySelector('.visor canvas');
  if (!el || !lz) return null;
  const r = el.getBoundingClientRect(), c = lz.getBoundingClientRect();
  return { pos: el.textContent, dy: Math.abs((r.top + r.height / 2) - (c.top + c.height / 2)) / c.height };
});
revisar(!!enfoque && enfoque.pos === sel0 && enfoque.dy < 0.2, `la cámara enfoca el rollo elegido (etiqueta ${enfoque && enfoque.pos}, a ${enfoque ? Math.round(enfoque.dy * 100) : '?'} % del centro)`);
revisar((await desbordes(pg)).length === 0, `1440×900: sin scroll en Horno 3D en vivo ${JSON.stringify(await desbordes(pg))}`);
await pg.screenshot({ path: `${out}/vivo3d_1440.png` });

// El tiempo sigue al de la planta; al soltar el reproductor deja de seguirlo y «Ahora» lo recupera
await pg.waitForTimeout(1200);
const l2 = await lectura(pg);
revisar(l2.t >= l1.t - 0.01, `sigue lo medido: ${l1.t} → ${l2.t} h`);
await pg.$eval('.pista input', (el) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(+el.max - 2)); el.dispatchEvent(new Event('input', { bubbles: true })); });
await pg.waitForTimeout(500);
const l3 = await lectura(pg);
revisar(/^Proyecci/.test(l3.fase), `más allá de «ahora» es proyección: «${l3.fase}» a las ${l3.t} h`);
await pg.click('.icono.ahora'); await pg.waitForTimeout(500);
const l4 = await lectura(pg);
revisar(Math.abs(l4.t - l2.t) < 0.6 && /^Medido/.test(l4.fase), `«Ahora» vuelve a lo medido (${l4.t} h)`);

// Elegir otro rollo desde el 3D (lista): cambia la pestaña a Rollo y la etiqueta elegida
const otra = await pg.$$eval('.horno-panel .opcion-rollo', (l) => l.map((e) => e.dataset.posicion).find((p) => p !== (document.querySelector('.opcion-rollo.sel') || {}).dataset?.posicion));
await pg.click(`.horno-panel .opcion-rollo[data-posicion="${otra}"]`); await pg.waitForTimeout(600);
revisar((await hash(pg)) === '#/recocido/horno/rollo' && (await pg.$eval('.vivo-rollo .hp-titulo', (e) => e.textContent).catch(() => '')).includes(`Pos. ${otra}`), `elegir el rollo ${otra} abre su ficha en la pestaña Rollo`);
revisar((await pg.$eval('.e3d.pos.sel', (e) => e.textContent).catch(() => null)) === otra, 'la escena marca el mismo rollo');

// ---------- El chip regresa a la fila ----------
await pg.click('.chip-vivo'); await pg.waitForTimeout(600);
revisar((await hash(pg)) === '#/recocido/en-vivo/bases', `el chip regresa a En vivo · Bases (${await hash(pg)})`);
revisar(!!(await pg.$(`.pv-fila[data-base=${base}].sel`)) && !!(await pg.$('.pv-detalle')), `${base} queda elegida y con su detalle abierto`);
revisar(!!(await pg.$(`.pv-fila[data-base=${base}] + .pv-sub.foco[data-posicion="${otra}"]`)) || !!(await pg.$(`.pv-sub.foco[data-posicion="${otra}"]`)), `el rollo ${otra} queda marcado en la tabla`);

// ---------- El simulador conserva su receta y su carga ----------
const despues = await resumenSim(pg);
revisar(!(await pg.$('.chip-vivo')), 'al volver a Horno 3D por el menú ya no está el modo en vivo');
revisar(despues.carga === antes.carga && despues.receta === antes.receta && despues.pila === antes.pila, `el simulador queda igual: «${despues.carga}», «${despues.receta}», pila ${despues.pila === antes.pila ? 'igual' : despues.pila}`);
revisar(Math.abs((await lectura(pg)).t - t0Sim) < 0.3, `y su reproductor conserva el instante (${t0Sim} → ${(await lectura(pg)).t} h)`);

// ---------- Clic en un rollo de la tabla ----------
await pg.click('.lat-item[data-vista=en-vivo]'); await pg.waitForSelector('.pv-fila'); await filasListas(pg);
if (!(await pg.$(`.pv-fila[data-base=${base}] + .pv-sub`))) await pg.click(`.pv-fila[data-base=${base}] .pv-expandir`);
await pg.waitForTimeout(200);
const pos2 = await pg.$$eval(`.pv-fila[data-base=${base}] ~ .pv-sub`, (l) => l.slice(0, 4).map((e) => e.dataset.posicion).at(-1));
await pg.click(`.pv-sub[data-posicion="${pos2}"]`); await pg.waitForTimeout(1500);
revisar((await hash(pg)) === '#/recocido/horno/rollo', `clic en un rollo de la tabla abre Horno 3D · Rollo (${await hash(pg)})`);
revisar((await pg.$eval('.vivo-rollo .hp-titulo', (e) => e.textContent).catch(() => '')).includes(`Pos. ${pos2}`) && (await pg.$eval('.e3d.pos.sel', (e) => e.textContent).catch(() => null)) === pos2, `queda elegido el rollo ${pos2} (ficha y escena)`);
revisar((await pg.$eval('.chip-vivo', (e) => e.textContent.trim()).catch(() => null)) === `En vivo · ${base}`, 'con el chip de su base');

// Atrás del navegador vuelve a la tabla y cierra el modo en vivo
await pg.goBack(); await pg.waitForTimeout(600);
revisar((await hash(pg)) === '#/recocido/en-vivo/bases' && !(await pg.$('.chip-vivo')), `atrás regresa a En vivo · Bases (${await hash(pg)})`);
revisar(!!(await pg.$(`.pv-sub.foco[data-posicion="${pos2}"]`)), `y deja marcado el rollo ${pos2}`);

// Salir por otra vista también cierra el modo en vivo
await pg.click(`.pv-fila[data-base=${base}] .pv-ver3d`); await pg.waitForTimeout(800);
await pg.click('.lat-item[data-vista=dashboard]'); await pg.waitForTimeout(500);
await pg.click('.lat-item[data-vista=horno]'); await pg.waitForTimeout(500);
revisar(!(await pg.$('.chip-vivo')) && !!(await pg.$('.horno-panel .marco-pila')), 'ir a Dashboard y volver deja el simulador, sin modo en vivo');

// ---------- 1280×720 ----------
await pg.setViewportSize({ width: 1280, height: 720 });
await pg.click('.lat-item[data-vista=en-vivo]'); await pg.waitForSelector('.pv-fila'); await pg.waitForTimeout(500);
await pg.click(`.pv-fila[data-base=${base}] .pv-ver3d`); await pg.waitForTimeout(1500);
for (const p of ['carga', 'receta', 'rollo']) {
  await pg.click(`.pestanas [data-pestana=${p}]`); await pg.waitForTimeout(300);
  const m = await desbordes(pg);
  revisar(m.length === 0, `1280×720: sin scroll en Horno 3D en vivo · ${p} ${JSON.stringify(m)}`);
}
await pg.screenshot({ path: `${out}/vivo3d_1280.png` });
await pg.close();

// ---------- Móvil ----------
const mv = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
escuchar(mv, 'móvil: ');
await abrir(mv, '#/recocido/en-vivo/bases'); await mv.waitForSelector('.pv-fila', { timeout: 8000 });
await mv.click('.pv-fila:nth-child(1) .pv-ver3d'); await mv.waitForTimeout(1500);
revisar(!!(await mv.$('.chip-vivo')) && (await mv.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), 'móvil: abre Horno 3D en vivo con el chip y sin scroll horizontal de página');
await mv.close();

revisar(errores.length === 0, `cero errores de consola${errores.length ? ': ' + errores.slice(0, 3).join(' | ') : ''}`);
await b.close();
console.log(fallas.length ? `\n${fallas.length} fallas` : '\nTodo en orden');
process.exit(fallas.length ? 1 : 0);
