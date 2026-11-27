import { geolocation, next } from '@vercel/functions';

const encoder = new TextEncoder();

async function signCountry(
  country: string,
  timestamp: string,
  method: string,
  pathname: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const payload = [
    country,
    timestamp,
    method.toUpperCase(),
    pathname
  ].join('.');

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payload)
  );

  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export default async function middleware(request: Request) {
  const runtime = globalThis as typeof globalThis & {
    process?: {
      env?: Record<string, string | undefined>;
    };
  };

  const secret = runtime.process?.env?.AVENZA_GEO_SECRET;

  if (!secret) {
    return Response.json(
      {
        success: false,
        message: 'Country verification unavailable.'
      },
      { status: 503 }
    );
  }

  const detectedCountry = geolocation(request).country;

  if (!detectedCountry || !/^[A-Z]{2}$/.test(detectedCountry)) {
  return Response.json(
    {
      success: false,
      message: 'Unable to determine your country. Survey offers are unavailable.'
    },
    { status: 403 }
  );
}

const country = detectedCountry;

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const pathname = new URL(request.url).pathname;

  const signature = await signCountry(
    country,
    timestamp,
    request.method,
    pathname,
    secret
  );

  const requestHeaders = new Headers(request.headers);

  requestHeaders.delete('x-avenza-country');
  requestHeaders.delete('x-avenza-country-ts');
  requestHeaders.delete('x-avenza-country-sig');

  requestHeaders.set('x-avenza-country', country);
  requestHeaders.set('x-avenza-country-ts', timestamp);
  requestHeaders.set('x-avenza-country-sig', signature);

  return next({
    request: {
      headers: requestHeaders
    }
  });
}

export const config = {
  matcher: ['/api/mypinio/:path*'],
  runtime: 'nodejs'
};