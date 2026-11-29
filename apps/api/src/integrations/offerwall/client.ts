// OfferwallApi (offerwallapi.com) client
// API key = OFFERWALL_APP_ID
// Secret key = OFFERWALL_SECRET_KEY  (postback signature)
// Bearer token = OFFERWALL_BEARER_TOKEN  (REST feeds: PTC, Video, Shortlink, Offers)

const BASE = 'https://offerwallapi.com';

export interface FeedItem {
  type: string;        // ptc | video | shortlink | task | offer
  id: string;
  title: string;
  description: string;
  requirements?: string;
  reward: number;      // already converted to your currency
  reward_usd: number;
  reward_name: string;
  duration?: number;
  adMode?: string;
  source?: string;
  url: string | null;  // null for tasks
  image?: string;
  os?: string[];
  variable?: boolean;
  category?: string;
  featured?: boolean;
  has_events?: boolean;
  events?: Array<{ id: string; title: string; reward: string; reward_usd: number }>;
  proofType?: string;
  proofHint?: string;
  targetUrl?: string;
}

export interface FeedResponse {
  app?: { name: string; currency_name: string; round: number; rate: number };
  user?: string;
  geo?: { country: string; tier: number };
  items: FeedItem[];
  completedToday?: string[];
  error?: string;
}

function getApiKey(): string {
  const k = process.env.OFFERWALL_APP_ID;
  if (!k) throw new Error('OFFERWALL_APP_ID is not configured.');
  return k;
}

function getBearerToken(): string {
  const t = process.env.OFFERWALL_BEARER_TOKEN;
  if (!t) throw new Error('OFFERWALL_BEARER_TOKEN is not configured.');
  return t;
}

/**
 * Fetch the combined offerwall feed for a user.
 * Uses the server-side feed API (API key auth, no bearer needed).
 * Returns PTC + Video + Shortlinks + Tasks + Offers.
 */
export async function fetchOfferwallFeed(
  userId: string,
  userIp: string,
  category?: string
): Promise<FeedResponse> {
  const apiKey = getApiKey();

  const url = new URL(`${BASE}/api/offerwall`);
  url.searchParams.set('k', apiKey);
  url.searchParams.set('u', userId.slice(0, 64));
  if (category) url.searchParams.set('category', category);

  try {
    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'Avenza/1.0' },
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      return { items: [], error: `Feed API returned ${res.status}` };
    }

    const data = await res.json() as Record<string, unknown>;
    return {
      app: data.app as FeedResponse['app'],
      user: data.user as string,
      geo: data.geo as FeedResponse['geo'],
      items: Array.isArray(data.items) ? data.items as FeedItem[] : [],
      completedToday: Array.isArray(data.completedToday) ? data.completedToday as string[] : [],
    };
  } catch (err) {
    return { items: [], error: err instanceof Error ? err.message : 'Feed fetch failed' };
  }
}

/**
 * Fetch the Offers feed (CPA/CPI offers) using Bearer token auth.
 */
export async function fetchOfferwallOffersFeed(
  userId: string,
  userIp: string,
  countryOverride?: string
): Promise<FeedResponse> {
  const apiKey = getApiKey();
  const bearer = getBearerToken();

  const url = new URL(`${BASE}/offers-api/${encodeURIComponent(apiKey)}/${encodeURIComponent(userId.slice(0, 64))}/${encodeURIComponent(userIp)}`);
  if (countryOverride) url.searchParams.set('cc', countryOverride);

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${bearer}`,
        'User-Agent': 'Avenza/1.0'
      },
      signal: AbortSignal.timeout(15000)
    });

    const data = await res.json() as Record<string, unknown>;

    if (String(data.status) !== '200') {
      return { items: [], error: String(data.message ?? 'Offers API error') };
    }

    const rawOffers = Array.isArray(data.data) ? data.data as Record<string, unknown>[] : [];

    // Normalise to FeedItem shape
    const items: FeedItem[] = rawOffers.map(o => ({
      type: 'offer',
      id: String(o.id ?? ''),
      title: String(o.title ?? ''),
      description: String(o.description ?? ''),
      reward: Number(o.reward ?? 0),
      reward_usd: Number(o.reward_usd ?? 0),
      reward_name: String(o.currency_name ?? 'Points'),
      url: String(o.url ?? ''),
      image: o.image ? String(o.image) : undefined,
      os: Array.isArray(o.os) ? o.os as string[] : [],
      variable: Boolean(o.variable),
      category: o.category ? String(o.category) : undefined,
      featured: Boolean(o.featured),
      has_events: Boolean(o.has_events),
      events: Array.isArray(o.events) ? o.events as FeedItem['events'] : undefined,
    }));

    return { items, geo: { country: String(data.country ?? ''), tier: 1 } };
  } catch (err) {
    return { items: [], error: err instanceof Error ? err.message : 'Offers fetch failed' };
  }
}

// Keep old export name for backward compat with offerwall-offers.ts
export async function fetchOfferwallOffers(
  userId: string,
  _country: string
): Promise<{ offers?: FeedItem[]; error?: string }> {
  const feed = await fetchOfferwallFeed(userId, '0.0.0.0');
  return feed.error
    ? { error: feed.error }
    : { offers: feed.items };
}
