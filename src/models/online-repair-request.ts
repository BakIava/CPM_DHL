import type {ObjectId} from 'mongodb';

export type OnlineRepairDeviceType = 'notebook' | 'pc' | 'datentraeger';
export type OnlineRepairShippingMethod = 'dhl' | 'kurier' | 'filiale';
export type OnlineRepairLabelStatus = 'created' | 'manual_required';

export interface PostalAddress {
  street: string;
  houseNumber: string;
  postalCode: string;
  city: string;
  countryCode: 'DE';
}

export interface OnlineRepairContact {
  firstName: string;
  lastName: string;
  company?: string;
  address: PostalAddress;
  phone: string;
  email: string;
}

export interface OnlineRepairDeliveryAddress extends PostalAddress {
  firstName: string;
  lastName: string;
}

export interface OnlineRepairBillingAddress extends PostalAddress {
  companyOrName: string;
}

export type RepairApproval =
  | {kind: 'limit'; amountEuro: number}
  | {kind: 'none'};

export interface OnlineRepairDevice {
  type: OnlineRepairDeviceType;
  manufacturer: string;
  model?: string;
  serialNumber?: string;
  accessCredential?: string;
  accessories: {
    powerSupply: boolean;
    bag: boolean;
  };
  repairApproval?: RepairApproval;
}

export interface OnlineRepairFault {
  type: string;
  description: string;
  photoFileIds: ObjectId[];
}

export type OnlineRepairLabel =
  | {status: 'created'; fileId: ObjectId; shipmentNumber: string}
  | {status: 'manual_required'; fileId?: never; shipmentNumber?: never};

export interface DhlLabelAttempt {
  status: 'pending' | 'in_progress' | 'completed';
  attemptCount: number;
  attemptedAt?: Date;
  completedAt?: Date;
}

export type EmailDelivery =
  | {status: 'pending'}
  | {status: 'in_progress'; attemptedAt: Date}
  | {status: 'sent'; resendEmailId: string; sentAt: Date};

export interface OnlineRepairEmailNotification {
  customer: EmailDelivery;
  internal: EmailDelivery;
}

export interface OnlineRepairRequest {
  _id: ObjectId;
  onlineOrderNumber: string;
  idempotencyKeyHash: string;
  submissionFingerprint: string;
  device: OnlineRepairDevice;
  fault: OnlineRepairFault;
  contact: OnlineRepairContact;
  deliveryAddress?: OnlineRepairDeliveryAddress;
  billingAddress?: OnlineRepairBillingAddress;
  shippingMethod: OnlineRepairShippingMethod;
  label: OnlineRepairLabel;
  dhlLabelAttempt: DhlLabelAttempt;
  emailNotification: OnlineRepairEmailNotification;
  createdAt: Date;
  updatedAt: Date;
}

export type CreateOnlineRepairRequest = Omit<
  OnlineRepairRequest,
  | '_id'
  | 'onlineOrderNumber'
  | 'idempotencyKeyHash'
  | 'submissionFingerprint'
  | 'dhlLabelAttempt'
  | 'emailNotification'
  | 'createdAt'
  | 'updatedAt'
>;
