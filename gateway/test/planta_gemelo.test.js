// Gemelo del gateway contra la planta virtual REAL (puertos efímeros): estimaciones con p/p10/p90 numéricos a partir
// de la T medida por OPC UA y de los metadatos del ciclo por MQTT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearConector } from '../src/conectores/index.js';
import { Gateway } from '../src/gateway.js';
import { GemeloGateway } from '../src/gemelo.js';
import { crearRelojReal } from '../src/reloj.js';
import { arrancar } from '../../tools/planta-virtual/util-pruebas.js';
import { esperar } from '../util/real.js';

test('planta virtual -> gateway: mensajes estimacion con p, p10 y p90 numéricos y coherentes', { timeout: 90000 }, async () => {
  const velocidad = 60;
  const pv = await arrancar({ perfilador: 'B07', rebirthCadaS: 1, velocidad });
  const reloj = crearRelojReal();
  const conector = crearConector({ fuente: 'planta', reloj, opcua: { endpoint: pv.endpointOpcUa }, mqtt: { url: pv.urlMqtt }, esperaInicialMs: 100, esperaMaxMs: 400, jitter: 0 });
  const gateway = new Gateway({ conector, reloj, gemelo: new GemeloGateway({ velocidad }), estimacionMs: 1000 });
  const estimaciones = [];
  gateway.suscribir((m) => { if (m.tipo === 'estimacion') estimaciones.push(m); });
  try {
    await gateway.iniciar({ intervaloMs: 250 });
    // varias bases estimadas, con al menos 3 estimaciones de alguna base ya avanzada (dosis > 0)
    await esperar(() => new Set(estimaciones.map((e) => e.base)).size >= 4 && estimaciones.some((e) => e.rollos.some((r) => r.dosis > 0)), 60000, 'estimaciones con dosis');
    for (const e of estimaciones) {
      assert.match(e.base, /^B\d\d$/); assert.match(e.t, /^\d{4}-\d\d-\d\dT/);
      assert.equal(typeof e.degradada, 'boolean'); assert.equal(e.ejemplo, true);
      assert.ok(e.rollos.length >= 2);
      for (const r of e.rollos) {
        for (const k of ['posicion', 'T_frio', 'dosis', 'dosis_req', 'p', 'p10', 'p90']) assert.equal(typeof r[k], 'number', `${e.base} ${k}`);
        assert.ok(r.eta_dosis === null || /^\d{4}-\d\d-\d\dT/.test(r.eta_dosis));
        // p es la MEDIA del posterior (como en la app) y p10/p90 sus percentiles: con un posterior muy sesgado (p cerca de 0
        // o de 1) la media puede quedar fuera de [p10, p90]; lo que siempre vale es p10 ≤ p90 y todo dentro de [0, 1]
        assert.ok(r.p10 <= r.p90 && r.p10 >= 0 && r.p90 <= 1 && r.p >= 0 && r.p <= 1, `${e.base}: (${r.p10}, ${r.p}, ${r.p90})`);
        assert.ok(r.T_frio > 0 && r.T_frio < 800);
      }
    }
    // el perfilador de B07 contrasta el rollo 1 cuando B07 está en proceso
    const conCarga = estimaciones.find((e) => e.base === 'B07' && e.rollos[0].T_carga !== undefined);
    if (conCarga) assert.equal(typeof conCarga.rollos[0].dif_T_carga, 'number');
  } finally { await gateway.detener(); await pv.detener(); }
});
