import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid, RefreshCw, Clock, Coins, ArrowUpRight,
  AlertCircle, Info, Zap, Search, ChevronRight,
  DollarSign, TrendingUp,
  CheckCircle2, ShieldOff, X, ExternalLink, Droplets
} from 'lucide-react';

import AppShell from '../../components/AppShell';
import {
  getSurveyOpportunities,
  startSurvey,
  type SurveyOpportunity
} from './services/opportunitiesService';

import './Opportunities.css';

type Tab = 'surveys' | 'offerwall' | 'faucet';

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

// ── Faucet Network tab ──────────────────────────────────────

const FF_REF_URL = 'https://firefaucet.win/ref/1628213';

function FaucetTab() {
  return (
    <div className="opp-ow-tab">
      <div className="opp-ow-tab-icon">💧</div>
      <h3>Faucet Network</h3>
      <p>
        Join our partner faucet network and earn extra rewards daily.
        Claim from faucets, complete shortlinks, watch videos and more.
        Free to join — no investment required.
      </p>
      <a
        href={FF_REF_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="av-btn av-btn-primary opp-ow-tab-btn"
      >
        Join Faucet Network <ExternalLink size={14} />
      </a>
      <p className="opp-ow-tab-note">
        Rewards are paid directly by the faucet network · Instant access · No deposit needed
      </p>
    </div>
  );
}

// ── Offerwall tab ──────────────────────────────────────────

function OfferwallTab() {
  const navigate = useNavigate();
  return (
    <div className="opp-ow-tab">
      <div className="opp-ow-tab-icon">🎯</div>
      <h3>Offers Wall</h3>
      <p>Complete app installs, sign-ups, videos, surveys and more to earn rewards.</p>
      <button
        className="av-btn av-btn-primary opp-ow-tab-btn"
        onClick={() => navigate('/offerwall')}
      >
        Browse Offers <ExternalLink size={14} />
      </button>
      <p className="opp-ow-tab-note">
        Rewards are credited after provider verification · Min withdrawal 1,000 pts
      </p>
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
  const userCountry = offer.userCountry ?? 'KE';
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
    <article className="opp-card">
      <div className="opp-card-header">
        <span className="av-badge av-badge-blue">Survey</span>
      </div>

      <h3 className="opp-card-title">
        {offer.title && offer.title !== 'Survey opportunity'
          ? offer.title
          : offer.category
            ? `${offer.category} survey`
            : 'Opinion survey'}
      </h3>

      <p className="opp-card-desc">{description}</p>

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

      <div className="opp-card-meta">
        <span className="opp-meta-item">
          <Clock size={12} />
          {offer.estimatedMinutes ? `~${offer.estimatedMinutes} min` : 'Time varies'}
        </span>
        {offer.category && (
          <span className="opp-meta-item opp-meta-category">{offer.category}</span>
        )}
      </div>

      <div className="opp-card-notice">
        <Info size={12} />
        <span>Qualification is determined by the survey provider. Not all users qualify for every survey.</span>
      </div>

      <button
        className="opp-card-cta av-btn av-btn-primary"
        onClick={() => onStart(offer.id)}
        disabled={starting}
      >
        {starting
          ? <><RefreshCw size={14} className="av-spin" /> Opening survey...</>
          : <>Start survey <ArrowUpRight size={14} /></>}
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
  notEligible,
}: {
  offer: ExtendedSurveyOpportunity;
  onCancel: () => void;
  onConfirm: () => void;
  loading: boolean;
  error: string;
  notEligible: { surveyCountry: string; userCountry: string } | null;
}) {
  const cpiUsd = offer.cpiUsd ?? 0;
  const userCountry = offer.userCountry ?? 'KE';
  const localStr = formatLocal(cpiUsd, userCountry);

  const COUNTRY_NAMES: Record<string, string> = {
    KE: 'Kenya', US: 'United States', GB: 'United Kingdom',
    CA: 'Canada', ZA: 'South Africa', AU: 'Australia',
    NG: 'Nigeria', GH: 'Ghana', TZ: 'Tanzania', UG: 'Uganda',
  };
  const cname = (c: string) => COUNTRY_NAMES[c] ?? c;

  return (
    <div className="opp-overlay" role="dialog" aria-modal="true" aria-label="Survey details">
      <div className="opp-overlay-card">
        <div className="opp-overlay-header">
          <span className="av-eyebrow">{notEligible ? 'Not eligible' : 'Starting survey'}</span>
          <h2>{offer.title ?? 'Survey opportunity'}</h2>
        </div>

        {/* Not eligible state — shown after user tries to start */}
        {notEligible ? (
          <div className="opp-overlay-ineligible">
            <div className="opp-overlay-ineligible-icon">🌍</div>
            <strong>This survey is for {cname(notEligible.surveyCountry)} residents only</strong>
            <p>
              You are currently in <strong>{cname(notEligible.userCountry)}</strong>.
              Survey providers target specific countries — you cannot participate in this one from your location.
            </p>
            <p className="opp-overlay-ineligible-tip">
              Try other surveys — availability and eligibility vary per survey.
            </p>
          </div>
        ) : (
          <>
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
          </>
        )}

        <div className="opp-overlay-actions">
          <button className="av-btn av-btn-secondary" onClick={onCancel} disabled={loading}>
            {notEligible ? 'Close' : 'Cancel'}
          </button>
          {!notEligible && (
            <button className="av-btn av-btn-primary" onClick={onConfirm} disabled={loading}>
              {loading ? (
                <><RefreshCw size={14} className="av-spin" /> Opening...</>
              ) : (
                <>Continue <ChevronRight size={14} /></>
              )}
            </button>
          )}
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
  const [noProfile, setNoProfile] = useState(false);

  const [owLoading] = useState(false);

  const [selectedSurvey, setSelectedSurvey] = useState<ExtendedSurveyOpportunity | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState('');
  const [notEligible, setNotEligible] = useState<{ surveyCountry: string; userCountry: string } | null>(null);

  const loadSurveys = useCallback(async () => {
    setSurveysLoading(true);
    setSurveysError('');
    setNoProfile(false);
    try {
      const results = await getSurveyOpportunities();
      setSurveys(results as ExtendedSurveyOpportunity[]);
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'NO_PROFILE') {
        setNoProfile(true);
      } else {
        setSurveysError(e.message || 'Unable to load surveys.');
      }
    } finally {
      setSurveysLoading(false);
    }
  }, []);

  const loadOfferwall = useCallback(async () => {
    // navigation handled by OfferwallTab
  }, []);

  useEffect(() => { void loadSurveys(); }, [loadSurveys]);

  useEffect(() => {
    if (tab === 'offerwall') void loadOfferwall();
  }, [tab, loadOfferwall]);

  function handleSelectSurvey(id: string) {
    const offer = surveys.find(s => s.id === id);
    if (offer) { setSelectedSurvey(offer); setStartError(''); setNotEligible(null); }
  }

  async function handleConfirmStart() {
    if (!selectedSurvey) return;
    setStartingId(selectedSurvey.id);
    setStartError('');
    setNotEligible(null);
    try {
      const result = await startSurvey(selectedSurvey.id);
      const dest = new URL(result.entryLink!);
      if (dest.protocol !== 'https:') throw new Error('Survey link is not secure.');
      setSelectedSurvey(null);
      window.location.assign(dest.toString());
    } catch (err) {
      const e = err as Error & { code?: string; surveyCountry?: string; userCountry?: string };
      if (e.code === 'not_eligible') {
        setNotEligible({ surveyCountry: e.surveyCountry ?? 'US', userCountry: e.userCountry ?? '??' });
      } else if (e.message?.toLowerCase().includes('vpn') || e.message?.toLowerCase().includes('proxy')) {
        setStartError('🚨 VPN or proxy detected. Disable it and try again.');
      } else {
        setStartError(e.message || 'Unable to start survey.');
      }
      setStartingId(null);
    }
  }

  const isRefreshing = tab === 'surveys' ? surveysLoading : owLoading;

  return (
    <AppShell>
      {selectedSurvey && (
        <SurveyFlowOverlay
          offer={selectedSurvey}
          onCancel={() => { setSelectedSurvey(null); setStartingId(null); setNotEligible(null); }}
          onConfirm={handleConfirmStart}
          loading={startingId !== null}
          error={startError}
          notEligible={notEligible}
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
        <button
          className={`av-tab${tab === 'faucet' ? ' active' : ''}`}
          onClick={() => setTab('faucet')}
        >
          <Droplets size={14} />
          Faucet
        </button>
      </div>

      {/* ── Surveys tab ── */}
      {tab === 'surveys' && (
        <div className="opp-tab-content">
          {surveysLoading ? (
            <SkeletonGrid />
          ) : noProfile ? (
            <div className="opp-no-profile">
              <div className="opp-no-profile-icon">👤</div>
              <h3>Complete your survey profile</h3>
              <p>You need to set your age, gender and give consent before surveys can be matched to you.</p>
              <a href="/survey-profile" className="av-btn av-btn-primary">
                Set up profile <ArrowUpRight size={14} />
              </a>
            </div>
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
                <span>{surveys.length} survey{surveys.length !== 1 ? 's' : ''} available · Rewards credited after provider verification</span>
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
      {tab === 'offerwall' && <OfferwallTab />}

      {/* ── Faucet tab ── */}
      {tab === 'faucet' && <FaucetTab />}
    </AppShell>
  );
}
