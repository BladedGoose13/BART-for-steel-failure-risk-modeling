// Página de prueba de la escena 3D con la carga por defecto
import { crearEscena } from '../../src/scene3d.js';
import { HORNOS, PATIO, paraMotor, pila } from '../../src/furnace.js';
import { simular, geometria, gas } from '../../src/engine.js';
const pm = Object.fromEntries(PATIO.map((r) => [r.modelo, r]));
const carga = ['cs08', 'if07', 'cs10', 'cs15'].map((m) => pm[m]);
const receta = { Tsat: 680, tSat: 14 };
const params = paraMotor(carga, 'pesqueria', receta, 250);
const sims = params.map((p) => simular(p));
const { ys } = pila(carga);
const q = new URLSearchParams(location.search);
const e = crearEscena(document.getElementById('lienzo'), document.getElementById('capa'), { alPasar: (h) => { window.ultimoPase = h; } });
const t = +(q.get('t') || 0);
e.estado.rollos = carga.map((r, k) => ({ id: 'r' + k, ...geometria(r), y0: ys[k], sim: sims[k] }));
e.estado.critico = 0;
e.estado.modo = q.get('modo') || 'T';
e.estado.capas.corte = q.get('corte') !== '0';
e.estado.capas.campanas = q.get('campanas') !== '0';
e.estado.proceso = { tR: 7, tS: 14, tEnd: 33, Tsat: 680, abierto: q.get('abierto') === '1', gasT: (x) => gas(x, params[0]) };
e.estado.tiempo = () => t;

window.escena = e;
