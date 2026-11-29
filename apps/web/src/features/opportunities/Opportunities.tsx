import { useCallback, useEffect, useState } from 'react';
import {
  LayoutGrid, RefreshCw, Clock, Coins, ArrowUpRight,
  AlertCircle, Info, Zap, Search, ChevronRight, ExternalLink,
  Globe, DollarSign, TrendingUp, Lock, Filter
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

// OfferwallApi feed item shape
interface FeedItem {
  type: string;        // ptc | video | shortlink | task | offer
  id: string;
  title: string;
  description: string;
  reward: number;
  reward_usd: number;
  reward_name: string;
  duration?: number;
  adMode?: string;
  url: string | null;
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

// ── Offerwall card ───────────────────────────────────────────

const TYPE_LABELS: Record<string, string> = {
  ptc: 'PTC', video: 'Video', shortlink: 'Shortlink',
  task: 'Task', offer: 'Offer', survey: 'Survey',
};

const TYPE_BADGE: Record<string, string> = {
  ptc: 'av-badge-blue', video: 'av-badge-purple', shortlink: 'av-badge-orange',
  task: 'av-badge-teal', offer: 'av-badge-green', survey: 'av-badge-blue',
};

function OfferwallCard({ offer }: { offer: FeedItem }) {
  const [showDetails, setShowDetails] = useState(false);

  function handleOpen() {
    if (!offer.url) return;
    try {
      const u = new URL(offer.url);
      if (u.protocol === 'https:') window.open(u.toString(), '_blank', 'noopener,noreferrer');
    } catch { /* invalid url */ }
  }

  const rewardDisplay = offer.variable
    ? 'Variable reward'
    : `${Number(offer.reward).toLocaleString()} ${offer.reward_name}`;

  const usdDisplay = offer.variable || !offer.reward_usd
    ? null
    : `$${Number(offer.reward_usd).toFixed(3)}`;

  const typeLabel = TYPE_LABELS[offer.type] ?? offer.type;
  const badgeClass = TYPE_BADGE[offer.type] ?? 'av-badge-green';

  const ctaLabel = {
    task: 'View task',
    shortlink: 'Open link',
    video: 'Watch & earn',
    ptc: 'View ad',
    offer: 'Start offer',
    survey: 'Take survey',
  }[offer.type] ?? 'Start';

  return (
    <article className={`opp-card opp-ow-card${offer.featured ? ' opp-card-featured' : ''}`}>
      {/* Image banner */}
      {offer.image && (
        <div className="opp-ow-image-wrap">
          <img src={offer.image} alt={offer.title} className="opp-ow-image" loading="lazy" />
          {offer.featured && <span className="opp-ow-featured-ribbon">⭐ Featured</span>}
        </div>
      )}

      {/* Header */}
      <div className="opp-card-header">
        <span className={`av-badge ${badgeClass}`}>{typeLabel}</span>
        {!offer.image && offer.featured && <span className="opp-featured-badge">⭐ Featured</span>}
        {offer.os && offer.os.length > 0 && (
          <span className="opp-platform-badges">
            {offer.os.includes('web') && <span title="Web">🌐</span>}
            {offer.os.includes('android') && <span title="Android">🤖</span>}
            {offer.os.includes('ios') && <span title="iOS">🍎</span>}
          </span>
        )}
      </div>

      {/* Title */}
      <h3 className="opp-card-title">{offer.title}</h3>

      {/* Description */}
      {offer.description && (
        <p className="opp-card-desc">{offer.description}</p>
      )}

      {/* Reward */}
      <div className="opp-ow-reward">
        <div className="opp-ow-reward-main">
          <Coins size={14} />
          <span>{rewardDisplay}</span>
        </div>
        {usdDisplay && (
          <span className="opp-ow-reward-usd">{usdDisplay}</span>
        )}
        {offer.variable && (
          <span className="opp-ow-reward-variable">Earn more per step</span>
        )}
      </div>

      {/* Duration / adMode */}
      {(offer.duration || offer.adMode) && (
        <div className="opp-card-meta">
          {offer.duration && <span className="opp-meta-item"><Clock size={11} />{offer.duration}s</span>}
          {offer.adMode && <span className="opp-meta-item opp-meta-category">{offer.adMode}</span>}
        </div>
      )}

      {/* Multi-step events */}
      {offer.has_events && offer.events && offer.events.length > 0 && (
        <div className="opp-events">
          <button className="opp-events-toggle" onClick={() => setShowDetails(v => !v)}>
            {showDetails ? 'Hide' : 'Show'} {offer.events.length} steps
            <ChevronRight size={12} style={{ transform: showDetails ? 'rotate(90deg)' : 'none', transition: '0.2s' }} />
          </button>
          {showDetails && (
            <ol className="opp-events-list">
              {offer.events.map((e, i) => (
                <li key={e.id}>
                  <span className="opp-event-num">{i + 1}</span>
                  <span className="opp-event-title">{e.title}</span>
                  <span className="opp-event-reward">+{e.reward}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Task proof hint */}
      {offer.type === 'task' && offer.proofHint && (
        <div className="opp-card-notice">
          <Info size={12} />
          <span>Proof required: {offer.proofHint}</span>
        </div>
      )}

      <button
        className="av-btn av-btn-primary opp-card-cta"
        onClick={handleOpen}
        disabled={!offer.url}
        aria-label={`${ctaLabel}: ${offer.title}`}
      >
        {ctaLabel} <ExternalLink size={13} />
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
  const [tab, setTab] = useState<Tab>('surveys');

  const [surveys, setSurveys] = useState<ExtendedSurveyOpportunity[]>([]);
  const [surveysLoading, setSurveysLoading] = useState(true);
  const [surveysError, setSurveysError] = useState('');

  const [owOffers, setOwOffers] = useState<FeedItem[]>([]);
  const [owLoading, setOwLoading] = useState(false);
  const [owError, setOwError] = useState('');
  const [owLoaded, setOwLoaded] = useState(false);
  const [owFilter, setOwFilter] = useState<string>('all');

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
    setOwError('');
    try {
      const res = await fetch(`${API_URL}/offerwall/offers`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Unable to load offers.');
      setOwOffers(data.items ?? []);
      setOwLoaded(true);
    } catch (err) {
      setOwError(err instanceof Error ? err.message : 'Unable to load offers.');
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
      setStartError(err instanceof Error ? err.message : 'Unable to start survey.');
      setStartingId(null);
    }
  }

  const isRefreshing = tab === 'surveys' ? surveysLoading : owLoading;
  const eligibleCount = surveys.filter(s => s.eligible !== false).length;
  const ineligibleCount = surveys.length - eligibleCount;

  // Offerwall filter
  const owTypes = ['all', ...Array.from(new Set(owOffers.map(o => o.type)))];
  const owFiltered = owFilter === 'all' ? owOffers : owOffers.filter(o => o.type === owFilter);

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
          {owOffers.length > 0 && (
            <span className="av-tab-count">{owOffers.length}</span>
          )}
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
        <div className="opp-tab-content">
          {owLoading ? (
            <SkeletonGrid />
          ) : owError ? (
            <div className="av-alert av-alert-error">
              <AlertCircle size={15} />
              {owError}
            </div>
          ) : owOffers.length === 0 ? (
            <div className="av-empty">
              <div className="av-empty-icon"><Zap size={22} /></div>
              <h3>No offers available</h3>
              <p>Offers are region-specific and updated regularly. Check back soon.</p>
              <button className="av-btn av-btn-secondary" onClick={loadOfferwall}>
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          ) : (
            <>
              {/* How it works */}
              <div className="opp-ow-explainer">
                <div className="opp-ow-explainer-item">
                  <span className="opp-ow-explainer-icon">👁</span>
                  <div><strong>PTC</strong><p>View an ad for a set time and earn points.</p></div>
                </div>
                <div className="opp-ow-explainer-item">
                  <span className="opp-ow-explainer-icon">🎬</span>
                  <div><strong>Video</strong><p>Watch a short video to completion.</p></div>
                </div>
                <div className="opp-ow-explainer-item">
                  <span className="opp-ow-explainer-icon">🔗</span>
                  <div><strong>Shortlink</strong><p>Visit a link, wait briefly, earn points.</p></div>
                </div>
                <div className="opp-ow-explainer-item">
                  <span className="opp-ow-explainer-icon">📋</span>
                  <div><strong>Task / Offer</strong><p>Complete an action like signing up or installing an app.</p></div>
                </div>
              </div>

              {/* Type filter */}
              {owTypes.length > 2 && (
                <div className="opp-ow-filter">
                  <Filter size={12} />
                  {owTypes.map(t => (
                    <button
                      key={t}
                      className={`opp-ow-filter-btn${owFilter === t ? ' active' : ''}`}
                      onClick={() => setOwFilter(t)}
                    >
                      {t === 'all' ? `All (${owOffers.length})` : `${TYPE_LABELS[t] ?? t} (${owOffers.filter(o => o.type === t).length})`}
                    </button>
                  ))}
                </div>
              )}

              <div className="opp-info-bar">
                <Info size={13} />
                <span>{owFiltered.length} offer{owFiltered.length !== 1 ? 's' : ''}{owFilter !== 'all' ? ` · ${TYPE_LABELS[owFilter] ?? owFilter} only` : ''} · Rewards credited after completion is verified</span>
              </div>
              <div className="opp-grid">
                {owFiltered.map(offer => (
                  <OfferwallCard key={`${offer.type}-${offer.id}`} offer={offer} />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
