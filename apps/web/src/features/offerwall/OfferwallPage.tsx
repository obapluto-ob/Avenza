import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, RefreshCw, AlertCircle, ExternalLink,
  Clock, CheckCircle2, Info, Coins
} from 'lucide-react';
import AppShell from '../../components/AppShell';
import '../../styles/design-system.css';
import './OfferwallPage.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const OW_APP_ID = '69d153f5d23e7b2d0b056eefd5ac4924';

export default function OfferwallPage() {
  const navigate = useNavigate();
  const [providerId, setProviderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`${API_URL}/offerwall/offers`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.providerId) setProviderId(d.providerId);
        else setError('Unable to load offers. Please try again.');
      })
      .catch(() => setError('Unable to load offers. Please try again.'))
      .finally(() => setLoading(false));
  }, []);

  const owUrl = providerId
    ? `https://offerwallapi.com/offerwall/${OW_APP_ID}/${encodeURIComponent(providerId)}`
    : null;

  return (
    <AppShell>
      <div className="ow-page">

        <button className="ow-back" onClick={() => navigate('/opportunities')}>
          <ArrowLeft size={16} />
          Back to Opportunities
        </button>

        <div className="ow-header">
          <span className="av-eyebrow"><Coins size={12} /> Earn</span>
          <h1>Offers Wall</h1>
          <p>Complete tasks, install apps, watch videos and more to earn rewards.</p>
        </div>

        {/* How it works */}
        <div className="ow-steps">
          <div className="ow-step">
            <span className="ow-step-num">1</span>
            <div>
              <strong>Open the offers wall</strong>
              <p>Browse available tasks. New offers are added daily.</p>
            </div>
          </div>
          <div className="ow-step">
            <span className="ow-step-num">2</span>
            <div>
              <strong>Complete a task</strong>
              <p>Follow instructions fully. Partial completions are not rewarded.</p>
            </div>
          </div>
          <div className="ow-step">
            <span className="ow-step-num">3</span>
            <div>
              <strong>Reward verified &amp; credited</strong>
              <p>Provider verifies completion, then your reward is queued for your wallet.</p>
            </div>
          </div>
        </div>

        {/* Payout flow */}
        <div className="ow-payout-notice">
          <Info size={14} />
          <div>
            <strong>How rewards reach your wallet</strong>
            <p>
              When you complete a task, OfferwallApi sends Avenza a verified callback.
              Your reward shows as <em>pending</em> immediately. Avenza receives the
              payout from the provider, then credits your balance —
              typically <strong>1–5 business days</strong> after completion.
            </p>
          </div>
        </div>

        {/* Status legend */}
        <div className="ow-legend">
          <div className="ow-legend-item">
            <Clock size={13} className="ow-icon-pending" />
            <span><strong>Pending</strong> — verified by provider, awaiting Avenza payout receipt</span>
          </div>
          <div className="ow-legend-item">
            <CheckCircle2 size={13} className="ow-icon-credited" />
            <span><strong>Credited</strong> — payout received and added to your balance</span>
          </div>
        </div>

        {/* Launch */}
        {loading ? (
          <div className="ow-loading">
            <RefreshCw size={20} className="av-spin" />
            <span>Loading your offers...</span>
          </div>
        ) : error ? (
          <div className="av-alert av-alert-error">
            <AlertCircle size={15} /> {error}
          </div>
        ) : owUrl ? (
          <div className="ow-launch">
            <div className="ow-launch-types">
              {[['📱','App installs'],['✍️','Sign-ups'],['🎮','Games'],['📋','Surveys'],['▶️','Videos'],['🔗','Shortlinks']].map(([icon, label]) => (
                <div key={label} className="ow-launch-type">
                  <span>{icon}</span>
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <a
              href={owUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="av-btn av-btn-primary ow-launch-btn"
            >
              Open Offers Wall <ExternalLink size={15} />
            </a>
            <p className="ow-launch-hint">
              Opens in a new tab. Return here to check your reward status in the Wallet.
            </p>
          </div>
        ) : null}

        {/* Min withdrawal */}
        <div className="ow-min-notice">
          <strong>Minimum withdrawal:</strong> 1,000 pts &nbsp;·&nbsp; 5% platform fee &nbsp;·&nbsp; Processed manually within 1–3 business days
        </div>

      </div>
    </AppShell>
  );
}
