// Pruebas de la implementación por tabla de consulta del modelo de propiedades
import { readFileSync } from 'node:fs';
import { evaluar, predecir, configurarModelo, modeloActual } from '../src/model.js';
const tabla = JSON.parse(readFileSync(new URL('../src/modelo_tabla_ejemplo.json', import.meta.url)));
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FALLA', m); process.exit(1); } console.log('ok ', m); n++; };
const rollo = (o = {}) => ({ familia: 'CS', espesor: 0.8, reduccion: 60, ...o });
const media = (a) => a.reduce((x, y) => x + y, 0) / a.length;

ok(modeloActual() === 'demo', 'el modelo por defecto es demo');
const demo = evaluar(rollo(), 1.5, 'general');
configurarModelo({ tipo: 'tabla', tabla });
ok(modeloActual() === 'tabla', 'configurarModelo cambia a tabla');

// En un nodo de la rejilla, la tabla devuelve exactamente los draws guardados
const nodo = tabla.familias.CS.mu[3][1][1];   // dosis 1.2, espesor 0.8, reducción 60
const p = predecir(rollo(), 1.2);
ok(p.mu[0].length === nodo[0].length && p.mu.every((m, k) => m.every((v, d) => Math.abs(v - nodo[k][d]) < 1e-9)), 'nodo de la rejilla: valores exactos');

// Interpolación: punto medio entre dos nodos de dosis (escala log) está entre ambos
const a = media(predecir(rollo(), 0.6).mu[0]), b = media(predecir(rollo(), 1.2).mu[0]), c = media(predecir(rollo(), Math.sqrt(0.6 * 1.2)).mu[0]);
ok(Math.abs(c - (a + b) / 2) < 1e-6, 'interpolación lineal en log(dosis)');
const e1 = media(predecir(rollo({ espesor: 0.8 }), 1.2).mu[0]), e2 = media(predecir(rollo({ espesor: 1.2 }), 1.2).mu[0]), em = media(predecir(rollo({ espesor: 1.0 }), 1.2).mu[0]);
ok(Math.abs(em - (e1 + e2) / 2) < 1e-6, 'interpolación lineal en espesor');

// La tabla (generada del demo) concuerda con el demo en la rejilla
const t = evaluar(rollo(), 1.2, 'general'); configurarModelo({ tipo: 'demo' });
const d = evaluar(rollo(), 1.2, 'general');
ok(Math.abs(t.props[0].media - d.props[0].media) < 1.5 && Math.abs(t.p - d.p) < 0.05, 'tabla ≈ demo en un nodo');
configurarModelo({ tipo: 'tabla', tabla });

// Fuera de dominio: sujeta al borde, marca fuera y ensancha la dispersión
const dentro = predecir(rollo(), 0.3), fuera = predecir(rollo(), 0.02), muy = predecir(rollo(), 100);
const sd = (a) => { const m = media(a); return Math.sqrt(media(Array.from(a, (x) => (x - m) ** 2))); };
ok(evaluar(rollo(), 0.02, 'general').fuera && evaluar(rollo(), 100, 'general').fuera, 'fuera del historial se marca fuera');
ok(Math.abs(media(fuera.mu[0]) - media(dentro.mu[0])) < 1e-6 || sd(fuera.mu[0]) > sd(dentro.mu[0]), 'fuera de dominio: sin extrapolar, más dispersión');
ok(sd(muy.mu[0]) > sd(predecir(rollo(), 6).mu[0]), 'dosis muy alta: dispersión mayor que en el borde');
ok(predecir(rollo({ espesor: 9, reduccion: 99 }), 1).mu[0].every(Number.isFinite), 'rollo fuera de la rejilla: sujeto al borde, finito');
const ev = evaluar(rollo(), 1.5, 'general');
ok(ev.p >= 0 && ev.p <= 1 && ev.pDraws.length === nodo[0].length && ev.p90 >= ev.p10, 'evaluar con tabla: riesgo válido');
ok(predecir(rollo({ familia: 'XX' }), 1).mu[0].every(Number.isFinite), 'cualquier familia usa la de la tabla (acero general, sin familia): no truena');
let err = null; try { configurarModelo({ tipo: 'tabla', tabla: {} }); } catch (e) { err = e; }
ok(err, 'tabla inválida se rechaza');
configurarModelo({ tipo: 'demo' });
ok(evaluar(rollo(), 1.5, 'general').p === demo.p, 'volver a demo da el mismo resultado');
console.log(`${n} pruebas de la tabla del modelo`);
