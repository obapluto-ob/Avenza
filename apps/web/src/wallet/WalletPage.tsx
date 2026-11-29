import { useCallback, useEffect, useState } from 'react';
import {
  Wallet, Coins, ArrowDownLeft, ArrowUpRight,
  RefreshCw, AlertCircle, Clock, CheckCircle2,
  XCircle, TrendingUp, Info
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

const TX_LABELS: Record<string, { label: string; sign: '+' | '-'; color: string }> = {
  survey_credit:               { label: 'Survey reward',        sign: '+', color: 'green' },
  survey_reinstatement_credit: { label: 'Reward reinstated',    sign: '+', color: 'green' },
  offerwall_credit:            { label: 'Offer reward',         sign: '+', color: 'green' },
  withdrawal_debit:            { label: 'Withdrawal',           sign: '-', color: 'red'   },
  reversal:                    { label: 'Reward reversed',      sign: '-', color: 'red'   },
  offerwall_reversal:          { label: 'Offer reversed',       sign: '-', color: 'red'   },
  adjustment_credit:           { label: 'Adjustment',           sign: '+', color: 'blue'  },
  adjustment_debit:            { label: 'Adjustment',           sign: '-', color: 'red'   },
};

function txMeta(type: string) {
  return TX_LABELS[type] ?? { label: type, sign: '+' as const, color: 'blue' };
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function StatCard({ icon, label, value, unit, sub }: {
  icon: React.ReactNode;
  label: string;
  value: number;
  unit: string;
  sub?: string;
}) {
  return (
    <div className="wlt-stat">
      <div className="wlt-stat-icon">{icon}</div>
      <div className="wlt-stat-body">
        <span className="wlt-stat-label">{label}</span>
        <span className="wlt-stat-value">
          {value.toLocaleString()} <span className="wlt-stat-unit">{unit}</span>
        </span>
        {sub && <span className="wlt-stat-sub">{sub}</span>}
      </div>
    </div>
  );
}

export default function WalletPage() {
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawSuccess, setWithdrawSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [summaryRes, txRes] = await Promise.all([
        fetch(`${API_URL}/wallet/summary`, { credentials: 'include' }),
        fetch(`${API_URL}/wallet/transactions?limit=30`, { credentials: 'include' }),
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
        {/* Header */}
        <div className="wlt-page-header">
          <div className="av-page-heading">
            <span className="av-eyebrow"><Wallet size={12} /> Wallet</span>
            <h1>Your wallet</h1>
            <p>Track your earnings and request withdrawals.</p>
          </div>
          <button
            className="av-btn av-btn-secondary"
            onClick={load}
            disabled={loading}
            aria-label="Refresh wallet"
          >
            <RefreshCw size={14} className={loading ? 'av-spin' : ''} />
            <span className="wlt-refresh-label">Refresh</span>
          </button>
        </div>

        {error && (
          <div className="av-alert av-alert-error" style={{ marginBottom: 24 }}>
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {loading && !summary ? (
          <div className="wlt-skeleton-wrap">
            <div className="wlt-stats-grid">
              {[1, 2, 3].map(i => (
                <div key={i} className="wlt-stat">
                  <div className="av-skeleton" style={{ width: 44, height: 44, borderRadius: 12 }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="av-skeleton" style={{ height: 12, width: '50%' }} />
                    <div className="av-skeleton" style={{ height: 22, width: '70%' }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : summary ? (
          <>
            {/* Balance hero */}
            <div className="wlt-balance-card av-card">
              <div className="wlt-balance-label">
                <Coins size={16} />
                Available balance
              </div>
              <div className="wlt-balance-amount">
                {summary.balance.toLocaleString()}
                <span className="wlt-balance-unit">{summary.unit}</span>
              </div>
              {summary.pendingRewards > 0 && (
                <div className="wlt-pending-note">
                  <Clock size={13} />
                  {summary.pendingRewards.toLocaleString()} {summary.unit} pending provider verification
                </div>
              )}

              {/* Withdrawal */}
              <div className="wlt-withdraw-section">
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
                <div className="wlt-withdraw-info">
                  <Info size={13} />
                  <span>Withdrawals are reviewed and processed manually. A minimum balance is required. You will be contacted once your request is approved.</span>
                </div>
                <button
                  className="av-btn av-btn-primary wlt-withdraw-btn"
                  onClick={requestWithdrawal}
                  disabled={withdrawing || summary.balance <= 0}
                >
                  {withdrawing ? (
                    <><RefreshCw size={14} className="av-spin" /> Processing...</>
                  ) : (
                    <><ArrowUpRight size={14} /> Request withdrawal</>
                  )}
                </button>
              </div>
            </div>

            {/* Stats */}
            <div className="wlt-stats-grid">
              <StatCard
                icon={<TrendingUp size={18} />}
                label="Total earned"
                value={summary.totalEarned}
                unit={summary.unit}
              />
              <StatCard
                icon={<ArrowDownLeft size={18} />}
                label="Total withdrawn"
                value={summary.totalWithdrawn}
                unit={summary.unit}
              />
              <StatCard
                icon={<Clock size={18} />}
                label="Pending"
                value={summary.pendingRewards}
                unit={summary.unit}
                sub="Awaiting verification"
              />
            </div>

            {/* Transaction history */}
            <div className="wlt-tx-section">
              <h2 className="wlt-tx-title">Transaction history</h2>

              {transactions.length === 0 ? (
                <div className="av-empty">
                  <div className="av-empty-icon"><Coins size={22} /></div>
                  <h3>No transactions yet</h3>
                  <p>Complete surveys or offers to start earning. Your transaction history will appear here.</p>
                </div>
              ) : (
                <div className="wlt-tx-list">
                  {transactions.map(tx => {
                    const meta = txMeta(tx.transactionType);
                    return (
                      <div key={tx.id} className="wlt-tx-row">
                        <div className={`wlt-tx-icon wlt-tx-icon-${meta.color}`}>
                          {meta.sign === '+' ? <ArrowDownLeft size={15} /> : <XCircle size={15} />}
                        </div>
                        <div className="wlt-tx-body">
                          <span className="wlt-tx-label">{meta.label}</span>
                          {tx.description && (
                            <span className="wlt-tx-desc">{tx.description}</span>
                          )}
                          <span className="wlt-tx-date">{formatDate(tx.createdAt)}</span>
                        </div>
                        <span className={`wlt-tx-amount wlt-tx-amount-${meta.color}`}>
                          {meta.sign}{tx.amount.toLocaleString()} {tx.unit}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
