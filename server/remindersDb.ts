import { Pool } from 'pg';

let pool: Pool | null = null;
let cachedPoolUrl: string | null = null;
let schemaReadyPromise: Promise<void> | null = null;

export function getRemindersDbUrl(): string | null {
  const raw = (process.env.REMINDERS_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  return raw || null;
}

export function isRemindersDbConfigured(): boolean {
  return getRemindersDbUrl() !== null;
}

export function validateRemindersDbUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'REMINDERS_DATABASE_URL is empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      reason: 'REMINDERS_DATABASE_URL is not a valid postgresql:// connection string.',
    };
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return {
      valid: false,
      reason: `REMINDERS_DATABASE_URL must start with postgresql:// or postgres:// (found ${parsed.protocol}).`,
    };
  }
  if (!parsed.hostname) {
    return {
      valid: false,
      reason: 'REMINDERS_DATABASE_URL is missing a database host.',
    };
  }
  return { valid: true };
}

export function describeRemindersDbError(err: unknown): string {
  const parts: string[] = [];
  if (err && typeof err === 'object') {
    const anyErr = err as { code?: string; message?: string; errors?: unknown[] };
    if (anyErr.code) parts.push(String(anyErr.code));
    if (anyErr.message) parts.push(String(anyErr.message));
    if (Array.isArray(anyErr.errors)) {
      for (const inner of anyErr.errors) {
        if (inner && typeof inner === 'object') {
          const iErr = inner as { code?: string; message?: string };
          if (iErr.code) parts.push(String(iErr.code));
          if (iErr.message) parts.push(String(iErr.message));
        }
      }
    }
  } else if (err) {
    parts.push(String(err));
  }

  const combined = parts.join(' ');
  const lower = combined.toLowerCase();
  if (
    combined.includes('ETIMEDOUT') ||
    combined.includes('ECONNREFUSED') ||
    combined.includes('ENOTFOUND') ||
    lower.includes('connection timeout') ||
    lower.includes('timed out')
  ) {
    return 'Could not reach your reminders Postgres database (connection timed out). In Supabase, use the Session Pooler URI (aws-0-...pooler.supabase.com) instead of the direct db. host or https:// project URL, or use Neon’s connection string.';
  }
  if (combined.includes('password authentication failed') || combined.includes('28P01')) {
    return 'Reminders database rejected the username or password. Double-check REMINDERS_DATABASE_URL in Secrets.';
  }
  return parts.find((p) => p.trim().length > 0) || 'Could not connect to the reminders database.';
}

export function getRemindersPoolResult(): { pool: Pool | null; error?: string } {
  const url = getRemindersDbUrl();
  if (!url) return { pool: null };

  const validation = validateRemindersDbUrl(url);
  if (!validation.valid) {
    return { pool: null, error: validation.reason };
  }

  if (!pool || cachedPoolUrl !== url) {
    if (pool && cachedPoolUrl !== url) {
      void pool.end().catch(() => {});
      schemaReadyPromise = null;
    }
    cachedPoolUrl = url;
    const isLocal =
      url.includes('localhost') ||
      url.includes('127.0.0.1') ||
      url.includes('sslmode=disable');
    const nextPool = new Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 6000,
      idleTimeoutMillis: 30000,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });
    nextPool.on('error', (err) => {
      console.error('[reminders-db] Idle client error:', err.message);
    });
    pool = nextPool;
  }

  return { pool };
}

export function getRemindersPool(): Pool | null {
  return getRemindersPoolResult().pool;
}

export async function ensureRemindersSchema(dbPool: Pool): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS reminder_users (
          user_id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          first_name TEXT NOT NULL DEFAULT 'Friend',
          timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
          reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          unsubscribe_token TEXT NOT NULL UNIQUE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS reminder_opportunities (
          opportunity_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          benefits TEXT NOT NULL DEFAULT '',
          requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
          completed_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
          application_url TEXT NOT NULL DEFAULT '',
          deadline_at TIMESTAMPTZ,
          status TEXT NOT NULL DEFAULT 'saved',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS scheduled_reminders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          opportunity_id TEXT NOT NULL REFERENCES reminder_opportunities(opportunity_id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          send_at TIMESTAMPTZ NOT NULL,
          local_send_date TEXT NOT NULL,
          sent_at TIMESTAMPTZ,
          cancelled_at TIMESTAMPTZ,
          failed_at TIMESTAMPTZ,
          last_error TEXT,
          action_token TEXT NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE scheduled_reminders ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;
        ALTER TABLE scheduled_reminders ADD COLUMN IF NOT EXISTS last_error TEXT;

        CREATE TABLE IF NOT EXISTS reminder_attempts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          recipient_email TEXT NOT NULL DEFAULT '',
          opportunity_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          reminder_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          opportunity_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
          status TEXT NOT NULL,
          error TEXT,
          attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS reminder_daily_sends (
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          local_date TEXT NOT NULL,
          sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, local_date)
        );

        CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_due
          ON scheduled_reminders (send_at)
          WHERE sent_at IS NULL AND cancelled_at IS NULL;

        CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_opp
          ON scheduled_reminders (opportunity_id);

        CREATE INDEX IF NOT EXISTS idx_reminder_attempts_attempted_at
          ON reminder_attempts (attempted_at DESC);
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}
