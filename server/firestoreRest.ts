import { getFirebaseConfig } from './authVerify.ts';
import type { FeedbackStatus } from '../src/types.ts';

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDocument {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

export function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if (typeof val.stringValue === 'string') return val.stringValue;
  if (typeof val.booleanValue === 'boolean') return val.booleanValue;
  if (typeof val.integerValue === 'string') {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? n : val.integerValue;
  }
  if (typeof val.doubleValue === 'number') return val.doubleValue;
  if (typeof val.timestampValue === 'string') return val.timestampValue;
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map((item) => decodeFirestoreValue(item));
  }
  if (val.mapValue) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDocument(doc: FirestoreRestDocument): Record<string, unknown> & { id: string } {
  const parts = doc.name.split('/');
  const id = parts[parts.length - 1] || '';
  const result: Record<string, unknown> & { id: string } = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    result[k] = decodeFirestoreValue(v);
  }
  if (!result.createdAt && doc.createTime) {
    result.createdAt = doc.createTime;
  }
  if (!result.updatedAt && doc.updateTime) {
    result.updatedAt = doc.updateTime;
  }
  return result;
}

export async function listFirestoreCollection(
  collectionName: string,
  idToken: string,
  maxDocs = 3000
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const cfg = getFirebaseConfig();
  if (!cfg?.projectId || !cfg.firestoreDatabaseId) {
    throw new Error('Firebase project configuration is missing.');
  }

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}`;
  const docs: Array<Record<string, unknown> & { id: string }> = [];
  let pageToken: string | undefined;

  while (docs.length < maxDocs) {
    const url = new URL(base);
    url.searchParams.set('pageSize', '300');
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(
        `Firestore REST list failed (${collectionName}, HTTP ${res.status}): ${errText.slice(0, 200)}`
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as {
      documents?: FirestoreRestDocument[];
      nextPageToken?: string;
    };

    for (const d of data.documents || []) {
      docs.push(decodeFirestoreDocument(d));
    }

    if (!data.nextPageToken || (data.documents || []).length === 0) {
      break;
    }
    pageToken = data.nextPageToken;
  }

  return docs;
}

export async function updateFeedbackDocViaRest(params: {
  idToken: string;
  feedbackId: string;
  status: FeedbackStatus;
  adminNote: string | null;
}): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const cfg = getFirebaseConfig();
  if (!cfg?.projectId || !cfg.firestoreDatabaseId) {
    return { ok: false, status: 500, message: 'Firebase configuration is missing.' };
  }

  const docName = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/feedback/${params.feedbackId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:commit`;

  const fields: Record<string, unknown> = {
    status: { stringValue: params.status },
    adminNote:
      params.adminNote && params.adminNote.trim()
        ? { stringValue: params.adminNote.trim().slice(0, 2000) }
        : { nullValue: null },
  };

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.idToken}`,
    },
    body: JSON.stringify({
      writes: [
        {
          currentDocument: { exists: true },
          updateMask: { fieldPaths: ['status', 'adminNote'] },
          update: {
            name: docName,
            fields,
          },
          updateTransforms: [
            {
              fieldPath: 'updatedAt',
              setToServerValue: 'REQUEST_TIME',
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      status: res.status === 404 ? 404 : res.status === 403 ? 403 : 502,
      message: `Could not update feedback (${res.status}): ${errText.slice(0, 160)}`,
    };
  }

  return { ok: true };
}
