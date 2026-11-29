import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid, RefreshCw, Clock, Coins, ArrowUpRight,
  AlertCircle, Info, Zap, Search, ChevronRight,
  Globe, DollarSign, TrendingUp, Lock,
  CheckCircle2, ShieldOff, X
} from 'lucide-react';

import AppShell from '../../components/AppShell';
import {
  getSurveyOpportunities,
  startSurvey,
  type SurveyOpportunity
} from './services/opportunitiesService';

import './Opportunities.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

type Tab = 'surveys' | 'offerwall';

// Approximate local currency rates vs USD (for display only — not financial).
const LOCAL_RATES: Record<string, { symbol: string; rate: number; name: string }> = {
  KE: { symbol: 'KES', rate: 130,   name: 'Kenyan Shilling'   },
  NG: { symbol: 'NGN', rate: 1600,  name: 'Nigerian Naira'    },
  GH: { symbol: 'GHS', rate: 15,    name: 'Ghanaian Cedi'     },
  TZ: { symbol: 'TZS', rate: 2700,  name: 'Tanzanian Shilling'},
  UG: { symbol: 'UGX', rate: 3800,  name: 'Ugandan Shilling'  },
  ZA: { symbol: 'ZAR', rate: 19,    name: 'South African Rand'},
  US: { symbol: 'USD', rate: 1,     name: 'US Dollar'         },
  GB: { symbol: 'GBP', rate: 0.79,  name: 'British Pound'     },
  CA: { symbol: 'CAD', rate: 1.37,  name: 'Canadian Dollar'   },
  AU: { symbol: 'AUD', rate: 1.55,  name: 'Australian Dollar' },
};

const COUNTRY_NAMES: Record<string, string> = {
  KE: 'Kenya', US: 'United States', GB: 'United Kingdom',
  CA: 'Canada', ZA: 'South Africa', AU: 'Australia',
  NG: 'Nigeria', GH: 'Ghana', TZ: 'Tanzania', UG: 'Uganda',
};

function countryName(code: string): string {
  return COUNTRY_NAMES[code] ?? code;
}

function formatUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

function formatLocal(usd: number, countryCode: string): string | null {
  const rate = LOCAL_RATES[countryCode];
  if (!rate || rate.symbol === 'USD') return null;
  const val = usd * rate.rate;
  const formatted = val >= 1000
    ? `${rate.symbol} ${(val / 1000).toFixed(1)}k`
    : `${rate.symbol} ${val.toFixed(0)}`;
  return formatted;
}

// ── Offerwall iFrame embed ──────────────────────────────────

const OW_APP_ID = '69d153f5d23e7b2d0b056eefd5ac4924';

function OfferwallEmbed() {
  const [providerId, setProviderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    // Get the user's stable offerwall provider ID from the backend
    fetch(`${API_URL}/offerwall/offers`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.providerId) {
          setProviderId(d.providerId);
        } else if (d.providerId) {
          setProviderId(d.providerId);
        } else {
          setError('Unable to load offers. Please try again.');
        }
      })
      .catch(() => setError('Unable to load offers.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <div className="opp-ow-iframe-wrap">
      <div className="opp-ow-iframe-loading">
        <RefreshCw size={20} className="av-spin" />
        <span>Loading offers...</span>
      </div>
    </div>
  );

  if (error) return (
    <div className="av-alert av-alert-error" style={{ margin: '16px 0' }}>
      <AlertCircle size={15} /> {error}
    </div>
  );

  if (!providerId) return null;

  const iframeSrc = `https://offerwallapi.com/offerwall/${OW_APP_ID}/${encodeURIComponent(providerId)}`;

  return (
    <div className="opp-ow-iframe-wrap">
      <div className="opp-ow-iframe-notice">
        <Info size={12} />
        <span>Offers are region-specific. Rewards are credited automatically after completion is verified by the provider.</span>
      </div>
      <iframe
        src={iframeSrc}
        className="opp-ow-iframe"
        scrolling="yes"
        frameBorder="0"
        allow="notifications"
        title="Avenza Offers"
      />
    </div>
  );
}

// ── Survey card ──────────────────────────────────────────────

interface ExtendedSurveyOpportunity extends SurveyOpportunity {
  cpiUsd?: number;
  surveyCountry?: string;
  userCountry?: string;
  eligible?: boolean;
}

function SurveyCard({
  offer,
  onStart,
  starting,
}: {
  offer: ExtendedSurveyOpportunity;
  onStart: (id: string) => void;
  starting: boolean;
}) {
  const eligible = offer.eligible !== false;
  const surveyCountry = offer.surveyCountry ?? 'US';
  const userCountry = offer.userCountry ?? 'US';
  const cpiUsd = offer.cpiUsd ?? 0;
  const localStr = formatLocal(cpiUsd, userCountry);

  const categoryDescriptions: Record<string, string> = {
    'Technology':    'Share your opinions on tech products, apps, and digital services.',
    'Health':        'Help improve healthcare by sharing your health experiences.',
    'Finance':       'Share insights on banking, investing, and financial habits.',
    'Food':          'Rate food products, restaurants, and eating habits.',
    'Entertainment': 'Share your views on movies, music, and streaming services.',
    'Travel':        'Tell us about your travel preferences and experiences.',
    'Retail':        'Share your shopping habits and product preferences.',
    'Automotive':    'Share your views on cars, driving, and transportation.',
    'Education':     'Help shape learning by sharing your education experiences.',
  };

  const description = offer.category && categoryDescriptions[offer.category]
    ? categoryDescriptions[offer.category]
    : 'Answer a short set of questions and earn rewards upon completion.';

  return (
    <article className={`opp-card${!eligible ? ' opp-card-ineligible' : ''}`}>
      {/* Header row */}
      <div className="opp-card-header">
        <span className="av-badge av-badge-blue">Survey</span>
        {!eligible && (
          <span className="opp-ineligible-badge">
            <Lock size={10} /> Region locked
          </span>
        )}
      </div>

      {/* Title */}
      <h3 className="opp-card-title">
        {offer.title && offer.title !== 'Survey opportunity'
          ? offer.title
          : offer.category
            ? `${offer.category} survey`
            : 'Opinion survey'}
      </h3>

      {/* Description */}
      <p className="opp-card-desc">{description}</p>

      {/* Reward block */}
      <div className="opp-reward-block">
        <div className="opp-reward-primary">
          <Coins size={15} />
          <span>{offer.rewardAmount.toLocaleString()}</span>
          <span className="opp-reward-unit">{offer.rewardUnit}</span>
        </div>
        {cpiUsd > 0 && (
          <div className="opp-reward-usd">
            <DollarSign size={11} />
            {formatUsd(cpiUsd)}
            {localStr && (
              <span className="opp-reward-local">
                <TrendingUp size={10} />
                ≈ {localStr}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Meta */}
      <div className="opp-card-meta">
        {offer.estimatedMinutes ? (
          <span className="opp-meta-item">
            <Clock size={12} />
            ~{offer.estimatedMinutes} min
          </span>
        ) : (
          <span className="opp-meta-item">
            <Clock size={12} />
            Time varies
          </span>
        )}
        {offer.category && (
          <span className="opp-meta-item opp-meta-category">{offer.category}</span>
        )}
      </div>

      {/* Ineligible reason or qualification notice */}
      {!eligible ? (
        <div className="opp-region-block">
          <Globe size={13} />
          <div>
            <strong>Not available in {countryName(userCountry)}</strong>
            <p>This survey targets {countryName(surveyCountry)} residents. You can view it but cannot start it from your location.</p>
          </div>
        </div>
      ) : (
        <div className="opp-card-notice">
          <Info size={12} />
          <span>Qualification is determined by the survey provider. Not all users qualify for every survey.</span>
        </div>
      )}

      <button
        className={`opp-card-cta${eligible ? ' av-btn av-btn-primary' : ' av-btn av-btn-secondary opp-cta-locked'}`}
        onClick={() => eligible && onStart(offer.id)}
        disabled={starting || !eligible}
        aria-label={eligible ? `Start ${offer.title ?? 'survey'}` : `Not available in ${countryName(userCountry)}`}
      >
        {starting ? (
          <><RefreshCw size={14} className="av-spin" /> Opening survey...</>
        ) : !eligible ? (
          <><Lock size={14} /> Not available in your region</>
        ) : (
          <>Start survey <ArrowUpRight size={14} /></>
        )}
      </button>
    </article>
  );
}

// ── Survey flow overlay ──────────────────────────────────────

function SurveyFlowOverlay({
  offer,
  onCancel,
  onConfirm,
  loading,
  error,
}: {
  offer: ExtendedSurveyOpportunity;
  onCancel: () => void;
  onConfirm: () => void;
  loading: boolean;
  error: string;
}) {
  const cpiUsd = offer.cpiUsd ?? 0;
  const userCountry = offer.userCountry ?? 'US';
  const localStr = formatLocal(cpiUsd, userCountry);

  return (
    <div className="opp-overlay" role="dialog" aria-modal="true" aria-label="Survey details">
      <div className="opp-overlay-card">
        <div className="opp-overlay-header">
          <span className="av-eyebrow">Starting survey</span>
          <h2>{offer.title ?? 'Survey opportunity'}</h2>
        </div>

        <div className="opp-overlay-reward">
          <Coins size={20} />
          <div className="opp-overlay-reward-main">
            <span className="opp-overlay-reward-pts">{offer.rewardAmount.toLocaleString()} {offer.rewardUnit}</span>
            {cpiUsd > 0 && (
              <span className="opp-overlay-reward-usd">
                {formatUsd(cpiUsd)}{localStr ? ` · ≈ ${localStr}` : ''}
              </span>
            )}
          </div>
          <span className="opp-overlay-reward-label">if you qualify and complete</span>
        </div>

        <div className="opp-overlay-steps">
          <div className="opp-step">
            <span className="opp-step-num">1</span>
            <div>
              <strong>You'll be redirected</strong>
              <p>The survey opens in this tab. Complete it fully to earn your reward.</p>
            </div>
          </div>
          <div className="opp-step">
            <span className="opp-step-num">2</span>
            <div>
              <strong>Qualification screening</strong>
              <p>Most surveys screen participants first. <strong style={{color:'var(--c-text)'}}>Not qualifying is normal</strong> — you'll be returned here immediately with no penalty.</p>
            </div>
          </div>
          <div className="opp-step">
            <span className="opp-step-num">3</span>
            <div>
              <strong>Reward after verification</strong>
              <p>Completed surveys go through provider verification before your balance updates. This can take minutes to hours.</p>
            </div>
          </div>
        </div>

        <div className="opp-overlay-disq-notice">
          <AlertCircle size={13} />
          <span>Most users don't qualify for every survey — this is expected. Keep trying others to earn.</span>
        </div>

        {error && (
          <div className="av-alert av-alert-error">
            <AlertCircle size={15} />
            {error}
          </div>
        )}

        <div className="opp-overlay-actions">
          <button className="av-btn av-btn-secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button className="av-btn av-btn-primary" onClick={onConfirm} disabled={loading}>
            {loading ? (
              <><RefreshCw size={14} className="av-spin" /> Opening...</>
            ) : (
              <>Continue <ChevronRight size={14} /></>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Skeleton grid ────────────────────────────────────────────

function SkeletonGrid() {
  return (
    <div className="opp-grid">
      {[1, 2, 3, 4, 5, 6].map(i => (
        <div key={i} className="opp-card-skeleton">
          <div className="av-skeleton" style={{ height: 18, width: '40%' }} />
          <div className="av-skeleton" style={{ height: 22, width: '80%', marginTop: 12 }} />
          <div className="av-skeleton" style={{ height: 14, width: '90%', marginTop: 6 }} />
          <div className="av-skeleton" style={{ height: 48, width: '60%', marginTop: 10, borderRadius: 12 }} />
          <div className="av-skeleton" style={{ height: 14, width: '55%', marginTop: 8 }} />
          <div className="av-skeleton" style={{ height: 42, marginTop: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────

export default function Opportunities() {
  const location = useLocation();
  const navigate = useNavigate();
  const bannerRef = useRef<HTMLDivElement>(null);

  // Read survey outcome from URL params (set by mypinio-callbacks redirect)
  const [surveyOutcome, setSurveyOutcome] = useState<{
    outcome: string;
    reason: string;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const outcome = params.get('survey_outcome');
    const reason = params.get('survey_reason');
    if (outcome) {
      setSurveyOutcome({ outcome, reason: reason ?? outcome });
      // Clean the URL without re-rendering the whole page
      navigate('/opportunities', { replace: true });
      setTimeout(() => bannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 100);
    }
  }, [location.search, navigate]);
  const [tab, setTab] = useState<Tab>('surveys');

  const [surveys, setSurveys] = useState<ExtendedSurveyOpportunity[]>([]);
  const [surveysLoading, setSurveysLoading] = useState(true);
  const [surveysError, setSurveysError] = useState('');

  const [owLoading, setOwLoading] = useState(false);
  const [owLoaded, setOwLoaded] = useState(false);

  const [selectedSurvey, setSelectedSurvey] = useState<ExtendedSurveyOpportunity | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState('');

  const loadSurveys = useCallback(async () => {
    setSurveysLoading(true);
    setSurveysError('');
    try {
      const results = await getSurveyOpportunities();
      setSurveys(results as ExtendedSurveyOpportunity[]);
    } catch (err) {
      setSurveysError(err instanceof Error ? err.message : 'Unable to load surveys.');
    } finally {
      setSurveysLoading(false);
    }
  }, []);

  const loadOfferwall = useCallback(async () => {
    setOwLoading(true);
    try {
      setOwLoaded(true);
    } finally {
      setOwLoading(false);
    }
  }, []);

  useEffect(() => { void loadSurveys(); }, [loadSurveys]);

  useEffect(() => {
    if (tab === 'offerwall' && !owLoaded) void loadOfferwall();
  }, [tab, owLoaded, loadOfferwall]);

  function handleSelectSurvey(id: string) {
    const offer = surveys.find(s => s.id === id);
    if (offer) { setSelectedSurvey(offer); setStartError(''); }
  }

  async function handleConfirmStart() {
    if (!selectedSurvey) return;
    setStartingId(selectedSurvey.id);
    setStartError('');
    try {
      const result = await startSurvey(selectedSurvey.id);
      const dest = new URL(result.entryLink!);
      if (dest.protocol !== 'https:') throw new Error('Survey link is not secure.');
      setSelectedSurvey(null);
      window.location.assign(dest.toString());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start survey.';
      // Surface VPN detection as a specific error
      if (msg.toLowerCase().includes('vpn') || msg.toLowerCase().includes('proxy')) {
        setStartError('\ud83d\udea8 VPN or proxy detected. Disable it and try again. Survey providers require your real location.');
      } else {
        setStartError(msg);
      }
      setStartingId(null);
    }
  }

  const isRefreshing = tab === 'surveys' ? surveysLoading : owLoading;
  const eligibleCount = surveys.filter(s => s.eligible !== false).length;
  const ineligibleCount = surveys.length - eligibleCount;

  return (
    <AppShell>
      {selectedSurvey && (
        <SurveyFlowOverlay
          offer={selectedSurvey}
          onCancel={() => { setSelectedSurvey(null); setStartingId(null); }}
          onConfirm={handleConfirmStart}
          loading={startingId !== null}
          error={startError}
        />
      )}

      {/* Survey outcome banner */}
      {surveyOutcome && (
        <div
          ref={bannerRef}
          className={`opp-outcome-banner opp-outcome-${surveyOutcome.outcome}`}
        >
          <div className="opp-outcome-icon">
            {surveyOutcome.outcome === 'complete' ? <CheckCircle2 size={18} /> :
             surveyOutcome.outcome === 'screenout' ? <ShieldOff size={18} /> :
             <AlertCircle size={18} />}
          </div>
          <div className="opp-outcome-body">
            {surveyOutcome.outcome === 'complete' && (
              <><strong>Survey submitted</strong><p>Your response has been received. Rewards are credited after provider verification — this can take minutes to hours.</p></>
            )}
            {surveyOutcome.outcome === 'screenout' && surveyOutcome.reason === 'quota_full' && (
              <><strong>Survey quota full</strong><p>This survey reached its target number of responses before you finished. No reward was lost — try another survey.</p></>
            )}
            {surveyOutcome.outcome === 'screenout' && surveyOutcome.reason === 'quality_fail' && (
              <><strong>Response quality check</strong><p>The survey provider flagged a quality issue with your responses. Ensure you answer carefully and honestly.</p></>
            )}
            {surveyOutcome.outcome === 'screenout' && surveyOutcome.reason === 'screened_out' && (
              <><strong>Not qualified for this survey</strong><p>The survey provider determined you don't match the target profile for this survey. This is normal — try a different one.</p></>
            )}
            {surveyOutcome.outcome === 'cancelled' && (
              <><strong>Survey cancelled</strong><p>You left the survey before completing it. No reward was credited.</p></>
            )}
            {surveyOutcome.outcome === 'error' && surveyOutcome.reason === 'vpn_detected' && (
              <><strong>VPN or proxy detected</strong><p>Your connection was flagged as a VPN or proxy. Disable it and try again. Survey providers require your real location.</p></>
            )}
            {surveyOutcome.outcome === 'error' && surveyOutcome.reason !== 'vpn_detected' && (
              <><strong>Something went wrong</strong><p>We couldn't verify your survey response. Contact support if you believe this is an error.</p></>
            )}
          </div>
          <button className="opp-outcome-close" onClick={() => setSurveyOutcome(null)} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Page heading */}
      <div className="opp-page-header">
        <div className="av-page-heading">
          <span className="av-eyebrow"><LayoutGrid size={12} /> Earn</span>
          <h1>Opportunities</h1>
          <p>Complete surveys and offers to earn rewards. Rewards shown in points and USD equivalent.</p>
        </div>

        <button
          className="av-btn av-btn-secondary"
          onClick={() => tab === 'surveys' ? loadSurveys() : loadOfferwall()}
          disabled={isRefreshing}
          aria-label="Refresh"
        >
          <RefreshCw size={14} className={isRefreshing ? 'av-spin' : ''} />
          <span className="opp-refresh-label">Refresh</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="av-tabs opp-tabs">
        <button
          className={`av-tab${tab === 'surveys' ? ' active' : ''}`}
          onClick={() => setTab('surveys')}
        >
          <Zap size={14} />
          Surveys
          {surveys.length > 0 && (
            <span className="av-tab-count">{surveys.length}</span>
          )}
        </button>
        <button
          className={`av-tab${tab === 'offerwall' ? ' active' : ''}`}
          onClick={() => setTab('offerwall')}
        >
          <Search size={14} />
          Offers
        </button>
      </div>

      {/* ── Surveys tab ── */}
      {tab === 'surveys' && (
        <div className="opp-tab-content">
          {surveysLoading ? (
            <SkeletonGrid />
          ) : surveysError ? (
            <div className="av-alert av-alert-error">
              <AlertCircle size={15} />
              {surveysError}
            </div>
          ) : surveys.length === 0 ? (
            <div className="av-empty">
              <div className="av-empty-icon"><Search size={22} /></div>
              <h3>No surveys right now</h3>
              <p>New surveys are added regularly. Check back soon or refresh to see the latest.</p>
              <button className="av-btn av-btn-secondary" onClick={loadSurveys}>
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          ) : (
            <>
              <div className="opp-info-bar">
                <Info size={13} />
                <span>
                  {eligibleCount > 0
                    ? `${eligibleCount} available in your region`
                    : 'No surveys in your region right now'}
                  {ineligibleCount > 0 && ` · ${ineligibleCount} from other regions (view only)`}
                  {' · Rewards credited after provider verification'}
                </span>
              </div>
              <div className="opp-grid">
                {surveys.map(offer => (
                  <SurveyCard
                    key={offer.id}
                    offer={offer}
                    onStart={handleSelectSurvey}
                    starting={startingId === offer.id}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Offerwall tab ── */}
      {tab === 'offerwall' && (
        <OfferwallEmbed />
      )}
    </AppShell>
  );
}
