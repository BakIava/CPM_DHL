import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {
  GridFSBucket,
  ObjectId,
  type Db,
  type GridFSBucketReadStream,
} from 'mongodb';

export const ONLINE_REPAIR_LABELS_BUCKET = 'online-repair-labels';
export const ONLINE_REPAIR_PHOTOS_BUCKET = 'online-repair-photos';

export interface OnlineRepairFileUpload {
  onlineOrderNumber: string;
  filename: string;
  contentType: string;
  source: Readable;
}

abstract class OnlineRepairFileRepository {
  protected readonly bucket: GridFSBucket;

  protected constructor(db: Db, bucketName: string) {
    this.bucket = new GridFSBucket(db, {bucketName});
  }

  public async upload(input: OnlineRepairFileUpload): Promise<ObjectId> {
    const uploadStream = this.bucket.openUploadStream(input.filename, {
      metadata: {
        onlineOrderNumber: input.onlineOrderNumber,
        contentType: input.contentType,
      },
    });

    await pipeline(input.source, uploadStream);
    return uploadStream.id;
  }

  public openDownloadStream(fileId: ObjectId): GridFSBucketReadStream {
    return this.bucket.openDownloadStream(fileId);
  }

  public delete(fileId: ObjectId): Promise<void> {
    return this.bucket.delete(fileId);
  }
}

export class OnlineRepairLabelRepository extends OnlineRepairFileRepository {
  public constructor(db: Db) {
    super(db, ONLINE_REPAIR_LABELS_BUCKET);
  }
}

export class OnlineRepairPhotoRepository extends OnlineRepairFileRepository {
  public constructor(db: Db) {
    super(db, ONLINE_REPAIR_PHOTOS_BUCKET);
  }
}
