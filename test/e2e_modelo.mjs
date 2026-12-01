// Prueba de la vista Modelo (Playwright, docs/14_pestana_modelo.md): la animación avanza, los modos de color cambian el
// mapa, Acomodo usa una sola escala para las dos pilas, la Curva muestra el ahorro en minutos con la advertencia de 715 °C,
// BART con ≤ 2 gráficas, sin scroll en escritorio y cero errores de consola. Requiere `npm run build` y `npm run serve`.
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
const BASE = process.env.BASE_URL || 'http://localhost:8765', URL0 = `${BASE}/dist/index.html`, out = 'test/capturas';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const errores = [], fallas = [];
const revisar = (ok, msg) => { if (!ok) fallas.push(msg); console.log(`${ok ? '✓' : '✗'} ${msg}`); };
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
const huella = (pg, sel = '.mod-pila canvas') => pg.$eval(sel, (c) => { const d = c.toDataURL(); let h = 0; for (let i = 0; i < d.length; i += 7) h = (h * 31 + d.charCodeAt(i)) | 0; return h; });

const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts|ERR_TUNNEL/.test(m.text())) errores.push(m.text()); });
pg.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
await pg.goto(`${URL0}#/recocido/modelo/mapas`);
await pg.waitForSelector('.carga', { state: 'detached', timeout: 20000 });
await pg.waitForSelector('.mod-pila canvas', { timeout: 20000 }); await pg.waitForTimeout(600);
revisar(!!(await pg.$('.lat-item[data-vista=modelo][aria-current=page]')), 'el menú marca Modelo');
revisar((await pg.$$eval('.mod-pila', (e) => e.length)) === 1, 'Mapas de calor: una pila animada');
revisar((await pg.$$eval('.mod-hito', (e) => e.length)) === 6, 'marcas en los 6 hitos del ciclo (INSTANTES de la celda 20)');
// la animación avanza
const t0 = await pg.$eval('.mod-t b', (e) => e.textContent);
const h0 = await huella(pg);
await pg.click('.mod-repro .icono'); await pg.waitForTimeout(1500);
const t1 = await pg.$eval('.mod-t b', (e) => e.textContent);
revisar(t1 !== t0 && parseFloat(t1.replace(',', '.')) > 0, `la animación avanza (${t0} → ${t1} h)`);
await pg.click('.mod-repro .icono');
revisar((await huella(pg)) !== h0, 'el mapa cambia con el tiempo');
// los modos cambian el mapa
let previa = await huella(pg);
for (const m of ['comun', 'deficit', 'diametral', 'propia']) {
  await pg.click(`[data-modo=${m}]`); await pg.waitForTimeout(250);
  const h = await huella(pg), modo = await pg.$eval('.mod-pila canvas', (c) => c.dataset.modo);
  revisar(h !== previa && modo === m, `modo ${m}: el mapa cambia`);
  previa = h;
}
const escD = await (async () => { await pg.click('[data-modo=deficit]'); await pg.waitForTimeout(200); return pg.$eval('.mod-pila canvas', (c) => c.dataset.escala.split('|').map(Number)); })();
revisar(Math.abs(escD[0] + escD[1]) < 1e-6 && escD[1] % 50 === 0, `déficit: escala simétrica en múltiplos de 50 (${escD.join(' a ')})`);
await pg.screenshot({ path: `${out}/modelo-mapas-1440.png` });
// Acomodo: una sola escala para antes y después
await pg.evaluate(() => { location.hash = '#/recocido/modelo/acomodo'; });
await pg.waitForSelector('.sub-acomodo .mod-pila canvas', { timeout: 20000 }); await pg.waitForTimeout(500);
const esc = await pg.$$eval('.sub-acomodo .mod-pila canvas', (cs) => cs.map((c) => c.dataset.escala));
revisar(esc.length === 2 && esc[0] === esc[1], `Acomodo: dos pilas con la misma escala (${esc.join(' / ')})`);
const kpis = await pg.$$eval('.mod-kpis b', (e) => e.map((x) => x.textContent));
revisar(kpis.length === 3 && kpis[1] === '×1.12', `Acomodo: peor rollo, margen ×1.12 y ciclo (${kpis.join(' · ')})`);
await pg.$$eval('input[aria-label="Tiempo del ciclo (h)"]', (els) => els.forEach((el) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, 32); el.dispatchEvent(new Event('input', { bubbles: true })); }));
await pg.waitForTimeout(300);
revisar(/terminó/.test(await pg.$eval('.sub-acomodo', (e) => e.textContent)), 'Acomodo: la pila nueva se congela con «terminó» al pasar su fin');
await pg.screenshot({ path: `${out}/modelo-acomodo-1440.png` });
// Curva: ahorro en minutos y advertencia visible
await pg.evaluate(() => { location.hash = '#/recocido/modelo/curva'; }); await pg.waitForTimeout(700);
const ahorro = await pg.$eval('.mod-ahorro', (e) => e.textContent);
revisar(/69 min/.test(ahorro) && /252 min/.test(ahorro) && /183 min/.test(ahorro) && /73 %/.test(ahorro), 'Curva: 69 min por control, 252 min con 715 °C y la advertencia (183 min, 73 %)');
revisar(/rampa 90 °C\/h hasta 339 °C/.test(await pg.$eval('.sub-curva', (e) => e.textContent)), 'Curva: la receta escrita como Receta.__repr__');
// BART: a lo más dos gráficas
await pg.evaluate(() => { location.hash = '#/recocido/modelo/bart'; }); await pg.waitForTimeout(500);
revisar((await pg.$$eval('.sub-bart .tarjeta', (e) => e.length)) <= 2, 'BART: a lo más dos gráficas');
await pg.screenshot({ path: `${out}/modelo-bart-1440.png` });
// sin scroll
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(250);
  const malos = [];
  for (const r of ['mapas', 'acomodo', 'curva', 'bart']) { await pg.evaluate((x) => { location.hash = x; }, `#/recocido/modelo/${r}`); await pg.waitForTimeout(500); const m = await desbordes(pg); if (m.length) malos.push(`${r}: ${m.join(', ')}`); }
  revisar(!malos.length, `Modelo sin scroll a ${w}×${h}${malos.length ? ': ' + malos.join(' | ') : ''}`);
}
// la carga del simulador: Mapas con su pila; Acomodo dice que solo está para la de referencia
await pg.evaluate(() => { location.hash = '#/recocido/modelo/mapas'; }); await pg.waitForTimeout(300);
await pg.click('button:has-text("Carga del simulador")'); await pg.waitForTimeout(200);
await pg.waitForFunction(() => !document.querySelector('main').textContent.includes('Calculando') && document.querySelector('.mod-pila canvas'), null, { timeout: 20000 });
revisar(!!(await pg.$('.mod-pila canvas')), 'carga del simulador: Mapas de calor con su pila');
await pg.evaluate(() => { location.hash = '#/recocido/modelo/acomodo'; }); await pg.waitForTimeout(300);
revisar(/Solo disponible para la carga de referencia/.test(await pg.$eval('main', (e) => e.textContent)), 'carga del simulador: Acomodo «solo disponible para la carga de referencia»');
// móvil
const mv = await b.newPage({ viewport: { width: 390, height: 844 } });
mv.on('pageerror', (e) => errores.push(`móvil pageerror: ${e.message}`));
await mv.goto(`${URL0}#/recocido/modelo/mapas`);
await mv.waitForSelector('.mod-pila canvas', { timeout: 25000 }); await mv.waitForTimeout(500);
revisar(await mv.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'móvil: Modelo sin scroll horizontal');
await mv.screenshot({ path: `${out}/modelo-movil.png` });
revisar(!errores.length, `sin errores de consola${errores.length ? ': ' + errores.slice(0, 5).join(' | ') : ''}`);
await b.close();
if (fallas.length) { console.log(`\n${fallas.length} fallas`); process.exit(1); }
console.log('\nModelo: todo bien');
