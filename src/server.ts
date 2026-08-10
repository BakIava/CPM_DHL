import 'dotenv/config';
import {createApp} from './app.js';
import {loadConfig, loadDhlConfig, loadResendConfig} from './config/env.js';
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
import {logger, setLogLevel} from './helpers/logging/logger.js';

async function start(): Promise<void> {
  const config = loadConfig();
  setLogLevel(config.logLevel);
  const dhlConfig = loadDhlConfig();
  const resendConfig = loadResendConfig();
  await connectMongoDb(config.mongodb);
  const database = getMongoDb();
  await ensureOnlineRepairIndexes(database);
  logger.info(
    {database: config.mongodb.databaseName},
    'MongoDB-Datenbank ist verbunden.',
  );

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
    logger.info({port: config.port}, 'CPM DHL Backend läuft.');
  });
  let isShuttingDown = false;

  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(
      {signal},
      'Shutdown-Signal empfangen. Server und MongoDB werden beendet.',
    );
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
      logger.error({err: error}, 'Server konnte nicht sauber beendet werden.');
    }

    try {
      await disconnectMongoDb();
    } catch (error: unknown) {
      shutdownFailed = true;
      logger.error(
        {err: error},
        'MongoDB-Verbindung konnte nicht sauber beendet werden.',
      );
    }

    if (shutdownFailed) {
      process.exitCode = 1;
    }
  }

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch(async (error: unknown) => {
  logger.error({err: error}, 'CPM DHL Backend konnte nicht gestartet werden.');
  await disconnectMongoDb().catch((disconnectError: unknown) => {
    logger.error(
      {err: disconnectError},
      'MongoDB-Verbindung konnte nicht sauber beendet werden.',
    );
  });
  process.exitCode = 1;
});
