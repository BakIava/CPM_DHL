import pino, {
  type DestinationStream,
  type LoggerOptions,
} from 'pino';
import type {LogLevel} from '../../config/env.js';

export function createLogger(
  level: LogLevel = 'info',
  destination?: DestinationStream,
) {
  const options: LoggerOptions = {
    level,
    base: {service: 'CPM_DHL'},
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: {
      level: (label) => ({level: label}),
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
  };

  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();

export function setLogLevel(level: LogLevel): void {
  logger.level = level;
}
