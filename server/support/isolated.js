import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import Restaurant from '../src/models/Restaurant.js';
import Dish from '../src/models/Dish.js';
import app from '../src/app.js';

// Only call from a disposable test/eval process. Never connect to the configured application DB.
export async function isolatedServer() {
  process.env.JWT_SECRET = randomUUID();
  const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
  let server;
  async function close() {
    server?.close();
    server?.closeAllConnections();
    await mongoose.disconnect();
    await db.stop();
  }
  try {
    await mongoose.connect(db.getUri());
    for (const [model, file] of [[Restaurant,'restaurants'], [Dish,'dishes']]) {
      const data = JSON.parse(await readFile(new URL('../../data/' + file + '.json', import.meta.url)));
      await model.collection.insertMany(data);
    }
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    process.env.MCP_INTERNAL_URL = url + '/mcp';
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}
