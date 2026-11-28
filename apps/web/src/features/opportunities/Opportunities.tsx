import { useCallback, useEffect, useState } from 'react';
import {
  LayoutGrid, RefreshCw, Clock, Coins, ArrowUpRight,
  AlertCircle, Info, Zap, Search, ChevronRight, ExternalLink
} from 'lucide-react';

import AppShell from '../../components/AppShell';
import {
  getSurveyOpportunities,
  startSurvey,
  type SurveyOpportunity
} from './services/opportunitiesService';

const API_URL = import.meta.env.VITE_API_URL || '/api';

type Tab = 'surveys' | 'offerwall';

interface OfferwallOffer {
  offerId: string;
  offerName: string;
  description?: string;
  imageUrl?: string;
  currencyAmount: number;
  currencyName: string;
  payoutUsd: number;
  offerUrl: string;
  categories?: string[];
  platforms?: string[];
}

// ── Survey card ──────────────────────────────────────────────

function SurveyCard({
  offer,
  onStart,
  starting,
}: {
  offer: SurveyOpportunity;
  onStart: (id: string) => void;
  starting: boolean;
}) {
  const isThisStarting = starting;

  return (
    <article className="opp-card">
      <div className="opp-card-header">
        <span className="av-badge av-badge-blue">Survey</span>
        <span className="opp-reward">
          <Coins size={14} />
          {offer.rewardAmount.toLocaleString()} {offer.rewardUnit}
        </span>
      </div>

      <h3 className="opp-card-title">
        {offer.title && offer.title !== 'Survey opportunity'
          ? offer.title
          : offer.category
            ? `${offer.category} survey`
            : 'Opinion survey'}
      </h3>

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
          <span className="opp-meta-item opp-meta-category">
            {offer.category}
          </span>
        )}
      </div>

      <div className="opp-card-notice">
        <Info size={12} />
        <span>Qualification is determined by the survey provider. Not all users will qualify for every survey.</span>
      </div>

      <button
        className="av-btn av-btn-primary opp-card-cta"
        onClick={() => onStart(offer.id)}
        disabled={isThisStarting}
        aria-label={`Start ${offer.title ?? 'survey'}`}
      >
        {isThisStarting ? (
          <>
            <RefreshCw size={14} className="av-spin" />
            Opening survey...
          </>
        ) : (
          <>
            Start survey
            <ArrowUpRight size={14} />
          </>
        )}
      </button>
    </article>
  );
}

// ── Offerwall card ───────────────────────────────────────────

function OfferwallCard({ offer }: { offer: OfferwallOffer }) {
  function handleClick() {
    const url = new URL(offer.offerUrl);
    if (url.protocol === 'https:') {
      window.open(url.toString(), '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <article className="opp-card">
      <div className="opp-card-header">
        <span className="av-badge av-badge-green">Offer</span>
        <span className="opp-reward">
          <Coins size={14} />
          {offer.currencyAmount.toLocaleString()} {offer.currencyName}
        </span>
      </div>

      <h3 className="opp-card-title">{offer.offerName}</h3>

      {offer.description && (
        <p className="opp-card-desc">{offer.description}</p>
      )}

      <div className="opp-card-meta">
        {offer.categories?.slice(0, 2).map(c => (
          <span key={c} className="opp-meta-item opp-meta-category">{c}</span>
        ))}
      </div>

      <button
        className="av-btn av-btn-primary opp-card-cta"
        onClick={handleClick}
        aria-label={`Open ${offer.offerName}`}
      >
        View offer
        <ExternalLink size={14} />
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
  offer: SurveyOpportunity;
  onCancel: () => void;
  onConfirm: () => void;
  loading: boolean;
  error: string;
}) {
  return (
    <div className="opp-overlay" role="dialog" aria-modal="true" aria-label="Survey details">
      <div className="opp-overlay-card">
        <div className="opp-overlay-header">
          <span className="av-eyebrow">Starting survey</span>
          <h2>{offer.title ?? 'Survey opportunity'}</h2>
        </div>

        <div className="opp-overlay-reward">
          <Coins size={20} />
          <span>{offer.rewardAmount.toLocaleString()} {offer.rewardUnit}</span>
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
              <strong>Qualification check</strong>
              <p>The provider screens participants. If you don't qualify, you'll be returned here — no reward is lost.</p>
            </div>
          </div>
          <div className="opp-step">
            <span className="opp-step-num">3</span>
            <div>
              <strong>Reward pending approval</strong>
              <p>Completed surveys go through provider verification before your balance updates. This can take minutes to hours.</p>
            </div>
          </div>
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

// ── Main page ────────────────────────────────────────────────

export default function Opportunities() {
  const [tab, setTab] = useState<Tab>('surveys');

  const [surveys, setSurveys] = useState<SurveyOpportunity[]>([]);
  const [surveysLoading, setSurveysLoading] = useState(true);
  const [surveysError, setSurveysError] = useState('');

  const [owOffers, setOwOffers] = useState<OfferwallOffer[]>([]);
  const [owLoading, setOwLoading] = useState(false);
  const [owError, setOwError] = useState('');
  const [owLoaded, setOwLoaded] = useState(false);

  const [selectedSurvey, setSelectedSurvey] = useState<SurveyOpportunity | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState('');

  const loadSurveys = useCallback(async () => {
    setSurveysLoading(true);
    setSurveysError('');
    try {
      const results = await getSurveyOpportunities();
      setSurveys(results);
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
      setOwOffers(data.offers ?? []);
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

  return (
    <AppShell>
      {/* Overlay */}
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
          <p>Complete surveys and offers to earn rewards.</p>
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
            <div className="opp-grid">
              {[1,2,3,4,5,6].map(i => (
                <div key={i} className="opp-card-skeleton">
                  <div className="av-skeleton" style={{ height: 18, width: '40%' }} />
                  <div className="av-skeleton" style={{ height: 22, width: '80%', marginTop: 12 }} />
                  <div className="av-skeleton" style={{ height: 14, width: '55%', marginTop: 8 }} />
                  <div className="av-skeleton" style={{ height: 42, marginTop: 'auto' }} />
                </div>
              ))}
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
      {tab === 'offerwall' && (
        <div className="opp-tab-content">
          {owLoading ? (
            <div className="opp-grid">
              {[1,2,3,4,5,6].map(i => (
                <div key={i} className="opp-card-skeleton">
                  <div className="av-skeleton" style={{ height: 18, width: '40%' }} />
                  <div className="av-skeleton" style={{ height: 22, width: '80%', marginTop: 12 }} />
                  <div className="av-skeleton" style={{ height: 14, width: '55%', marginTop: 8 }} />
                  <div className="av-skeleton" style={{ height: 42, marginTop: 'auto' }} />
                </div>
              ))}
            </div>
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
              <div className="opp-info-bar">
                <Info size={13} />
                <span>{owOffers.length} offer{owOffers.length !== 1 ? 's' : ''} available · Rewards credited after completion is verified</span>
              </div>
              <div className="opp-grid">
                {owOffers.map(offer => (
                  <OfferwallCard key={offer.offerId} offer={offer} />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
