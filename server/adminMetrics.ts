import { DateTime } from 'luxon';
import { resolveValidTimezone } from '../src/lib/deadline.ts';
import type {
  AdminAiFailureGroup,
  AdminAiHealthData,
  AdminAiProviderBreakdown,
  AdminDashboardData,
  AdminFailedReadItem,
  AdminReminderItem,
  AdminRemindersData,
  AdminUserRow,
  FeedbackItem,
  FeedbackStatus,
  FeedbackType,
  SourceType,
} from '../src/types.ts';

export interface RawAdminUserDoc {
  id: string;
  userId?: unknown;
  fullName?: unknown;
  email?: unknown;
  createdAt?: unknown;
  lastActiveAt?: unknown;
  onboarded?: unknown;
  remindersEnabled?: unknown;
}

export interface RawAdminOppDoc {
  id: string;
  userId?: unknown;
  status?: unknown;
  appliedAt?: unknown;
  createdAt?: unknown;
}

export interface RawAdminExtractionLogDoc {
  id: string;
  userId?: unknown;
  inputType?: unknown;
  model?: unknown;
  rawResponse?: unknown;
  rawInput?: unknown;
  durationMs?: unknown;
  error?: unknown;
  createdAt?: unknown;
}

export interface RawAdminFeedbackDoc {
  id: string;
  userId?: unknown;
  email?: unknown;
  type?: unknown;
  message?: unknown;
  screenshotDataUrl?: unknown;
  canContact?: unknown;
  page?: unknown;
  device?: unknown;
  appVersion?: unknown;
  status?: unknown;
  adminNote?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function toIsoOrNull(val: unknown): string | null {
  if (!val || typeof val !== 'string') return null;
  const ms = Date.parse(val);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export function parseProviderAndModel(rawModel: unknown): {
  provider: string;
  model: string;
} {
  const str = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (!str) return { provider: 'unknown', model: 'unknown' };

  // Strip optional link-fetch suffix "|direct:200:4500"
  const base = str.split('|')[0].trim();
  const colonIdx = base.indexOf(':');
  if (colonIdx > 0) {
    const provider = base.slice(0, colonIdx).trim().toLowerCase();
    const model = base.slice(colonIdx + 1).trim();
    return {
      provider: provider || 'unknown',
      model: model || 'unknown',
    };
  }
  if (base.toLowerCase().includes('gemini')) {
    return { provider: 'gemini', model: base };
  }
  if (base.toLowerCase().includes('groq') || base.toLowerCase().includes('oss') || base.toLowerCase().includes('llama')) {
    return { provider: 'groq', model: base };
  }
  return { provider: 'unknown', model: base };
}

export function normalizeExtractionFailureReason(errorText: string): string {
  const raw = (errorText || '').trim();
  if (!raw) return 'Unknown error';
  const lower = raw.toLowerCase();

  if (
    lower.includes("couldn't read enough text") ||
    lower.includes('link fetch failed') ||
    lower.includes('direct=') ||
    lower.includes('invalid url')
  ) {
    return 'Link could not be fetched';
  }
  if (lower.includes('schema validation failed') || lower.includes('expected format') || lower.includes('valid json')) {
    return 'Invalid AI JSON output';
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Rate limit (429)';
  }
  if (lower.includes('503') || lower.includes('busy') || lower.includes('overloaded')) {
    return 'Model busy / unavailable (503)';
  }
  if (lower.includes('413') || lower.includes('too large') || lower.includes('10 mb')) {
    return 'Screenshots over 10 MB (413)';
  }
  if (lower.includes('api_key') || lower.includes('not configured on the server')) {
    return 'API key missing on server';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort') || lower.includes('network')) {
    return 'Timeout or network error';
  }
  if (lower.includes('does not exist') || lower.includes('model_not_found')) {
    return 'Model unavailable';
  }
  return raw.length > 72 ? `${raw.slice(0, 69)}...` : raw;
}

export function buildAiHealthData(logs: RawAdminExtractionLogDoc[]): AdminAiHealthData {
  let succeededReads = 0;
  let failedReadsCount = 0;
  let durationSum = 0;
  let durationCount = 0;

  const reasonCounts = new Map<string, number>();
  const pmMap = new Map<
    string,
    {
      provider: string;
      model: string;
      total: number;
      succeeded: number;
      failed: number;
      durationSum: number;
      durationCount: number;
    }
  >();

  const failedList: AdminFailedReadItem[] = [];

  for (const log of logs) {
    const errStr = typeof log.error === 'string' && log.error.trim() ? log.error.trim() : null;
    const isFail = Boolean(errStr);
    if (isFail) {
      failedReadsCount += 1;
    } else {
      succeededReads += 1;
    }

    const durationMs =
      typeof log.durationMs === 'number' && Number.isFinite(log.durationMs) && log.durationMs >= 0
        ? Math.round(log.durationMs)
        : null;
    if (durationMs !== null) {
      durationSum += durationMs;
      durationCount += 1;
    }

    const { provider, model } = parseProviderAndModel(log.model);
    const pmKey = `${provider}::${model}`;
    const entry = pmMap.get(pmKey) || {
      provider,
      model,
      total: 0,
      succeeded: 0,
      failed: 0,
      durationSum: 0,
      durationCount: 0,
    };
    entry.total += 1;
    if (isFail) entry.failed += 1;
    else entry.succeeded += 1;
    if (durationMs !== null) {
      entry.durationSum += durationMs;
      entry.durationCount += 1;
    }
    pmMap.set(pmKey, entry);

    if (isFail && errStr) {
      const reason = normalizeExtractionFailureReason(errStr);
      reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);

      const inputType: SourceType =
        log.inputType === 'link' || log.inputType === 'screenshot' ? log.inputType : 'text';
      const createdAt = toIsoOrNull(log.createdAt) || new Date(0).toISOString();
      failedList.push({
        id: log.id,
        userId: typeof log.userId === 'string' ? log.userId : '',
        inputType,
        provider,
        model,
        error: errStr,
        createdAt,
        rawInput: typeof log.rawInput === 'string' && log.rawInput ? log.rawInput : null,
        durationMs,
      });
    }
  }

  const totalReads = succeededReads + failedReadsCount;
  const successRate =
    totalReads > 0 ? Math.round((succeededReads / totalReads) * 1000) / 10 : null;
  const averageReadTimeMs =
    durationCount > 0 ? Math.round(durationSum / durationCount) : null;

  const failuresByReason: AdminAiFailureGroup[] = Array.from(reasonCounts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  const providerModelBreakdown: AdminAiProviderBreakdown[] = Array.from(pmMap.values())
    .map((e) => ({
      provider: e.provider,
      model: e.model,
      total: e.total,
      succeeded: e.succeeded,
      failed: e.failed,
      successRate: e.total > 0 ? Math.round((e.succeeded / e.total) * 1000) / 10 : null,
      averageReadTimeMs: e.durationCount > 0 ? Math.round(e.durationSum / e.durationCount) : null,
    }))
    .sort((a, b) => b.total - a.total);

  const failedReads = failedList
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 50);

  return {
    totalReads,
    succeededReads,
    failedReadsCount,
    successRate,
    averageReadTimeMs,
    failuresByReason,
    providerModelBreakdown,
    failedReads,
  };
}

export function normalizeFeedbackItems(docs: RawAdminFeedbackDoc[]): FeedbackItem[] {
  return docs
    .map((d): FeedbackItem => {
      const rawType = d.type;
      const type: FeedbackType =
        rawType === 'bug' || rawType === 'complaint' || rawType === 'idea' || rawType === 'question'
          ? rawType
          : 'bug';
      const rawStatus = d.status;
      const status: FeedbackStatus =
        rawStatus === 'new' || rawStatus === 'in_progress' || rawStatus === 'resolved'
          ? rawStatus
          : 'new';
      const createdAt = toIsoOrNull(d.createdAt) || new Date(0).toISOString();
      const updatedAt = toIsoOrNull(d.updatedAt) || createdAt;
      const screenshot =
        typeof d.screenshotDataUrl === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(d.screenshotDataUrl)
          ? d.screenshotDataUrl
          : null;

      return {
        id: d.id,
        userId: typeof d.userId === 'string' ? d.userId : '',
        email: typeof d.email === 'string' ? d.email : '',
        type,
        message: typeof d.message === 'string' ? d.message : '',
        screenshotDataUrl: screenshot,
        canContact: d.canContact === true,
        page: typeof d.page === 'string' ? d.page : '/',
        device: typeof d.device === 'string' ? d.device : 'Unknown device',
        appVersion: typeof d.appVersion === 'string' ? d.appVersion : '1.0.0',
        status,
        adminNote: typeof d.adminNote === 'string' && d.adminNote.trim() ? d.adminNote : null,
        createdAt,
        updatedAt,
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function computeAdminDashboardData(params: {
  users: RawAdminUserDoc[];
  opportunities: RawAdminOppDoc[];
  extractionLogs: RawAdminExtractionLogDoc[];
  feedback: RawAdminFeedbackDoc[];
  reminders: AdminRemindersData;
  timezone?: string;
  nowMs?: number;
}): AdminDashboardData {
  const tz = resolveValidTimezone(params.timezone, 'Africa/Lagos');
  const nowMs = params.nowMs ?? Date.now();
  const nowDt = DateTime.fromMillis(nowMs, { zone: 'utc' }).setZone(tz);
  const startOfTodayMs = nowDt.startOf('day').toMillis();
  const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  const oppCountByUser = new Map<string, number>();
  let iveAppliedTaps = 0;

  for (const opp of params.opportunities) {
    const uid = typeof opp.userId === 'string' ? opp.userId : '';
    if (uid) {
      oppCountByUser.set(uid, (oppCountByUser.get(uid) || 0) + 1);
    }
    if (opp.status === 'applied' || Boolean(toIsoOrNull(opp.appliedAt))) {
      iveAppliedTaps += 1;
    }
  }

  let newUsersToday = 0;
  let newUsersThisWeek = 0;
  let usersWithTwoPlusOpps = 0;

  const users: AdminUserRow[] = params.users.map((u) => {
    const uid = typeof u.userId === 'string' && u.userId ? u.userId : u.id;
    const createdAt = toIsoOrNull(u.createdAt);
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isNaN(createdMs)) {
      if (createdMs >= startOfTodayMs) newUsersToday += 1;
      if (createdMs >= sevenDaysAgoMs) newUsersThisWeek += 1;
    }
    const opportunitiesCount = oppCountByUser.get(uid) || 0;
    if (opportunitiesCount >= 2) {
      usersWithTwoPlusOpps += 1;
    }
    return {
      userId: uid,
      fullName: typeof u.fullName === 'string' && u.fullName.trim() ? u.fullName.trim() : 'Student',
      email: typeof u.email === 'string' ? u.email : '',
      createdAt,
      lastActiveAt: toIsoOrNull(u.lastActiveAt),
      opportunitiesCount,
      onboarded: u.onboarded === true,
      remindersEnabled: u.remindersEnabled !== false,
    };
  });

  users.sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    return tb - ta;
  });

  let readsToday = 0;
  for (const log of params.extractionLogs) {
    const createdAt = toIsoOrNull(log.createdAt);
    const ms = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isNaN(ms) && ms >= startOfTodayMs) {
      readsToday += 1;
    }
  }

  const aiHealth = buildAiHealthData(params.extractionLogs);
  const feedback = normalizeFeedbackItems(params.feedback);

  return {
    generatedAt: new Date(nowMs).toISOString(),
    timezone: tz,
    overview: {
      totalUsers: params.users.length,
      newUsersToday,
      newUsersThisWeek,
      usersWithTwoPlusOpps,
      totalOpportunities: params.opportunities.length,
      iveAppliedTaps,
      readsToday,
      readSuccessRate: aiHealth.successRate,
      remindersSentThisWeek: params.reminders.counts.sent,
      remindersFailedThisWeek: params.reminders.counts.failed,
    },
    users,
    aiHealth,
    reminders: params.reminders,
    feedback,
  };
}

function escapeCsvCell(raw: string): string {
  // Prefix formula-starting characters to neutralize spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function usersRowsToCsv(rows: AdminUserRow[]): string {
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

export function filterAndSortReminders(items: AdminReminderItem[]): AdminRemindersData['counts'] {
  let scheduled = 0;
  let sent = 0;
  let failed = 0;
  let cancelled = 0;
  for (const item of items) {
    if (item.status === 'scheduled') scheduled += 1;
    else if (item.status === 'sent') sent += 1;
    else if (item.status === 'failed') failed += 1;
    else if (item.status === 'cancelled') cancelled += 1;
  }
  return { scheduled, sent, failed, cancelled };
}
