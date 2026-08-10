import assert from 'node:assert/strict';
import test from 'node:test';
import type {DestinationStream} from 'pino';
import {createLogger} from '../src/helpers/logging/logger.js';
import {loadConfig} from '../src/config/env.js';

test('schreibt strukturierte Pino-Logs für info, warn und error', () => {
  const lines: string[] = [];
  const destination: DestinationStream = {
    write(message: string): void {
      lines.push(message);
    },
  };
  const testLogger = createLogger('info', destination);

  testLogger.info({onlineOrderNumber: 'ON-26080001'}, 'Auftrag gespeichert');
  testLogger.warn({labelStatus: 'manual'}, 'Manuelle Bearbeitung nötig');
  testLogger.error({err: new Error('DHL nicht erreichbar')}, 'DHL-Aufruf fehlgeschlagen');

  const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.deepEqual(entries.map((entry) => entry.level), ['info', 'warn', 'error']);
  assert.ok(entries.every((entry) => entry.service === 'CPM_DHL'));
  assert.ok(entries.every((entry) => typeof entry.timestamp === 'string'));
  assert.equal(entries[0]?.onlineOrderNumber, 'ON-26080001');
  assert.equal((entries[2]?.err as {message: string}).message, 'DHL nicht erreichbar');
});

test('validiert LOG_LEVEL über die bestehende Umgebungskonfiguration', () => {
  const environment = {
    MongoUrl: 'mongodb://localhost:27017',
    MongoDatabaseName: 'CPM',
    CPM_SHOP_API_KEY: 'test-key',
    LOG_LEVEL: 'warn',
  };

  assert.equal(loadConfig(environment).logLevel, 'warn');
  assert.throws(
    () => loadConfig({...environment, LOG_LEVEL: 'debug'}),
    /LOG_LEVEL muss info, warn oder error sein/,
  );
});
