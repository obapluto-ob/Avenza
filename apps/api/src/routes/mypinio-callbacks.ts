import { Router, type Request, type Response } from 'express';

import {
  verifyMyPinioRedirect,
  type MyPinioOutcome,
  type MyPinioRedirectParams
} from '../integrations/mypinio/signature.js';

const router = Router();

const PRODUCTION_CLIENT_URL =
  'https://web-jet-phi-43.vercel.app';

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  return value.replace(/[&<>"']/g, (character) => {
    return entities[character];
  });
}

function getParams(req: Request): MyPinioRedirectParams | null {
  const appId = queryString(req.query.appId);
  const panelistId = queryString(req.query.panelistId);
  const entryLinkCode = queryString(req.query.entryLinkCode);
  const ts = queryString(req.query.ts);
  const sig = queryString(req.query.sig);
  const reason = queryString(req.query.reason);

  if (
    !appId ||
    !panelistId ||
    !entryLinkCode ||
    !ts ||
    !sig
  ) {
    return null;
  }

  return {
    appId,
    panelistId,
    entryLinkCode,
    ts,
    sig,
    reason
  };
}

/**
 * Resolve the frontend origin.
 *
 * Production uses the configured Vercel URL.
 * Localhost is allowed only for local development.
 */
function getClientUrl(): string {
  const configuredUrl =
    process.env.CLIENT_URL || PRODUCTION_CLIENT_URL;

  try {
    const url = new URL(configuredUrl);

    const isLocalhost =
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1';

    if (url.protocol !== 'https:' && !isLocalhost) {
      console.error(
        'Invalid CLIENT_URL protocol. Using production frontend.'
      );

      return PRODUCTION_CLIENT_URL;
    }

    return url.origin;
  } catch {
    console.error(
      'Invalid CLIENT_URL configuration. Using production frontend.'
    );

    return PRODUCTION_CLIENT_URL;
  }
}

function resultPage(
  res: Response,
  status: number,
  title: string,
  message: string
): void {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);

  const returnUrl = new URL(
    '/opportunities',
    getClientUrl()
  ).toString();

  const safeReturnUrl = escapeHtml(returnUrl);

  res
    .status(status)
    .set({
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    })
    .type('html')
    .send(`
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8">

          <meta
            name="viewport"
            content="width=device-width, initial-scale=1"
          >

          <meta
            name="referrer"
            content="no-referrer"
          >

          <title>${safeTitle} | Avenza</title>

          <style>
            * {
              box-sizing: border-box;
            }

            body {
              margin: 0;
              min-height: 100vh;
              display: grid;
              place-items: center;
              padding: 24px;
              background: #080d1b;
              color: #ffffff;
              font-family:
                Inter,
                -apple-system,
                BlinkMacSystemFont,
                "Segoe UI",
                sans-serif;
            }

            main {
              width: min(420px, 100%);
              padding: 36px 28px;
              border: 1px solid #26334e;
              border-radius: 20px;
              background: #111a2d;
              text-align: center;
              box-shadow: 0 24px 80px rgba(0, 0, 0, 0.3);
            }

            .brand {
              margin-bottom: 24px;
              color: #21b889;
              font-size: 14px;
              font-weight: 800;
              letter-spacing: 3px;
            }

            h1 {
              margin: 0 0 14px;
              font-size: 25px;
              line-height: 1.3;
            }

            p {
              margin: 0;
              color: #aab6cc;
              font-size: 15px;
              line-height: 1.7;
            }

            a {
              display: inline-block;
              margin-top: 26px;
              padding: 14px 24px;
              border-radius: 11px;
              background: #087b58;
              color: #ffffff;
              font-size: 14px;
              font-weight: 700;
              text-decoration: none;
              transition: background 0.2s ease;
            }

            a:hover {
              background: #09966a;
            }
          </style>
        </head>

        <body>
          <main>
            <div class="brand">AVENZA</div>

            <h1>${safeTitle}</h1>

            <p>${safeMessage}</p>

            <a href="${safeReturnUrl}">
              Return to Avenza
            </a>
          </main>
        </body>
      </html>
    `);
}

/**
 * Handle browser redirects from MyPinio.
 *
 * These redirects are used only to display survey results.
 * They must never create wallet credits.
 *
 * Financial rewards are handled separately through
 * authenticated and deduplicated server-to-server events.
 */
function handleCallback(
  req: Request,
  res: Response,
  outcome: MyPinioOutcome
): void {
  const params = getParams(req);

  if (!params) {
    resultPage(
      res,
      400,
      'Invalid survey response',
      'Required survey response information is missing.'
    );

    return;
  }

  const verified = verifyMyPinioRedirect(
    outcome,
    params
  );

  if (!verified) {
    resultPage(
      res,
      403,
      'Verification failed',
      'We could not verify this survey response. Please contact support if you believe this is an error.'
    );

    return;
  }

  /*
   * MyPinio does not include subId1 and surveyId
   * in the redirect signature.
   *
   * Therefore, neither value is trusted for session
   * identification or financial processing.
   *
   * The signed entryLinkCode is logged only as a
   * diagnostic reference. No wallet operation occurs here.
   */

  console.info('Verified MyPinio browser redirect:', {
    outcome,
    receivedAt: new Date().toISOString()
  });

  if (outcome === 'complete') {
    resultPage(
      res,
      202,
      'Completion received',
      'Your survey completion response has been received. Your reward is awaiting provider verification and funding reconciliation. It has not yet been added to your available balance.'
    );

    return;
  }

  if (outcome === 'screenout') {
    resultPage(
      res,
      200,
      'Survey ended',
      'You did not qualify for this survey. No reward was credited.'
    );

    return;
  }

  resultPage(
    res,
    200,
    'Survey cancelled',
    'This survey session was cancelled. No reward was credited.'
  );
}

router.get('/complete', (req, res) => {
  handleCallback(req, res, 'complete');
});

router.get('/screen-out', (req, res) => {
  handleCallback(req, res, 'screenout');
});

router.get('/cancelled', (req, res) => {
  handleCallback(req, res, 'cancelled');
});

export default router;
