import type {ResendConfig} from '../../config/env.js';

const RESEND_EMAIL_ENDPOINT = 'https://api.resend.com/emails';

export interface ResendAttachment {
  filename: string;
  content: string;
}

export interface ResendEmailPayload {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: ResendAttachment[];
}

export interface SendResendEmailResult {
  id: string;
}

export class ResendEmailError extends Error {
  public constructor(public readonly status: number) {
    super(`Resend hat den E-Mail-Versand mit HTTP-Status ${status} abgelehnt.`);
    this.name = 'ResendEmailError';
  }
}

export class ResendEmailAdapter {
  public constructor(
    private readonly config: ResendConfig,
    private readonly fetcher: typeof fetch = globalThis.fetch,
  ) {}

  public async send(
    payload: ResendEmailPayload,
    idempotencyKey: string,
  ): Promise<SendResendEmailResult> {
    const response = await this.fetcher(RESEND_EMAIL_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    const responseBody: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw new ResendEmailError(response.status);
    if (!hasEmailId(responseBody)) {
      throw new Error('Resend hat keine gültige E-Mail-ID zurückgegeben.');
    }

    return {id: responseBody.id};
  }
}

function hasEmailId(value: unknown): value is {id: string} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0
  );
}
