import {
  createHmac,
  timingSafeEqual
} from 'node:crypto';

/**
 * Verify MyPinio server-to-server postback signatures.
 *
 * MyPinio signs the exact raw HTTP request body using
 * HMAC-SHA256 and the app's redirect signing secret.
 *
 * Expected header:
 * X-Mypinio-Signature: v1=<64-character-hex-signature>
 *
 * Do not parse or modify the request body before verification.
 */
export function verifyMyPinioPostbackSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined
): boolean {
  const secret = process.env.MYPINIO_REDIRECT_SECRET;

  if (!secret || !Buffer.isBuffer(rawBody)) {
    return false;
  }

  if (
    typeof signatureHeader !== 'string' ||
    !/^v1=[a-f0-9]{64}$/i.test(signatureHeader)
  ) {
    return false;
  }

  const expectedSignature =
    'v1=' +
    createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

  const expectedBuffer = Buffer.from(
    expectedSignature,
    'utf8'
  );

  const receivedBuffer = Buffer.from(
    signatureHeader,
    'utf8'
  );

  if (expectedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return timingSafeEqual(
    expectedBuffer,
    receivedBuffer
  );
}