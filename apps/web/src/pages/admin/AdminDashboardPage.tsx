import { useEffect, useState, useCallback } from 'react';
import {
  Users, Activity, ShieldAlert, Coins, RefreshCw,
  AlertCircle, CheckCircle2, Clock, ExternalLink, ChevronRight,
  Send, X
} from 'lucide-react';
import AppShell from '../../components/AppShell';
import '../../styles/design-system.css';

const API = import.meta.env.VITE_API_URL || '/api';

type Tab = 'users' | 'activity' | 'fraud' | 'offerwall' | 'withdrawals';

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  account_status: string;
  created_at: string;
  last_seen_at: string | null;
  balance: string;
  unit: string;
  offerwall_claims: string;
  offerwall_credited: string;
  survey_sessions: string;
  is_admin: boolean;
}

interface ActivityRow {
  event_type: string;
  id: string;
  created_at: string;
  username: string | null;
  display_name: string | null;
  detail: string;
  amount: string | null;
  status: string;
  is_test: boolean;
}

interface FraudData {
  duplicateDisplayNames: { display_name: string; account_count: string; usernames: string[]; first_created: string }[];
  rapidTaskCompletions: { username: string; display_name: string; claims_in_window: string; window_start: string; window_end: string }[];
  unknownPostbackSubs: { provider_user_id: string; event_count: string; total_payout_usd: string; last_seen: string }[];
  failedPostbacks: { id: string; provider_user_id: string; offer_name: string; payout_usd: string; processing_error: string; created_at: string; username: string | null }[];
}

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

interface AuditData {
  offerwall: {
    postbacks: { id: string; offer_name: string; payout_usd: string; status: string; processing_status: string; processing_error: string | null; is_test: boolean; created_at: string }[];
    claims: { id: string; offer_name: string; currency_amount: string; currency_name: string; verified_payout_usd: string; provider_status: string; funding_status: string; wallet_status: string; credited_at: string | null; created_at: string }[];
  };
  mypinio: {
    sessions: { id: string; status: string; completed_at: string | null; screenout_reason: string | null; started_at: string | null; created_at: string }[];
  };
  wallet: {
    transactions: { id: string; transaction_type: string; amount: string; unit: string; description: string; created_at: string }[];
  };
  sessions: { id: string; created_at: string; last_seen_at: string | null; revoked_at: string | null; ip_address: string | null }[];
}

interface Claim {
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

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function Badge({ s, color }: { s: string; color?: string }) {
  const map: Record<string, string> = {
    pending: '#f59e0b', credited: '#10b981', reversed: '#ef4444',
    approved: '#10b981', confirmed: '#10b981', processed: '#10b981',
    ignored: '#6b7280', failed: '#ef4444', active: '#10b981',
    completed: '#10b981', login: '#6366f1', wallet_tx: '#10b981',
    offerwall_postback: '#f59e0b',
  };
  const c = color ?? map[s] ?? '#6b7280';
  return (
    <span style={{
      background: `${c}22`, color: c, border: `1px solid ${c}44`,
      borderRadius: 6, padding: '2px 7px', fontSize: 10,
      fontWeight: 700, letterSpacing: '0.4px', textTransform: 'uppercase',
      whiteSpace: 'nowrap',
    }}>{s}</span>
  );
}

function Card({ children, style, onClick }: { children: React.ReactNode; style?: React.CSSProperties; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      style={{
        background: 'var(--c-surface)', border: '1px solid var(--c-border)',
        borderRadius: 12, padding: '14px 16px', ...style,
      }}
    >
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      fontSize: 10, fontWeight: 700, letterSpacing: '1.2px',
      textTransform: 'uppercase', color: 'var(--c-text-muted)',
      margin: '0 0 10px',
    }}>{children}</p>
  );
}

function UserAuditPanel({ username }: { username: string }) {
  const [data, setData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState<'offerwall' | 'mypinio' | 'wallet' | 'sessions'>('offerwall');

  useEffect(() => {
    setLoading(true); setError('');
    fetch(`${API}/admin/users/${username}/audit`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (!d.success) throw new Error(d.message); setData(d.audit); })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setLoading(false));
  }, [username]);

  if (loading) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--c-text-muted)' }}><RefreshCw size={14} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', fontSize: 12, padding: 12 }}>{error}</div>;
  if (!data) return null;

  const providerTabs: { id: typeof provider; label: string; count: number }[] = [
    { id: 'offerwall', label: 'OfferwallApi', count: data.offerwall.postbacks.length },
    { id: 'mypinio',   label: 'MyPinio',      count: data.mypinio.sessions.length },
    { id: 'wallet',    label: 'Wallet',       count: data.wallet.transactions.length },
    { id: 'sessions',  label: 'Logins',       count: data.sessions.length },
  ];

  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--c-border)' }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 12, overflowX: 'auto' }}>
        {providerTabs.map(pt => (
          <button key={pt.id} onClick={e => { e.stopPropagation(); setProvider(pt.id); }}
            style={{
              background: provider === pt.id ? 'var(--c-accent)' : 'var(--c-surface-2)',
              color: provider === pt.id ? '#fff' : 'var(--c-text-muted)',
              border: '1px solid var(--c-border)', borderRadius: 6,
              padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap',
            }}>
            {pt.label}
            <span style={{ background: 'rgba(255,255,255,0.2)', borderRadius: 10, padding: '0 5px', fontSize: 10 }}>{pt.count}</span>
          </button>
        ))}
      </div>

      {provider === 'offerwall' && (
        <div style={{ fontSize: 12 }}>
          <SectionTitle>Postbacks received ({data.offerwall.postbacks.length})</SectionTitle>
          {data.offerwall.postbacks.length === 0
            ? <p style={{ color: 'var(--c-text-muted)', fontSize: 12 }}>No postbacks yet.</p>
            : data.offerwall.postbacks.map(p => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--c-border)', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 120 }}>
                  <span style={{ fontWeight: 600 }}>{p.offer_name || '—'}</span>
                  {p.is_test && <Badge s="test" color="#f59e0b" />}
                  {p.processing_error && <div style={{ color: '#ef4444', fontSize: 10, marginTop: 2, fontFamily: 'monospace' }}>{p.processing_error}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Badge s={p.status} />
                  <Badge s={p.processing_status} />
                  <span style={{ color: 'var(--c-accent)', fontWeight: 700 }}>${Number(p.payout_usd).toFixed(4)}</span>
                  <span style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>{timeAgo(p.created_at)}</span>
                </div>
              </div>
            ))}
          <div style={{ marginTop: 12 }}>
            <SectionTitle>Reward claims ({data.offerwall.claims.length})</SectionTitle>
            {data.offerwall.claims.length === 0
              ? <p style={{ color: 'var(--c-text-muted)', fontSize: 12 }}>No claims yet.</p>
              : data.offerwall.claims.map(c => (
                <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--c-border)', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <span style={{ fontWeight: 600 }}>{c.offer_name}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge s={c.provider_status} />
                    <Badge s={c.funding_status} />
                    <Badge s={c.wallet_status} />
                    <span style={{ color: 'var(--c-accent)', fontWeight: 700 }}>{Number(c.currency_amount).toLocaleString()} {c.currency_name}</span>
                    <span style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>{timeAgo(c.created_at)}</span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {provider === 'mypinio' && (
        <div style={{ fontSize: 12 }}>
          <SectionTitle>Survey sessions ({data.mypinio.sessions.length})</SectionTitle>
          {data.mypinio.sessions.length === 0
            ? <p style={{ color: 'var(--c-text-muted)', fontSize: 12 }}>No survey sessions yet.</p>
            : data.mypinio.sessions.map(s => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--c-border)', gap: 8 }}>
                <Badge s={s.status} />
                <span style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>
                  {s.completed_at ? `Completed ${timeAgo(s.completed_at)}` :
                   s.screenout_reason ? `Screened out · ${s.screenout_reason}` :
                   s.started_at ? `Started ${timeAgo(s.started_at)}` :
                   `Created ${timeAgo(s.created_at)}`}
                </span>
              </div>
            ))}
        </div>
      )}

      {provider === 'wallet' && (
        <div style={{ fontSize: 12 }}>
          <SectionTitle>Wallet transactions ({data.wallet.transactions.length})</SectionTitle>
          {data.wallet.transactions.length === 0
            ? <p style={{ color: 'var(--c-text-muted)', fontSize: 12 }}>No transactions yet.</p>
            : data.wallet.transactions.map(t => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--c-border)', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ flex: 1 }}>
                  <Badge s={t.transaction_type.replace(/_/g, ' ')} />
                  {t.description && <span style={{ marginLeft: 8, color: 'var(--c-text-muted)', fontSize: 11 }}>{t.description}</span>}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, color: t.transaction_type.includes('credit') ? '#10b981' : '#ef4444' }}>
                    {t.transaction_type.includes('credit') ? '+' : '-'}{Number(t.amount).toLocaleString()} {t.unit}
                  </span>
                  <span style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>{timeAgo(t.created_at)}</span>
                </div>
              </div>
            ))}
        </div>
      )}

      {provider === 'sessions' && (
        <div style={{ fontSize: 12 }}>
          <SectionTitle>Login sessions ({data.sessions.length})</SectionTitle>
          {data.sessions.map(s => (
            <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--c-border)', gap: 8 }}>
              <div>
                <Badge s={s.revoked_at ? 'revoked' : 'active'} color={s.revoked_at ? '#6b7280' : '#10b981'} />
                {s.ip_address && <code style={{ marginLeft: 8, fontSize: 10 }}>{s.ip_address}</code>}
              </div>
              <div style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>
                {s.last_seen_at ? `Last seen ${timeAgo(s.last_seen_at)}` : `Created ${timeAgo(s.created_at)}`}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function UsersTab() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(`${API}/admin/users/all`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setUsers(d.users);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}><RefreshCw size={18} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', display: 'flex', gap: 8, padding: 16 }}><AlertCircle size={14} />{error}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: 'var(--c-text-muted)' }}>{users.length} users on system</span>
        <button onClick={load} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-muted)' }}>
          <RefreshCw size={13} />
        </button>
      </div>
      {users.map(u => (
        <Card key={u.id} style={{ cursor: 'pointer', transition: 'border-color 0.15s', borderColor: selected === u.id ? 'var(--c-accent)' : undefined }}
          onClick={() => setSelected(selected === u.id ? null : u.id)}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <img
              src={`https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(u.username)}&backgroundColor=0d1220&radius=50`}
              alt="" style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }}
            />
            <div style={{ flex: 1, minWidth: 140 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{u.display_name}</span>
                <span style={{ color: 'var(--c-text-muted)', fontSize: 11 }}>@{u.username}</span>
                {u.is_admin && <Badge s="admin" color="#f59e0b" />}
                <Badge s={u.account_status} />
              </div>
              <div style={{ display: 'flex', gap: 12, fontSize: 11, color: 'var(--c-text-muted)' }}>
                <span>Joined {timeAgo(u.created_at)}</span>
                {u.last_seen_at && <span>Active {timeAgo(u.last_seen_at)}</span>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, fontSize: 12, textAlign: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, color: 'var(--c-accent)' }}>{Number(u.balance).toLocaleString()}</div>
                <div style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>{u.unit}</div>
              </div>
              <div>
                <div style={{ fontWeight: 700 }}>{u.offerwall_credited}/{u.offerwall_claims}</div>
                <div style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>OW tasks</div>
              </div>
              <div>
                <div style={{ fontWeight: 700 }}>{u.survey_sessions}</div>
                <div style={{ color: 'var(--c-text-muted)', fontSize: 10 }}>surveys</div>
              </div>
            </div>
            <ChevronRight size={14} style={{ color: 'var(--c-text-muted)', transform: selected === u.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.2s' }} />
          </div>

          {selected === u.id && (
            <UserAuditPanel username={u.username} />
          )}
        </Card>
      ))}
    </div>
  );
}

function ActivityTab() {
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(`${API}/admin/users/activity?limit=100`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setActivity(d.activity);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const typeColor: Record<string, string> = {
    offerwall_postback: '#f59e0b',
    wallet_tx: '#10b981',
    login: '#6366f1',
  };

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}><RefreshCw size={18} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', display: 'flex', gap: 8, padding: 16 }}><AlertCircle size={14} />{error}</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <span style={{ fontSize: 12, color: 'var(--c-text-muted)' }}>Last {activity.length} events</span>
        <button onClick={load} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-muted)' }}>
          <RefreshCw size={13} />
        </button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--c-border)', color: 'var(--c-text-muted)', textAlign: 'left' }}>
              {['Type', 'User', 'Detail', 'Amount', 'Status', 'Time'].map(h => (
                <th key={h} style={{ padding: '6px 10px', fontWeight: 600 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {activity.map(ev => (
              <tr key={ev.id} style={{ borderBottom: '1px solid var(--c-border)' }}>
                <td style={{ padding: '7px 10px' }}>
                  <Badge s={ev.event_type.replace('_', ' ')} color={typeColor[ev.event_type]} />
                  {ev.is_test && <span style={{ marginLeft: 4, fontSize: 10, color: '#f59e0b', fontWeight: 700 }}>TEST</span>}
                </td>
                <td style={{ padding: '7px 10px', fontWeight: 600 }}>
                  {ev.username ? `@${ev.username}` : <span style={{ color: '#ef4444' }}>unknown</span>}
                </td>
                <td style={{ padding: '7px 10px', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--c-text-muted)' }}>
                  {ev.detail}
                </td>
                <td style={{ padding: '7px 10px', fontWeight: 700, color: 'var(--c-accent)' }}>
                  {ev.amount ? Number(ev.amount).toLocaleString() : '—'}
                </td>
                <td style={{ padding: '7px 10px' }}><Badge s={ev.status} /></td>
                <td style={{ padding: '7px 10px', color: 'var(--c-text-muted)', whiteSpace: 'nowrap' }}>{timeAgo(ev.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FraudTab() {
  const [data, setData] = useState<FraudData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(`${API}/admin/users/fraud`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setData(d.fraud);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}><RefreshCw size={18} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', display: 'flex', gap: 8, padding: 16 }}><AlertCircle size={14} />{error}</div>;
  if (!data) return null;

  const totalSignals = data.duplicateDisplayNames.length + data.rapidTaskCompletions.length +
    data.unknownPostbackSubs.length + data.failedPostbacks.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={16} style={{ color: totalSignals > 0 ? '#ef4444' : '#10b981' }} />
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            {totalSignals === 0 ? 'No fraud signals detected' : `${totalSignals} signal${totalSignals > 1 ? 's' : ''} detected`}
          </span>
        </div>
        <button onClick={load} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-muted)' }}>
          <RefreshCw size={13} />
        </button>
      </div>

      {data.duplicateDisplayNames.length > 0 && (
        <div>
          <SectionTitle>Duplicate display names ({data.duplicateDisplayNames.length})</SectionTitle>
          {data.duplicateDisplayNames.map(d => (
            <Card key={d.display_name} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{d.display_name}</span>
                  <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--c-text-muted)' }}>{d.account_count} accounts</span>
                </div>
                <Badge s="duplicate" color="#ef4444" />
              </div>
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--c-text-muted)' }}>
                {d.usernames.map(u => <code key={u} style={{ marginRight: 8 }}>@{u}</code>)}
              </div>
            </Card>
          ))}
        </div>
      )}

      {data.rapidTaskCompletions.length > 0 && (
        <div>
          <SectionTitle>Rapid task completions — possible bot ({data.rapidTaskCompletions.length})</SectionTitle>
          {data.rapidTaskCompletions.map((r, i) => (
            <Card key={i} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 13 }}>@{r.username}</span>
                <Badge s={`${r.claims_in_window} tasks / 10min`} color="#ef4444" />
              </div>
              <div style={{ fontSize: 11, color: 'var(--c-text-muted)', marginTop: 4 }}>
                {timeAgo(r.window_start)} — {timeAgo(r.window_end)}
              </div>
            </Card>
          ))}
        </div>
      )}

      {data.unknownPostbackSubs.length > 0 && (
        <div>
          <SectionTitle>Unknown postback sub IDs ({data.unknownPostbackSubs.length})</SectionTitle>
          {data.unknownPostbackSubs.map(s => (
            <Card key={s.provider_user_id} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <code style={{ fontSize: 11 }}>{s.provider_user_id}</code>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Badge s={`${s.event_count} events`} color="#f59e0b" />
                  <Badge s={`$${Number(s.total_payout_usd).toFixed(4)}`} color="#f59e0b" />
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--c-text-muted)', marginTop: 4 }}>Last seen {timeAgo(s.last_seen)}</div>
            </Card>
          ))}
        </div>
      )}

      {data.failedPostbacks.length > 0 && (
        <div>
          <SectionTitle>Failed postback processing ({data.failedPostbacks.length})</SectionTitle>
          {data.failedPostbacks.map(p => (
            <Card key={p.id} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontWeight: 700, fontSize: 12 }}>{p.offer_name || 'Unknown offer'}</span>
                  <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--c-text-muted)' }}>
                    {p.username ? `@${p.username}` : p.provider_user_id}
                  </span>
                </div>
                <Badge s="failed" color="#ef4444" />
              </div>
              {p.processing_error && (
                <div style={{ marginTop: 6, fontSize: 11, color: '#ef4444', fontFamily: 'monospace' }}>{p.processing_error}</div>
              )}
              <div style={{ fontSize: 11, color: 'var(--c-text-muted)', marginTop: 4 }}>{timeAgo(p.created_at)}</div>
            </Card>
          ))}
        </div>
      )}

      {totalSignals === 0 && (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}>
          <CheckCircle2 size={28} style={{ marginBottom: 10, color: '#10b981' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>System looks clean</p>
          <p style={{ margin: '4px 0 0', fontSize: 12 }}>No suspicious patterns detected.</p>
        </div>
      )}
    </div>
  );
}

interface WithdrawalRequest {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  requested_amount: number;
  unit: string;
  payment_method: string;
  phone_number: string | null;
  fee_amount: number | null;
  net_amount: number | null;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  user_id: string;
  username: string;
  display_name: string;
  reviewed_by_username: string | null;
  reviewed_by_name: string | null;
  current_balance: number;
}

function WithdrawalsTab() {
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [acting, setActing] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [noteModal, setNoteModal] = useState<{ id: string; action: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(`${API}/admin/withdrawals?status=${statusFilter}`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setRequests(d.requests);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally { setLoading(false); }
  }, [statusFilter]);

  useEffect(() => { void load(); }, [load]);

  async function act(id: string, action: 'approve' | 'reject', reviewNote: string) {
    setActing(id); setResult(null);
    try {
      const r = await fetch(`${API}/admin/withdrawals/${id}/${action}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: reviewNote || undefined })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setResult({ ok: true, msg: d.message });
      setRequests(prev => prev.filter(req => req.id !== id));
    } catch (e) {
      setResult({ ok: false, msg: e instanceof Error ? e.message : 'Failed' });
    } finally { setActing(null); setNoteModal(null); setNote(''); }
  }

  const pendingCount = requests.filter(r => r.status === 'pending').length;

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}><RefreshCw size={18} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', display: 'flex', gap: 8, padding: 16 }}><AlertCircle size={14} />{error}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* Note / confirm modal */}
      {noteModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 300,
          background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24
        }}>
          <div style={{
            background: 'var(--c-surface-2)', border: '1px solid var(--c-border)',
            borderRadius: 16, padding: 24, width: '100%', maxWidth: 420,
            display: 'flex', flexDirection: 'column', gap: 14
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
                {noteModal.action === 'approve' ? '✅ Approve withdrawal' : '❌ Reject withdrawal'}
              </h3>
              <button onClick={() => { setNoteModal(null); setNote(''); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-3)' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--c-text-2)' }}>
              {noteModal.action === 'approve'
                ? 'This will debit the full balance from the user\'s wallet. Confirm you have sent the M-Pesa payment.'
                : 'The user\'s balance will not be affected. Provide a reason so the user understands.'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-2)' }}>
                Note {noteModal.action === 'reject' ? '(recommended)' : '(optional)'}
              </label>
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder={noteModal.action === 'approve' ? 'e.g. Sent via M-Pesa' : 'e.g. Unverified phone number'}
                maxLength={500}
                rows={3}
                style={{
                  background: 'var(--c-surface)', border: '1px solid var(--c-border)',
                  borderRadius: 8, padding: '10px 12px', color: 'var(--c-text)',
                  fontSize: 13, resize: 'vertical', outline: 'none', fontFamily: 'inherit'
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => { setNoteModal(null); setNote(''); }}
                style={{
                  flex: 1, padding: '10px 0', borderRadius: 8, border: '1px solid var(--c-border)',
                  background: 'var(--c-surface-3)', color: 'var(--c-text)', fontSize: 13,
                  fontWeight: 600, cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => act(noteModal.id, noteModal.action, note)}
                disabled={acting === noteModal.id}
                style={{
                  flex: 1, padding: '10px 0', borderRadius: 8, border: 'none',
                  background: noteModal.action === 'approve' ? '#10b981' : '#ef4444',
                  color: '#fff', fontSize: 13, fontWeight: 700,
                  cursor: acting === noteModal.id ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
                }}
              >
                {acting === noteModal.id
                  ? <><RefreshCw size={12} className="av-spin" /> Processing...</>
                  : noteModal.action === 'approve' ? 'Confirm Approve' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {result && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          background: result.ok ? '#10b98122' : '#ef444422',
          border: `1px solid ${result.ok ? '#10b98144' : '#ef444444'}`,
          borderRadius: 10, padding: '10px 14px', fontSize: 13,
          color: result.ok ? '#10b981' : '#ef4444'
        }}>
          {result.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          {result.msg}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          {(['pending', 'approved', 'rejected', 'all'] as const).map(s => (
            <button key={s} onClick={() => setStatusFilter(s)}
              style={{
                padding: '5px 12px', borderRadius: 6, border: '1px solid var(--c-border)',
                background: statusFilter === s ? 'var(--c-surface-3)' : 'none',
                color: statusFilter === s ? 'var(--c-text)' : 'var(--c-text-3)',
                fontSize: 11, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize'
              }}
            >
              {s}{s === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
            </button>
          ))}
        </div>
        <button onClick={load} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-3)' }}>
          <RefreshCw size={13} />
        </button>
      </div>

      {requests.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 48, color: 'var(--c-text-3)' }}>
          <CheckCircle2 size={28} style={{ marginBottom: 10, color: '#10b981' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>No {statusFilter === 'all' ? '' : statusFilter} requests</p>
        </div>
      ) : requests.map(req => (
        <Card key={req.id}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <img
              src={`https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(req.username)}&backgroundColor=0d1220&radius=50`}
              alt="" style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }}
            />
            <div style={{ flex: 1, minWidth: 160 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{req.display_name}</span>
                <span style={{ color: 'var(--c-text-3)', fontSize: 11 }}>@{req.username}</span>
                <Badge s={req.status} color={req.status === 'approved' ? '#10b981' : req.status === 'rejected' ? '#ef4444' : '#f59e0b'} />
              </div>
              <div style={{ fontSize: 12, color: 'var(--c-text-3)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={10} /> Requested {timeAgo(req.created_at)}
                </span>
                {req.phone_number && (
                  <span>📱 {req.phone_number}</span>
                )}
                {req.reviewed_at && (
                  <span>Reviewed {timeAgo(req.reviewed_at)} by @{req.reviewed_by_username}</span>
                )}
              </div>
              {req.review_note && (
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--c-text-2)', fontStyle: 'italic' }}>
                  Note: {req.review_note}
                </div>
              )}
            </div>
            <div style={{ textAlign: 'right', minWidth: 120 }}>
              <div style={{ fontWeight: 700, fontSize: 16, color: '#10b981' }}>
                {req.requested_amount.toLocaleString()} {req.unit}
              </div>
              <div style={{ fontSize: 11, color: 'var(--c-text-3)' }}>
                Balance now: {req.current_balance.toLocaleString()}
              </div>
              {req.net_amount !== null && (
                <div style={{ fontSize: 11, color: 'var(--c-text-2)', marginTop: 2 }}>
                  Net: {req.net_amount.toLocaleString()} · Fee: {req.fee_amount?.toLocaleString()}
                </div>
              )}
            </div>
          </div>

          {req.status === 'pending' && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--c-border)' }}>
              <button
                onClick={() => { setNoteModal({ id: req.id, action: 'approve' }); setNote(''); }}
                disabled={acting === req.id}
                style={{
                  flex: 1, padding: '9px 0', borderRadius: 8, border: 'none',
                  background: '#10b981', color: '#fff', fontSize: 12, fontWeight: 700,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
                }}
              >
                <CheckCircle2 size={13} /> Approve & Debit
              </button>
              <button
                onClick={() => { setNoteModal({ id: req.id, action: 'reject' }); setNote(''); }}
                disabled={acting === req.id}
                style={{
                  flex: 1, padding: '9px 0', borderRadius: 8,
                  border: '1px solid rgba(239,68,68,0.3)',
                  background: 'rgba(239,68,68,0.08)', color: '#fca5a5',
                  fontSize: 12, fontWeight: 700, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
                }}
              >
                <X size={13} /> Reject
              </button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [crediting, setCrediting] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(`${API}/admin/offerwall/claims`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setClaims(d.claims);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function credit(id: string) {
    setCrediting(id); setResult(null);
    try {
      const r = await fetch(`${API}/admin/offerwall/claims/${id}/credit`, { method: 'POST', credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      setResult({ ok: true, msg: d.message });
      setClaims(prev => prev.filter(c => c.id !== id));
    } catch (e) {
      setResult({ ok: false, msg: e instanceof Error ? e.message : 'Failed' });
    } finally { setCrediting(null); }
  }

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--c-text-muted)' }}><RefreshCw size={18} className="av-spin" /></div>;
  if (error) return <div style={{ color: '#ef4444', display: 'flex', gap: 8, padding: 16 }}><AlertCircle size={14} />{error}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {result && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          background: result.ok ? '#10b98122' : '#ef444422',
          border: `1px solid ${result.ok ? '#10b98144' : '#ef444444'}`,
          borderRadius: 10, padding: '10px 14px', fontSize: 13,
          color: result.ok ? '#10b981' : '#ef4444',
        }}>
          {result.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          {result.msg}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--c-text-muted)' }}>{claims.length} pending claims</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <a href="https://offerwallapi.com/dashboard" target="_blank" rel="noopener noreferrer"
            style={{ fontSize: 11, color: 'var(--c-accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <ExternalLink size={11} /> OW Dashboard
          </a>
          <button onClick={load} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-muted)' }}>
            <RefreshCw size={13} />
          </button>
        </div>
      </div>
      {claims.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 48, color: 'var(--c-text-muted)' }}>
          <CheckCircle2 size={28} style={{ marginBottom: 10, color: '#10b981' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>No pending claims</p>
        </div>
      ) : claims.map(c => (
        <Card key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>{c.display_name}</span>
              <span style={{ color: 'var(--c-text-muted)', fontSize: 11 }}>@{c.username}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--c-text-muted)', marginBottom: 6 }}>{c.offer_name}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <Badge s={c.funding_status} />
              <Badge s={c.wallet_status} />
              <span style={{ fontSize: 11, color: 'var(--c-text-muted)', display: 'flex', alignItems: 'center', gap: 3 }}>
                <Clock size={10} /> {timeAgo(c.created_at)}
              </span>
            </div>
          </div>
          <div style={{ textAlign: 'right', minWidth: 100 }}>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--c-accent)' }}>
              {Number(c.currency_amount).toLocaleString()} {c.currency_name}
            </div>
            <div style={{ fontSize: 11, color: 'var(--c-text-muted)' }}>${Number(c.verified_payout_usd).toFixed(4)} USD</div>
          </div>
          <button
            onClick={() => credit(c.id)}
            disabled={crediting === c.id}
            style={{
              background: crediting === c.id ? 'var(--c-border)' : '#10b981',
              color: '#fff', border: 'none', borderRadius: 8,
              padding: '8px 16px', fontSize: 12, fontWeight: 700,
              cursor: crediting === c.id ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
            }}
          >
            {crediting === c.id
              ? <><RefreshCw size={12} className="av-spin" /> Crediting...</>
              : <><CheckCircle2 size={12} /> Credit User</>}
          </button>
        </Card>
      ))}
    </div>
  );
}

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'users',       label: 'Users',         icon: Users       },
  { id: 'activity',   label: 'Activity',       icon: Activity    },
  { id: 'fraud',      label: 'Fraud Signals',  icon: ShieldAlert },
  { id: 'offerwall',  label: 'OW Claims',      icon: Coins       },
  { id: 'withdrawals',label: 'Withdrawals',    icon: Send        },
];

export default function AdminDashboardPage() {
  const [tab, setTab] = useState<Tab>('users');

  return (
    <AppShell>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px 16px' }}>
        <div style={{ marginBottom: 24 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', color: 'var(--c-accent)', textTransform: 'uppercase' }}>
            Admin
          </span>
          <h1 style={{ margin: '4px 0 4px', fontSize: 22, fontWeight: 700 }}>Dashboard</h1>
          <p style={{ color: 'var(--c-text-muted)', fontSize: 13, margin: 0 }}>
            Monitor users, activity, fraud signals and offerwall rewards.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 2, marginBottom: 24, borderBottom: '1px solid var(--c-border)', overflowX: 'auto' }}>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '8px 14px', fontSize: 12, fontWeight: 600,
                color: tab === id ? 'var(--c-accent)' : 'var(--c-text-muted)',
                borderBottom: tab === id ? '2px solid var(--c-accent)' : '2px solid transparent',
                marginBottom: -1, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
              }}
            >
              <Icon size={13} />{label}
            </button>
          ))}
        </div>

        {tab === 'users'       && <UsersTab />}
        {tab === 'activity'    && <ActivityTab />}
        {tab === 'fraud'       && <FraudTab />}
        {tab === 'offerwall'   && <OfferwallTab />}
        {tab === 'withdrawals' && <WithdrawalsTab />}
      </div>
    </AppShell>
  );
}
