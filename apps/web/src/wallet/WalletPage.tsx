import { useCallback, useEffect, useState } from 'react';
import {
  Wallet, Coins, ArrowDownLeft, ArrowUpRight,
  RefreshCw, AlertCircle, Clock, CheckCircle2,
  TrendingUp, Info, Sparkles, Send
} from 'lucide-react';

import AppShell from '../components/AppShell';
import '../styles/design-system.css';
import './Wallet.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface WalletSummary {
  balance: number;
  unit: string;
  totalEarned: number;
  totalWithdrawn: number;
  pendingRewards: number;
}

interface Transaction {
  id: string;
  transactionType: string;
  amount: number;
  unit: string;
  description: string | null;
  createdAt: string;
}

const TX_META: Record<string, { label: string; sign: '+' | '-'; color: string; icon: string }> = {
  survey_credit:               { label: 'Survey reward',     sign: '+', color: 'green',  icon: '📋' },
  survey_reinstatement_credit: { label: 'Reward reinstated', sign: '+', color: 'green',  icon: '↩️' },
  offerwall_credit:            { label: 'Offer reward',      sign: '+', color: 'green',  icon: '⚡' },
  withdrawal_debit:            { label: 'Withdrawal',        sign: '-', color: 'red',    icon: '💸' },
  reversal:                    { label: 'Reward reversed',   sign: '-', color: 'red',    icon: '↩' },
  offerwall_reversal:          { label: 'Offer reversed',    sign: '-', color: 'red',    icon: '↩' },
  adjustment_credit:           { label: 'Adjustment',        sign: '+', color: 'blue',   icon: '⚙️' },
  adjustment_debit:            { label: 'Adjustment',        sign: '-', color: 'red',    icon: '⚙️' },
};

function txMeta(type: string) {
  return TX_META[type] ?? { label: type, sign: '+' as const, color: 'blue', icon: '•' };
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function WalletPage() {
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawSuccess, setWithdrawSuccess] = useState('');
  const [showWithdraw, setShowWithdraw] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [summaryRes, txRes] = await Promise.all([
        fetch(`${API_URL}/wallet/summary`, { credentials: 'include' }),
        fetch(`${API_URL}/wallet/transactions?limit=50`, { credentials: 'include' }),
      ]);
      if (!summaryRes.ok) {
        const d = await summaryRes.json().catch(() => ({}));
        throw new Error((d as { message?: string }).message || 'Unable to load wallet.');
      }
      const summaryData = await summaryRes.json();
      setSummary(summaryData.summary);
      if (txRes.ok) {
        const txData = await txRes.json();
        setTransactions(txData.transactions ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wallet.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function requestWithdrawal() {
    setWithdrawError('');
    setWithdrawSuccess('');
    setWithdrawing(true);
    try {
      const res = await fetch(`${API_URL}/wallet/withdraw`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Withdrawal request failed.');
      setWithdrawSuccess(data.message || 'Withdrawal request submitted.');
      setShowWithdraw(false);
      void load();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : 'Unable to request withdrawal.');
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <AppShell>
      <div className="wlt-page">

        {/* ── Hero balance card ── */}
        <div className="wlt-hero">
          <div className="wlt-hero-bg" aria-hidden="true" />

          <div className="wlt-hero-top">
            <div className="wlt-hero-label">
              <Wallet size={14} />
              <span>Available balance</span>
            </div>
            <button
              className="wlt-hero-refresh"
              onClick={load}
              disabled={loading}
              aria-label="Refresh"
            >
              <RefreshCw size={14} className={loading ? 'av-spin' : ''} />
            </button>
          </div>

          {loading && !summary ? (
            <div className="wlt-hero-skeleton">
              <div className="av-skeleton" style={{ height: 56, width: 220, borderRadius: 12 }} />
              <div className="av-skeleton" style={{ height: 16, width: 140, borderRadius: 8, marginTop: 12 }} />
            </div>
          ) : summary ? (
            <>
              <div className="wlt-hero-amount">
                <span className="wlt-hero-number">{summary.balance.toLocaleString()}</span>
                <span className="wlt-hero-unit">{summary.unit}</span>
              </div>

              {summary.pendingRewards > 0 && (
                <div className="wlt-hero-pending">
                  <Clock size={12} />
                  <span>{summary.pendingRewards.toLocaleString()} {summary.unit} pending verification</span>
                </div>
              )}

              <div className="wlt-hero-actions">
                <button
                  className="wlt-action-btn wlt-action-primary"
                  onClick={() => setShowWithdraw(true)}
                  disabled={summary.balance <= 0}
                >
                  <Send size={15} />
                  Withdraw
                </button>
                <button
                  className="wlt-action-btn wlt-action-secondary"
                  onClick={() => window.location.href = '/opportunities'}
                >
                  <Sparkles size={15} />
                  Earn more
                </button>
              </div>
            </>
          ) : null}
        </div>

        {error && (
          <div className="av-alert av-alert-error">
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {/* ── Stats row ── */}
        {summary && (
          <div className="wlt-stats-row">
            <div className="wlt-stat-pill">
              <TrendingUp size={14} />
              <div>
                <span className="wlt-stat-pill-label">Total earned</span>
                <span className="wlt-stat-pill-val">{summary.totalEarned.toLocaleString()} <em>{summary.unit}</em></span>
              </div>
            </div>
            <div className="wlt-stat-pill">
              <ArrowDownLeft size={14} />
              <div>
                <span className="wlt-stat-pill-label">Withdrawn</span>
                <span className="wlt-stat-pill-val">{summary.totalWithdrawn.toLocaleString()} <em>{summary.unit}</em></span>
              </div>
            </div>
            <div className="wlt-stat-pill">
              <Clock size={14} />
              <div>
                <span className="wlt-stat-pill-label">Pending</span>
                <span className="wlt-stat-pill-val">{summary.pendingRewards.toLocaleString()} <em>{summary.unit}</em></span>
              </div>
            </div>
          </div>
        )}

        {/* ── Transaction history ── */}
        {summary && (
          <div className="wlt-tx-section">
            <div className="wlt-tx-header">
              <h2 className="wlt-tx-title">Transactions</h2>
              <span className="wlt-tx-count">{transactions.length}</span>
            </div>

            {transactions.length === 0 ? (
              <div className="av-empty">
                <div className="av-empty-icon"><Coins size={22} /></div>
                <h3>No transactions yet</h3>
                <p>Complete surveys or offers to start earning. Your history will appear here.</p>
              </div>
            ) : (
              <div className="wlt-tx-list">
                {transactions.map((tx, idx) => {
                  const meta = txMeta(tx.transactionType);
                  const showDate = idx === 0 || formatDate(tx.createdAt) !== formatDate(transactions[idx - 1].createdAt);
                  return (
                    <div key={tx.id}>
                      {showDate && (
                        <div className="wlt-tx-date-sep">{formatDate(tx.createdAt)}</div>
                      )}
                      <div className="wlt-tx-row">
                        <div className={`wlt-tx-dot wlt-tx-dot-${meta.color}`}>
                          <span>{meta.icon}</span>
                        </div>
                        <div className="wlt-tx-body">
                          <span className="wlt-tx-label">{meta.label}</span>
                          {tx.description && (
                            <span className="wlt-tx-desc">{tx.description}</span>
                          )}
                        </div>
                        <div className="wlt-tx-right">
                          <span className={`wlt-tx-amount wlt-tx-amount-${meta.color}`}>
                            {meta.sign}{tx.amount.toLocaleString()}
                          </span>
                          <span className="wlt-tx-unit">{tx.unit}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Withdrawal modal ── */}
        {showWithdraw && summary && (
          <div className="wlt-modal-overlay" onClick={() => !withdrawing && setShowWithdraw(false)}>
            <div className="wlt-modal" onClick={e => e.stopPropagation()}>
              <div className="wlt-modal-header">
                <h3>Request withdrawal</h3>
                <button className="wlt-modal-close" onClick={() => setShowWithdraw(false)} disabled={withdrawing}>✕</button>
              </div>

              <div className="wlt-modal-balance">
                <Coins size={18} />
                <span>{summary.balance.toLocaleString()} {summary.unit} available</span>
              </div>

              <div className="wlt-modal-info">
                <Info size={13} />
                <p>
                  Minimum withdrawal: <strong>1,000 pts</strong>. A 5% platform fee applies.
                  Payments processed via M-Pesa within 1–3 business days after approval.
                </p>
              </div>

              {summary.balance < 1000 && (
                <div className="av-alert av-alert-error" style={{ marginTop: 0 }}>
                  <AlertCircle size={15} />
                  You need at least 1,000 pts to withdraw. Current balance: {summary.balance.toLocaleString()} pts.
                </div>
              )}

              {withdrawSuccess && (
                <div className="av-alert av-alert-success">
                  <CheckCircle2 size={15} /> {withdrawSuccess}
                </div>
              )}
              {withdrawError && (
                <div className="av-alert av-alert-error">
                  <AlertCircle size={15} /> {withdrawError}
                </div>
              )}

              <div className="wlt-modal-actions">
                <button className="av-btn av-btn-secondary" onClick={() => setShowWithdraw(false)} disabled={withdrawing}>
                  Cancel
                </button>
                <button className="av-btn av-btn-primary" onClick={requestWithdrawal} disabled={withdrawing || summary.balance < 1000}>
                  {withdrawing ? (
                    <><RefreshCw size={14} className="av-spin" /> Submitting...</>
                  ) : (
                    <><ArrowUpRight size={14} /> Confirm request</>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </AppShell>
  );
}
