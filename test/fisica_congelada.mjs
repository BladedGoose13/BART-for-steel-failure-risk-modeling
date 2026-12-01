// Vigila que `fisica/` sea la extracción TAL CUAL del notebook de Paulina (sin Python).
// Falla si alguien editó fisica/ a mano, si cambió una celda de origen sin regenerar, o si se regeneró
// desde otro notebook sin registrarlo en docs/CAMBIOS_FISICA.md. Ver docs/12_codigo_real.md §3.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const raiz = new URL('../', import.meta.url);
const leer = (r) => readFileSync(new URL(r, raiz), 'utf8');
const lf = (s) => s.replace(/\r\n/g, '\n');
const sha = (s) => createHash('sha256').update(lf(s), 'utf8').digest('hex');
const errores = [], avisos = [];
const REGENERAR = 'corre `python tools/extraer_fisica.py` y registra el cambio en docs/CAMBIOS_FISICA.md';

const man = JSON.parse(leer('fisica/MANIFIESTO.json'));
const textoNb = leer(man.notebook.ruta);
const nb = JSON.parse(textoNb);
const fuente = (i) => { const s = nb.cells[i].source; return Array.isArray(s) ? s.join('') : s; };

// 1. Las celdas de origen no cambiaron desde la extracción
for (const [i, h] of Object.entries(man.celdas_origen)) {
  if (!nb.cells[+i] || sha(fuente(+i)) !== h) errores.push(`la celda ${i} del notebook cambió y fisica/ no se regeneró: ${REGENERAR}`);
}
if (sha(textoNb) !== man.notebook.sha256) avisos.push('el notebook cambió fuera de las celdas de origen (markdown o salidas); fisica/ sigue válida');

// 2. Nadie editó fisica/ a mano
for (const [n, h] of Object.entries(man.archivos)) {
  const ruta = `fisica/${n}`;
  if (!existsSync(new URL(ruta, raiz))) { errores.push(`falta ${ruta}: ${REGENERAR}`); continue; }
  if (sha(leer(ruta)) !== h) errores.push(`${ruta} fue editado a mano (no coincide con MANIFIESTO.json). fisica/ no se edita: ${REGENERAR}`);
}

// 3. Cada bloque es un tramo literal de su celda; las únicas líneas ajenas llevan [extractor]
let bloques = 0;
for (const n of Object.keys(man.archivos).filter((n) => n.endsWith('.py'))) {
  const lineas = lf(leer(`fisica/${n}`)).split('\n');
  let actual = null;
  const cerrar = () => {
    if (!actual) return;
    while (actual.lineas.length && !actual.lineas.at(-1).trim()) actual.lineas.pop();
    const celda = lf(fuente(actual.celda)).split('\n').slice(actual.a - 1, actual.b);
    if (celda.join('\n') !== actual.lineas.join('\n')) errores.push(`fisica/${n}: el bloque de la celda ${actual.celda} (líneas ${actual.a}-${actual.b}) no es copia literal del notebook`);
    bloques++; actual = null;
  };
  for (const l of lineas) {
    const m = l.match(/^# ── \[extractor\] celda (\d+) · líneas (\d+)-(\d+) ──$/);
    if (m) { cerrar(); actual = { celda: +m[1], a: +m[2], b: +m[3], lineas: [] }; continue; }
    if (actual) actual.lineas.push(l);
    else if (l.trim() && !l.includes('[extractor]')) errores.push(`fisica/${n}: línea fuera de un bloque sin marca [extractor]: «${l.slice(0, 60)}»`);
  }
  cerrar();
}

// 4. La versión del notebook de la que salió fisica/ está registrada en CAMBIOS_FISICA.md
const prefijo = man.notebook.sha256.slice(0, 12);
if (!leer('docs/CAMBIOS_FISICA.md').includes(prefijo)) errores.push(`docs/CAMBIOS_FISICA.md no registra la versión del notebook ${prefijo} de la que salió fisica/`);

for (const a of avisos) console.log(`aviso: ${a}`);
if (errores.length) { for (const e of errores) console.error(`FALLA ${e}`); process.exit(1); }
console.log(`fisica congelada: ok (${Object.keys(man.celdas_origen).length} celdas de origen, ${bloques} bloques literales, notebook ${prefijo})`);
