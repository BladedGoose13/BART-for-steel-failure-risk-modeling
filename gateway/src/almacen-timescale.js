// Almacén de historial en TimescaleDB (OPCIONAL). Misma interfaz que almacen.js:
//   guardar(lectura)                              -> síncrono: encola; la escritura es por lotes (INSERT ... unnest)
//   consultar({ base, desde, hasta, variable, limite }) -> Promise de [{ base, variable, t (ms), valor, calidad }]
//   vaciar() / cerrar()                           -> escribe lo pendiente (y cierra el pool)
// index.js sólo lo carga si GATEWAY_DB_URL está definida (import dinámico, así `pg` no es obligatorio).
// Esquema: gateway/sql/001_lecturas.sql. Para pruebas se inyecta `cliente` con { query(texto, params) } y end() opcional.

export const SQL_INSERTAR =
  'INSERT INTO lecturas (t, base, variable, v, q) ' +
  'SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::double precision[], $5::text[])';

// Construye la consulta parametrizada (nunca concatena valores en el SQL).
export function construirConsulta({ base, desde, hasta, variable, limite } = {}) {
  const condiciones = [], params = [];
  const agregar = (valor, sqlCon) => { params.push(valor); condiciones.push(sqlCon.replace('?', `$${params.length}`)); };
  if (base) agregar(base, 'base = ?');
  if (variable) agregar(variable, 'variable = ?');
  if (desde !== undefined && desde !== null) agregar(new Date(desde).toISOString(), 't >= ?::timestamptz');
  if (hasta !== undefined && hasta !== null) agregar(new Date(hasta).toISOString(), 't <= ?::timestamptz');
  const where = condiciones.length ? ` WHERE ${condiciones.join(' AND ')}` : '';
  const columnas = 'SELECT t, base, variable, v, q FROM lecturas' + where;
  let texto;
  if (limite) {
    // los `limite` puntos más recientes del rango, devueltos en orden cronológico
    params.push(Number(limite));
    texto = `SELECT * FROM (${columnas} ORDER BY t DESC LIMIT $${params.length}) AS ultimos ORDER BY t ASC`;
  } else {
    texto = `${columnas} ORDER BY t ASC`;
  }
  return { texto, params };
}

// Convierte un lote de lecturas en los arreglos que espera SQL_INSERTAR.
export function parametrosInsertar(lote) {
  return [
    lote.map((l) => new Date(l.t).toISOString()),
    lote.map((l) => l.base),
    lote.map((l) => l.variable),
    lote.map((l) => (typeof l.valor === 'number' && Number.isFinite(l.valor) ? l.valor : null)),
    lote.map((l) => l.calidad ?? null),
  ];
}

export async function crearAlmacenTimescale({
  url, cliente, tamanoLote = 500, intervaloMs = 1000, maxPendientes = 100000, log = console,
} = {}) {
  let pool = cliente;
  if (!pool) {
    if (!url) throw new Error('almacén TimescaleDB: falta la cadena de conexión (GATEWAY_DB_URL)');
    const pg = await import('pg');   // solo si se usa la base de datos
    const Pool = pg.default?.Pool ?? pg.Pool;
    pool = new Pool({ connectionString: url, max: 4 });
  }

  let pendientes = [];      // lecturas aún no escritas (en orden de llegada)
  let enVuelo = null;       // promesa de la escritura en curso
  let descartadas = 0;

  const escribirLotes = async () => {
    while (pendientes.length) {
      const lote = pendientes.slice(0, tamanoLote);
      try {
        await pool.query(SQL_INSERTAR, parametrosInsertar(lote));
        pendientes.splice(0, lote.length);
      } catch (e) {
        log.error?.(`historial: no se pudo escribir ${lote.length} lecturas (quedan ${pendientes.length}, se reintenta): ${e.message}`);
        return;   // se reintenta en el siguiente vaciado
      }
    }
  };

  const vaciar = () => {
    if (!enVuelo) enVuelo = escribirLotes().finally(() => { enVuelo = null; });
    return enVuelo;
  };

  const temporizador = setInterval(() => { vaciar(); }, intervaloMs);
  temporizador.unref?.();

  return {
    guardar(l) {
      if (pendientes.length >= maxPendientes) {
        pendientes.shift();
        if (descartadas++ === 0) log.error?.('historial: la base no responde; se descartan las lecturas más viejas');
      }
      pendientes.push({ t: l.t, base: l.base, variable: l.variable, valor: l.valor, calidad: l.calidad });
      if (pendientes.length >= tamanoLote) vaciar();
    },
    async consultar(params = {}) {
      await vaciar();   // que la consulta vea lo ya recibido
      const { texto, params: valores } = construirConsulta(params);
      const { rows } = await pool.query(texto, valores);
      return rows.map((r) => ({ base: r.base, variable: r.variable, t: new Date(r.t).getTime(), valor: r.v, calidad: r.q }));
    },
    vaciar,
    get pendientes() { return pendientes.length; },
    async cerrar() {
      clearInterval(temporizador);
      await vaciar();
      await pool.end?.();
    },
  };
}
