import cors from 'cors';
import express, {type Express} from 'express';
import helmet from 'helmet';
import {healthRouter} from './routes/health.js';
import {
  createOnlineRepairController,
  type OnlineRepairControllerDependencies,
} from './modules/online-repair/controller.js';

export interface AppDependencies {
  onlineRepair: OnlineRepairControllerDependencies;
}

export function createApp(dependencies: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors());
  app.use(express.json({limit: '1mb'}));

  app.use('/health', healthRouter);
  app.use(
    '/online-repair-requests',
    createOnlineRepairController(dependencies.onlineRepair),
  );

  return app;
}
