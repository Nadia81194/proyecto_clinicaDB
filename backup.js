const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('./db');
const { requireAuth, soloAdmin } = require('./auth');
const { exportarPostgres } = require('./respaldo-postgres');
const { exportarMongo } = require('./respaldo-mongo');

const DIR = path.join(__dirname, 'respaldos');
const router = express.Router();
let enCurso = false;

// Todo lo que cuelga de /admin exige sesión de administrador
router.use('/admin', requireAuth, soloAdmin);

router.post('/admin/respaldo', async (req, res) => {
  if (enCurso) return res.status(409).json({ error: 'Ya hay un respaldo en curso' });
  enCurso = true;
  const ahora = new Date();
  const archivo = `respaldo_${ahora.toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
  try {
    const postgres = await exportarPostgres();
    const mongo = await exportarMongo();

    const conteos = {
      postgres: Object.fromEntries(Object.entries(postgres).map(([t, f]) => [t, f.length])),
      mongo: Object.fromEntries(Object.entries(mongo.colecciones).map(([c, d]) => [c, d.length]))
    };
    // Consistencia entre motores: notas cuyo paciente ya no existe en Postgres
    const ids = new Set(postgres.pacientes.map(p => p.id));
    const huerfanas = (mongo.colecciones.notas_clinicas || []).filter(n => !ids.has(n.paciente_id)).length;

    const meta = { fecha: ahora.toISOString(), generado_por: req.usuario.uid, conteos, notas_huerfanas: huerfanas };
    const contenido = JSON.stringify({ meta, postgres, mongo });
    const sha256 = crypto.createHash('sha256').update(contenido).digest('hex');

    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, archivo), contenido);

    await pool.query(
      `INSERT INTO respaldos_log (usuario_id, archivo, pacientes_n, notas_n, tamano_bytes, sha256, estado)
       VALUES ($1, $2, $3, $4, $5, $6, 'ok')`,
      [req.usuario.uid, archivo, conteos.postgres.pacientes, conteos.mongo.notas_clinicas || 0,
       Buffer.byteLength(contenido), sha256]
    );
    res.status(201).json({ archivo, conteos, notas_huerfanas: huerfanas, sha256 });
  } catch (err) {
    console.error('Error en respaldo:', err);
    pool.query(`INSERT INTO respaldos_log (usuario_id, archivo, estado, detalle) VALUES ($1, $2, 'error', $3)`,
      [req.usuario.uid, archivo, err.message]).catch(() => {});
    res.status(500).json({ error: 'No se pudo generar el respaldo' });
  } finally {
    enCurso = false;
  }
});

router.get('/admin/respaldos', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT l.id, l.fecha, l.archivo, l.pacientes_n, l.notas_n, l.tamano_bytes, l.sha256, l.estado, u.correo
       FROM respaldos_log l LEFT JOIN usuarios u ON u.id = l.usuario_id
       ORDER BY l.id DESC LIMIT 20`
    );
    res.json(r.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al leer la bitácora' });
  }
});

router.get('/admin/respaldos/:archivo', (req, res) => {
  // Solo nombres con el formato esperado: evita rutas tipo ../../.env
  if (!/^respaldo_[0-9T-]+\.json$/.test(req.params.archivo)) {
    return res.status(400).json({ error: 'Nombre de archivo inválido' });
  }
  const ruta = path.join(DIR, req.params.archivo);
  if (!fs.existsSync(ruta)) return res.status(404).json({ error: 'Archivo no encontrado' });
  res.download(ruta);
});

module.exports = { router };