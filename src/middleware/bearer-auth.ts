import {createHash, timingSafeEqual} from 'node:crypto';
import type {RequestHandler} from 'express';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function createBearerAuth(apiKey: string): RequestHandler {
  const expectedDigest = digest(apiKey);

  return (request, response, next) => {
    const authorization = request.header('authorization');
    const match = authorization?.match(/^Bearer\s+(.+)$/i);
    const providedKey = match?.[1];

    if (!providedKey || !timingSafeEqual(digest(providedKey), expectedDigest)) {
      response.setHeader('WWW-Authenticate', 'Bearer');
      response.status(401).json({
        error: 'unauthorized',
        message: 'Gültiger Bearer-Schlüssel erforderlich.',
      });
      return;
    }

    next();
  };
}
