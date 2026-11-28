-- Historial de lecturas del gateway (TimescaleDB). Se aplica una vez al crear la base
-- (docker-compose lo monta en /docker-entrypoint-initdb.d) o a mano con psql.
-- Una fila por lectura normalizada: t (timestamptz), base (B07), variable (T_gas_pv), v (valor), q (calidad).

CREATE TABLE IF NOT EXISTS lecturas (
  t        timestamptz       NOT NULL,
  base     text              NOT NULL,
  variable text              NOT NULL,
  v        double precision,
  q        text
);

SELECT create_hypertable('lecturas', 't', if_not_exists => TRUE);

-- Consultas típicas: una base, una variable, rango de tiempo (GET /historial).
CREATE INDEX IF NOT EXISTS lecturas_base_variable_t ON lecturas (base, variable, t DESC);
