import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { DateTime } from 'luxon';
import { computeReminderSchedule, resolveValidTimezone } from '../src/lib/deadline.ts';
import { getFirebaseConfig, type VerifiedFirebaseUser } from './authVerify.ts';
import { buildActionPageHtml, buildReminderEmail, type EmailOpportunityItem } from './emailTemplate.ts';
import {
  getGmailSmtpConfig,
  getMissingGmailConfigMessage,
  isValidRecipientEmail,
  sendEmailViaGmail,
} from './mailer.ts';
import {
  describeRemindersDbError,
  ensureRemindersSchema,
  getRemindersPoolResult,
  isRemindersDbConfigured,
} from './remindersDb.ts';

function generateToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function isCronSecretMatch(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveAppBaseUrl(requestOrigin?: string): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  if (requestOrigin && requestOrigin.trim()) {
    return requestOrigin.trim().replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

const testEmailRateLimits = new Map<string, number[]>();

function isTestEmailRateLimited(uid: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerWindow = 5;
  const recent = (testEmailRateLimits.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxPerWindow) {
    testEmailRateLimits.set(uid, recent);
    return true;
  }
  recent.push(now);
  testEmailRateLimits.set(uid, recent);
  return false;
}

export interface SyncUserPayload {
  email?: string;
  firstName?: string;
  timezone?: string;
  remindersEnabled?: boolean;
}

export interface SyncOpportunityPayload {
  id: string;
  title: string;
  benefits?: string;
  requirements?: string[];
  completedRequirements?: string[];
  applicationUrl?: string;
  deadlineAt?: string | null;
  status?: 'saved' | 'applied' | 'closed';
}

export interface SyncRequestBody {
  action:
    | 'sync_user'
    | 'sync_opportunity'
    | 'sync_checklist'
    | 'delete_opportunity'
    | 'delete_account';
  user?: SyncUserPayload;
  opportunity?: SyncOpportunityPayload;
  opportunityId?: string;
  completedRequirements?: string[];
}

async function upsertUserRow(
  client: PoolClient,
  uid: string,
  email: string,
  firstName: string,
  timezone: string,
  remindersEnabled: boolean
): Promise<string> {
  const tz = resolveValidTimezone(timezone, 'Africa/Lagos');
  const unsubToken = generateToken();
  const res = await client.query<{ unsubscribe_token: string }>(
    `INSERT INTO reminder_users (user_id, email, first_name, timezone, reminders_enabled, unsubscribe_token, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       email = EXCLUDED.email,
       first_name = EXCLUDED.first_name,
       timezone = EXCLUDED.timezone,
       reminders_enabled = EXCLUDED.reminders_enabled,
       updated_at = NOW()
     RETURNING unsubscribe_token`,
    [
      uid,
      email.slice(0, 200),
      (firstName || 'Friend').slice(0, 80),
      tz,
      remindersEnabled,
      unsubToken,
    ]
  );
  return res.rows[0].unsubscribe_token;
}

export async function handleSyncReminders(
  user: VerifiedFirebaseUser,
  body: SyncRequestBody
): Promise<{ status: number; payload: Record<string, unknown> }> {
  if (!isRemindersDbConfigured()) {
    return { status: 200, payload: { ok: true, dbConfigured: false } };
  }

  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    console.warn('[reminders] Invalid DB config:', configError);
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        message: configError || 'Invalid REMINDERS_DATABASE_URL.',
      },
    };
  }

  let client: PoolClient | null = null;
  try {
    await ensureRemindersSchema(pool);
    client = await pool.connect();
    await client.query('BEGIN');

    const userEmail = (body.user?.email || user.email || `${user.uid}@users.oyaapply.local`).trim();
    const userFirstName = (
      body.user?.firstName ||
      user.displayName?.split(/\s+/)[0] ||
      userEmail.split('@')[0] ||
      'Friend'
    ).trim();
    const userTimezone = resolveValidTimezone(body.user?.timezone, 'Africa/Lagos');
    const remindersEnabled =
      typeof body.user?.remindersEnabled === 'boolean' ? body.user.remindersEnabled : true;

    if (body.action === 'delete_account') {
      await client.query('DELETE FROM reminder_users WHERE user_id = $1', [user.uid]);
      await client.query('COMMIT');
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }

    await upsertUserRow(client, user.uid, userEmail, userFirstName, userTimezone, remindersEnabled);

    if (body.action === 'sync_user') {
      if (!remindersEnabled) {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE user_id = $1 AND sent_at IS NULL AND cancelled_at IS NULL`,
          [user.uid]
        );
      } else {
        await client.query(
          `UPDATE scheduled_reminders sr
           SET cancelled_at = NULL, updated_at = NOW()
           FROM reminder_opportunities o
           WHERE sr.opportunity_id = o.opportunity_id
             AND sr.user_id = $1
             AND o.status = 'saved'
             AND sr.sent_at IS NULL
             AND sr.send_at > NOW()`,
          [user.uid]
        );
      }
      await client.query('COMMIT');
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }

    if (body.action === 'delete_opportunity') {
      const oppId = (body.opportunityId || '').trim();
      if (oppId) {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL`,
          [oppId, user.uid]
        );
        await client.query(
          'DELETE FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2',
          [oppId, user.uid]
        );
      }
      await client.query('COMMIT');
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }

    if (body.action === 'sync_checklist') {
      const oppId = (body.opportunityId || '').trim();
      const completed = Array.isArray(body.completedRequirements)
        ? body.completedRequirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25)
        : [];
      if (oppId) {
        await client.query(
          `UPDATE reminder_opportunities
           SET completed_requirements = $1::jsonb, updated_at = NOW()
           WHERE opportunity_id = $2 AND user_id = $3`,
          [JSON.stringify(completed), oppId, user.uid]
        );
      }
      await client.query('COMMIT');
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }

    if (body.action === 'sync_opportunity' && body.opportunity?.id) {
      const opp = body.opportunity;
      const status =
        opp.status === 'applied' || opp.status === 'closed' ? opp.status : 'saved';
      const deadlineIso = opp.deadlineAt || null;
      const reqs = Array.isArray(opp.requirements)
        ? opp.requirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25)
        : [];
      const completedReqs = Array.isArray(opp.completedRequirements)
        ? opp.completedRequirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25)
        : [];

      const existingOpp = await client.query<{ deadline_at: Date | null }>(
        'SELECT deadline_at FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2',
        [opp.id, user.uid]
      );
      const prevDeadlineIso = existingOpp.rows[0]?.deadline_at
        ? existingOpp.rows[0].deadline_at.toISOString()
        : null;
      const deadlineChanged =
        existingOpp.rows.length === 0 || prevDeadlineIso !== deadlineIso;

      await client.query(
        `INSERT INTO reminder_opportunities
          (opportunity_id, user_id, title, benefits, requirements, completed_requirements, application_url, deadline_at, status, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, NOW())
         ON CONFLICT (opportunity_id) DO UPDATE SET
           title = EXCLUDED.title,
           benefits = EXCLUDED.benefits,
           requirements = EXCLUDED.requirements,
           completed_requirements = EXCLUDED.completed_requirements,
           application_url = EXCLUDED.application_url,
           deadline_at = EXCLUDED.deadline_at,
           status = EXCLUDED.status,
           updated_at = NOW()
         WHERE reminder_opportunities.user_id = EXCLUDED.user_id`,
        [
          opp.id,
          user.uid,
          opp.title.slice(0, 200),
          (opp.benefits || '').slice(0, 2000),
          JSON.stringify(reqs),
          JSON.stringify(completedReqs),
          (opp.applicationUrl || '').slice(0, 1000),
          deadlineIso,
          status,
        ]
      );

      if (status === 'applied') {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND cancelled_at IS NULL`,
          [opp.id, user.uid]
        );
      } else if (deadlineChanged) {
        // Changing the deadline deletes all unsent reminders and writes new ones
        await client.query(
          `DELETE FROM scheduled_reminders
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL`,
          [opp.id, user.uid]
        );

        if (deadlineIso && status === 'saved') {
          const schedule = computeReminderSchedule(deadlineIso, userTimezone);
          for (const slot of schedule.upcoming) {
            const remId = `${opp.id}_${slot.kind}`;
            await client.query(
              `INSERT INTO scheduled_reminders
                (id, user_id, opportunity_id, kind, send_at, local_send_date, sent_at, cancelled_at, action_token)
               VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)
               ON CONFLICT (id) DO UPDATE SET
                 send_at = EXCLUDED.send_at,
                 local_send_date = EXCLUDED.local_send_date,
                 sent_at = NULL,
                 cancelled_at = EXCLUDED.cancelled_at,
                 updated_at = NOW()`,
              [
                remId,
                user.uid,
                opp.id,
                slot.kind,
                slot.sendAtIso,
                slot.localDate,
                remindersEnabled ? null : new Date().toISOString(),
                generateToken(),
              ]
            );
          }
        }
      } else if (status === 'saved' && remindersEnabled) {
        // Undo applied -> restore unsent future reminders
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NULL, updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND send_at > NOW()`,
          [opp.id, user.uid]
        );
      }

      await client.query('COMMIT');
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }

    await client.query('COMMIT');
    return { status: 400, payload: { ok: false, message: 'Unsupported sync action.' } };
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const msg = describeRemindersDbError(err);
    console.warn('[reminders] Sync skipped due to DB error:', msg);
    return {
      status: 200,
      payload: { ok: false, dbConfigured: true, dbReachable: false, message: msg },
    };
  } finally {
    client?.release();
  }
}

export async function handleGetAppliedUpdates(
  user: VerifiedFirebaseUser
): Promise<{ status: number; payload: Record<string, unknown> }> {
  if (!isRemindersDbConfigured()) {
    return {
      status: 200,
      payload: { ok: true, dbConfigured: false, appliedOpportunityIds: [] },
    };
  }
  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        appliedOpportunityIds: [],
        message: configError || 'Invalid REMINDERS_DATABASE_URL.',
      },
    };
  }

  try {
    await ensureRemindersSchema(pool);
    const oppRes = await pool.query<{ opportunity_id: string }>(
      `SELECT opportunity_id FROM reminder_opportunities WHERE user_id = $1 AND status = 'applied'`,
      [user.uid]
    );
    const userRes = await pool.query<{ reminders_enabled: boolean }>(
      `SELECT reminders_enabled FROM reminder_users WHERE user_id = $1`,
      [user.uid]
    );
    return {
      status: 200,
      payload: {
        ok: true,
        dbConfigured: true,
        dbReachable: true,
        appliedOpportunityIds: oppRes.rows.map((r) => r.opportunity_id),
        remindersEnabled: userRes.rows[0]?.reminders_enabled,
      },
    };
  } catch (err) {
    const msg = describeRemindersDbError(err);
    console.warn('[reminders] Applied-updates check skipped due to DB error:', msg);
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        appliedOpportunityIds: [],
        message: msg,
      },
    };
  }
}

interface DueRow {
  id: string;
  user_id: string;
  opportunity_id: string;
  kind: string;
  send_at: Date;
  action_token: string;
  email: string;
  first_name: string;
  timezone: string;
  unsubscribe_token: string;
  title: string;
  benefits: string;
  requirements: string[];
  completed_requirements: string[];
  application_url: string;
  deadline_at: Date | null;
  prior_sent_count: string;
}

export async function handleSendDueReminders(
  cronSecretHeader: string | undefined,
  requestOrigin?: string
): Promise<{ status: number; payload: Record<string, unknown> }> {
  if (!isCronSecretMatch(cronSecretHeader, process.env.CRON_SECRET)) {
    return { status: 401, payload: { ok: false, message: 'Unauthorized cron secret.' } };
  }

  if (!getGmailSmtpConfig()) {
    return {
      status: 503,
      payload: { ok: false, message: getMissingGmailConfigMessage() },
    };
  }

  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    return {
      status: 503,
      payload: {
        ok: false,
        message: configError || 'REMINDERS_DATABASE_URL is not configured.',
      },
    };
  }

  const appBaseUrl = resolveAppBaseUrl(requestOrigin);
  let client: PoolClient | null = null;

  let emailsSent = 0;
  let remindersMarkedSent = 0;
  const failures: Array<{ userId: string; error: string }> = [];

  try {
    await ensureRemindersSchema(pool);
    client = await pool.connect();
    await client.query('BEGIN');

    // Lock eligible due rows inside a transaction so concurrent cron runs never send duplicates
    const dueRes = await client.query<DueRow>(
      `SELECT
         sr.id,
         sr.user_id,
         sr.opportunity_id,
         sr.kind,
         sr.send_at,
         sr.action_token,
         u.email,
         u.first_name,
         u.timezone,
         u.unsubscribe_token,
         o.title,
         o.benefits,
         o.requirements,
         o.completed_requirements,
         o.application_url,
         o.deadline_at,
         (
           SELECT COUNT(*)::text
           FROM scheduled_reminders sr_prev
           WHERE sr_prev.opportunity_id = o.opportunity_id
             AND sr_prev.sent_at IS NOT NULL
         ) AS prior_sent_count
       FROM scheduled_reminders sr
       JOIN reminder_users u ON u.user_id = sr.user_id
       JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
       WHERE sr.send_at <= NOW()
         AND sr.sent_at IS NULL
         AND sr.cancelled_at IS NULL
         AND u.reminders_enabled = TRUE
         AND o.status = 'saved'
         AND (o.deadline_at IS NULL OR o.deadline_at > NOW())
       ORDER BY o.deadline_at ASC NULLS LAST, sr.send_at ASC
       FOR UPDATE OF sr SKIP LOCKED`
    );

    const byUser = new Map<string, DueRow[]>();
    for (const row of dueRes.rows) {
      const list = byUser.get(row.user_id) || [];
      list.push(row);
      byUser.set(row.user_id, list);
    }

    for (const [userId, userRows] of byUser.entries()) {
      const tz = resolveValidTimezone(userRows[0].timezone, 'Africa/Lagos');
      const localToday = DateTime.now().setZone(tz).toISODate() || DateTime.utc().toISODate()!;

      // Never more than one email per user per day
      const alreadyToday = await client.query(
        'SELECT 1 FROM reminder_daily_sends WHERE user_id = $1 AND local_date = $2',
        [userId, localToday]
      );
      if (alreadyToday.rows.length > 0) {
        continue;
      }

      // Deduplicate by opportunity (soonest deadline first) if multiple slots for same opp are due
      const oppMap = new Map<string, DueRow>();
      const allRowIds = userRows.map((r) => r.id);
      for (const r of userRows) {
        if (!oppMap.has(r.opportunity_id)) {
          oppMap.set(r.opportunity_id, r);
        }
      }

      const emailItems: EmailOpportunityItem[] = Array.from(oppMap.values())
        .sort((a, b) => {
          const ta = a.deadline_at ? a.deadline_at.getTime() : Number.MAX_SAFE_INTEGER;
          const tb = b.deadline_at ? b.deadline_at.getTime() : Number.MAX_SAFE_INTEGER;
          return ta - tb;
        })
        .map((row) => ({
          opportunityId: row.opportunity_id,
          title: row.title,
          benefits: row.benefits || '',
          requirements: Array.isArray(row.requirements) ? row.requirements : [],
          completedRequirements: Array.isArray(row.completed_requirements)
            ? row.completed_requirements
            : [],
          isFirstEmailForOpportunity: Number(row.prior_sent_count || '0') === 0,
          applicationUrl: row.application_url || '',
          deadlineAtIso: row.deadline_at ? row.deadline_at.toISOString() : null,
          actionToken: row.action_token,
        }));

      const built = buildReminderEmail({
        firstName: userRows[0].first_name,
        timezone: tz,
        items: emailItems,
        appBaseUrl,
        unsubscribeToken: userRows[0].unsubscribe_token,
      });

      const sendResult = await sendEmailViaGmail({
        to: userRows[0].email,
        subject: built.subject,
        html: built.html,
        text: built.text,
      });

      const distinctOppIds = Array.from(oppMap.keys());
      const distinctTitles = Array.from(oppMap.values()).map((r) => r.title);
      const attemptId = `att_${Date.now()}_${generateToken().slice(0, 8)}`;

      if (!sendResult.ok) {
        failures.push({ userId, error: sendResult.message });
        await client.query(
          `UPDATE scheduled_reminders
           SET failed_at = NOW(), last_error = $1, updated_at = NOW()
           WHERE id = ANY($2::text[])`,
          [sendResult.message.slice(0, 1000), allRowIds]
        );
        await client.query(
          `INSERT INTO reminder_attempts
            (id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, 'failed', $7, NOW())`,
          [
            attemptId,
            userId,
            userRows[0].email.slice(0, 200),
            JSON.stringify(distinctOppIds),
            JSON.stringify(allRowIds),
            JSON.stringify(distinctTitles),
            sendResult.message.slice(0, 1000),
          ]
        );
        if (sendResult.isAuthError) {
          await client.query('COMMIT');
          return {
            status: 502,
            payload: {
              ok: false,
              message: sendResult.message,
              emailsSent,
              remindersMarkedSent,
              failures,
            },
          };
        }
        continue;
      }

      await client.query(
        `INSERT INTO reminder_daily_sends (user_id, local_date, sent_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (user_id, local_date) DO NOTHING`,
        [userId, localToday]
      );

      await client.query(
        `UPDATE scheduled_reminders
         SET sent_at = NOW(), failed_at = NULL, last_error = NULL, updated_at = NOW()
         WHERE id = ANY($1::text[])`,
        [allRowIds]
      );

      await client.query(
        `INSERT INTO reminder_attempts
          (id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, 'sent', NULL, NOW())`,
        [
          attemptId,
          userId,
          userRows[0].email.slice(0, 200),
          JSON.stringify(distinctOppIds),
          JSON.stringify(allRowIds),
          JSON.stringify(distinctTitles),
        ]
      );

      emailsSent += 1;
      remindersMarkedSent += allRowIds.length;
    }

    await client.query('COMMIT');
    return {
      status: 200,
      payload: {
        ok: true,
        emailsSent,
        remindersMarkedSent,
        failures,
      },
    };
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const msg = describeRemindersDbError(err);
    return { status: 503, payload: { ok: false, message: msg } };
  } finally {
    client?.release();
  }
}

export async function isUserAdminInFirestore(
  idToken: string | undefined,
  uid: string
): Promise<boolean> {
  if (!idToken || !uid) return false;
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) return false;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      fields?: {
        is_admin?: { booleanValue?: boolean };
      };
    };
    return data.fields?.is_admin?.booleanValue === true;
  } catch {
    return false;
  }
}

export function validateTestReminderAccess(params: {
  isAdmin: boolean;
  userEmail: string | null;
  requestedToEmail?: string;
}): { ok: true; recipientEmail: string } | { ok: false; status: number; message: string } {
  if (!params.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: 'Only admin accounts can send test reminders.',
    };
  }
  const ownEmail = (params.userEmail || '').trim();
  if (!isValidRecipientEmail(ownEmail)) {
    return {
      ok: false,
      status: 400,
      message: 'Your signed-in account does not have a valid email address.',
    };
  }
  const requested = (params.requestedToEmail || '').trim();
  if (requested && requested.toLowerCase() !== ownEmail.toLowerCase()) {
    return {
      ok: false,
      status: 403,
      message: 'Test reminders can only be sent to your own signed-in email address.',
    };
  }
  return { ok: true, recipientEmail: ownEmail };
}

export async function handleSendTestReminder(
  user: VerifiedFirebaseUser,
  body: {
    opportunityId?: string;
    toEmail?: string;
    user?: SyncUserPayload;
    opportunity?: SyncOpportunityPayload;
  },
  requestOrigin?: string,
  idToken?: string
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const isAdmin = await isUserAdminInFirestore(idToken, user.uid);
  const access = validateTestReminderAccess({
    isAdmin,
    userEmail: user.email,
    requestedToEmail: body.toEmail,
  });
  if (!access.ok) {
    return {
      status: access.status,
      payload: {
        ok: false,
        message: access.message,
      },
    };
  }

  if (!getGmailSmtpConfig()) {
    return {
      status: 503,
      payload: {
        ok: false,
        message: getMissingGmailConfigMessage(),
      },
    };
  }

  const recipientEmail = access.recipientEmail;

  if (isTestEmailRateLimited(user.uid)) {
    return {
      status: 429,
      payload: {
        ok: false,
        message: 'Too many test emails sent. Wait a minute and try again.',
      },
    };
  }

  const oppId = (body.opportunityId || body.opportunity?.id || '').trim();
  if (!oppId) {
    return { status: 400, payload: { ok: false, message: 'Missing opportunityId.' } };
  }

  const appBaseUrl = resolveAppBaseUrl(requestOrigin);

  const sendWithoutDb = async (opportunity: SyncOpportunityPayload) => {
    const tz = resolveValidTimezone(body.user?.timezone, 'Africa/Lagos');
    const firstName = (
      body.user?.firstName ||
      user.displayName?.split(/\s+/)[0] ||
      user.email?.split('@')[0] ||
      'Friend'
    ).trim();
    const built = buildReminderEmail({
      firstName,
      timezone: tz,
      items: [
        {
          opportunityId: opportunity.id || oppId,
          title: opportunity.title,
          benefits: opportunity.benefits || '',
          requirements: Array.isArray(opportunity.requirements) ? opportunity.requirements : [],
          completedRequirements: Array.isArray(opportunity.completedRequirements)
            ? opportunity.completedRequirements
            : [],
          isFirstEmailForOpportunity: true,
          applicationUrl: opportunity.applicationUrl || '',
          deadlineAtIso: opportunity.deadlineAt || null,
          actionToken: generateToken(),
        },
      ],
      appBaseUrl,
      unsubscribeToken: generateToken(),
    });

    const sendResult = await sendEmailViaGmail({
      to: recipientEmail,
      subject: built.subject,
      html: built.html,
      text: built.text,
    });

    if (!sendResult.ok) {
      return {
        status: sendResult.status,
        payload: {
          ok: false,
          isAuthError: sendResult.isAuthError,
          message: sendResult.message,
        },
      };
    }

    return {
      status: 200,
      payload: {
        ok: true,
        sentTo: recipientEmail,
        subject: built.subject,
      },
    };
  };

  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    if (body.opportunity) {
      return sendWithoutDb(body.opportunity);
    }
    return {
      status: 503,
      payload: {
        ok: false,
        message:
          configError ||
          'Reminders database is not connected yet — add REMINDERS_DATABASE_URL in Secrets.',
      },
    };
  }

  let dbReachable = true;
  if (body.opportunity) {
    const syncRes = await handleSyncReminders(user, {
      action: 'sync_opportunity',
      user: body.user,
      opportunity: body.opportunity,
    });
    if (syncRes.payload.ok === false && syncRes.payload.dbReachable === false) {
      dbReachable = false;
    }
  }

  if (!dbReachable && body.opportunity) {
    return sendWithoutDb(body.opportunity);
  }

  let client: PoolClient | null = null;

  try {
    await ensureRemindersSchema(pool);
    client = await pool.connect();
    await client.query('BEGIN');

    const userRowRes = await client.query<{
      email: string;
      first_name: string;
      timezone: string;
      unsubscribe_token: string;
    }>(
      'SELECT email, first_name, timezone, unsubscribe_token FROM reminder_users WHERE user_id = $1',
      [user.uid]
    );
    const oppRowRes = await client.query<{
      opportunity_id: string;
      title: string;
      benefits: string;
      requirements: string[];
      completed_requirements: string[];
      application_url: string;
      deadline_at: Date | null;
    }>(
      'SELECT opportunity_id, title, benefits, requirements, completed_requirements, application_url, deadline_at FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2',
      [oppId, user.uid]
    );

    if (userRowRes.rows.length === 0 || oppRowRes.rows.length === 0) {
      await client.query('ROLLBACK');
      if (body.opportunity) {
        return sendWithoutDb(body.opportunity);
      }
      return { status: 404, payload: { ok: false, message: 'Opportunity not found for reminder.' } };
    }

    const userRow = userRowRes.rows[0];
    const oppRow = oppRowRes.rows[0];

    const nextRemRes = await client.query<{ id: string; kind: string; action_token: string }>(
      `SELECT id, kind, action_token
       FROM scheduled_reminders
       WHERE opportunity_id = $1
         AND user_id = $2
         AND sent_at IS NULL
         AND cancelled_at IS NULL
       ORDER BY send_at ASC
       LIMIT 1
       FOR UPDATE`,
      [oppId, user.uid]
    );

    const priorRes = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM scheduled_reminders WHERE opportunity_id = $1 AND sent_at IS NOT NULL',
      [oppId]
    );
    const isFirst = Number(priorRes.rows[0]?.count || '0') === 0;

    let actionToken = nextRemRes.rows[0]?.action_token;
    let targetReminderId: string | null = nextRemRes.rows[0]?.id || null;

    if (!actionToken) {
      // If no upcoming slot remains (e.g. closing today), create a one-off sent record so the "I've already applied" link still works
      actionToken = generateToken();
      const adhocId = `${oppId}_test_${Date.now()}`;
      await client.query(
        `INSERT INTO scheduled_reminders
          (id, user_id, opportunity_id, kind, send_at, local_send_date, sent_at, cancelled_at, action_token)
         VALUES ($1, $2, $3, 'day_of', NOW(), $4, NULL, NULL, $5)`,
        [
          adhocId,
          user.uid,
          oppId,
          DateTime.now().setZone(resolveValidTimezone(userRow.timezone)).toISODate() || '2026-12-16',
          actionToken,
        ]
      );
      targetReminderId = adhocId;
    }

    const built = buildReminderEmail({
      firstName: userRow.first_name,
      timezone: userRow.timezone,
      items: [
        {
          opportunityId: oppRow.opportunity_id,
          title: oppRow.title,
          benefits: oppRow.benefits || '',
          requirements: Array.isArray(oppRow.requirements) ? oppRow.requirements : [],
          completedRequirements: Array.isArray(oppRow.completed_requirements)
            ? oppRow.completed_requirements
            : [],
          isFirstEmailForOpportunity: isFirst,
          applicationUrl: oppRow.application_url || '',
          deadlineAtIso: oppRow.deadline_at ? oppRow.deadline_at.toISOString() : null,
          actionToken,
        },
      ],
      appBaseUrl,
      unsubscribeToken: userRow.unsubscribe_token,
    });

    const sendResult = await sendEmailViaGmail({
      to: recipientEmail,
      subject: built.subject,
      html: built.html,
      text: built.text,
    });

    if (!sendResult.ok) {
      await client.query('ROLLBACK');
      return {
        status: sendResult.status,
        payload: {
          ok: false,
          isAuthError: sendResult.isAuthError,
          message: sendResult.message,
        },
      };
    }

    // Only consume the scheduled reminder when sending to the account owner's own address
    if (targetReminderId && recipientEmail.toLowerCase() === userRow.email.toLowerCase()) {
      await client.query(
        'UPDATE scheduled_reminders SET sent_at = NOW(), updated_at = NOW() WHERE id = $1',
        [targetReminderId]
      );
    }

    await client.query('COMMIT');
    return {
      status: 200,
      payload: {
        ok: true,
        sentTo: recipientEmail,
        subject: built.subject,
      },
    };
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    if (body.opportunity) {
      return sendWithoutDb(body.opportunity);
    }
    const msg = describeRemindersDbError(err);
    return { status: 503, payload: { ok: false, message: msg } };
  } finally {
    client?.release();
  }
}

export async function handleAppliedByToken(
  token: string,
  requestOrigin?: string
): Promise<{ status: number; html: string }> {
  const appUrl = resolveAppBaseUrl(requestOrigin);
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
    return {
      status: 400,
      html: buildActionPageHtml({
        title: 'Invalid link',
        message: 'This reminder link is invalid or incomplete.',
        appUrl,
      }),
    };
  }

  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    return {
      status: 503,
      html: buildActionPageHtml({
        title: 'Reminders unavailable',
        message: configError || 'The reminders database is not connected yet.',
        appUrl,
      }),
    };
  }

  let client: PoolClient | null = null;

  try {
    await ensureRemindersSchema(pool);
    client = await pool.connect();
    await client.query('BEGIN');
    const found = await client.query<{
      opportunity_id: string;
      user_id: string;
      title: string;
    }>(
      `SELECT sr.opportunity_id, sr.user_id, o.title
       FROM scheduled_reminders sr
       JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
       WHERE sr.action_token = $1
       LIMIT 1`,
      [token]
    );

    if (found.rows.length === 0) {
      await client.query('ROLLBACK');
      return {
        status: 404,
        html: buildActionPageHtml({
          title: 'Link expired',
          message: 'We could not find that reminder anymore — it may have already been removed.',
          appUrl,
        }),
      };
    }

    const { opportunity_id, user_id, title } = found.rows[0];
    await client.query(
      `UPDATE reminder_opportunities
       SET status = 'applied', updated_at = NOW()
       WHERE opportunity_id = $1 AND user_id = $2`,
      [opportunity_id, user_id]
    );
    await client.query(
      `UPDATE scheduled_reminders
       SET cancelled_at = NOW(), updated_at = NOW()
       WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND cancelled_at IS NULL`,
      [opportunity_id, user_id]
    );
    await client.query('COMMIT');

    return {
      status: 200,
      html: buildActionPageHtml({
        title: "Marked as applied!",
        message: `Nice work. We stopped all remaining reminders for "${title}".`,
        appUrl,
      }),
    };
  } catch {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    return {
      status: 503,
      html: buildActionPageHtml({
        title: 'Something went wrong',
        message: 'Could not update your reminder right now. Please try again in the app.',
        appUrl,
      }),
    };
  } finally {
    client?.release();
  }
}

export async function handleUnsubscribeByToken(
  token: string,
  requestOrigin?: string
): Promise<{ status: number; html: string }> {
  const appUrl = resolveAppBaseUrl(requestOrigin);
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
    return {
      status: 400,
      html: buildActionPageHtml({
        title: 'Invalid unsubscribe link',
        message: 'This unsubscribe link is invalid or incomplete.',
        appUrl,
      }),
    };
  }

  const { pool, error: configError } = getRemindersPoolResult();
  if (!pool) {
    return {
      status: 503,
      html: buildActionPageHtml({
        title: 'Reminders unavailable',
        message: configError || 'The reminders database is not connected yet.',
        appUrl,
      }),
    };
  }

  let client: PoolClient | null = null;

  try {
    await ensureRemindersSchema(pool);
    client = await pool.connect();
    await client.query('BEGIN');
    const res = await client.query<{ user_id: string }>(
      `UPDATE reminder_users
       SET reminders_enabled = FALSE, updated_at = NOW()
       WHERE unsubscribe_token = $1
       RETURNING user_id`,
      [token]
    );

    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return {
        status: 404,
        html: buildActionPageHtml({
          title: 'Link not found',
          message: 'We could not find an account matching this unsubscribe link.',
          appUrl,
        }),
      };
    }

    await client.query(
      `UPDATE scheduled_reminders
       SET cancelled_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND sent_at IS NULL AND cancelled_at IS NULL`,
      [res.rows[0].user_id]
    );
    await client.query('COMMIT');

    return {
      status: 200,
      html: buildActionPageHtml({
        title: 'Unsubscribed from reminders',
        message: 'We turned off email reminders and cancelled all upcoming ones. You can turn them back on anytime in your Profile.',
        appUrl,
      }),
    };
  } catch {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    return {
      status: 503,
      html: buildActionPageHtml({
        title: 'Something went wrong',
        message: 'Could not update your reminder settings right now. Try again in your Profile.',
        appUrl,
      }),
    };
  } finally {
    client?.release();
  }
}
