import {MongoClient, type Db} from 'mongodb';
import type {MongoDbConfig} from '../../config/env.js';

let client: MongoClient | undefined;
let database: Db | undefined;
let connectionPromise: Promise<void> | undefined;

export function connectMongoDb(config: MongoDbConfig): Promise<void> {
  if (database) return Promise.resolve();
  if (connectionPromise) return connectionPromise;

  const nextClient = new MongoClient(config.url);

  connectionPromise = (async () => {
    try {
      await nextClient.connect();

      const nextDatabase = nextClient.db(config.databaseName);
      await nextDatabase.command({ping: 1});

      client = nextClient;
      database = nextDatabase;
    } catch (error: unknown) {
      await nextClient.close().catch(() => undefined);
      throw error;
    } finally {
      connectionPromise = undefined;
    }
  })();

  return connectionPromise;
}

export async function disconnectMongoDb(): Promise<void> {
  if (connectionPromise) {
    await connectionPromise.catch(() => undefined);
  }

  const connectedClient = client;
  client = undefined;
  database = undefined;

  await connectedClient?.close();
}

export async function isMongoDbHealthy(): Promise<boolean> {
  if (!database) return false;

  try {
    await database.command({ping: 1});
    return true;
  } catch {
    return false;
  }
}

export function getMongoDb(): Db {
  if (!database) {
    throw new Error('MongoDB ist nicht verbunden.');
  }

  return database;
}
