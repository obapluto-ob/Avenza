import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, RefreshCw, CheckCircle2, Clock, AlertCircle,
  Coins, User, ExternalLink, Activity
} from 'lucide-react';
import AppShell from '../../components/AppShell';
import '../../styles/design-system.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface Claim {
  id: string;
  provider_transaction_id: string;
  offer_name: string;
  currency_amount: string;
  currency_name: string;
  verified_payout_usd: string;
  provider_status: string;
  funding_status: string;
  wallet_status: string;
  created_at: string;
  username: string;
  display_name: string;
}

interface PostbackEvent {
  id: string;
  provider_transaction_id: string;
  offer_name: string;
  currency_amount: string;
  currency_name: string;
  payout_usd: string;
  status: string;
  is_test: boolean;
  processing_status: string;
  processing_error: string | null;
  created_at: string;
  username: string | null;
}

type Tab = 'claims' | 'events';

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function StatusBadge({ s }: { s: string }) {
  const map: Record<string, string> = {
    pending: '#f59e0b',
    credited: '#10b981',
    reversed: '#ef4444',
    approved: '#10b981',
    confirmed: '#10b981',
    processed: '#10b981',
    ignored: '#6b7280',
    failed: '#ef4444',
  };
  const color = map[s] ?? '#6b7280';
  return (
    <span style={{
      background: `${color}22`,
      color,
      border: `1px solid ${color}44`,
      borderRadius: 6,
      padding: '2px 8px',
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: '0.5px',
      textTransform: 'uppercase',
    }}>{s}</span>
  );
}

export default function AdminOfferwallPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('claims');

  const [claims, setClaims] = useState<Claim[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [claimsError, setClaimsError] = useState('');

  const [events, setEvents] = useState<PostbackEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState('');

  const [crediting, setCrediting] = useState<string | null>(null);
  const [creditResult, setCreditResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadClaims = useCallback(async () => {
    setClaimsLoading(true);
    setClaimsError('');
    try {
      const r = await fetch(`${API_URL}/admin/offerwall/claims`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'Failed to load claims.');
      setClaims(d.claims);
    } catch (e) {
      setClaimsError(e instanceof Error ? e.message : 'Failed to load claims.');
    } finally {
      setClaimsLoading(false);
    }
  }, []);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError('');
    try {
      const r = await fetch(`${API_URL}/admin/offerwall/events`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'Failed to load events.');
      setEvents(d.events);
    } catch (e) {
      setEventsError(e instanceof Error ? e.message : 'Failed to load events.');
    } finally {
      setEventsLoading(false);
    }
  }, []);

  useEffect(() => { void loadClaims(); }, [loadClaims]);
  useEffect(() => { if (tab === 'events') void loadEvents(); }, [tab, loadEvents]);

  async function creditClaim(claimId: string) {
    setCrediting(claimId);
    setCreditResult(null);
    try {
      const r = await fetch(`${API_URL}/admin/offerwall/claims/${claimId}/credit`, {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'Credit failed.');
      setCreditResult({ ok: true, msg: d.message });
      setClaims(prev => prev.filter(c => c.id !== claimId));
    } catch (e) {
      setCreditResult({ ok: false, msg: e instanceof Error ? e.message : 'Credit failed.' });
    } finally {
      setCrediting(null);
    }
  }

  const isLoading = tab === 'claims' ? claimsLoading : eventsLoading;

  return (
    <AppShell>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>

        <button
          onClick={() => navigate('/opportunities')}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'none', border: 'none', color: 'var(--c-text-muted)',
            cursor: 'pointer', marginBottom: 20, fontSize: 13,
          }}
        >
          <ArrowLeft size={14} /> Back
        </button>

        <div style={{ marginBottom: 24 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', color: 'var(--c-accent)', textTransform: 'uppercase' }}>
            Admin
          </span>
          <h1 style={{ margin: '4px 0 4px', fontSize: 22, fontWeight: 700 }}>Offerwall Rewards</h1>
          <p style={{ color: 'var(--c-text-muted)', fontSize: 13, margin: 0 }}>
            Approve pending reward claims and inspect postback events.
          </p>
        </div>

        {creditResult && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: creditResult.ok ? '#10b98122' : '#ef444422',
            border: `1px solid ${creditResult.ok ? '#10b98144' : '#ef444444'}`,
            borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13,
            color: creditResult.ok ? '#10b981' : '#ef4444',
          }}>
            {creditResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
            {creditResult.msg}
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--c-border)' }}>
          {(['claims', 'events'] as Tab[]).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '8px 16px', fontSize: 13, fontWeight: 600,
                color: tab === t ? 'var(--c-accent)' : 'var(--c-text-muted)',
                borderBottom: tab === t ? '2px solid var(--c-accent)' : '2px solid transparent',
                marginBottom: -1,
                display: 'flex', alignItems: 'center', gap: 6,
              }}
            >
              {t === 'claims' ? <Coins size={13} /> : <Activity size={13} />}
              {t === 'claims' ? 'Pending Claims' : 'Postback Events'}
              {t === 'claims' && claims.length > 0 && (
                <span style={{
                  background: '#ef4444', color: '#fff',
                  borderRadius: 10, padding: '1px 6px', fontSize: 10,
                }}>
                  {claims.length}
                </span>
              )}
            </button>
          ))}
          <button
            onClick={() => tab === 'claims' ? loadClaims() : loadEvents()}
            style={{
              marginLeft: 'auto', background: 'none', border: 'none',
              cursor: 'pointer', color: 'var(--c-text-muted)', padding: '8px 12px',
            }}
          >
            <RefreshCw size={13} className={isLoading ? 'av-spin' : ''} />
          </button>
        </div>

        {/* ── Claims tab ── */}
        {tab === 'claims' && (
          <>
            {claimsLoading ? (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}>
                <RefreshCw size={18} className="av-spin" />
              </div>
            ) : claimsError ? (
              <div style={{ color: '#ef4444', padding: 16, display: 'flex', gap: 8 }}>
                <AlertCircle size={14} /> {claimsError}
              </div>
            ) : claims.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--c-text-muted)' }}>
                <CheckCircle2 size={28} style={{ marginBottom: 10, color: '#10b981' }} />
                <p style={{ margin: 0, fontWeight: 600 }}>No pending claims</p>
                <p style={{ margin: '4px 0 0', fontSize: 12 }}>All offerwall rewards have been processed.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {claims.map(claim => (
                  <div key={claim.id} style={{
                    background: 'var(--c-surface)',
                    border: '1px solid var(--c-border)',
                    borderRadius: 12, padding: '14px 16px',
                    display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
                  }}>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <User size={12} style={{ color: 'var(--c-text-muted)' }} />
                        <span style={{ fontWeight: 700, fontSize: 13 }}>{claim.display_name}</span>
                        <span style={{ color: 'var(--c-text-muted)', fontSize: 11 }}>@{claim.username}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--c-text-muted)', marginBottom: 6 }}>
                        {claim.offer_name || claim.provider_transaction_id}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <StatusBadge s={claim.funding_status} />
                        <StatusBadge s={claim.wallet_status} />
                        <span style={{ fontSize: 11, color: 'var(--c-text-muted)', display: 'flex', alignItems: 'center', gap: 3 }}>
                          <Clock size={10} /> {timeAgo(claim.created_at)}
                        </span>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', minWidth: 100 }}>
                      <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--c-accent)' }}>
                        {Number(claim.currency_amount).toLocaleString()} {claim.currency_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--c-text-muted)' }}>
                        ${Number(claim.verified_payout_usd).toFixed(4)} USD
                      </div>
                    </div>

                    <button
                      onClick={() => creditClaim(claim.id)}
                      disabled={crediting === claim.id}
                      style={{
                        background: crediting === claim.id ? 'var(--c-border)' : '#10b981',
                        color: '#fff', border: 'none', borderRadius: 8,
                        padding: '8px 16px', fontSize: 12, fontWeight: 700,
                        cursor: crediting === claim.id ? 'not-allowed' : 'pointer',
                        display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
                        transition: 'background 0.2s',
                      }}
                    >
                      {crediting === claim.id
                        ? <><RefreshCw size={12} className="av-spin" /> Crediting...</>
                        : <><CheckCircle2 size={12} /> Credit User</>}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ── Events tab ── */}
        {tab === 'events' && (
          <>
            {eventsLoading ? (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}>
                <RefreshCw size={18} className="av-spin" />
              </div>
            ) : eventsError ? (
              <div style={{ color: '#ef4444', padding: 16, display: 'flex', gap: 8 }}>
                <AlertCircle size={14} /> {eventsError}
              </div>
            ) : events.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--c-text-muted)' }}>
                <Activity size={28} style={{ marginBottom: 10 }} />
                <p style={{ margin: 0 }}>No postback events yet.</p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--c-border)', color: 'var(--c-text-muted)', textAlign: 'left' }}>
                      {['User', 'Offer', 'Amount', 'Status', 'Processing', 'Time'].map(h => (
                        <th key={h} style={{ padding: '6px 10px', fontWeight: 600 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {events.map(ev => (
                      <tr key={ev.id} style={{ borderBottom: '1px solid var(--c-border)' }}>
                        <td style={{ padding: '8px 10px' }}>
                          {ev.username
                            ? <span style={{ fontWeight: 600 }}>@{ev.username}</span>
                            : <span style={{ color: '#ef4444', fontSize: 11 }}>unknown subId</span>}
                          {ev.is_test && (
                            <span style={{ marginLeft: 4, fontSize: 10, color: '#f59e0b', fontWeight: 700 }}>TEST</span>
                          )}
                        </td>
                        <td style={{
                          padding: '8px 10px', maxWidth: 160,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        }}>
                          {ev.offer_name || ev.provider_transaction_id.slice(0, 16) + '…'}
                        </td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: 'var(--c-accent)' }}>
                          {Number(ev.currency_amount).toLocaleString()} {ev.currency_name}
                        </td>
                        <td style={{ padding: '8px 10px' }}><StatusBadge s={ev.status} /></td>
                        <td style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <StatusBadge s={ev.processing_status} />
                          {ev.processing_error && (
                            <span title={ev.processing_error} style={{ cursor: 'help' }}>
                              <AlertCircle size={11} style={{ color: '#ef4444' }} />
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '8px 10px', color: 'var(--c-text-muted)', whiteSpace: 'nowrap' }}>
                          {timeAgo(ev.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        <div style={{
          marginTop: 32, padding: '12px 16px',
          background: 'var(--c-surface)', border: '1px solid var(--c-border)',
          borderRadius: 10, display: 'flex', alignItems: 'center', gap: 10,
          fontSize: 12, color: 'var(--c-text-muted)',
        }}>
          <ExternalLink size={13} />
          <span>Full stats on the</span>
          <a
            href="https://offerwallapi.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--c-accent)', fontWeight: 600 }}
          >
            OfferwallApi dashboard
          </a>
        </div>

      </div>
    </AppShell>
  );
}
