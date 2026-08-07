import 'dotenv/config';
import {createApp} from './app.js';
import {loadConfig, loadDhlCitConfig, loadResendConfig} from './config/env.js';
import {DhlParcelDeReturnsAdapter} from './adapters/dhl/parcel-de-returns.js';
import {ResendEmailAdapter} from './adapters/resend/email.js';
import {
  connectMongoDb,
  disconnectMongoDb,
  getMongoDb,
} from './helpers/mongodb/connection.js';
import {ensureOnlineRepairIndexes} from './repositories/online-repair-indexes.js';
import {
  OnlineRepairLabelRepository,
  OnlineRepairPhotoRepository,
} from './repositories/online-repair-file-repositories.js';
import {OnlineRepairRequestRepository} from './modules/online-repair/repository.js';
import {
  OnlineRepairService,
  OnlineRepairSubmissionWorkflow,
} from './modules/online-repair/service.js';
import {OnlineRepairEmailService} from './modules/online-repair/email-service.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const dhlConfig = loadDhlCitConfig();
  const resendConfig = loadResendConfig();
  await connectMongoDb(config.mongodb);
  const database = getMongoDb();
  await ensureOnlineRepairIndexes(database);
  console.info(`MongoDB-Datenbank ${config.mongodb.databaseName} ist verbunden.`);

  const requests = new OnlineRepairRequestRepository(database);
  const photos = new OnlineRepairPhotoRepository(database);
  const labels = new OnlineRepairLabelRepository(database);
  const dhlReturns = new DhlParcelDeReturnsAdapter(dhlConfig, labels);
  const workflow = new OnlineRepairSubmissionWorkflow(requests, photos, dhlReturns);
  const resend = new ResendEmailAdapter(resendConfig);
  const notifications = new OnlineRepairEmailService(
    requests,
    labels,
    resend,
    resendConfig.fromAddress,
    resendConfig.contactAddress,
  );
  const onlineRepairService = new OnlineRepairService(
    workflow,
    requests,
    labels,
    notifications,
  );

  const app = createApp({
    onlineRepair: {
      apiKey: config.shopApiKey,
      service: onlineRepairService,
    },
  });
  const server = app.listen(config.port, () => {
    console.info(`CPM DHL Backend läuft auf Port ${config.port}.`);
  });
  let isShuttingDown = false;

  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.info(`${signal} empfangen. Server und MongoDB werden beendet.`);
    let shutdownFailed = false;

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    } catch (error: unknown) {
      shutdownFailed = true;
      console.error('Server konnte nicht sauber beendet werden.', error);
    }

    try {
      await disconnectMongoDb();
    } catch (error: unknown) {
      shutdownFailed = true;
      console.error('MongoDB-Verbindung konnte nicht sauber beendet werden.', error);
    }

    if (shutdownFailed) {
      process.exitCode = 1;
    }
  }

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch(async (error: unknown) => {
  console.error('CPM DHL Backend konnte nicht gestartet werden.', error);
  await disconnectMongoDb().catch((disconnectError: unknown) => {
    console.error('MongoDB-Verbindung konnte nicht sauber beendet werden.', disconnectError);
  });
  process.exitCode = 1;
});
