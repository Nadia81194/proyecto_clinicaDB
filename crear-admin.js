require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('./db');

(async () => {
  const [, , correo, password] = process.argv;
  if (!correo || !password || password.length < 8) {
    console.log('Uso: node crear-admin.js correo contraseña(mínimo 8 caracteres)');
    process.exit(1);
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    await pool.query(
      `INSERT INTO usuarios (correo, password_hash, rol) VALUES ($1, $2, 'admin')
       ON CONFLICT (correo) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [correo.toLowerCase(), hash]
    );
    console.log('Administrador listo:', correo);
  } catch (err) {
    console.error('Error:', err.message);
  } finally {
    await pool.end();
  }
})();