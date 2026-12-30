import {
  checkUserAdminInFirestore,
  extractBearerToken,
  verifyFirebaseUserDetailed,
  type AdminCheckReason,
  type FirestoreAdminDocResult,
  type VerifiedFirebaseUser,
  type VerifyTokenDetailedResult,
} from './authVerify.ts';
import { computeAdminDashboardData, filterAndSortReminders, type RawAdminExtractionLogDoc, type RawAdminFeedbackDoc, type RawAdminOppDoc, type RawAdminUserDoc } from './adminMetrics.ts';
import { listFirestoreCollection, updateFeedbackDocViaRest } from './firestoreRest.ts';
import { describeRemindersDbError, ensureRemindersSchema, getRemindersPoolResult, isRemindersDbConfigured } from './remindersDb.ts';
import type { AdminReminderItem, AdminRemindersData, FeedbackStatus } from '../src/types.ts';

export type AdminAuthResult =
  | { ok: true; user: VerifiedFirebaseUser; idToken: string }
  | {
      ok: false;
      status: 401 | 403 | 500;
      reason: AdminCheckReason;
      message: string;
    };

export interface AdminAuthDeps {
  verifyToken?: (token: string) => Promise<VerifyTokenDetailedResult>;
  checkAdminDoc?: (token: string, uid: string) => Promise<FirestoreAdminDocResult>;
}

export async function requireAdminUser(
  authHeader: string | undefined,
  deps?: AdminAuthDeps
): Promise<AdminAuthResult> {
  const token = extractBearerToken(authHeader);
  if (!token) {
    const message = 'No ID token provided in Authorization header.';
    console.warn('[admin/auth] Refused (no_token):', message);
    return { ok: false, status: 401, reason: 'no_token', message };
  }

  const verifyFn = deps?.verifyToken ?? verifyFirebaseUserDetailed;
  const verified = await verifyFn(token);
  if (!verified.ok) {
    console.warn(`[admin/auth] Refused (${verified.reason}):`, verified.message);
    return {
      ok: false,
      status: verified.status,
      reason: verified.reason,
      message: verified.message,
    };
  }

  const checkDocFn = deps?.checkAdminDoc ?? checkUserAdminInFirestore;
  const docCheck = await checkDocFn(token, verified.user.uid);
  if (!docCheck.ok) {
    console.warn(
      `[admin/auth] Refused uid=${verified.user.uid} (${docCheck.reason}):`,
      docCheck.message
    );
    return {
      ok: false,
      status: docCheck.status,
      reason: docCheck.reason,
      message: docCheck.message,
    };
  }

  return { ok: true, user: verified.user, idToken: token };
}

export async function handleCheckAdminAccess(
  authHeader: string | undefined,
  deps?: AdminAuthDeps
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        isAdmin: false,
        reason: authResult.reason,
        message: authResult.message,
      },
    };
  }

  return {
    status: 200,
    payload: {
      ok: true,
      isAdmin: true,
      uid: authResult.user.uid,
      email: authResult.user.email,
    },
  };
}

export function validateFeedbackPatchBody(
  feedbackId: string,
  body: unknown
):
  | { ok: true; feedbackId: string; status: FeedbackStatus; adminNote: string | null }
  | { ok: false; status: 400; message: string } {
  const trimmedId = (feedbackId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmedId)) {
    return { ok: false, status: 400, message: 'Invalid feedback ID.' };
  }
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, message: 'Invalid request body.' };
  }
  const raw = body as { status?: unknown; adminNote?: unknown };
  if (raw.status !== 'new' && raw.status !== 'in_progress' && raw.status !== 'resolved') {
    return {
      ok: false,
      status: 400,
      message: 'Status must be new, in_progress, or resolved.',
    };
  }
  let adminNote: string | null = null;
  if (raw.adminNote !== undefined && raw.adminNote !== null) {
    if (typeof raw.adminNote !== 'string') {
      return { ok: false, status: 400, message: 'adminNote must be text.' };
    }
    const trimmed = raw.adminNote.trim();
    if (trimmed.length > 2000) {
      return { ok: false, status: 400, message: 'Admin note must be 2000 characters or fewer.' };
    }
    adminNote = trimmed || null;
  }
  return {
    ok: true,
    feedbackId: trimmedId,
    status: raw.status,
    adminNote,
  };
}

interface ScheduledReminderQueryRow {
  id: string;
  user_id: string;
  user_email: string | null;
  opportunity_id: string;
  opportunity_title: string | null;
  kind: string;
  send_at: Date;
  sent_at: Date | null;
  cancelled_at: Date | null;
  failed_at: Date | null;
  last_error: string | null;
  created_at: Date;
}

interface ReminderAttemptQueryRow {
  id: string;
  user_id: string;
  recipient_email: string;
  opportunity_ids: unknown;
  reminder_ids: unknown;
  opportunity_titles: unknown;
  status: string;
  error: string | null;
  attempted_at: Date;
}

export async function fetchLast7DaysReminders(): Promise<AdminRemindersData> {
  if (!isRemindersDbConfigured()) {
    return {
      dbConfigured: false,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: [],
    };
  }

  const { pool } = getRemindersPoolResult();
  if (!pool) {
    return {
      dbConfigured: true,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: [],
    };
  }

  try {
    await ensureRemindersSchema(pool);

    const [attemptsRes, scheduledRes] = await Promise.all([
      pool.query<ReminderAttemptQueryRow>(
        `SELECT id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at
         FROM reminder_attempts
         WHERE attempted_at >= NOW() - INTERVAL '7 days'
         ORDER BY attempted_at DESC
         LIMIT 250`
      ),
      pool.query<ScheduledReminderQueryRow>(
        `SELECT
           sr.id,
           sr.user_id,
           u.email AS user_email,
           sr.opportunity_id,
           o.title AS opportunity_title,
           sr.kind,
           sr.send_at,
           sr.sent_at,
           sr.cancelled_at,
           sr.failed_at,
           sr.last_error,
           sr.created_at
         FROM scheduled_reminders sr
         LEFT JOIN reminder_users u ON u.user_id = sr.user_id
         LEFT JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
         WHERE sr.sent_at >= NOW() - INTERVAL '7 days'
            OR sr.failed_at >= NOW() - INTERVAL '7 days'
            OR sr.cancelled_at >= NOW() - INTERVAL '7 days'
            OR (
              sr.sent_at IS NULL
              AND sr.cancelled_at IS NULL
              AND sr.failed_at IS NULL
              AND (
                sr.created_at >= NOW() - INTERVAL '7 days'
                OR (sr.send_at >= NOW() - INTERVAL '7 days' AND sr.send_at <= NOW() + INTERVAL '7 days')
              )
            )
         ORDER BY COALESCE(sr.failed_at, sr.sent_at, sr.cancelled_at, sr.send_at) DESC
         LIMIT 250`
      ),
    ]);

    const items: AdminReminderItem[] = [];
    const coveredAttemptReminderIds = new Set<string>();

    for (const att of attemptsRes.rows) {
      const remIds = Array.isArray(att.reminder_ids)
        ? att.reminder_ids.map((x) => String(x))
        : [];
      for (const rid of remIds) {
        coveredAttemptReminderIds.add(`${att.status}:${rid}`);
      }
      const oppIds = Array.isArray(att.opportunity_ids)
        ? att.opportunity_ids.map((x) => String(x))
        : [];
      const oppTitles = Array.isArray(att.opportunity_titles)
        ? att.opportunity_titles.map((x) => String(x))
        : [];
      const status = att.status === 'failed' ? 'failed' : 'sent';
      const ts = att.attempted_at.toISOString();
      items.push({
        id: att.id,
        userId: att.user_id,
        userEmail: att.recipient_email || '',
        opportunityId: oppIds[0] || '',
        opportunityTitle:
          oppTitles.length > 0 ? oppTitles.join(', ') : 'Opportunity reminder',
        kind: remIds.length > 1 ? `${remIds.length} opportunities` : 'email',
        status,
        scheduledAt: ts,
        timestamp: ts,
        error: att.error || null,
      });
    }

    for (const row of scheduledRes.rows) {
      const sendAtIso = row.send_at.toISOString();
      if (row.sent_at) {
        if (coveredAttemptReminderIds.has(`sent:${row.id}`)) continue;
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || '',
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: 'sent',
          scheduledAt: sendAtIso,
          timestamp: row.sent_at.toISOString(),
          error: null,
        });
      } else if (row.failed_at) {
        if (coveredAttemptReminderIds.has(`failed:${row.id}`)) continue;
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || '',
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: 'failed',
          scheduledAt: sendAtIso,
          timestamp: row.failed_at.toISOString(),
          error: row.last_error || 'Delivery failed',
        });
      } else if (row.cancelled_at) {
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || '',
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: 'cancelled',
          scheduledAt: sendAtIso,
          timestamp: row.cancelled_at.toISOString(),
          error: null,
        });
      } else {
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || '',
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: 'scheduled',
          scheduledAt: sendAtIso,
          timestamp: sendAtIso,
          error: null,
        });
      }
    }

    items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

    return {
      dbConfigured: true,
      dbReachable: true,
      counts: filterAndSortReminders(items),
      items: items.slice(0, 250),
    };
  } catch (err) {
    console.warn('[admin/reminders] Query failed:', describeRemindersDbError(err));
    return {
      dbConfigured: true,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: [],
    };
  }
}

async function listCollectionLabeled<T>(
  collectionName: string,
  idToken: string
): Promise<T[]> {
  try {
    return (await listFirestoreCollection(collectionName, idToken)) as T[];
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const baseMsg = err instanceof Error ? err.message : String(err);
    const tagged = new Error(
      status === 403
        ? `Admin check passed (is_admin: true), but Firestore denied listing "${collectionName}" (HTTP 403). Check that firestore.rules is deployed. (${baseMsg})`
        : baseMsg
    ) as Error & { status?: number; collectionName?: string };
    tagged.status = status;
    tagged.collectionName = collectionName;
    throw tagged;
  }
}

export async function handleGetAdminDashboard(
  authHeader: string | undefined,
  timezone?: string,
  deps?: AdminAuthDeps & {
    fetchCollections?: (idToken: string) => Promise<{
      users: RawAdminUserDoc[];
      opportunities: RawAdminOppDoc[];
      extractionLogs: RawAdminExtractionLogDoc[];
      feedback: RawAdminFeedbackDoc[];
    }>;
  }
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        reason: authResult.reason,
        message: authResult.message,
      },
    };
  }

  try {
    const [collections, reminders] = await Promise.all([
      deps?.fetchCollections
        ? deps.fetchCollections(authResult.idToken)
        : Promise.all([
            listCollectionLabeled<RawAdminUserDoc>('users', authResult.idToken),
            listCollectionLabeled<RawAdminOppDoc>('opportunities', authResult.idToken),
            listCollectionLabeled<RawAdminExtractionLogDoc>('extractionLogs', authResult.idToken),
            listCollectionLabeled<RawAdminFeedbackDoc>('feedback', authResult.idToken),
          ]).then(([users, opportunities, extractionLogs, feedback]) => ({
            users,
            opportunities,
            extractionLogs,
            feedback,
          })),
      fetchLast7DaysReminders(),
    ]);

    const data = computeAdminDashboardData({
      users: collections.users,
      opportunities: collections.opportunities,
      extractionLogs: collections.extractionLogs,
      feedback: collections.feedback,
      reminders,
      timezone,
    });

    return {
      status: 200,
      payload: { ok: true, data },
    };
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error ? err.message : 'Could not load admin dashboard metrics.';
    const reason = status === 403 ? 'firestore_collection_forbidden' : 'server_error';
    console.warn(`[admin/dashboard] Collection fetch failed (${status}, ${reason}):`, message);
    return {
      status: status === 403 ? 403 : 500,
      payload: { ok: false, reason, message },
    };
  }
}

export async function handlePatchAdminFeedback(
  authHeader: string | undefined,
  feedbackId: string,
  body: unknown,
  deps?: AdminAuthDeps
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        reason: authResult.reason,
        message: authResult.message,
      },
    };
  }

  const parsed = validateFeedbackPatchBody(feedbackId, body);
  if (!parsed.ok) {
    return {
      status: parsed.status,
      payload: { ok: false, message: parsed.message },
    };
  }

  const updated = await updateFeedbackDocViaRest({
    idToken: authResult.idToken,
    feedbackId: parsed.feedbackId,
    status: parsed.status,
    adminNote: parsed.adminNote,
  });

  if (!updated.ok) {
    return {
      status: updated.status,
      payload: { ok: false, message: updated.message },
    };
  }

  return {
    status: 200,
    payload: {
      ok: true,
      feedbackId: parsed.feedbackId,
      status: parsed.status,
      adminNote: parsed.adminNote,
    },
  };
}
