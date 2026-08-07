import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {Collection} from 'mongodb';
import type {Counter} from '../src/models/counter.js';
import {OnlineRepairCounterRepository} from '../src/repositories/online-repair-counter-repository.js';

class AtomicCounterStub {
  public readonly sequences = new Map<string, number>();
  public readonly calls: Array<{filter: unknown; update: unknown; options: unknown}> = [];

  public async findOneAndUpdate(
    filter: {_id: string},
    update: unknown,
    options: unknown,
  ): Promise<Counter> {
    this.calls.push({filter, update, options});
    const sequence = (this.sequences.get(filter._id) ?? 0) + 1;
    this.sequences.set(filter._id, sequence);
    return {_id: filter._id, sequence, period: filter._id.slice(-4), updatedAt: new Date()};
  }
}

function repository(stub: AtomicCounterStub): OnlineRepairCounterRepository {
  return new OnlineRepairCounterRepository(stub as unknown as Collection<Counter>);
}

describe('Online-Auftragsnummern', () => {
  it('vergibt parallele Nummern eines Monats ohne Duplikate', async () => {
    const stub = new AtomicCounterStub();
    const counter = repository(stub);
    const date = new Date('2026-08-06T12:00:00Z');

    const numbers = await Promise.all(Array.from({length: 20}, () => counter.nextOrderNumber(date)));

    assert.equal(new Set(numbers).size, 20);
    assert.equal(numbers[0], 'ON-26080001');
    assert.equal(numbers[19], 'ON-26080020');
    assert.deepEqual(stub.calls[0]?.update, {
      $inc: {sequence: 1},
      $set: {updatedAt: date},
      $setOnInsert: {period: '2608'},
    });
    assert.deepEqual(stub.calls[0]?.options, {upsert: true, returnDocument: 'after'});
  });

  it('führt für jeden Monat einen separaten Zähler', async () => {
    const stub = new AtomicCounterStub();
    const counter = repository(stub);

    assert.equal(await counter.nextOrderNumber(new Date('2026-08-31T12:00:00Z')), 'ON-26080001');
    assert.equal(await counter.nextOrderNumber(new Date('2026-09-01T12:00:00Z')), 'ON-26090001');
  });

  it('verwendet am Monatswechsel die Geschäftszeitzone Europe/Berlin', async () => {
    const counter = repository(new AtomicCounterStub());

    assert.equal(await counter.nextOrderNumber(new Date('2026-08-31T22:30:00Z')), 'ON-26090001');
  });
});
