import fs from 'node:fs';
import path from 'node:path';

export interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

let cachedFbConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedFbConfig) return cachedFbConfig;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    cachedFbConfig = JSON.parse(raw) as FirebaseAppletConfig;
    return cachedFbConfig;
  } catch {
    return null;
  }
}

export type AdminCheckReason =
  | 'no_token'
  | 'invalid_token'
  | 'document_not_found'
  | 'is_admin_missing_or_false'
  | 'firestore_permission_denied'
  | 'server_error';

export type VerifyTokenDetailedResult =
  | { ok: true; user: VerifiedFirebaseUser }
  | { ok: false; status: 401 | 500; reason: 'no_token' | 'invalid_token' | 'server_error'; message: string };

export async function verifyFirebaseUserDetailed(
  idToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifyTokenDetailedResult> {
  if (!idToken) {
    return { ok: false, status: 401, reason: 'no_token', message: 'No ID token provided.' };
  }
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.apiKey) {
    return {
      ok: false,
      status: 500,
      reason: 'server_error',
      message: 'Firebase server configuration is missing.',
    };
  }
  try {
    const res = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const detail = errBody.error?.message || `HTTP ${res.status}`;
      if (res.status >= 500) {
        return {
          ok: false,
          status: 500,
          reason: 'server_error',
          message: `Firebase token verification error (${detail}).`,
        };
      }
      return {
        ok: false,
        status: 401,
        reason: 'invalid_token',
        message: `Firebase ID token could not be verified (${detail}).`,
      };
    }
    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const u = data.users?.[0];
    if (!u?.localId) {
      return {
        ok: false,
        status: 401,
        reason: 'invalid_token',
        message: 'Firebase ID token did not return a user record.',
      };
    }
    return {
      ok: true,
      user: {
        uid: u.localId,
        email: u.email ?? null,
        emailVerified: Boolean(u.emailVerified),
        displayName: u.displayName ?? null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      reason: 'server_error',
      message:
        err instanceof Error && err.message
          ? `Token verification request failed: ${err.message}`
          : 'Token verification request failed.',
    };
  }
}

export async function verifyFirebaseUser(idToken: string): Promise<VerifiedFirebaseUser | null> {
  const res = await verifyFirebaseUserDetailed(idToken);
  return res.ok ? res.user : null;
}

export type FirestoreAdminDocResult =
  | { ok: true }
  | { ok: false; status: 401 | 403 | 500; reason: AdminCheckReason; message: string };

export async function checkUserAdminInFirestore(
  idToken: string | undefined,
  uid: string,
  fetchImpl: typeof fetch = fetch
): Promise<FirestoreAdminDocResult> {
  if (!idToken) {
    return { ok: false, status: 401, reason: 'no_token', message: 'No ID token provided.' };
  }
  if (!uid) {
    return { ok: false, status: 401, reason: 'invalid_token', message: 'Missing user ID.' };
  }
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) {
    return {
      ok: false,
      status: 500,
      reason: 'server_error',
      message: 'Firebase project or database configuration is missing.',
    };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (res.status === 404) {
      return {
        ok: false,
        status: 403,
        reason: 'document_not_found',
        message: `User document users/${uid} was not found.`,
      };
    }
    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        reason: 'invalid_token',
        message: 'Firestore rejected the Firebase ID token (HTTP 401).',
      };
    }
    if (res.status === 403) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: 403,
        reason: 'firestore_permission_denied',
        message: `Firestore denied reading users/${uid} (HTTP 403)${errText ? `: ${errText.slice(0, 140)}` : '.'}`,
      };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: 500,
        reason: 'server_error',
        message: `Firestore error while reading users/${uid} (HTTP ${res.status})${errText ? `: ${errText.slice(0, 140)}` : '.'}`,
      };
    }

    const data = (await res.json()) as {
      fields?: {
        is_admin?: { booleanValue?: unknown } & Record<string, unknown>;
      };
    };
    const isAdminField = data.fields?.is_admin;
    if (!isAdminField) {
      return {
        ok: false,
        status: 403,
        reason: 'is_admin_missing_or_false',
        message: `User document users/${uid} does not have an is_admin field.`,
      };
    }
    if (isAdminField.booleanValue !== true) {
      const state =
        isAdminField.booleanValue === false
          ? 'is_admin is false'
          : 'is_admin is not boolean true';
      return {
        ok: false,
        status: 403,
        reason: 'is_admin_missing_or_false',
        message: `User document users/${uid}: ${state}.`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      reason: 'server_error',
      message:
        err instanceof Error && err.message
          ? `Could not read users/${uid} from Firestore: ${err.message}`
          : `Could not read users/${uid} from Firestore.`,
    };
  }
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

