import type { OpportunityStatus, UserProfile } from '../types';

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
  status?: OpportunityStatus;
}

export type SyncRequestPayload =
  | { action: 'sync_user'; user: SyncUserPayload }
  | { action: 'sync_opportunity'; user?: SyncUserPayload; opportunity: SyncOpportunityPayload }
  | {
      action: 'sync_checklist';
      user?: SyncUserPayload;
      opportunityId: string;
      completedRequirements: string[];
    }
  | { action: 'delete_opportunity'; user?: SyncUserPayload; opportunityId: string }
  | { action: 'delete_account' };

export function profileToSyncUser(profile: UserProfile | null): SyncUserPayload | undefined {
  if (!profile) return undefined;
  return {
    email: profile.email,
    firstName: profile.firstName || profile.fullName.split(/\s+/)[0] || 'Friend',
    timezone: profile.timezone,
    remindersEnabled: profile.remindersEnabled,
  };
}

export async function syncRemindersApi(
  idToken: string | null,
  body: SyncRequestPayload
): Promise<void> {
  if (!idToken) return;
  try {
    await fetch('/api/reminders/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    // Non-blocking: Firestore remains primary tracker storage even before Postgres is configured
  }
}

export interface AppliedUpdatesResponse {
  ok: boolean;
  dbConfigured?: boolean;
  appliedOpportunityIds: string[];
  remindersEnabled?: boolean;
}

export async function fetchAppliedUpdatesApi(
  idToken: string | null
): Promise<AppliedUpdatesResponse | null> {
  if (!idToken) return null;
  try {
    const res = await fetch('/api/reminders/applied-updates', {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as AppliedUpdatesResponse;
  } catch {
    return null;
  }
}

export async function sendTestReminderApi(
  idToken: string | null,
  payload: {
    opportunityId: string;
    user?: SyncUserPayload;
    opportunity?: SyncOpportunityPayload;
  }
): Promise<{ ok: boolean; sentTo?: string; subject?: string; message?: string }> {
  if (!idToken) {
    return { ok: false, message: 'Sign in first to send a reminder email.' };
  }
  try {
    const res = await fetch('/api/reminders/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      sentTo?: string;
      subject?: string;
      message?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        message: data?.message || 'Could not send test reminder email right now.',
      };
    }
    return {
      ok: true,
      sentTo: data.sentTo,
      subject: data.subject,
    };
  } catch {
    return { ok: false, message: 'Network error while sending test reminder.' };
  }
}
