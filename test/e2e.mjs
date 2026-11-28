// Prueba de punta a punta en Chromium (Playwright): carga, quitar/agregar rollos, girar la cámara,
// reproducir, dashboard y móvil. Requiere `npm run build` y `npm run serve` en otra terminal.
// Variables: BASE_URL (por defecto http://localhost:8765), CHROME_PATH (opcional).
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
const BASE = process.env.BASE_URL || 'http://localhost:8765', out = 'test/capturas';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const errores = [], fallas = [];
const revisar = (ok, msg) => { if (!ok) fallas.push(msg); console.log(`${ok ? '✓' : '✗'} ${msg}`); };
const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
pg.on('console', (m) => { if (m.type() === 'error' && !/ternium-logo|favicon|fonts|ERR_TUNNEL|404/.test(m.text())) errores.push(m.text()); });
pg.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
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

// Arrastrar una ficha del patio a la pila (el ratón de Playwright no desplaza solo: la ficha debe estar visible)
await (await pg.$$('.ficha'))[4].scrollIntoViewIfNeeded();
const f = await (await pg.$$('.ficha'))[4].boundingBox(), m = await (await pg.$('.marco-pila')).boundingBox();
await pg.mouse.move(f.x + 10, f.y + 10); await pg.mouse.down();
for (let i = 1; i <= 12; i++) await pg.mouse.move(f.x + 10 + ((m.x + 140 - f.x - 10) * i) / 12, f.y + 10 + ((m.y + 60 - f.y - 10) * i) / 12);
await pg.mouse.up(); await pg.waitForTimeout(400);
revisar((await pg.$$('.barra')).length === 4, 'arrastrar del patio agrega el rollo');
await (await pg.$$('.ficha'))[1].click(); await pg.waitForTimeout(300);

// Girar la cámara y reproducir
const c = await (await pg.$('.lienzo')).boundingBox();
await pg.mouse.move(c.x + c.width / 2, c.y + 300); await pg.mouse.down(); await pg.mouse.move(c.x + c.width / 2 + 420, c.y + 330, { steps: 12 }); await pg.mouse.up();
await pg.keyboard.press('Space'); await pg.waitForTimeout(5000);
await pg.screenshot({ path: `${out}/giro.png` });

// Dashboard
await pg.click('.secciones button:nth-child(2)'); await pg.waitForTimeout(1500);
await pg.screenshot({ path: `${out}/dashboard.png`, fullPage: true });
const alto = await pg.evaluate(() => document.documentElement.scrollHeight);
revisar(alto <= 900, `dashboard sin scroll a 1440×900 (alto ${alto}px)`);

// Móvil
const mv = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
mv.on('pageerror', (e) => errores.push('móvil: ' + e.message));
await mv.goto(`${BASE}/dist/index.html`);
await mv.waitForSelector('.carga', { state: 'detached', timeout: 20000 }); await mv.waitForTimeout(5000);
await mv.screenshot({ path: `${out}/movil.png` });
await b.close();
revisar(errores.length === 0, `sin errores de consola${errores.length ? ': ' + errores.join(' | ') : ''}`);
console.log(fallas.length ? `\n${fallas.length} revisión(es) fallaron` : '\nTodo bien');
process.exit(fallas.length ? 1 : 0);
