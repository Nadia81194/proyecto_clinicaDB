require('dotenv').config();
const fs = require('fs');
const { Pool } = require('pg');
const { restaurarPostgres } = require('./respaldo-postgres');
const { restaurarMongo } = require('./respaldo-mongo');

(async () => {
  const archivo = process.argv[2];
  const { DESTINO_PG, DESTINO_MONGO } = process.env;
  if (!archivo || (!DESTINO_PG && !DESTINO_MONGO)) {
    console.log('Uso: definir DESTINO_PG y/o DESTINO_MONGO y correr: node restaurar-respaldo.js respaldos/archivo.json');
    process.exit(1);
  }
  // Protección: jamás restaurar sobre la nube
  if (DESTINO_PG === process.env.DATABASE_URL || DESTINO_MONGO === process.env.MONGO_URI) {
    console.log('El destino no puede ser la base real (nube).');
    process.exit(1);
  }
  const datos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  if (DESTINO_PG) {
    const destino = new Pool({ connectionString: DESTINO_PG });
    await restaurarPostgres(datos.postgres, destino);
    await destino.end();
    console.log('PostgreSQL restaurado.');
  }
  if (DESTINO_MONGO) {
    await restaurarMongo(datos.mongo, DESTINO_MONGO);
    console.log('MongoDB restaurado.');
  }
})().catch(err => { console.error('Error:', err.message); process.exit(1); });