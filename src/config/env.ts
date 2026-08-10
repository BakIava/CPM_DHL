const DEFAULT_PORT = 3002;

export type LogLevel = 'info' | 'warn' | 'error';

function readRequired(value: string | undefined, name: string): string {
  if (!value?.trim()) {
    throw new Error(`${name} muss gesetzt sein.`);
  }

  return value;
}

function readWithDefault(value: string | undefined, fallback: string): string {
  return value?.trim() ? value : fallback;
}

function readPort(value: string | undefined): number {
  if (!value) return DEFAULT_PORT;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT muss eine gültige Portnummer zwischen 1 und 65535 sein.');
  }

  return port;
}

function readLogLevel(value: string | undefined): LogLevel {
  if (!value?.trim()) return 'info';

  const level = value.trim().toLowerCase();
  if (level === 'info' || level === 'warn' || level === 'error') return level;

  throw new Error('LOG_LEVEL muss info, warn oder error sein.');
}

export interface AppConfig {
  port: number;
  logLevel: LogLevel;
  mongodb: MongoDbConfig;
  shopApiKey: string;
}

export interface MongoDbConfig {
  url: string;
  databaseName: string;
}

export type DhlEnvironment = 'cit' | 'production';

export interface DhlConfig {
  environment: DhlEnvironment;
  apiKey: string;
  apiSecret: string;
  username: string;
  password: string;
  receiverId: string;
}

export interface ResendConfig {
  apiKey: string;
  fromAddress: string;
  contactAddress: string;
}

const DEFAULT_FROM_ADDRESS =
  'Computer Planet Mainz e.K. <noreply@computer-planet-mainz.de>';
const DEFAULT_CONTACT_ADDRESS = 'info@computer-planet-mainz.de';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: readPort(env.PORT),
    logLevel: readLogLevel(env.LOG_LEVEL),
    mongodb: {
      url: readRequired(env.MongoUrl, 'MongoUrl'),
      databaseName: readRequired(env.MongoDatabaseName, 'MongoDatabaseName'),
    },
    shopApiKey: readRequired(env.CPM_SHOP_API_KEY, 'CPM_SHOP_API_KEY'),
  };
}

export function loadDhlConfig(env: NodeJS.ProcessEnv = process.env): DhlConfig {
  const environment = readDhlEnvironment(env.DHL_ENVIRONMENT);
  const credentialPrefix = environment === 'production' ? 'DHL_PROD' : 'DHL_CIT';

  return {
    environment,
    apiKey: readRequired(env[`${credentialPrefix}_API_KEY`], `${credentialPrefix}_API_KEY`),
    apiSecret: readRequired(
      env[`${credentialPrefix}_API_SECRET`],
      `${credentialPrefix}_API_SECRET`,
    ),
    username: readRequired(
      env[`${credentialPrefix}_USERNAME`],
      `${credentialPrefix}_USERNAME`,
    ),
    password: readRequired(
      env[`${credentialPrefix}_PASSWORD`],
      `${credentialPrefix}_PASSWORD`,
    ),
    receiverId: readRequired(env.DHL_RECEIVER_ID, 'DHL_RECEIVER_ID'),
  };
}

function readDhlEnvironment(value: string | undefined): DhlEnvironment {
  if (!value?.trim()) return 'cit';

  const normalized = value.trim().toLowerCase();
  if (normalized === 'cit' || normalized === 'production') return normalized;

  throw new Error('DHL_ENVIRONMENT muss cit oder production sein.');
}

export function loadResendConfig(env: NodeJS.ProcessEnv = process.env): ResendConfig {
  return {
    apiKey: readRequired(env.RESEND_API_KEY, 'RESEND_API_KEY'),
    fromAddress: readWithDefault(env.RESEND_FROM_ADDRESS, DEFAULT_FROM_ADDRESS),
    contactAddress: readWithDefault(env.RESEND_CONTACT_ADDRESS, DEFAULT_CONTACT_ADDRESS),
  };
}
