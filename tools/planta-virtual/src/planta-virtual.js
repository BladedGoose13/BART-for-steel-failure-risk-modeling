// Orquestador de la planta virtual (EJEMPLO): física + servidor OPC UA + broker MQTT con nodos Sparkplug B
// (Nave1: 24 bases; Perfilador1: termopares de prueba). Los datos salen SOLO por protocolos reales.

import {
  GRUPO, NODO_NAVE, NODO_PERFILADOR, VARIABLES_NAVE, METRICAS_CICLO,
} from './catalogo.js';
import { PlantaFisica } from './fisica.js';
import { crearServidorOpcUa } from './servidor-opcua.js';
import { crearBroker, NodoBorde } from './sparkplug.js';
import { Perfilador } from './perfilador.js';
import { leerPuertos } from './puertos.js';
import { leerVentilador } from '../../../gateway/src/ventilador.js';

const DEFS_NAVE = [...VARIABLES_NAVE.map((v) => ({ metrica: v.metrica, tipo: v.tipo })), ...METRICAS_CICLO];
// Último evento "aproximado" según la fase, para el DBIRTH de un ciclo que ya venía en curso
const EVENTO_DE_FASE = { carga: 'carga_lista', calentamiento: 'campana_calentamiento_puesta', saturacion: 'inicio_saturacion', enfriamiento: 'fin_saturacion', descarga: 'fin_ciclo' };

const json = (o) => JSON.stringify(o);
const cuerpoCiclo = (ciclo) => ({
  'Ciclo/Id': { v: ciclo.id, q: 'good' },
  'Ciclo/Receta': { v: json({ Tsat: ciclo.receta.Tsat, tSat: ciclo.receta.tSat }), q: 'good' },
  'Ciclo/Carga': { v: json(ciclo.carga), q: 'good' },
});

export async function iniciarPlantaVirtual(opciones = {}) {
  const puertos = leerPuertos();
  const {
    velocidad = 60, semilla = 42, nBases = 24, host = '127.0.0.1',
    puertoOpcua = puertos.opcua, puertoMqtt = puertos.mqtt,
    perfilador: baseFijaPerfilador = null, fallas = [],
    periodoMs = 1000, periodoPerfiladorMs = 5000, rebirthCadaS = 30,
    log = () => {}, ventilador = leerVentilador(),   // h(rpm): config/ventilador.json (EJEMPLO), el mismo archivo del gateway
  } = opciones;

  const planta = new PlantaFisica({ velocidad, semilla, nBases, periodoPublicacionMs: periodoMs, ventilador });
  await planta.iniciar();
  for (const f of fallas) planta.inyectarFalla(f.base, f.tipo);
  if (baseFijaPerfilador && !planta.existe(baseFijaPerfilador)) throw new Error(`base desconocida para el perfilador: ${baseFijaPerfilador}`);

  const abiertos = [];
  const cerrarTodo = async () => { for (const f of abiertos.reverse()) { try { await f(); } catch { /* ya cerrado */ } } };
  try {
    const opcua = await crearServidorOpcUa({ puerto: puertoOpcua, host: opciones.hostOpcua ?? host, bases: planta.nombres, hostname: 'localhost' });
    abiertos.push(() => opcua.cerrar());
    const broker = await crearBroker({ puerto: puertoMqtt, host, grupo: GRUPO });
    abiertos.push(() => broker.cerrar());
    await opciones.alBrokerListo?.(broker);       // gancho (pruebas): el broker ya existe y los nodos aún no publican

    const ultimosNave = new Map();           // base -> valores MQTT más recientes (para DBIRTH/rebirth)
    const ciclosPublicados = new Map();      // base -> id del último ciclo publicado
    const nave = new NodoBorde({
      url: broker.url, grupo: GRUPO, nodo: NODO_NAVE, clientId: broker.nuevoIdInterno(NODO_NAVE),
      alRebirth: () => renacerNave(),
    });
    const nodoPerf = new NodoBorde({
      url: broker.url, grupo: GRUPO, nodo: NODO_PERFILADOR, clientId: broker.nuevoIdInterno(NODO_PERFILADOR),
      alRebirth: async () => { await nodoPerf.nacerNodo(); await perfilador.renacer(); },
    });
    await nave.conectar(); abiertos.push(() => nave.cerrar());
    await nodoPerf.conectar(); abiertos.push(() => nodoPerf.cerrar());
    const perfilador = new Perfilador({ planta, nodo: nodoPerf, baseFija: baseFijaPerfilador, semilla });

    const valoresNave = (snap) => {
      const m = {};
      for (const v of VARIABLES_NAVE) m[v.metrica] = snap.valores[v.variable];
      return m;
    };
    const eventoJson = (base, e, snap) => json({
      evento: e.evento, ciclo: e.ciclo, base, horno: snap.horno, fase: e.fase, t: new Date().toISOString(),
    });

    async function nacerBase(base, snap) {
      const valores = { ...valoresNave(snap), ...cuerpoCiclo(snap.ciclo) };
      valores['Ciclo/Evento'] = { v: json({ evento: EVENTO_DE_FASE[snap.ciclo.fase], ciclo: snap.ciclo.id, base, horno: snap.horno, fase: snap.ciclo.fase, t: new Date().toISOString(), reconstruido: true }), q: 'good' };
      ultimosNave.set(base, valores);
      ciclosPublicados.set(base, snap.ciclo.id);
      await nave.nacerDispositivo(base, DEFS_NAVE, valores);
    }
    async function renacerNave() {
      await nave.nacerNodo();
      for (const base of planta.nombres) {
        if (nave.dispositivoVivo(base)) { nave.dispositivos.get(base).vivo = false; await nave.nacerDispositivo(base, DEFS_NAVE, ultimosNave.get(base)); }
      }
    }

    let ocupado = false, contador = 0;
    async function tick() {
      if (ocupado) return;
      ocupado = true;
      try {
        planta.avanzar();
        const t = Date.now();
        const eventos = planta.tomarEventos();
        for (const base of planta.nombres) {
          const snap = planta.instantanea(base);
          opcua.actualizar(snap, t);
          if (snap.detenida) { await nave.muerteDispositivo(base); continue; }
          if (!nave.dispositivoVivo(base)) { await nacerBase(base, snap); continue; }
          const m = valoresNave(snap);
          if (ciclosPublicados.get(base) !== snap.ciclo.id) { Object.assign(m, cuerpoCiclo(snap.ciclo)); ciclosPublicados.set(base, snap.ciclo.id); }
          const evs = eventos.filter((e) => e.base === base);
          // los eventos de un mismo ciclo de publicación van en DDATA aparte; el último con los valores de proceso
          for (let k = 0; k < evs.length - 1; k++) await nave.datos(base, { 'Ciclo/Evento': { v: eventoJson(base, evs[k], snap), q: 'good' } }, t);
          if (evs.length) m['Ciclo/Evento'] = { v: eventoJson(base, evs[evs.length - 1], snap), q: 'good' };
          Object.assign(ultimosNave.get(base), m);
          await nave.datos(base, m, t);
        }
        contador++;
      } finally { ocupado = false; }
    }

    await tick();
    const temporizadores = [];
    temporizadores.push(setInterval(() => { tick().catch((e) => log(`error en el ciclo de publicación: ${e.message}`)); }, periodoMs));
    let perfOcupado = false;
    const tickPerfilador = async () => { if (perfOcupado) return; perfOcupado = true; try { await perfilador.tick(); } finally { perfOcupado = false; } };
    await tickPerfilador();
    temporizadores.push(setInterval(() => { tickPerfilador().catch((e) => log(`error del perfilador: ${e.message}`)); }, periodoPerfiladorMs));
    if (rebirthCadaS > 0) temporizadores.push(setInterval(() => { renacerNave().then(() => perfilador.renacer()).catch(() => {}); }, rebirthCadaS * 1000));

    let cerrado = false;
    const salida = {
      planta, perfilador, opcua, broker, nave, nodoPerfilador: nodoPerf, puertos: { opcua: opcua.puerto, mqtt: broker.puerto },
      endpointOpcUa: `opc.tcp://localhost:${opcua.puerto}`, urlMqtt: broker.url,
      get ciclos() { return contador; },
      tick, tickPerfilador,
      async detenerBase(base) { planta.detenerBase(base); await tick(); },
      async iniciarBase(base) { planta.iniciarBase(base); await tick(); },
      async detener() {
        if (cerrado) return;
        cerrado = true;
        for (const x of temporizadores) clearInterval(x);
        while (ocupado || perfOcupado) await new Promise((ok) => setTimeout(ok, 10));
        await cerrarTodo();
      },
    };
    return salida;
  } catch (e) { await cerrarTodo(); throw e; }
}
