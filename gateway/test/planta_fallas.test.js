// Extremo a extremo con la planta virtual REAL (puertos efímeros): las fallas inyectadas en la planta deben
// producir las alarmas del normalizador, y los ceros legítimos no deben producir SENSOR_CONGELADO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearConector } from '../src/conectores/index.js';
import { Gateway } from '../src/gateway.js';
import { crearRelojReal } from '../src/reloj.js';
import { arrancar } from '../../tools/planta-virtual/util-pruebas.js';
import { esperar } from '../util/real.js';

const H = 3600 * 1000;

test('planta virtual -> gateway: termopar_congelado, ventilador_detenido y punto_rocio_alto disparan sus alarmas', { timeout: 120000 }, async () => {
  const pv = await arrancar({ perfilador: 'B07', rebirthCadaS: 1, velocidad: 300 });
  const reloj = crearRelojReal();
  const conector = crearConector({ fuente: 'planta', reloj, opcua: { endpoint: pv.endpointOpcUa }, mqtt: { url: pv.urlMqtt }, esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0 });
  const gateway = new Gateway({ conector, reloj });
  const alarmas = [];
  gateway.suscribir((m) => { if (m.tipo === 'alarma') alarmas.push(m); });
  try {
    await gateway.iniciar({ intervaloMs: 250 });
    await esperar(() => gateway.estadoInicial().bases.every((b) => b.ciclo?.fase), 20000, 'fase de todas las bases');
    // tres bases en saturación con al menos 6 h de planta por delante (≈ 72 s reales a x300)
    const libres = pv.planta.nombres.filter((b) => {
      const { c } = pv.planta.detalle(b);
      return pv.planta.fase(b) === 'saturacion' && (c.inicio + c.tFinSat * H - pv.planta.reloj.ahora()) / H > 6;
    });
    assert.ok(libres.length >= 3, `bases en saturación disponibles: ${libres.length}`);
    const [bCong, bVent, bRocio] = libres;
    await esperar(() => ['T_gas_pv', 'vent_rpm', 'punto_rocio'].every((v) => gateway.valores.get(bCong)?.[v] && gateway.valores.get(bVent)?.[v] && gateway.valores.get(bRocio)?.[v]), 15000, 'valores');

    pv.planta.inyectarFalla(bCong, 'termopar_congelado');
    pv.planta.inyectarFalla(bVent, 'ventilador_detenido');
    pv.planta.inyectarFalla(bRocio, 'punto_rocio_alto');
    const activa = (base, codigo, variable) => alarmas.find((a) => a.base === base && a.codigo === codigo && a.variable === variable && a.activa);
    await esperar(() => activa(bCong, 'SENSOR_CONGELADO', 'T_gas_pv'), 40000, 'SENSOR_CONGELADO de T_gas_pv');
    await esperar(() => activa(bVent, 'VENTILADOR_DETENIDO', 'vent_rpm'), 30000, 'VENTILADOR_DETENIDO');
    await esperar(() => activa(bRocio, 'ATMOSFERA', 'punto_rocio'), 30000, 'ATMOSFERA por punto de rocío');
    assert.equal(activa(bCong, 'SENSOR_CONGELADO', 'T_gas_pv').severidad, 'alta');
    assert.equal(gateway.valores.get(bCong).T_gas_pv.q, 'uncertain', 'el dato pegado baja a calidad dudosa');

    // dejar correr un rato más: los ceros legítimos (ventilador parado incluido) no generan congelados falsos
    await new Promise((ok) => setTimeout(ok, 8000));
    const congeladas = alarmas.filter((a) => a.codigo === 'SENSOR_CONGELADO' && a.activa);
    const inesperadas = congeladas.filter((a) => !(a.base === bCong && ['T_gas_pv', 'T_campana_int'].includes(a.variable)));
    assert.deepEqual(inesperadas.map((a) => `${a.base}/${a.variable}`), [], 'sin SENSOR_CONGELADO falsos');
  } finally { await gateway.detener(); await pv.detener(); }
});
