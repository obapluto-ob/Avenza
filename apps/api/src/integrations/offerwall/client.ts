import type {
  OfferwallConversionResponse,
  OfferwallOffersResponse
} from './types.js';

const OFFERWALL_BASE_URL = 'https://offerwall.gg/api/v1';

function getApiKey(): string {
  const key = process.env.OFFERWALL_SECRET_KEY;

  if (!key) {
    throw new Error('Offerwall secret key is not configured.');
  }

  return key;
}

/**
 * Verify a conversion against the authenticated Offerwall API.
 *
 * This is the authoritative source of truth for a conversion.
 * Never trust unsigned callback fields like payoutUsd alone.
 */
export async function verifyOfferwallConversion(
  transactionId: string
): Promise<OfferwallConversionResponse> {
  const apiKey = getApiKey();

  const url = new URL(`${OFFERWALL_BASE_URL}/conversions`);
  url.searchParams.set('transactionId', transactionId);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'X-Api-Key': apiKey,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    console.error(
      'Offerwall conversion verification failed:',
      response.status
    );

    return {
      error: `Offerwall API returned status ${response.status}.`
    };
  }

  const data: unknown = await response.json();

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: 'Invalid response from Offerwall conversion API.' };
  }

  return { data: data as OfferwallConversionResponse['data'] };
}

/**
 * Fetch available offers for a user from the Offerwall API.
 *
 * Country is determined server-side — never from user input.
 */
export async function fetchOfferwallOffers(
  userId: string,
  country: string,
  device?: string
): Promise<OfferwallOffersResponse> {
  const apiKey = getApiKey();
  const appId = process.env.OFFERWALL_APP_ID;

  if (!appId) {
    throw new Error('Offerwall App ID is not configured.');
  }

  const url = new URL(`${OFFERWALL_BASE_URL}/offers`);
  url.searchParams.set('appId', appId);
  url.searchParams.set('userId', userId);
  url.searchParams.set('country', country);

  if (device) {
    url.searchParams.set('device', device);
  }

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'X-Api-Key': apiKey,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    console.error(
      'Offerwall offers fetch failed:',
      response.status
    );

    return {
      error: `Offerwall API returned status ${response.status}.`
    };
  }

  const data: unknown = await response.json();

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: 'Invalid response from Offerwall offers API.' };
  }

  const record = data as Record<string, unknown>;

  return {
    offers: Array.isArray(record.offers)
      ? (record.offers as OfferwallOffersResponse['offers'])
      : []
  };
}
