import type {Collection} from 'mongodb';
import type {Counter} from '../models/counter.js';

const COUNTER_PREFIX = 'online-repair-requests';
const BUSINESS_TIME_ZONE = 'Europe/Berlin';
const MAX_MONTHLY_SEQUENCE = 9_999;

const periodFormatter = new Intl.DateTimeFormat('en', {
  timeZone: BUSINESS_TIME_ZONE,
  year: '2-digit',
  month: '2-digit',
});

function getPeriod(date: Date): string {
  const parts = periodFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;

  if (!year || !month) {
    throw new Error('Der Zeitraum für die Online-Auftragsnummer konnte nicht bestimmt werden.');
  }

  return `${year}${month}`;
}

export class OnlineRepairCounterRepository {
  public constructor(private readonly counters: Collection<Counter>) {}

  public async nextOrderNumber(date: Date = new Date()): Promise<string> {
    const period = getPeriod(date);
    const counter = await this.counters.findOneAndUpdate(
      {_id: `${COUNTER_PREFIX}:${period}`},
      {
        $inc: {sequence: 1},
        $set: {updatedAt: date},
        $setOnInsert: {period},
      },
      {upsert: true, returnDocument: 'after'},
    );

    if (!counter) {
      throw new Error('Online-Auftragsnummer konnte nicht vergeben werden.');
    }

    if (counter.sequence > MAX_MONTHLY_SEQUENCE) {
      throw new Error(`Monatlicher Nummernkreis ${period} ist ausgeschöpft.`);
    }

    return `ON-${period}${counter.sequence.toString().padStart(4, '0')}`;
  }
}
