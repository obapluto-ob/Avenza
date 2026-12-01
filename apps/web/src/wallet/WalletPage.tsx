import { useCallback, useEffect, useState } from 'react';
import {
  Wallet, Coins, ArrowDownLeft, ArrowUpRight,
  RefreshCw, AlertCircle, Clock, CheckCircle2,
  TrendingUp, Info, Sparkles, Send, DollarSign
} from 'lucide-react';

import AppShell from '../components/AppShell';
import '../styles/design-system.css';
import './Wallet.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// 100 pts = $1.00  (authoritative rate from backend)
const DEFAULT_PTS_PER_DOLLAR = 100;
const MIN_WITHDRAWAL_PTS = 2500;

interface WalletSummary {
  balance: number;
  unit: string;
  totalEarned: number;
  totalWithdrawn: number;
  pendingRewards: number;
  ptsPerDollar?: number;
  country?: string | null;
}

interface Transaction {
  id: string;
  transactionType: string;
  amount: number;
  unit: string;
  description: string | null;
  createdAt: string;
}

// ISO country → { currency code, locale }
const COUNTRY_CURRENCY: Record<string, { code: string; locale: string }> = {
  KE: { code: 'KES', locale: 'sw-KE' },
  NG: { code: 'NGN', locale: 'en-NG' },
  GH: { code: 'GHS', locale: 'en-GH' },
  ZA: { code: 'ZAR', locale: 'en-ZA' },
  UG: { code: 'UGX', locale: 'en-UG' },
  TZ: { code: 'TZS', locale: 'sw-TZ' },
  ET: { code: 'ETB', locale: 'am-ET' },
  EG: { code: 'EGP', locale: 'ar-EG' },
  MA: { code: 'MAD', locale: 'ar-MA' },
  IN: { code: 'INR', locale: 'en-IN' },
  PK: { code: 'PKR', locale: 'ur-PK' },
  BD: { code: 'BDT', locale: 'bn-BD' },
  PH: { code: 'PHP', locale: 'en-PH' },
  ID: { code: 'IDR', locale: 'id-ID' },
  BR: { code: 'BRL', locale: 'pt-BR' },
  MX: { code: 'MXN', locale: 'es-MX' },
  US: { code: 'USD', locale: 'en-US' },
  GB: { code: 'GBP', locale: 'en-GB' },
  EU: { code: 'EUR', locale: 'de-DE' },
};

function detectCountry(): string | null {
  // Try navigator.language → e.g. "sw-KE" → "KE"
  const lang = navigator.language ?? '';
  const parts = lang.split('-');
  if (parts.length >= 2) {
    const cc = parts[parts.length - 1].toUpperCase();
    if (/^[A-Z]{2}$/.test(cc)) return cc;
  }
  return null;
}

function ptsToUsd(pts: number, ptsPerDollar: number): number {
  return pts / ptsPerDollar;
}

function fmtUsd(usd: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2
  }).format(usd);
}

function fmtLocal(usd: number, rate: number, code: string, locale: string): string {
  const localAmount = usd * rate;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency', currency: code,
      minimumFractionDigits: 0, maximumFractionDigits: 0
    }).format(localAmount);
  } catch {
    return `${code} ${Math.round(localAmount).toLocaleString()}`;
  }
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
  const [phoneNumber, setPhoneNumber] = useState('');
  const [fxRate, setFxRate] = useState<number | null>(null);
  const [localCurrency, setLocalCurrency] = useState<{ code: string; locale: string } | null>(null);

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
      const s: WalletSummary = summaryData.summary;
      setSummary(s);

      // Determine local currency from API country or browser locale
      const countryCode = s.country ?? detectCountry();
      const cc = countryCode ? COUNTRY_CURRENCY[countryCode] ?? null : null;
      setLocalCurrency(cc);

      // Fetch live FX rate if we have a non-USD local currency
      if (cc && cc.code !== 'USD') {
        try {
          const fxRes = await fetch(
            `https://open.er-api.com/v6/latest/USD`,
            { signal: AbortSignal.timeout(5000) }
          );
          if (fxRes.ok) {
            const fxData = await fxRes.json() as { rates?: Record<string, number> };
            const rate = fxData.rates?.[cc.code];
            if (typeof rate === 'number' && rate > 0) setFxRate(rate);
          }
        } catch { /* FX fetch failed — show USD only */ }
      }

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

  const ptsPerDollar = summary?.ptsPerDollar ?? DEFAULT_PTS_PER_DOLLAR;

  function ptsLabel(pts: number): string {
    const usd = ptsToUsd(pts, ptsPerDollar);
    const usdStr = fmtUsd(usd);
    if (localCurrency && fxRate && localCurrency.code !== 'USD') {
      return `${usdStr} · ${fmtLocal(usd, fxRate, localCurrency.code, localCurrency.locale)}`;
    }
    return usdStr;
  }

  async function requestWithdrawal() {
    setWithdrawError('');
    setWithdrawSuccess('');
    setWithdrawing(true);
    try {
      const res = await fetch(`${API_URL}/wallet/withdraw`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: phoneNumber.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Withdrawal request failed.');
      setWithdrawSuccess(data.message || 'Withdrawal request submitted.');
      setPhoneNumber('');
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

              {/* USD + local currency equivalent */}
              <div className="wlt-hero-equiv">
                <DollarSign size={12} />
                <span>{ptsLabel(summary.balance)}</span>
                <span className="wlt-hero-rate">· 100 pts = $1.00</span>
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
                <span className="wlt-stat-pill-sub">{ptsLabel(summary.totalEarned)}</span>
              </div>
            </div>
            <div className="wlt-stat-pill">
              <ArrowDownLeft size={14} />
              <div>
                <span className="wlt-stat-pill-label">Withdrawn</span>
                <span className="wlt-stat-pill-val">{summary.totalWithdrawn.toLocaleString()} <em>{summary.unit}</em></span>
                <span className="wlt-stat-pill-sub">{ptsLabel(summary.totalWithdrawn)}</span>
              </div>
            </div>
            <div className="wlt-stat-pill">
              <Clock size={14} />
              <div>
                <span className="wlt-stat-pill-label">Pending</span>
                <span className="wlt-stat-pill-val">{summary.pendingRewards.toLocaleString()} <em>{summary.unit}</em></span>
                <span className="wlt-stat-pill-sub">{ptsLabel(summary.pendingRewards)}</span>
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
                          <span className="wlt-tx-usd">{ptsLabel(tx.amount)}</span>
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
                <div className="wlt-modal-balance-inner">
                  <span>{summary.balance.toLocaleString()} {summary.unit}</span>
                  <span className="wlt-modal-balance-usd">{ptsLabel(summary.balance)}</span>
                </div>
              </div>

              <div className="wlt-modal-info">
                <Info size={13} />
                <p>
                  Minimum withdrawal: <strong>2,500 pts ($25.00)</strong>. A 5% platform fee applies.
                  Payments are reviewed and processed manually within 1–3 business days via M-Pesa.
                </p>
              </div>

              <div className="av-field" style={{ marginTop: 4 }}>
                <label className="av-label" htmlFor="wlt-phone">M-Pesa phone number <span style={{ color: 'var(--c-text-3)', fontWeight: 400 }}>(optional)</span></label>
                <input
                  id="wlt-phone"
                  className="av-input"
                  type="tel"
                  placeholder="e.g. +254712345678"
                  value={phoneNumber}
                  maxLength={20}
                  disabled={withdrawing}
                  onChange={e => setPhoneNumber(e.target.value)}
                />
                <span className="av-hint">Leave blank if your number is already on your profile.</span>
              </div>

              {summary.balance < MIN_WITHDRAWAL_PTS && (
                <div className="av-alert av-alert-error" style={{ marginTop: 0 }}>
                  <AlertCircle size={15} />
                  You need at least 2,500 pts ($25.00) to withdraw. Current balance: {summary.balance.toLocaleString()} pts ({ptsLabel(summary.balance)}).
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
                <button className="av-btn av-btn-primary" onClick={requestWithdrawal} disabled={withdrawing || summary.balance < MIN_WITHDRAWAL_PTS}>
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
