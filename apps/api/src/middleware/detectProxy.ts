/**
 * detectProxy middleware
 *
 * Uses ip-api.com (free, no key needed, 45 req/min limit) to check
 * whether the request IP is a known VPN, proxy, or datacenter.
 *
 * Sets res.locals.proxyDetected = true/false
 * Sets res.locals.ipMeta = { country, isp, proxy, hosting, mobile }
 *
 * Never blocks on its own — callers decide what to do with the result.
 * Fails open (proxyDetected = false) if the lookup times out or errors.
 */

import type { RequestHandler } from 'express';

interface IpApiResponse {
  status: string;
  country: string;
  countryCode: string;
  isp: string;
  org: string;
  proxy: boolean;
  hosting: boolean;
  mobile: boolean;
  query: string;
}

// Simple in-memory cache: ip → { result, expiresAt }
// Prevents hammering ip-api on repeated requests from the same IP.
const cache = new Map<string, { result: IpApiResponse; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

async function lookupIp(ip: string): Promise<IpApiResponse | null> {
  // Skip private/loopback IPs
  if (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip.startsWith('192.168.') ||
    ip.startsWith('10.') ||
    ip.startsWith('172.')
  ) {
    return null;
  }

  const cached = cache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  try {
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,isp,org,proxy,hosting,mobile,query`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const data = await res.json() as IpApiResponse;
    if (data.status !== 'success') return null;

    cache.set(ip, { result: data, expiresAt: Date.now() + CACHE_TTL_MS });
    // Evict old entries if cache grows large
    if (cache.size > 2000) {
      const now = Date.now();
      for (const [k, v] of cache) {
        if (v.expiresAt < now) cache.delete(k);
      }
    }
    return data;
  } catch {
    return null;
  }
}

const detectProxy: RequestHandler = async (req, res, next) => {
  const ip =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '';

  res.locals.clientIp = ip;
  res.locals.proxyDetected = false;
  res.locals.ipMeta = null;

  const meta = await lookupIp(ip);
  if (meta) {
    res.locals.ipMeta = meta;
    // Flag as proxy if ip-api says proxy OR hosting (datacenter)
    // but NOT mobile (mobile IPs sometimes show as hosting)
    res.locals.proxyDetected = (meta.proxy === true || meta.hosting === true) && meta.mobile !== true;
    // Also expose detected country from IP for cross-check
    res.locals.ipCountry = meta.countryCode || null;
  }

  next();
};

export default detectProxy;
