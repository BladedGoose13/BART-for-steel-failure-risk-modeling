// Servidor estático mínimo (sin dependencias) para probar dist/ y las páginas de prueba.
// Uso: npm run serve  →  http://localhost:8765/dist/index.html
import { createServer } from 'http';
import { readFile } from 'fs/promises';
import { extname, join, normalize } from 'path';
const PUERTO = +(process.env.PORT || 8765), RAIZ = process.cwd();
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.csv': 'text/csv' };
createServer(async (req, res) => {
  const ruta = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const datos = await readFile(join(RAIZ, ruta.endsWith('/') ? join(ruta, 'index.html') : ruta));
    res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream' }); res.end(datos);
  } catch { res.writeHead(404); res.end('No encontrado'); }
}).listen(PUERTO, () => console.log(`http://localhost:${PUERTO}/dist/index.html`));
