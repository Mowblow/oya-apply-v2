import { useCallback, useEffect, useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import { groupOpportunities } from '../lib/deadline';
import { isSafeScreenshotDataUrl } from '../lib/feedbackUtils';
import type { EffectiveTheme } from '../lib/theme';
import type {
  AdminDashboardData,
  AdminReminderStatus,
  AdminUserRow,
  FeedbackItem,
  FeedbackStatus,
  FeedbackType,
  Opportunity,
  UserProfile,
} from '../types';
import { AppShell } from './AppShell';
import { Button, Card, CardTitle, DownloadIcon, PageHeading, Select, XIcon } from './ui';

type AdminTab = 'overview' | 'users' | 'ai' | 'reminders' | 'feedback';
type UserSortKey =
  | 'fullName'
  | 'email'
  | 'createdAt'
  | 'lastActiveAt'
  | 'opportunitiesCount'
  | 'onboarded'
  | 'remindersEnabled';

interface AdminDashboardScreenProps {
  profile: UserProfile;
  opportunities: Opportunity[];
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onNavigate: (nav: 'tracker' | 'applied' | 'profile') => void;
  onOpenAdd: () => void;
  getIdToken: () => Promise<string | null>;
  onAccessDenied: (reason: string, message: string) => void;
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildUsersCsv(rows: AdminUserRow[]): string {
  const headers = [
    'Name',
    'Email',
    'Sign-up date',
    'Last active',
    'Opportunities',
    'Onboarded',
    'Reminders on',
  ];
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.fullName,
        row.email,
        row.createdAt || '',
        row.lastActiveAt || '',
        String(row.opportunitiesCount),
        row.onboarded ? 'Yes' : 'No',
        row.remindersEnabled ? 'Yes' : 'No',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

function formatDateTime(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  const dt = DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz);
  if (!dt.isValid) return '—';
  return dt.toFormat('d MMM yyyy, HH:mm');
}

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function feedbackStatusLabel(status: FeedbackStatus): string {
  if (status === 'in_progress') return 'In progress';
  if (status === 'resolved') return 'Resolved';
  return 'New';
}

function feedbackStatusBadgeClass(status: FeedbackStatus): string {
  if (status === 'resolved') {
    return 'border-[#4cb944] bg-[#4cb944]/15 text-[var(--text)]';
  }
  if (status === 'in_progress') {
    return 'border-[#246eb9] bg-[#246eb9]/15 text-[var(--text)]';
  }
  return 'border-[#f06543] bg-[#f06543]/15 text-[var(--text)]';
}

function reminderStatusBadgeClass(status: AdminReminderStatus): string {
  if (status === 'sent') return 'border-[#4cb944] bg-[#4cb944]/15 text-[var(--text)]';
  if (status === 'failed') return 'border-[#f06543] bg-[#f06543]/15 text-[var(--text)]';
  if (status === 'scheduled') return 'border-[#246eb9] bg-[#246eb9]/15 text-[var(--text)]';
  return 'border-[var(--borderStrong)] bg-[var(--surface)] text-[var(--muted)]';
}

export function AdminDashboardScreen({
  profile,
  opportunities,
  effectiveTheme,
  onToggleTheme,
  onNavigate,
  onOpenAdd,
  getIdToken,
  onAccessDenied,
}: AdminDashboardScreenProps) {
  const tz = profile.timezone || 'Africa/Lagos';
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Users tab state
  const [userSearch, setUserSearch] = useState('');
  const [userSortKey, setUserSortKey] = useState<UserSortKey>('createdAt');
  const [userSortDir, setUserSortDir] = useState<'asc' | 'desc'>('desc');

  // AI health state
  const [expandedRawIds, setExpandedRawIds] = useState<Record<string, boolean>>({});

  // Reminders state
  const [reminderFilter, setReminderFilter] = useState<'all' | AdminReminderStatus>('all');

  // Feedback inbox state
  const [feedbackTypeFilter, setFeedbackTypeFilter] = useState<'all' | FeedbackType>('all');
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<FeedbackStatus>('new');
  const [draftNote, setDraftNote] = useState('');
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackSaveMsg, setFeedbackSaveMsg] = useState<string | null>(null);
  const [zoomedScreenshotUrl, setZoomedScreenshotUrl] = useState<string | null>(null);

  const grouped = groupOpportunities(opportunities);
  const trackerCount =
    grouped.thisWeek.length + grouped.later.length + grouped.closed.length;
  const appliedCount = opportunities.filter((o) => o.status === 'applied').length;

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) {
        const msg = 'No Firebase ID token available.';
        onAccessDenied('no_token', msg);
        return;
      }
      const res = await fetch(`/api/admin/dashboard?tz=${encodeURIComponent(tz)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: AdminDashboardData;
        reason?: string;
        message?: string;
      };
      if (res.status === 401 || res.status === 403) {
        const reason =
          json.reason || (res.status === 401 ? 'invalid_token' : 'is_admin_missing_or_false');
        const message = json.message || `HTTP ${res.status} from /api/admin/dashboard`;
        if (reason === 'firestore_collection_forbidden') {
          console.error(`[admin] Dashboard collection query refused (HTTP ${res.status}):`, message);
          setError(message);
          return;
        }
        onAccessDenied(reason, message);
        return;
      }
      if (!res.ok || !json.ok || !json.data) {
        const message = json.message || `Could not load admin dashboard (HTTP ${res.status}).`;
        console.error(`[admin] Dashboard load error (HTTP ${res.status}):`, message);
        throw new Error(message);
      }
      setData(json.data);
      if (json.data.feedback.length > 0 && !selectedFeedbackId) {
        const first = json.data.feedback[0];
        setSelectedFeedbackId(first.id);
        setDraftStatus(first.status);
        setDraftNote(first.adminNote || '');
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message ? err.message : 'Could not load admin metrics.';
      console.error('[admin] Dashboard fetch failed:', msg);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [getIdToken, onAccessDenied, selectedFeedbackId, tz]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Users filtering + sorting
  const filteredAndSortedUsers = useMemo(() => {
    const rows = data?.users || [];
    const q = userSearch.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.fullName.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q)
        )
      : rows;

    const sorted = [...filtered].sort((a, b) => {
      const dir = userSortDir === 'asc' ? 1 : -1;
      switch (userSortKey) {
        case 'fullName':
          return dir * a.fullName.localeCompare(b.fullName);
        case 'email':
          return dir * a.email.localeCompare(b.email);
        case 'opportunitiesCount':
          return dir * (a.opportunitiesCount - b.opportunitiesCount);
        case 'onboarded':
          return dir * (Number(a.onboarded) - Number(b.onboarded));
        case 'remindersEnabled':
          return dir * (Number(a.remindersEnabled) - Number(b.remindersEnabled));
        case 'lastActiveAt': {
          const ta = a.lastActiveAt ? Date.parse(a.lastActiveAt) : 0;
          const tb = b.lastActiveAt ? Date.parse(b.lastActiveAt) : 0;
          return dir * (ta - tb);
        }
        case 'createdAt':
        default: {
          const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
          return dir * (ta - tb);
        }
      }
    });
    return sorted;
  }, [data?.users, userSearch, userSortKey, userSortDir]);

  const handleSortUsers = (key: UserSortKey) => {
    if (userSortKey === key) {
      setUserSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setUserSortKey(key);
      setUserSortDir(key === 'fullName' || key === 'email' ? 'asc' : 'desc');
    }
  };

  const handleExportUsersCsv = () => {
    const csv = buildUsersCsv(filteredAndSortedUsers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oya-apply-users-${DateTime.now().toFormat('yyyy-MM-dd')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredReminders = useMemo(() => {
    const list = data?.reminders.items || [];
    if (reminderFilter === 'all') return list;
    return list.filter((item) => item.status === reminderFilter);
  }, [data?.reminders.items, reminderFilter]);

  const filteredFeedback = useMemo(() => {
    const list = data?.feedback || [];
    return list.filter((item) => {
      if (feedbackTypeFilter !== 'all' && item.type !== feedbackTypeFilter) return false;
      if (feedbackStatusFilter !== 'all' && item.status !== feedbackStatusFilter) return false;
      return true;
    });
  }, [data?.feedback, feedbackTypeFilter, feedbackStatusFilter]);

  const selectedFeedback: FeedbackItem | null = useMemo(() => {
    if (filteredFeedback.length === 0) {
      return (data?.feedback || []).find((f) => f.id === selectedFeedbackId) || null;
    }
    return (
      filteredFeedback.find((f) => f.id === selectedFeedbackId) ||
      filteredFeedback[0] ||
      null
    );
  }, [data?.feedback, filteredFeedback, selectedFeedbackId]);

  const handleSelectFeedback = (item: FeedbackItem) => {
    setSelectedFeedbackId(item.id);
    setDraftStatus(item.status);
    setDraftNote(item.adminNote || '');
    setFeedbackSaveMsg(null);
  };

  const handleSaveFeedbackUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFeedback || savingFeedback) return;
    setSavingFeedback(true);
    setFeedbackSaveMsg(null);
    try {
      const token = await getIdToken();
      if (!token) {
        onAccessDenied('no_token', 'No Firebase ID token available.');
        return;
      }
      const res = await fetch(
        `/api/admin/feedback/${encodeURIComponent(selectedFeedback.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            status: draftStatus,
            adminNote: draftNote,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: FeedbackStatus;
        adminNote?: string | null;
        reason?: string;
        message?: string;
      };
      if (res.status === 401 || res.status === 403) {
        const reason =
          json.reason || (res.status === 401 ? 'invalid_token' : 'is_admin_missing_or_false');
        const message = json.message || `HTTP ${res.status} from /api/admin/feedback`;
        onAccessDenied(reason, message);
        return;
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.message || 'Could not save feedback update.');
      }

      const nowIso = new Date().toISOString();
      setData((prev) =>
        prev
          ? {
              ...prev,
              feedback: prev.feedback.map((f) =>
                f.id === selectedFeedback.id
                  ? {
                      ...f,
                      status: json.status || draftStatus,
                      adminNote: json.adminNote ?? null,
                      updatedAt: nowIso,
                    }
                  : f
              ),
            }
          : prev
      );
      setFeedbackSaveMsg('Saved update.');
    } catch (err) {
      setFeedbackSaveMsg(
        err instanceof Error && err.message ? err.message : 'Failed to save update.'
      );
    } finally {
      setSavingFeedback(false);
    }
  };

  const newFeedbackCount = (data?.feedback || []).filter((f) => f.status === 'new').length;

  const tabs: Array<{ id: AdminTab; label: string; badge?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'users', label: 'Users', badge: data?.users.length },
    { id: 'ai', label: 'AI health' },
    { id: 'reminders', label: 'Reminders' },
    { id: 'feedback', label: 'Feedback', badge: newFeedbackCount || undefined },
  ];

  return (
    <AppShell
      activeNav="admin"
      onNavigate={onNavigate}
      onOpenAdd={onOpenAdd}
      trackerCount={trackerCount}
      appliedCount={appliedCount}
      profile={profile}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <PageHeading before="Admin " accentWord="dashboard" />
          <p className="m-0 mt-2 text-[16px] leading-[1.45] text-[var(--muted)]">
            {data
              ? `Updated ${formatDateTime(data.generatedAt, tz)} (${tz})`
              : 'Live metrics, AI health, reminders, and user feedback.'}
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          disabled={loading}
          onClick={() => void loadDashboard()}
          className="!min-h-[46px] !px-4 !text-[15px]"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </header>

      {/* Section tabs */}
      <div
        role="tablist"
        aria-label="Admin dashboard sections"
        className="-mx-[clamp(20px,3vw,48px)] mt-6 flex items-center gap-2 overflow-x-auto px-[clamp(20px,3vw,48px)] pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:px-0"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border-[1.5px] px-4 text-[15px] font-bold whitespace-nowrap transition-colors duration-150 ${
                active
                  ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                  : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--card)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[12px] font-extrabold tabular-nums ${
                    active
                      ? 'bg-[var(--inv)]/20 text-[var(--inv)]'
                      : 'bg-[var(--surface)] text-[var(--muted)]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-[16px] border border-[#f06543] bg-[var(--card)] px-4 py-3 text-[16px] text-[var(--text)]"
        >
          {error}
        </div>
      )}

      {loading && !data ? (
        <Card className="mt-6">
          <p className="m-0 text-[17px] text-[var(--muted)]">
            Loading dashboard metrics…
          </p>
        </Card>
      ) : data ? (
        <div className="mt-6">
          {activeTab === 'overview' && (
            <section aria-label="Overview metrics" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3.5">
              <MetricTile label="Total users" value={String(data.overview.totalUsers)} />
              <MetricTile label="New users today" value={String(data.overview.newUsersToday)} />
              <MetricTile label="New users this week" value={String(data.overview.newUsersThisWeek)} />
              <MetricTile
                label="Users with 2+ opportunities"
                value={String(data.overview.usersWithTwoPlusOpps)}
              />
              <MetricTile
                label="Total opportunities"
                value={String(data.overview.totalOpportunities)}
              />
              <MetricTile
                label={`"I've applied" taps`}
                value={String(data.overview.iveAppliedTaps)}
              />
              <MetricTile label="Reads today" value={String(data.overview.readsToday)} />
              <MetricTile
                label="Read success rate"
                value={
                  data.overview.readSuccessRate !== null
                    ? `${data.overview.readSuccessRate}%`
                    : '—'
                }
              />
              <MetricTile
                label="Reminders sent (7d)"
                value={String(data.overview.remindersSentThisWeek)}
                tone={data.overview.remindersSentThisWeek > 0 ? 'good' : 'neutral'}
              />
              <MetricTile
                label="Reminders failed (7d)"
                value={String(data.overview.remindersFailedThisWeek)}
                tone={data.overview.remindersFailedThisWeek > 0 ? 'warn' : 'neutral'}
              />
            </section>
          )}

          {activeTab === 'users' && (
            <section aria-label="Users table" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="search"
                  aria-label="Search users by name or email"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by name or email…"
                  className="min-h-[48px] w-full flex-[1_1_260px] rounded-[14px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--card)] px-4 text-[16px] text-[var(--text)] placeholder:text-[var(--muted)] sm:max-w-[380px]"
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleExportUsersCsv}
                  className="!min-h-[48px] !px-4 !text-[15px]"
                >
                  <DownloadIcon className="h-4 w-4 shrink-0" />
                  <span>Export CSV ({filteredAndSortedUsers.length})</span>
                </Button>
              </div>

              <Card className="overflow-hidden !p-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface)]">
                        {(
                          [
                            ['fullName', 'Name'],
                            ['email', 'Email'],
                            ['createdAt', 'Sign-up date'],
                            ['lastActiveAt', 'Last active'],
                            ['opportunitiesCount', 'Opportunities'],
                            ['onboarded', 'Onboarded'],
                            ['remindersEnabled', 'Reminders'],
                          ] as Array<[UserSortKey, string]>
                        ).map(([key, label]) => {
                          const isSorted = userSortKey === key;
                          return (
                            <th
                              key={key}
                              aria-sort={
                                isSorted
                                  ? userSortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4 py-3 text-[13px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]"
                            >
                              <button
                                type="button"
                                onClick={() => handleSortUsers(key)}
                                className="inline-flex min-h-[36px] items-center gap-1.5 text-left font-bold text-[var(--text)] hover:opacity-80"
                              >
                                <span>{label}</span>
                                <span aria-hidden="true" className="text-[12px] text-[var(--muted)]">
                                  {isSorted ? (userSortDir === 'asc' ? '↑' : '↓') : '↕'}
                                </span>
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAndSortedUsers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-6 text-center text-[15px] text-[var(--muted)]">
                            No users match that search.
                          </td>
                        </tr>
                      ) : (
                        filteredAndSortedUsers.map((u) => (
                          <tr
                            key={u.userId}
                            className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface)]/60"
                          >
                            <td className="px-4 py-3 text-[15px] font-bold text-[var(--text)]">
                              {u.fullName}
                            </td>
                            <td className="px-4 py-3 text-[14px] text-[var(--muted)]">
                              {u.email || '—'}
                            </td>
                            <td className="px-4 py-3 text-[14px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                              {formatDateTime(u.createdAt, tz)}
                            </td>
                            <td className="px-4 py-3 text-[14px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                              {formatDateTime(u.lastActiveAt, tz)}
                            </td>
                            <td className="px-4 py-3 text-[15px] font-bold text-[var(--text)] tabular-nums">
                              {u.opportunitiesCount}
                            </td>
                            <td className="px-4 py-3 text-[14px] text-[var(--text)]">
                              {u.onboarded ? 'Yes' : 'No'}
                            </td>
                            <td className="px-4 py-3 text-[14px] text-[var(--text)]">
                              {u.remindersEnabled ? 'On' : 'Off'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </section>
          )}

          {activeTab === 'ai' && (
            <section aria-label="AI health" className="space-y-6">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3.5">
                <MetricTile
                  label="Success rate"
                  value={
                    data.aiHealth.successRate !== null
                      ? `${data.aiHealth.successRate}%`
                      : '—'
                  }
                />
                <MetricTile
                  label="Average read time"
                  value={formatDuration(data.aiHealth.averageReadTimeMs)}
                />
                <MetricTile
                  label="Succeeded reads"
                  value={String(data.aiHealth.succeededReads)}
                  tone="good"
                />
                <MetricTile
                  label="Failed reads"
                  value={String(data.aiHealth.failedReadsCount)}
                  tone={data.aiHealth.failedReadsCount > 0 ? 'warn' : 'neutral'}
                />
              </div>

              <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-2">
                <Card>
                  <CardTitle>Providers &amp; models used</CardTitle>
                  {data.aiHealth.providerModelBreakdown.length === 0 ? (
                    <p className="m-0 text-[15px] text-[var(--muted)]">
                      No extraction calls logged yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--border)]">
                            <th className="py-2 pr-3 text-[13px] font-bold text-[var(--muted)]">Provider / Model</th>
                            <th className="px-2 py-2 text-[13px] font-bold text-[var(--muted)]">Total</th>
                            <th className="px-2 py-2 text-[13px] font-bold text-[var(--muted)]">Success</th>
                            <th className="py-2 pl-2 text-[13px] font-bold text-[var(--muted)]">Avg time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.aiHealth.providerModelBreakdown.map((pm) => (
                            <tr
                              key={`${pm.provider}:${pm.model}`}
                              className="border-b border-[var(--border)] last:border-b-0"
                            >
                              <td className="py-2.5 pr-3">
                                <span className="block text-[14px] font-bold uppercase text-[var(--primary)]">
                                  {pm.provider}
                                </span>
                                <span className="block break-all text-[13px] text-[var(--text)]">
                                  {pm.model}
                                </span>
                              </td>
                              <td className="px-2 py-2.5 text-[14px] font-bold text-[var(--text)] tabular-nums">
                                {pm.total}
                              </td>
                              <td className="px-2 py-2.5 text-[14px] text-[var(--text)] tabular-nums">
                                {pm.successRate !== null ? `${pm.successRate}%` : '—'}
                              </td>
                              <td className="py-2.5 pl-2 text-[14px] text-[var(--muted)] tabular-nums">
                                {formatDuration(pm.averageReadTimeMs)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card>
                  <CardTitle>Failures by reason</CardTitle>
                  {data.aiHealth.failuresByReason.length === 0 ? (
                    <p className="m-0 text-[15px] text-[var(--muted)]">
                      No extraction failures recorded.
                    </p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {data.aiHealth.failuresByReason.map((group) => (
                        <li
                          key={group.reason}
                          className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5"
                        >
                          <span className="text-[15px] font-bold text-[var(--text)]">
                            {group.reason}
                          </span>
                          <span className="rounded-full bg-[var(--card)] px-2.5 py-0.5 text-[14px] font-extrabold text-[var(--text)] tabular-nums">
                            {group.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>

              <Card>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <CardTitle>Last 50 failed reads</CardTitle>
                  <span className="text-[14px] text-[var(--muted)]">
                    Raw input stays hidden until you click to inspect.
                  </span>
                </div>

                {data.aiHealth.failedReads.length === 0 ? (
                  <p className="m-0 text-[15px] text-[var(--muted)]">
                    No failed reads found.
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-3 p-0">
                    {data.aiHealth.failedReads.map((item) => {
                      const expanded = Boolean(expandedRawIds[item.id]);
                      return (
                        <li
                          key={item.id}
                          className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-[8px] border border-[var(--borderStrong)] bg-[var(--card)] px-2.5 py-0.5 text-[12px] font-bold uppercase text-[var(--text)]">
                                {item.inputType}
                              </span>
                              <span className="text-[13px] font-bold text-[var(--muted)]">
                                {item.provider} / {item.model}
                              </span>
                              {item.durationMs !== null && (
                                <span className="text-[13px] text-[var(--muted)] tabular-nums">
                                  · {formatDuration(item.durationMs)}
                                </span>
                              )}
                            </div>
                            <span className="text-[13px] text-[var(--muted)] tabular-nums">
                              {formatDateTime(item.createdAt, tz)}
                            </span>
                          </div>

                          <p className="m-0 mt-2 text-[15px] font-bold leading-[1.45] text-[var(--text)]">
                            {item.error}
                          </p>

                          <div className="mt-2.5">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() =>
                                setExpandedRawIds((prev) => ({
                                  ...prev,
                                  [item.id]: !prev[item.id],
                                }))
                              }
                              className="inline-flex min-h-[38px] items-center rounded-[10px] border border-[var(--borderStrong)] bg-[var(--card)] px-3 text-[13px] font-bold text-[var(--text)] transition-colors hover:border-[var(--text)]"
                            >
                              {expanded ? 'Hide raw input' : 'Show raw input'}
                            </button>
                          </div>

                          {expanded && (
                            <pre className="mt-2.5 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-3 text-[13px] leading-[1.45] text-[var(--text)]">
                              {item.rawInput || 'Raw input was not captured for this call.'}
                            </pre>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </section>
          )}

          {activeTab === 'reminders' && (
            <section aria-label="Reminders last 7 days" className="space-y-5">
              {!data.reminders.dbConfigured ? (
                <Card>
                  <CardTitle>Reminders database not configured</CardTitle>
                  <p className="m-0 text-[15px] text-[var(--muted)]">
                    Add REMINDERS_DATABASE_URL on the server to view scheduled, sent, failed, and cancelled reminders here.
                  </p>
                </Card>
              ) : !data.reminders.dbReachable ? (
                <Card>
                  <CardTitle>Could not reach reminders database</CardTitle>
                  <p className="m-0 text-[15px] text-[var(--muted)]">
                    Check your REMINDERS_DATABASE_URL connection and click Refresh.
                  </p>
                </Card>
              ) : (
                <>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3.5">
                    <MetricTile
                      label="Scheduled (7d)"
                      value={String(data.reminders.counts.scheduled)}
                    />
                    <MetricTile
                      label="Sent (7d)"
                      value={String(data.reminders.counts.sent)}
                      tone="good"
                    />
                    <MetricTile
                      label="Failed (7d)"
                      value={String(data.reminders.counts.failed)}
                      tone={data.reminders.counts.failed > 0 ? 'warn' : 'neutral'}
                    />
                    <MetricTile
                      label="Cancelled (7d)"
                      value={String(data.reminders.counts.cancelled)}
                    />
                  </div>

                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter reminders by status">
                    {(
                      [
                        ['all', 'All'],
                        ['scheduled', 'Scheduled'],
                        ['sent', 'Sent'],
                        ['failed', 'Failed'],
                        ['cancelled', 'Cancelled'],
                      ] as Array<['all' | AdminReminderStatus, string]>
                    ).map(([key, label]) => {
                      const active = reminderFilter === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setReminderFilter(key)}
                          className={`min-h-[42px] rounded-full border-[1.5px] px-4 text-[14px] font-bold transition-colors ${
                            active
                              ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                              : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--card)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <Card>
                    <CardTitle>Reminder activity (last 7 days)</CardTitle>
                    {filteredReminders.length === 0 ? (
                      <p className="m-0 text-[15px] text-[var(--muted)]">
                        No reminders in this filter for the last 7 days.
                      </p>
                    ) : (
                      <ul className="m-0 flex list-none flex-col gap-3 p-0">
                        {filteredReminders.map((rem) => (
                          <li
                            key={`${rem.status}:${rem.id}`}
                            className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold uppercase ${reminderStatusBadgeClass(
                                    rem.status
                                  )}`}
                                >
                                  {rem.status}
                                </span>
                                <span className="text-[15px] font-bold text-[var(--text)]">
                                  {rem.opportunityTitle}
                                </span>
                                <span className="text-[13px] text-[var(--muted)]">
                                  · {rem.kind}
                                </span>
                              </div>
                              <span className="text-[13px] text-[var(--muted)] tabular-nums">
                                {formatDateTime(rem.timestamp, tz)}
                              </span>
                            </div>

                            <p className="m-0 mt-1.5 text-[14px] text-[var(--muted)]">
                              {rem.userEmail || rem.userId}
                            </p>

                            {rem.status === 'failed' && rem.error && (
                              <p className="m-0 mt-2 rounded-[10px] border border-[#f06543] bg-[var(--card)] px-3 py-2 text-[14px] text-[var(--text)]">
                                Error: {rem.error}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </>
              )}
            </section>
          )}

          {activeTab === 'feedback' && (
            <section aria-label="Feedback inbox" className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-[160px]">
                  <Select
                    aria-label="Filter feedback by type"
                    value={feedbackTypeFilter}
                    onChange={(e) => setFeedbackTypeFilter(e.target.value as 'all' | FeedbackType)}
                    className="!min-h-[46px] !rounded-[12px] !py-2 !text-[15px] !font-bold"
                  >
                    <option value="all">All types</option>
                    <option value="bug">Bug</option>
                    <option value="complaint">Complaint</option>
                    <option value="idea">Idea</option>
                    <option value="question">Question</option>
                  </Select>
                </div>

                <div className="min-w-[170px]">
                  <Select
                    aria-label="Filter feedback by status"
                    value={feedbackStatusFilter}
                    onChange={(e) => setFeedbackStatusFilter(e.target.value as 'all' | FeedbackStatus)}
                    className="!min-h-[46px] !rounded-[12px] !py-2 !text-[15px] !font-bold"
                  >
                    <option value="all">All statuses</option>
                    <option value="new">New</option>
                    <option value="in_progress">In progress</option>
                    <option value="resolved">Resolved</option>
                  </Select>
                </div>

                <span className="text-[14px] text-[var(--muted)] tabular-nums">
                  {filteredFeedback.length} {filteredFeedback.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {filteredFeedback.length === 0 ? (
                <Card>
                  <p className="m-0 text-[16px] text-[var(--muted)]">
                    No feedback messages match these filters yet.
                  </p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 items-start gap-6 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  <Card className="!p-3">
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {filteredFeedback.map((item) => {
                        const selected = selectedFeedback?.id === item.id;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => handleSelectFeedback(item)}
                              aria-pressed={selected}
                              className={`w-full rounded-[14px] border p-3.5 text-left transition-colors ${
                                selected
                                  ? 'border-[var(--text)] bg-[var(--surface)]'
                                  : 'border-[var(--border)] bg-transparent hover:bg-[var(--surface)]/60'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="rounded-[8px] border border-[var(--borderStrong)] bg-[var(--card)] px-2 py-0.5 text-[12px] font-bold uppercase text-[var(--text)]">
                                    {item.type}
                                  </span>
                                  <span
                                    className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold ${feedbackStatusBadgeClass(
                                      item.status
                                    )}`}
                                  >
                                    {feedbackStatusLabel(item.status)}
                                  </span>
                                </div>
                                <span className="text-[12px] text-[var(--muted)] tabular-nums">
                                  {formatDateTime(item.createdAt, tz)}
                                </span>
                              </div>
                              <p className="m-0 mt-2 line-clamp-2 text-[15px] font-bold leading-[1.4] text-[var(--text)]">
                                {item.message}
                              </p>
                              <p className="m-0 mt-1 truncate text-[13px] text-[var(--muted)]">
                                {item.email || item.userId}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>

                  {selectedFeedback && (
                    <Card>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-[8px] border border-[var(--borderStrong)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-bold uppercase text-[var(--text)]">
                            {selectedFeedback.type}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold ${feedbackStatusBadgeClass(
                              selectedFeedback.status
                            )}`}
                          >
                            {feedbackStatusLabel(selectedFeedback.status)}
                          </span>
                        </div>
                        <span className="text-[13px] text-[var(--muted)] tabular-nums">
                          {formatDateTime(selectedFeedback.createdAt, tz)}
                        </span>
                      </div>

                      <p className="m-0 mt-3 whitespace-pre-wrap break-words text-[16px] leading-[1.55] text-[var(--text)]">
                        {selectedFeedback.message}
                      </p>

                      {isSafeScreenshotDataUrl(selectedFeedback.screenshotDataUrl) && (
                        <div className="mt-4">
                          <p className="m-0 mb-2 text-[13px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                            Attached screenshot
                          </p>
                          <button
                            type="button"
                            onClick={() => setZoomedScreenshotUrl(selectedFeedback.screenshotDataUrl!)}
                            className="block overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)]"
                          >
                            <img
                              src={selectedFeedback.screenshotDataUrl}
                              alt="User submitted feedback screenshot"
                              className="max-h-[240px] w-auto object-contain"
                            />
                          </button>
                        </div>
                      )}

                      <dl className="m-0 mt-4 grid grid-cols-1 gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3.5 text-[13px] sm:grid-cols-2">
                        <div>
                          <dt className="font-bold text-[var(--muted)]">User</dt>
                          <dd className="m-0 break-all text-[var(--text)]">
                            {selectedFeedback.email || '—'} ({selectedFeedback.userId})
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold text-[var(--muted)]">Can contact</dt>
                          <dd className="m-0 text-[var(--text)]">
                            {selectedFeedback.canContact ? 'Yes' : 'No'}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold text-[var(--muted)]">Page</dt>
                          <dd className="m-0 break-all text-[var(--text)]">{selectedFeedback.page}</dd>
                        </div>
                        <div>
                          <dt className="font-bold text-[var(--muted)]">Device &amp; version</dt>
                          <dd className="m-0 text-[var(--text)]">
                            {selectedFeedback.device} · v{selectedFeedback.appVersion}
                          </dd>
                        </div>
                      </dl>

                      <form onSubmit={handleSaveFeedbackUpdate} className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
                        <div>
                          <label
                            htmlFor="admin-fb-status"
                            className="mb-1.5 block text-[14px] font-bold text-[var(--text)]"
                          >
                            Status
                          </label>
                          <Select
                            id="admin-fb-status"
                            value={draftStatus}
                            onChange={(e) => setDraftStatus(e.target.value as FeedbackStatus)}
                            className="!min-h-[46px] !rounded-[12px] !py-2 !text-[15px] !font-bold"
                          >
                            <option value="new">New</option>
                            <option value="in_progress">In progress</option>
                            <option value="resolved">Resolved</option>
                          </Select>
                        </div>

                        <div>
                          <label
                            htmlFor="admin-fb-note"
                            className="mb-1.5 block text-[14px] font-bold text-[var(--text)]"
                          >
                            Private admin note
                          </label>
                          <textarea
                            id="admin-fb-note"
                            value={draftNote}
                            maxLength={2000}
                            onChange={(e) => setDraftNote(e.target.value)}
                            placeholder="Internal triage note (never shown to users)…"
                            className="min-h-[96px] w-full resize-y rounded-[12px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--bg)] p-3 text-[15px] leading-[1.45] text-[var(--text)] placeholder:text-[var(--muted)]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="text-[14px] font-bold text-[var(--muted)]">
                            {feedbackSaveMsg || ''}
                          </span>
                          <Button
                            type="submit"
                            variant="primary"
                            disabled={savingFeedback}
                            className="!min-h-[46px] !px-5 !text-[15px]"
                          >
                            {savingFeedback ? 'Saving…' : 'Save update'}
                          </Button>
                        </div>
                      </form>
                    </Card>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      ) : null}

      {zoomedScreenshotUrl && isSafeScreenshotDataUrl(zoomedScreenshotUrl) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-size screenshot preview"
          onClick={() => setZoomedScreenshotUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1621]/85 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90dvh] max-w-[92vw] overflow-auto rounded-[18px] border border-[var(--border)] bg-[var(--card)] p-2"
          >
            <button
              type="button"
              onClick={() => setZoomedScreenshotUrl(null)}
              aria-label="Close screenshot preview"
              className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--card)] text-[var(--text)] shadow"
            >
              <XIcon className="h-5 w-5" />
            </button>
            <img
              src={zoomedScreenshotUrl}
              alt="Full-size feedback screenshot"
              className="max-h-[84dvh] max-w-full rounded-[12px] object-contain"
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}

function MetricTile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'good' | 'warn';
}) {
  const borderClass =
    tone === 'warn'
      ? 'border-[#f06543]'
      : tone === 'good'
        ? 'border-[#4cb944]'
        : 'border-[var(--border)]';

  return (
    <div
      className={`flex flex-col justify-between gap-2 rounded-[18px] border ${borderClass} bg-[var(--card)] p-4`}
    >
      <span className="text-[14px] font-bold leading-[1.3] text-[var(--muted)]">
        {label}
      </span>
      <span className="font-heading text-[28px] leading-[1.1] text-[var(--text)] tabular-nums">
        {value}
      </span>
    </div>
  );
}
