import { Router, type Request, type Response } from 'express';

import {
  verifyMyPinioRedirect,
  type MyPinioOutcome,
  type MyPinioRedirectParams
} from '../integrations/mypinio/signature.js';

const router = Router();

const PRODUCTION_CLIENT_URL = 'https://web-jet-phi-43.vercel.app';

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function getClientUrl(): string {
  const configuredUrl = process.env.CLIENT_URL || PRODUCTION_CLIENT_URL;
  try {
    const url = new URL(configuredUrl);
    const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !isLocalhost) return PRODUCTION_CLIENT_URL;
    return url.origin;
  } catch {
    return PRODUCTION_CLIENT_URL;
  }
}

function getParams(req: Request): MyPinioRedirectParams | null {
  const appId = queryString(req.query.appId);
  const panelistId = queryString(req.query.panelistId);
  const entryLinkCode = queryString(req.query.entryLinkCode);
  const ts = queryString(req.query.ts);
  const sig = queryString(req.query.sig);
  const reason = queryString(req.query.reason);

  if (!appId || !panelistId || !entryLinkCode || !ts || !sig) return null;
  return { appId, panelistId, entryLinkCode, ts, sig, reason };
}

/**
 * Redirect back to the SPA /opportunities page with outcome params.
 * The frontend reads these params and shows the result inline.
 *
 * Params added to the redirect URL:
 *   ?survey_outcome=complete|screenout|cancelled|error
 *   &survey_reason=<human-readable reason code>
 *
 * Reason codes:
 *   complete        — survey finished, reward pending verification
 *   screened_out    — provider screened the user out (didn't qualify)
 *   quota_full      — survey quota was already full
 *   quality_fail    — provider flagged a quality issue
 *   cancelled       — user cancelled or navigated away
 *   sig_fail        — signature verification failed (tampered redirect)
 */
function handleCallback(req: Request, res: Response, outcome: MyPinioOutcome): void {
  const params = getParams(req);
  const clientUrl = getClientUrl();
  const redirectBase = `${clientUrl}/opportunities`;

  if (!params) {
    const url = new URL(redirectBase);
    url.searchParams.set('survey_outcome', 'error');
    url.searchParams.set('survey_reason', 'missing_params');
    res.redirect(302, url.toString());
    return;
  }

  const verified = verifyMyPinioRedirect(outcome, params);

  if (!verified) {
    const url = new URL(redirectBase);
    url.searchParams.set('survey_outcome', 'error');
    url.searchParams.set('survey_reason', 'sig_fail');
    res.redirect(302, url.toString());
    return;
  }

  console.info('Verified MyPinio browser redirect:', {
    outcome,
    receivedAt: new Date().toISOString()
  });

  const url = new URL(redirectBase);

  if (outcome === 'complete') {
    url.searchParams.set('survey_outcome', 'complete');
    url.searchParams.set('survey_reason', 'complete');
  } else if (outcome === 'screenout') {
    // MyPinio passes a reason param for screenouts
    const rawReason = params.reason?.toLowerCase() ?? '';
    let reason = 'screened_out';
    if (rawReason.includes('quota')) reason = 'quota_full';
    else if (rawReason.includes('quality')) reason = 'quality_fail';
    url.searchParams.set('survey_outcome', 'screenout');
    url.searchParams.set('survey_reason', reason);
  } else {
    url.searchParams.set('survey_outcome', 'cancelled');
    url.searchParams.set('survey_reason', 'cancelled');
  }

  res.redirect(302, url.toString());
}

router.get('/complete', (req, res) => { handleCallback(req, res, 'complete'); });
router.get('/screen-out', (req, res) => { handleCallback(req, res, 'screenout'); });
router.get('/cancelled', (req, res) => { handleCallback(req, res, 'cancelled'); });

export default router;
