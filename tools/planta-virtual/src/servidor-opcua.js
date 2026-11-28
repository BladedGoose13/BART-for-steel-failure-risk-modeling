// Servidor OPC UA de la planta virtual (EJEMPLO). Sin credenciales, seguridad None, SOLO LECTURA para los clientes:
// los nodos son CurrentRead y el servidor rechaza cualquier escritura. Solo este proceso actualiza los valores
// (setValueFromSource), con sourceTimestamp de reloj real y StatusCode según la calidad.
//
// Espacio de direcciones: Objects/Recocido/B01…B24/<grupo>/<variable>, NodeId ns=2;s=Recocido.<base>.<ruta>.

import { join } from 'node:path';
import { tmpdir } from 'node:os';
import opcua from 'node-opcua';
import { VARIABLES_OPCUA, NAMESPACE_OPCUA, INDICE_NAMESPACE, idTextoOpcUa } from './catalogo.js';

const { OPCUAServer, OPCUACertificateManager, Variant, DataType, StatusCodes, MessageSecurityMode, SecurityPolicy, makeAccessLevelFlag } = opcua;

export function estadoOpcUa(calidad, razon) {
  if (calidad === 'good') return StatusCodes.Good;
  if (calidad === 'uncertain') return StatusCodes.UncertainSensorNotAccurate;
  return razon === 'detenida' ? StatusCodes.BadOutOfService : StatusCodes.BadSensorFailure;
}

export async function crearServidorOpcUa({ puerto, host = '0.0.0.0', bases, hostname }) {
  // PKI propia (en el directorio temporal) para no compartir ni ensuciar la del usuario; seguridad None no la usa
  const serverCertificateManager = new OPCUACertificateManager({ automaticallyAcceptUnknownCertificate: true, rootFolder: join(tmpdir(), 'planta-virtual-opcua-pki') });
  const servidor = new OPCUAServer({
    serverCertificateManager,
    port: puerto, host, resourcePath: '',
    buildInfo: { productName: 'Planta virtual de recocido (EJEMPLO)', manufacturerName: 'ejemplo' },
    securityModes: [MessageSecurityMode.None], securityPolicies: [SecurityPolicy.None],
    allowAnonymous: true, ...(hostname ? { hostname } : {}),
    alternateHostname: ['localhost', '127.0.0.1'],
  });
  await servidor.initialize();
  const as = servidor.engine.addressSpace;
  const ns = as.registerNamespace(NAMESPACE_OPCUA);
  if (ns.index !== INDICE_NAMESPACE) throw new Error(`el namespace quedó en ${ns.index}, se esperaba ${INDICE_NAMESPACE}`);
  const soloLectura = makeAccessLevelFlag('CurrentRead');

  const raiz = ns.addObject({ organizedBy: as.rootFolder.objects, nodeId: 's=Recocido', browseName: 'Recocido', description: 'Planta virtual (EJEMPLO)' });
  const nodos = new Map();    // `${base}|${variable}` -> UAVariable
  for (const base of bases) {
    const objBase = ns.addObject({ organizedBy: raiz, nodeId: `s=Recocido.${base}`, browseName: base });
    const grupos = new Map();
    for (const v of VARIABLES_OPCUA) {
      const [grupo, nombre] = v.ruta.split('.');
      if (!grupos.has(grupo)) grupos.set(grupo, ns.addObject({ componentOf: objBase, nodeId: `s=Recocido.${base}.${grupo}`, browseName: grupo }));
      const nodo = ns.addVariable({
        componentOf: grupos.get(grupo), nodeId: `s=${idTextoOpcUa(base, v.ruta)}`, browseName: nombre,
        description: `${v.desc} [${v.unidad}] (EJEMPLO)`, dataType: 'Double',
        accessLevel: soloLectura, userAccessLevel: soloLectura, minimumSamplingInterval: 250,
        value: new Variant({ dataType: DataType.Double, value: 0 }),
      });
      nodos.set(`${base}|${v.variable}`, nodo);
    }
  }
  await servidor.start();
  const endpoint = servidor.getEndpointUrl();
  const puertoReal = Number(new URL(endpoint).port) || puerto;

  return {
    servidor, endpoint, puerto: puertoReal, nodos,
    // snap = PlantaFisica.instantanea(base); t = ms epoch de reloj real
    actualizar(snap, t = Date.now()) {
      const fecha = new Date(t);
      for (const v of VARIABLES_OPCUA) {
        const x = snap.valores[v.variable];
        nodos.get(`${snap.base}|${v.variable}`).setValueFromSource(
          new Variant({ dataType: DataType.Double, value: x.v }), estadoOpcUa(x.q, snap.detenida ? 'detenida' : null), fecha);
      }
    },
    async cerrar() { await servidor.shutdown(100); },
  };
}
