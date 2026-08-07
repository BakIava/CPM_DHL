import {Router} from 'express';
import {isMongoDbHealthy} from '../helpers/mongodb/connection.js';

export const healthRouter = Router();

healthRouter.get('/', (_request, response) => {
  response.status(200).json({status: 'ok'});
});

healthRouter.get('/mongodb', async (_request, response) => {
  const healthy = await isMongoDbHealthy();

  response.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'unavailable',
    service: 'mongodb',
  });
});
