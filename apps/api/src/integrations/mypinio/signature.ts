import {
  createHmac,
  timingSafeEqual
} from 'node:crypto';

export type MyPinioOutcome =
  | 'complete'
  | 'screenout'
  | 'cancelled';

export interface MyPinioRedirectParams {
  appId: string;
  panelistId: string;
  entryLinkCode: string;
  ts: string;
  sig: string;
  reason?: string;
}

export function verifyMyPinioRedirect(
  outcome: MyPinioOutcome,
  params: MyPinioRedirectParams
): boolean {
  const secret = process.env.MYPINIO_REDIRECT_SECRET;
  const configuredAppId = process.env.MYPINIO_APP_ID;

  if (!secret || !configuredAppId) {
    return false;
  }

  if (params.appId !== configuredAppId) {
    return false;
  }

  if (
    !params.panelistId ||
    !params.entryLinkCode ||
    !/^\d{10}$/.test(params.ts) ||
    !/^[a-f0-9]{64}$/i.test(params.sig)
  ) {
    return false;
  }

  const timestamp = Number(params.ts);
  const currentTime = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(currentTime - timestamp) > 900
  ) {
    return false;
  }

  const reason =
    outcome === 'complete'
      ? ''
      : params.reason ?? '';

  const signingString = [
    '1',
    outcome,
    params.appId,
    params.panelistId,
    params.entryLinkCode,
    reason,
    params.ts
  ].join('|');

  const expectedSignature = createHmac('sha256', secret)
    .update(signingString, 'utf8')
    .digest();

  const receivedSignature = Buffer.from(params.sig, 'hex');

  if (receivedSignature.length !== expectedSignature.length) {
    return false;
  }

  return timingSafeEqual(
    expectedSignature,
    receivedSignature
  );
}
