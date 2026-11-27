import type { RequestHandler } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_TIMESTAMP_AGE_SECONDS = 60;

const verifyCountry: RequestHandler = (req, res, next) => {
  // Local development uses Kenya as the test market.
  // Production must always provide a valid Vercel signature.
  if (process.env.NODE_ENV !== 'production') {
    res.locals.country = 'KE';
    return next();
  }

  const secret = process.env.AVENZA_GEO_SECRET;

  if (!secret) {
    res.status(503).json({
      success: false,
      message: 'Country verification is unavailable.'
    });
    return;
  }

  const country = req.get('x-avenza-country') ?? '';
  const timestamp = req.get('x-avenza-country-ts') ?? '';
  const signature = req.get('x-avenza-country-sig') ?? '';

  if (
  !/^[A-Z]{2}$/.test(country) ||
  country === 'ZZ' ||
  !/^\d{10}$/.test(timestamp) ||
  !/^[a-f0-9]{64}$/i.test(signature)
) {
    res.status(403).json({
      success: false,
      message: 'Invalid country verification.'
    });
    return;
  }

  const requestTime = Number(timestamp);
  const currentTime = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(requestTime) ||
    Math.abs(currentTime - requestTime) > MAX_TIMESTAMP_AGE_SECONDS
  ) {
    res.status(403).json({
      success: false,
      message: 'Country verification has expired.'
    });
    return;
  }

  const pathname = new URL(
    req.originalUrl,
    'http://localhost'
  ).pathname;

  const payload = [
    country,
    timestamp,
    req.method.toUpperCase(),
    pathname
  ].join('.');

  const expected = createHmac('sha256', secret)
    .update(payload)
    .digest();

  const received = Buffer.from(signature, 'hex');

  if (!timingSafeEqual(expected, received)) {
    res.status(403).json({
      success: false,
      message: 'Country verification failed.'
    });
    return;
  }

  res.locals.country = country;
  next();
};

export default verifyCountry;
