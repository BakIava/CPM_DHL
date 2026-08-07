import {Router, type Request, type RequestHandler, type Response} from 'express';
import multer from 'multer';
import {createBearerAuth} from '../../middleware/bearer-auth.js';
import {MAX_PHOTO_COUNT, MAX_PHOTO_SIZE} from '../../validation/online-repair-request.js';

interface OnlineRepairControllerService {
  create(request: Request, response: Response): Promise<void>;
  downloadLabel(request: Request, response: Response): Promise<void>;
}

export interface OnlineRepairControllerDependencies {
  apiKey: string;
  service: OnlineRepairControllerService;
}

const multipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_SIZE,
    files: MAX_PHOTO_COUNT,
    fields: 50,
    fieldSize: 64 * 1024,
  },
});

const requireIdempotencyKey: RequestHandler = (request, response, next) => {
  const value = request.header('idempotency-key');
  if (!value || value.length < 8 || value.length > 200 || !/^[\x21-\x7e]+$/.test(value)) {
    response.status(422).json({
      error: 'validation_failed',
      fields: [
        {
          field: 'Idempotency-Key',
          code: 'invalid_idempotency_key',
          message: 'Idempotency-Key muss 8 bis 200 druckbare ASCII-Zeichen enthalten.',
        },
      ],
    });
    return;
  }
  next();
};

const parsePhotos: RequestHandler = (request, response, next) => {
  multipart.array('photos', MAX_PHOTO_COUNT)(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      const messages: Partial<Record<typeof error.code, string>> = {
        LIMIT_FILE_SIZE: 'Jedes Bild darf höchstens 10 MB groß sein.',
        LIMIT_FILE_COUNT: `Es dürfen höchstens ${MAX_PHOTO_COUNT} Fehlerfotos hochgeladen werden.`,
        LIMIT_UNEXPECTED_FILE: `Es dürfen höchstens ${MAX_PHOTO_COUNT} Dateien im Feld photos hochgeladen werden.`,
        LIMIT_FIELD_COUNT: 'Es wurden zu viele Formularfelder übertragen.',
        LIMIT_FIELD_VALUE: 'Ein Formularfeld ist zu groß.',
      };

      response.status(422).json({
        error: 'validation_failed',
        fields: [
          {
            field: error.field ?? 'photos',
            code: error.code.toLowerCase(),
            message: messages[error.code] ?? 'Ungültige Multipart-Anfrage.',
          },
        ],
      });
      return;
    }

    response.status(400).json({
      error: 'invalid_multipart',
      fields: [
        {
          field: 'request',
          code: 'invalid_multipart',
          message: 'Die Multipart-Anfrage ist ungültig.',
        },
      ],
    });
  });
};

export function createOnlineRepairController(
  dependencies: OnlineRepairControllerDependencies,
): Router {
  const router = Router();
  const bearerAuth = createBearerAuth(dependencies.apiKey);

  router.post('/', bearerAuth, requireIdempotencyKey, parsePhotos, (request, response) =>
    dependencies.service.create(request, response),
  );
  router.get('/:onlineOrderNumber/label', bearerAuth, (request, response) =>
    dependencies.service.downloadLabel(request, response),
  );

  return router;
}
