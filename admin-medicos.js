const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('./db');
const { requireAuth, soloAdmin, parseId } = require('./auth');

const router = express.Router();
router.use('/admin/medicos', requireAuth, soloAdmin);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Lista de médicos con su número de pacientes
router.get('/admin/medicos', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT m.id, m.nombre, m.especialidad, m.correo, m.telefono,
              (SELECT count(*)::int FROM medico_paciente mp WHERE mp.medico_id = m.id) AS pacientes
       FROM medicos m ORDER BY m.id`
    );
    res.json(r.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener los médicos' });
  }
});

// Registrar médico + crear su usuario, en una sola transacción
router.post('/admin/medicos', async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const especialidad = String(req.body.especialidad || '').trim();
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const telefono = String(req.body.telefono || '').trim();
  if (!nombre || !especialidad || !correo) {
    return res.status(400).json({ error: 'Nombre, especialidad y correo son obligatorios' });
  }
  if (!EMAIL.test(correo)) return res.status(400).json({ error: 'Correo inválido' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const m = await client.query(
      `INSERT INTO medicos (nombre, especialidad, correo, telefono)
       VALUES ($1, $2, $3, $4) RETURNING id, nombre, especialidad, correo, telefono`,
      [nombre, especialidad, correo, telefono || null]
    );
    const password = crypto.randomBytes(5).toString('hex'); // temporal, 10 caracteres
    const hash = await bcrypt.hash(password, 10);
    await client.query(
      `INSERT INTO usuarios (correo, password_hash, rol, medico_id) VALUES ($1, $2, 'medico', $3)`,
      [correo, hash, m.rows[0].id]
    );
    await client.query('COMMIT');
    res.status(201).json({ ...m.rows[0], pacientes: 0, acceso: { correo, password } });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: 'Ya existe un usuario con ese correo' });
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el médico' });
  } finally {
    client.release();
  }
});

// Editar datos (el correo no se cambia: es el usuario de acceso)
router.put('/admin/medicos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'id inválido' });
  const nombre = String(req.body.nombre || '').trim();
  const especialidad = String(req.body.especialidad || '').trim();
  const telefono = String(req.body.telefono || '').trim();
  if (!nombre || !especialidad) {
    return res.status(400).json({ error: 'Nombre y especialidad son obligatorios' });
  }
  try {
    const r = await pool.query(
      `UPDATE medicos SET nombre = $1, especialidad = $2, telefono = $3
       WHERE id = $4 RETURNING id, nombre, especialidad, correo, telefono`,
      [nombre, especialidad, telefono || null, id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Médico no encontrado' });
    res.json(r.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el médico' });
  }
});

// Restablecer contraseña (genera una nueva temporal)
router.post('/admin/medicos/:id/password', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'id inválido' });
  try {
    const password = crypto.randomBytes(5).toString('hex');
    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      `UPDATE usuarios SET password_hash = $1 WHERE medico_id = $2 RETURNING correo`,
      [hash, id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'El médico no tiene usuario' });
    res.json({ correo: r.rows[0].correo, password });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al restablecer la contraseña' });
  }
});

// Eliminar médico (solo si no tiene pacientes asignados)
router.delete('/admin/medicos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'id inválido' });
  try {
    const n = await pool.query('SELECT count(*)::int AS n FROM medico_paciente WHERE medico_id = $1', [id]);
    if (n.rows[0].n > 0) {
      return res.status(409).json({ error: 'No se puede eliminar: tiene pacientes asignados' });
    }
    const r = await pool.query('DELETE FROM medicos WHERE id = $1 RETURNING id', [id]); // su usuario se borra por CASCADE
    if (r.rows.length === 0) return res.status(404).json({ error: 'Médico no encontrado' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el médico' });
  }
});

module.exports = { router };