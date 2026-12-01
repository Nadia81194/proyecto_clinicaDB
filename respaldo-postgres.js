const pool = require('./db');
const { types } = require('pg');

types.setTypeParser(1082, v => v); // las fechas (DATE) se quedan como texto AAAA-MM-DD

// Orden por dependencias: primero las tablas "padre"
const TABLAS = ['medicos', 'pacientes', 'medico_paciente', 'usuarios'];

async function exportarPostgres() {
  const datos = {};
  for (const t of TABLAS) {
    datos[t] = (await pool.query(`SELECT * FROM ${t} ORDER BY id`)).rows;
  }
  return datos;
}

// "destino" es obligatorio a propósito: nunca restaura sobre la base real por accidente
async function restaurarPostgres(datos, destino) {
  if (!destino) throw new Error('Falta la base de destino');
  const c = await destino.connect();
  try {
    await c.query('BEGIN');
    for (const t of [...TABLAS].reverse()) await c.query(`DELETE FROM ${t}`);
    for (const t of TABLAS) {
      for (const fila of datos[t] || []) {
        const cols = Object.keys(fila);
        await c.query(
          `INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')})`,
          cols.map(k => fila[k])
        );
      }
      await c.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1))`);
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

module.exports = { exportarPostgres, restaurarPostgres };