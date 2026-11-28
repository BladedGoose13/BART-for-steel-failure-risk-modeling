// Pruebas de la lectura y escritura del hash de navegación (Node, sin navegador)
import { leerHash, hashDe, normalizar, VISTAS, POR_DEFECTO } from '../src/navegacion.js';
let fallas = 0;
const ok = (c, m) => { console.log(`${c ? 'ok ' : 'MAL'} ${m}`); if (!c) fallas++; };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(igual(leerHash(''), POR_DEFECTO), 'hash vacío → Recocido · Horno 3D · Carga');
ok(igual(leerHash('#/recocido/dashboard/termico'), { proceso: 'recocido', vista: 'dashboard', pestana: 'termico' }), 'lee proceso, vista y pestaña');
ok(igual(leerHash('#/recocido/en-vivo'), { proceso: 'recocido', vista: 'en-vivo', pestana: 'bases' }), 'sin pestaña → primera de la vista');
ok(igual(leerHash('#/recocido/dashboard/nada'), { proceso: 'recocido', vista: 'dashboard', pestana: 'optimizacion' }), 'pestaña inválida → primera de la vista');
ok(igual(leerHash('#/recocido/xyz/receta'), { proceso: 'recocido', vista: 'horno', pestana: 'receta' }), 'vista inválida → Horno 3D');
ok(leerHash('#/laminado/dashboard/tablas').proceso === 'recocido', 'proceso «próximamente» → Recocido');
ok(leerHash('#/acero/horno').proceso === 'recocido', 'proceso inválido → Recocido');
ok(igual(leerHash('#/recocido/conexion/algo'), { proceso: 'recocido', vista: 'conexion', pestana: null }), 'Conexión no tiene pestañas');
ok(leerHash('#/%E0%A4%A/horno').vista === 'horno', 'un segmento mal codificado no rompe la lectura');
ok(hashDe({ proceso: 'recocido', vista: 'dashboard', pestana: 'termico' }) === '#/recocido/dashboard/termico', 'escribe el hash');
ok(hashDe({ vista: 'conexion' }) === '#/recocido/conexion', 'hash de Conexión sin pestaña');
for (const v of VISTAS) for (const p of v.pestanas) ok(igual(leerHash(hashDe({ proceso: 'recocido', vista: v.id, pestana: p.id })), normalizar({ proceso: 'recocido', vista: v.id, pestana: p.id })), `ida y vuelta ${v.id}/${p.id}`);
console.log(fallas ? `\n${fallas} prueba(s) fallaron` : '\nnavegación: todo bien');
process.exit(fallas ? 1 : 0);
