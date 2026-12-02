require('dotenv').config();
const { MongoClient } = require('mongodb');
const { EJSON } = require('bson');

async function exportarMongo() {
  const client = new MongoClient(process.env.MONGO_URI);
  try {
    await client.connect();
    const db = client.db('expedientes');
    const salida = { colecciones: {}, indices: {} };
    for (const { name } of await db.listCollections().toArray()) {
      const col = db.collection(name);
      const docs = await col.find({}).toArray();
      salida.colecciones[name] = JSON.parse(EJSON.stringify(docs, { relaxed: true })); // conserva _id y fechas
      salida.indices[name] = (await col.indexes()).filter(i => i.name !== '_id_');
    }
    return salida;
  } finally {
    await client.close();
  }
}

// "uriDestino" es obligatoria: nunca restaura sobre Atlas por accidente
async function restaurarMongo(datos, uriDestino) {
  if (!uriDestino) throw new Error('Falta la URI de destino');
  const client = new MongoClient(uriDestino);
  try {
    await client.connect();
    const db = client.db('expedientes');
    for (const [nombre, docs] of Object.entries(datos.colecciones)) {
      const col = db.collection(nombre);
      await col.deleteMany({});
      if (docs.length) await col.insertMany(EJSON.deserialize(docs));
      for (const idx of datos.indices[nombre] || []) {
        await col.createIndex(idx.key, { unique: !!idx.unique });
      }
    }
  } finally {
    await client.close();
  }
}

module.exports = { exportarMongo, restaurarMongo };