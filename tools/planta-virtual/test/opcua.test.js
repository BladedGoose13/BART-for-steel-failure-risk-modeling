import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import opcua from 'node-opcua';
import { arrancar, clienteOpcUa, esperar, nodeId, dormir } from '../util-pruebas.js';

const { StatusCodes, DataType, AttributeIds } = opcua;

const pv = await arrancar();
const cli = await clienteOpcUa(pv);
after(async () => { await cli.cerrar(); await pv.detener(); });

test('OPC UA: B07 TC_Control.PV devuelve valores cambiantes con calidad buena y sello de reloj real', async () => {
  const valores = new Set();
  let ultimo;
  for (let i = 0; i < 12; i++) {
    ultimo = await cli.leer(nodeId('B07', 'TC_Control.PV'));
    assert.equal(ultimo.statusCode, StatusCodes.Good);
    assert.equal(ultimo.value.dataType, DataType.Double);
    valores.add(ultimo.value.value);
    await dormir(110);
  }
  assert.ok(valores.size >= 3, `valores distintos: ${valores.size}`);
  assert.ok([...valores].every((v) => v > 20 && v < 760), 'T del gas en rango físico');
  const edad = Date.now() - ultimo.sourceTimestamp.getTime();
  assert.ok(edad >= 0 && edad < 3000, `sourceTimestamp de reloj real (edad ${edad} ms)`);
});

test('OPC UA: namespace 2 y los NodeId del esquema de config/tags.ejemplo.json', async () => {
  const ns = await cli.sesion.readNamespaceArray();
  assert.equal(ns[2], 'urn:ejemplo:recocido:planta-virtual');
  for (const ruta of ['TC_Control.SP', 'TC_Control.PV', 'TC_Campana.PV', 'TC_Calentamiento.PV', 'Quemadores.Potencia', 'Ventilador.Velocidad', 'Ventilador.Corriente', 'Campana.Presion']) {
    for (const base of ['B01', 'B07', 'B24']) {
      const r = await cli.leer(nodeId(base, ruta));
      assert.equal(r.statusCode, StatusCodes.Good, `${base} ${ruta}: ${r.statusCode.name}`);
    }
  }
  const objetos = await cli.sesion.browse('ns=2;s=Recocido');
  assert.equal(objetos.references.length, 24, 'un objeto por base');
  const inexistente = await cli.leer(nodeId('B25', 'TC_Control.PV'));
  assert.notEqual(inexistente.statusCode, StatusCodes.Good);
});

test('OPC UA: solo lectura, la escritura de un cliente es rechazada', async () => {
  const id = nodeId('B07', 'TC_Control.SP');
  const antes = (await cli.leer(id)).value.value;
  const w = await cli.sesion.write({ nodeId: id, attributeId: AttributeIds.Value, value: { value: { dataType: DataType.Double, value: 1 } } });
  assert.equal(w, StatusCodes.BadNotWritable);
  const acceso = await cli.sesion.read({ nodeId: id, attributeId: AttributeIds.UserAccessLevel });
  assert.equal(acceso.value.value & 2, 0, 'sin bit CurrentWrite');
  assert.ok(Math.abs((await cli.leer(id)).value.value - antes) < 50);
});

test('OPC UA: calidad según el estado (termopar abierto = Bad, base detenida = BadOutOfService)', async () => {
  pv.planta.inyectarFalla('B05', 'termopar_abierto');
  await esperar(async () => (await cli.leer(nodeId('B05', 'TC_Control.PV'))).statusCode.value !== 0, 5000, 'calidad mala');
  const r = await cli.leer(nodeId('B05', 'TC_Control.PV'));
  assert.equal(r.statusCode, StatusCodes.BadSensorFailure);
  assert.equal(r.value.value, 1370);
  pv.planta.limpiarFalla('B05');
  await esperar(async () => (await cli.leer(nodeId('B05', 'TC_Control.PV'))).statusCode === StatusCodes.Good, 5000, 'calidad buena');

  await pv.detenerBase('B06');
  assert.equal((await cli.leer(nodeId('B06', 'TC_Control.PV'))).statusCode, StatusCodes.BadOutOfService);
  await pv.iniciarBase('B06');
  assert.equal((await cli.leer(nodeId('B06', 'TC_Control.PV'))).statusCode, StatusCodes.Good);
});
