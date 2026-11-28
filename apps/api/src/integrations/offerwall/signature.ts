import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OfferwallPostbackParams } from './types.js';

/**
 * Verify an Offerwall.GG postback signature.
 *
 * Offerwall signs: userId:transactionId:currencyAmount
 * using HMAC-SHA256 with the placement secret key.
 *
 * The resulting hex digest must match the `signature` field.
 * Comparison is constant-time to prevent timing attacks.
 */
export function verifyOfferwallSignature(
  params: Pick<
    OfferwallPostbackParams,
    'userId' | 'transactionId' | 'currencyAmount' | 'signature'
  >
): boolean {
  const secret = process.env.OFFERWALL_SECRET_KEY;

  if (!secret) {
    return false;
  }

  if (
    typeof params.signature !== 'string' ||
    !/^[a-f0-9]{32,64}$/i.test(params.signature)
  ) {
    return false;
  }

  const signingString = [
    params.userId,
    params.transactionId,
    params.currencyAmount
  ].join(':');

  const expected = createHmac('sha256', secret)
    .update(signingString, 'utf8')
    .digest('hex');

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(params.signature, 'utf8');

  if (expectedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, receivedBuffer);
}
