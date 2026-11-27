import { useCallback, useEffect, useState } from 'react';
import {
  Clock3,
  Coins,
  RefreshCw,
  ArrowUpRight,
  Search,
  ShieldCheck
} from 'lucide-react';

import {
  getSurveyOpportunities,
  startSurvey,
  type SurveyOpportunity
} from './services/opportunitiesService';

import './Opportunities.css';

export default function Opportunities() {
  const [offers, setOffers] = useState<SurveyOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadOffers = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const results = await getSurveyOpportunities();
      setOffers(results);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load opportunities.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);

  async function handleStart(offerId: string) {
    setStartingId(offerId);
    setError('');

    try {
      const result = await startSurvey(offerId);
      const destination = new URL(result.entryLink!);

      if (destination.protocol !== 'https:') {
        throw new Error('The survey link is not secure.');
      }

      window.location.assign(destination.toString());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start this survey.'
      );
      setStartingId(null);
    }
  }

  return (
    <main className="av-opportunities-page">
      <div className="av-opportunities-container">
        <header className="av-opportunities-header">
          <div>
            <span className="av-opportunities-eyebrow">
              AVENZA / EARNING CENTER
            </span>

            <h1>Opportunities</h1>

            <p>
              Explore available surveys and earn rewards for your time.
            </p>
          </div>

          <button
            className="av-refresh-button"
            type="button"
            onClick={() => void loadOffers()}
            disabled={loading || startingId !== null}
            aria-label="Refresh opportunities"
          >
            <RefreshCw size={17} />
            Refresh
          </button>
        </header>

        <section className="av-opportunities-trust">
          <ShieldCheck size={21} />

          <p>
            Rewards are subject to provider approval and funding
            confirmation before they become available in your wallet.
          </p>
        </section>

        {error && (
          <div className="av-opportunities-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <div className="av-opportunities-state">
            <RefreshCw className="av-loading-icon" size={30} />
            <h2>Finding opportunities</h2>
            <p>Checking for available surveys...</p>
          </div>
        ) : offers.length === 0 ? (
          <div className="av-opportunities-state">
            <div className="av-empty-icon">
              <Search size={27} />
            </div>

            <h2>No opportunities available</h2>

            <p>
              There are no surveys available right now. Check again
              later for new opportunities.
            </p>

            <button
              type="button"
              className="av-primary-button"
              onClick={() => void loadOffers()}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <div className="av-opportunities-section-heading">
              <div>
                <h2>Available surveys</h2>
                <p>{offers.length} opportunities found</p>
              </div>
            </div>

            <div className="av-opportunities-grid">
              {offers.map((offer) => (
                <article
                  className="av-opportunity-card"
                  key={offer.id}
                >
                  <div className="av-opportunity-card-top">
                    <span className="av-opportunity-label">
                      SURVEY
                    </span>

                    <span className="av-opportunity-reward">
                      <Coins size={17} />
                      {offer.rewardAmount} {offer.rewardUnit}
                    </span>
                  </div>

                  <h3>{offer.title}</h3>

                  <p className="av-opportunity-category">
                    {offer.category || 'General survey'}
                  </p>

                  <div className="av-opportunity-details">
                    <span>
                      <Clock3 size={16} />
                      {offer.estimatedMinutes
                        ? `About ${offer.estimatedMinutes} min`
                        : 'Time varies'}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="av-start-survey-button"
                    onClick={() => void handleStart(offer.id)}
                    disabled={startingId !== null}
                  >
                    {startingId === offer.id
                      ? 'Preparing survey...'
                      : 'Start survey'}

                    {startingId !== offer.id && (
                      <ArrowUpRight size={17} />
                    )}
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  );
}