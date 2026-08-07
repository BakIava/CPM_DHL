import type {Db} from 'mongodb';
import {
  ONLINE_REPAIR_LABELS_BUCKET,
  ONLINE_REPAIR_PHOTOS_BUCKET,
} from './online-repair-file-repositories.js';
import {ONLINE_REPAIR_REQUESTS_COLLECTION} from '../modules/online-repair/repository.js';

export async function ensureOnlineRepairIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection(ONLINE_REPAIR_REQUESTS_COLLECTION).createIndex(
      {onlineOrderNumber: 1},
      {name: 'unique_online_order_number', unique: true},
    ),
    db.collection(ONLINE_REPAIR_REQUESTS_COLLECTION).createIndex(
      {idempotencyKeyHash: 1},
      {
        name: 'unique_idempotency_key_hash',
        unique: true,
        partialFilterExpression: {idempotencyKeyHash: {$type: 'string'}},
      },
    ),
    db.collection(`${ONLINE_REPAIR_LABELS_BUCKET}.files`).createIndex(
      {'metadata.onlineOrderNumber': 1},
      {name: 'unique_label_per_online_order', unique: true},
    ),
    db.collection(`${ONLINE_REPAIR_LABELS_BUCKET}.chunks`).createIndex(
      {files_id: 1, n: 1},
      {name: 'unique_file_chunk', unique: true},
    ),
    db.collection(`${ONLINE_REPAIR_PHOTOS_BUCKET}.files`).createIndex(
      {'metadata.onlineOrderNumber': 1, uploadDate: 1},
      {name: 'photos_by_online_order'},
    ),
    db.collection(`${ONLINE_REPAIR_PHOTOS_BUCKET}.chunks`).createIndex(
      {files_id: 1, n: 1},
      {name: 'unique_file_chunk', unique: true},
    ),
  ]);
}
