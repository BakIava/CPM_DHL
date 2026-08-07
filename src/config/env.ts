const DEFAULT_PORT = 3001;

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

export interface AppConfig {
  port: number;
  mongodb: MongoDbConfig;
  shopApiKey: string;
}

export interface MongoDbConfig {
  url: string;
  databaseName: string;
}

export interface DhlCitConfig {
  apiKey: string;
  apiSecret: string;
  username: string;
  password: string;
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
    mongodb: {
      url: readRequired(env.MongoUrl, 'MongoUrl'),
      databaseName: readRequired(env.MongoDatabaseName, 'MongoDatabaseName'),
    },
    shopApiKey: readRequired(env.CPM_SHOP_API_KEY, 'CPM_SHOP_API_KEY'),
  };
}

export function loadDhlCitConfig(env: NodeJS.ProcessEnv = process.env): DhlCitConfig {
  return {
    apiKey: readRequired(env.DHL_CIT_API_KEY, 'DHL_CIT_API_KEY'),
    apiSecret: readRequired(env.DHL_CIT_API_SECRET, 'DHL_CIT_API_SECRET'),
    username: readRequired(env.DHL_CIT_USERNAME, 'DHL_CIT_USERNAME'),
    password: readRequired(env.DHL_CIT_PASSWORD, 'DHL_CIT_PASSWORD'),
  };
}

export function loadResendConfig(env: NodeJS.ProcessEnv = process.env): ResendConfig {
  return {
    apiKey: readRequired(env.RESEND_API_KEY, 'RESEND_API_KEY'),
    fromAddress: readWithDefault(env.RESEND_FROM_ADDRESS, DEFAULT_FROM_ADDRESS),
    contactAddress: readWithDefault(env.RESEND_CONTACT_ADDRESS, DEFAULT_CONTACT_ADDRESS),
  };
}
