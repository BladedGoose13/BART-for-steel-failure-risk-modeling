#!/usr/bin/env node
// Genera config/tags.planta-virtual.json (EJEMPLO) para el gateway: 24 bases con, por variable, el campo
// `opcua` o `mqtt` según el protocolo por el que la publica la planta virtual. Fuente: src/catalogo.js
// y config/puertos.json. Uso: node tools/planta-virtual/generar_tags.mjs [salida.json]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConectorSimulado } from '../../gateway/src/conectores/simulado.js';
import { crearRelojManual } from '../../gateway/src/reloj.js';
import { VARIABLES, GRUPO, NODO_NAVE, NODO_PERFILADOR, nodeIdOpcUa, nombreBase } from './src/catalogo.js';
import { leerPuertos } from './src/puertos.js';

export async function generarTags({ nBases = 24, puertos = leerPuertos() } = {}) {
  // mismo reparto de hornos y naves que la planta virtual (ConectorSimulado)
  const c = new ConectorSimulado({ reloj: crearRelojManual(), nBases, fallas: false, estimaciones: false });
  await c.conectar();
  const catalogo = c.bases();
  const bases = {};
  for (const [i, b] of catalogo.entries()) {
    const base = nombreBase(i);
    const variables = {};
    for (const v of VARIABLES) {
      const e = {};
      if (v.protocolo === 'opcua') e.opcua = nodeIdOpcUa(base, v.ruta); else e.mqtt = `${base}/${v.metrica}`;
      if (v.unidad) e.unidad = v.unidad;
      variables[v.variable] = e;
    }
    bases[base] = { horno: b.horno, gas: b.gas, nave: b.nave, variables };
  }
  return {
    ejemplo: true,
    planta_virtual: true,
    _nota: 'EJEMPLO. Planta virtual simulada (tools/planta-virtual): NO son tags de Ternium. Generado por tools/planta-virtual/generar_tags.mjs; no editar a mano. Solo lectura.',
    _campos: `opcua = nodeId (control y proceso) · mqtt = métrica Sparkplug '<dispositivo>/<métrica>' (atmósfera, estados, T_carga del perfilador, nodo ${NODO_PERFILADOR}). Cada variable va por UN protocolo; con GATEWAY_FUENTE=opcua solo llegan las de opcua, con mqtt solo las de mqtt.`,
    fuente: 'opcua',
    opcua: { endpoint: `opc.tcp://localhost:${puertos.opcua}`, intervaloMuestreoMs: 2000 },
    mqtt: { url: `mqtt://localhost:${puertos.mqtt}`, grupo: GRUPO, nodo: [NODO_NAVE, NODO_PERFILADOR] },
    bases,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const salida = process.argv[2] || fileURLToPath(new URL('../../config/tags.planta-virtual.json', import.meta.url));
  const tags = await generarTags();
  writeFileSync(salida, JSON.stringify(tags, null, 2) + '\n');
  console.log(`${salida}: ${Object.keys(tags.bases).length} bases`);
}
