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
  public constructor(
    public readonly status: number,
    public readonly code?: string,
    detail?: string,
  ) {
    super(
      `Resend hat den E-Mail-Versand mit HTTP-Status ${status} abgelehnt.` +
        `${code ? ` Code: ${code}.` : ''}` +
        `${detail ? ` Detail: ${detail}` : ''}`,
    );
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
    if (!response.ok) {
      const error = readResendError(responseBody);
      throw new ResendEmailError(response.status, error.code, error.message);
    }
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

function readResendError(value: unknown): {code?: string; message?: string} {
  if (typeof value !== 'object' || value === null) return {};

  const candidate = value as Record<string, unknown>;
  const code =
    typeof candidate.name === 'string'
      ? candidate.name
      : typeof candidate.code === 'string'
        ? candidate.code
        : undefined;
  const message = typeof candidate.message === 'string' ? candidate.message : undefined;
  return { ...(code ? {code} : {}), ...(message ? {message} : {}) };
}
