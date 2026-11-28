import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

/**
 * Verify an Offerwall.GG postback signature.
 *
 * Offerwall sends two signatures on every postback:
 *   signature  = MD5(subId + transId + reward + secretKey)   — no separators
 *   signature2 = HMAC-SHA256(subId + transId + reward, secretKey) — no separators
 *
 * We verify signature2 (HMAC-SHA256) when present.
 * We fall back to MD5 (signature) for dashboard test callbacks that omit signature2.
 *
 * Comparison is constant-time to prevent timing attacks.
 */
export function verifyOfferwallSignature(params: {
  subId: string;
  transId: string;
  reward: string;
  signature: string;
  signature2?: string;
}): boolean {
  const secret = process.env.OFFERWALL_SECRET_KEY;

  if (!secret) return false;

  const base = params.subId + params.transId + params.reward;

  // Prefer HMAC-SHA256 (signature2) when present and valid length.
  if (params.signature2 && /^[a-f0-9]{64}$/i.test(params.signature2)) {
    const expected = createHmac('sha256', secret)
      .update(base, 'utf8')
      .digest('hex');

    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(params.signature2.toLowerCase(), 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  // Fall back to MD5 (signature) — used by the dashboard test tool.
  if (/^[a-f0-9]{32}$/i.test(params.signature)) {
    const expected = createHash('md5')
      .update(base + secret, 'utf8')
      .digest('hex');

    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(params.signature.toLowerCase(), 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  return false;
}
