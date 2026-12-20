import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { computeReminderSchedule } from './deadline';
import type {
  EligibilityOverrideValue,
  FeedbackType,
  Opportunity,
  OpportunityCategory,
  OpportunityStatus,
  Reminder,
  ReminderKind,
  SourceType,
  UserProfile,
} from '../types';

function tsToIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

function isoToTs(iso: string | null): Timestamp | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Timestamp.fromDate(d);
}

function randomActionToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function mapOpportunityDoc(id: string, data: DocumentData): Opportunity {
  return {
    id,
    userId: String(data.userId || ''),
    title: String(data.title || 'Untitled opportunity'),
    category: (data.category as OpportunityCategory) || 'other',
    organisation: String(data.organisation || ''),
    deadlineAt: tsToIso(data.deadlineAt),
    deadlineSourceText: String(data.deadlineSourceText || ''),
    deadlineConfidence: data.deadlineConfidence || 'none',
    opensAt: data.opensAt ? String(data.opensAt) : null,
    benefits: String(data.benefits || ''),
    eligibility: Array.isArray(data.eligibility) ? data.eligibility.map(String) : undefined,
    eligibilityOverrides:
      data.eligibilityOverrides && typeof data.eligibilityOverrides === 'object'
        ? Object.fromEntries(
            Object.entries(data.eligibilityOverrides as Record<string, unknown>).filter(
              (entry): entry is [string, EligibilityOverrideValue] =>
                entry[1] === 'meets' || entry[1] === 'does_not_meet'
            )
          )
        : undefined,
    skills: Array.isArray(data.skills) ? data.skills.map(String) : undefined,
    requirements: Array.isArray(data.requirements) ? data.requirements.map(String) : [],
    completedRequirements: Array.isArray(data.completedRequirements)
      ? data.completedRequirements.map(String)
      : [],
    applicationUrl: String(data.applicationUrl || ''),
    sourceType: (data.sourceType as SourceType) || 'text',
    rawInput: String(data.rawInput || ''),
    status: (data.status as OpportunityStatus) || 'saved',
    appliedAt: tsToIso(data.appliedAt),
    createdAt: tsToIso(data.createdAt) || new Date().toISOString(),
    updatedAt: tsToIso(data.updatedAt) || undefined,
  };
}

function mapReminderDoc(id: string, data: DocumentData): Reminder {
  return {
    id,
    userId: String(data.userId || ''),
    opportunityId: String(data.opportunityId || ''),
    kind: (data.kind as ReminderKind) || '1d',
    sendAt: tsToIso(data.sendAt) || new Date().toISOString(),
    sentAt: tsToIso(data.sentAt),
    cancelledAt: tsToIso(data.cancelledAt),
    actionToken: String(data.actionToken || ''),
  };
}

export async function ensureUserProfile(
  user: User,
  preferredFullName?: string
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    const d = snap.data();
    const fullName = String(d.fullName || preferredFullName || user.displayName || 'Student');
    const firstName = d.firstName
      ? String(d.firstName)
      : fullName.trim().split(/\s+/)[0] || '';
    return {
      userId: user.uid,
      fullName,
      firstName,
      email: String(d.email || user.email || ''),
      timezone: String(d.timezone || browserTz),
      remindersEnabled: typeof d.remindersEnabled === 'boolean' ? d.remindersEnabled : true,
      onboarded: d.onboarded === true,
      nationality: d.nationality ? String(d.nationality) : undefined,
      countryOfResidence: d.countryOfResidence ? String(d.countryOfResidence) : undefined,
      educationLevel: d.educationLevel ? String(d.educationLevel) : undefined,
      institution: d.institution ? String(d.institution) : undefined,
      course: d.course ? String(d.course) : undefined,
      level: d.level ? String(d.level) : undefined,
      cgpa: d.cgpa ? String(d.cgpa) : undefined,
      cgpaScale: d.cgpaScale ? String(d.cgpaScale) : undefined,
      graduationYear: d.graduationYear ? String(d.graduationYear) : undefined,
      is_admin: d.is_admin === true,
      lastActiveAt: tsToIso(d.lastActiveAt),
    };
  }

  const initialFullName = (
    preferredFullName ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'Student'
  ).slice(0, 120);
  const initialFirstName = (initialFullName.trim().split(/\s+/)[0] || 'Friend').slice(0, 80);

  const initial: Record<string, unknown> = {
    userId: user.uid,
    fullName: initialFullName,
    firstName: initialFirstName,
    email: (user.email || `${user.uid}@users.oyaapply.local`).slice(0, 200),
    timezone: browserTz.slice(0, 80),
    remindersEnabled: true,
    onboarded: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, initial);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    userId: user.uid,
    fullName: initialFullName,
    firstName: initialFirstName,
    email: String(initial.email),
    timezone: String(initial.timezone),
    remindersEnabled: true,
    onboarded: false,
  };
}

export async function updateUserProfileDoc(
  uid: string,
  updates: Partial<Omit<UserProfile, 'userId'>>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.fullName !== undefined) sanitized.fullName = updates.fullName.trim().slice(0, 120);
  if (updates.firstName !== undefined) sanitized.firstName = updates.firstName.trim().slice(0, 80);
  if (updates.email !== undefined) sanitized.email = updates.email.trim().slice(0, 200);
  if (updates.timezone !== undefined) sanitized.timezone = updates.timezone.trim().slice(0, 80);
  if (updates.remindersEnabled !== undefined) sanitized.remindersEnabled = Boolean(updates.remindersEnabled);
  if (updates.onboarded !== undefined) sanitized.onboarded = Boolean(updates.onboarded);
  if (updates.nationality !== undefined) sanitized.nationality = updates.nationality.trim().slice(0, 80);
  if (updates.countryOfResidence !== undefined) sanitized.countryOfResidence = updates.countryOfResidence.trim().slice(0, 80);
  if (updates.educationLevel !== undefined) sanitized.educationLevel = updates.educationLevel.trim().slice(0, 80);
  if (updates.institution !== undefined) sanitized.institution = updates.institution.trim().slice(0, 160);
  if (updates.course !== undefined) sanitized.course = updates.course.trim().slice(0, 160);
  if (updates.level !== undefined) sanitized.level = updates.level.trim().slice(0, 40);
  if (updates.cgpa !== undefined) sanitized.cgpa = updates.cgpa.trim().slice(0, 20);
  if (updates.cgpaScale !== undefined) sanitized.cgpaScale = String(updates.cgpaScale).trim().slice(0, 10);
  if (updates.graduationYear !== undefined) sanitized.graduationYear = updates.graduationYear.trim().slice(0, 10);

  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function touchUserLastActive(uid: string): Promise<void> {
  const ref = doc(db, 'users', uid);
  await updateDoc(ref, {
    lastActiveAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteUserAccountData(uid: string): Promise<void> {
  try {
    const oppSnap = await getDocs(
      query(collection(db, 'opportunities'), where('userId', '==', uid), limit(500))
    );
    const remSnap = await getDocs(
      query(collection(db, 'reminders'), where('userId', '==', uid), limit(500))
    );

    const allRefs = [
      ...oppSnap.docs.map((d) => d.ref),
      ...remSnap.docs.map((d) => d.ref),
      doc(db, 'users', uid),
    ];

    for (let i = 0; i < allRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const r of allRefs.slice(i, i + 400)) {
        batch.delete(r);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}

export function subscribeOpportunities(
  uid: string,
  onData: (items: Opportunity[]) => void
): Unsubscribe {
  const path = 'opportunities';
  const q = query(
    collection(db, path),
    where('userId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapOpportunityDoc(d.id, d.data()));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeReminders(
  uid: string,
  onData: (items: Reminder[]) => void
): Unsubscribe {
  const path = 'reminders';
  const q = query(
    collection(db, path),
    where('userId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapReminderDoc(d.id, d.data()));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createOpportunityWithReminders(
  uid: string,
  userTimezone: string,
  input: Omit<Opportunity, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'appliedAt'>
): Promise<string> {
  const oppRef = doc(collection(db, 'opportunities'));
  const oppId = oppRef.id;
  const batch = writeBatch(db);

  const sanitizedEligibility = (input.eligibility || [])
    .map((e) => e.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 6);

  const sanitizedSkills = (input.skills || [])
    .map((s) => s.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 25);

  const sanitizedRequirements = input.requirements
    .map((r) => r.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 25);

  const sanitizedOverrides: Record<string, EligibilityOverrideValue> = {};
  if (input.eligibilityOverrides) {
    for (const [k, v] of Object.entries(input.eligibilityOverrides).slice(0, 25)) {
      if (/^[a-zA-Z0-9_]+$/.test(k) && (v === 'meets' || v === 'does_not_meet')) {
        sanitizedOverrides[k] = v;
      }
    }
  }

  batch.set(oppRef, {
    userId: uid,
    title: input.title.trim().slice(0, 200) || 'Untitled opportunity',
    category: input.category,
    organisation: input.organisation.trim().slice(0, 200),
    deadlineAt: isoToTs(input.deadlineAt),
    deadlineSourceText: input.deadlineSourceText.trim().slice(0, 500),
    deadlineConfidence: input.deadlineConfidence,
    opensAt: input.opensAt ? input.opensAt.trim().slice(0, 60) : null,
    benefits: input.benefits.trim().slice(0, 2000),
    eligibility: sanitizedEligibility,
    ...(Object.keys(sanitizedOverrides).length > 0
      ? { eligibilityOverrides: sanitizedOverrides }
      : {}),
    skills: sanitizedSkills,
    requirements: sanitizedRequirements,
    completedRequirements: (input.completedRequirements || [])
      .map((r) => r.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 25),
    applicationUrl: input.applicationUrl.trim().slice(0, 1000),
    sourceType: input.sourceType,
    rawInput: input.rawInput.slice(0, 15000),
    status: input.status,
    appliedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (input.deadlineAt && input.status === 'saved') {
    const schedule = computeReminderSchedule(input.deadlineAt, userTimezone);
    for (const slot of schedule.upcoming) {
      const reminderId = `${oppId}_${slot.kind}`;
      const remRef = doc(db, 'reminders', reminderId);
      batch.set(remRef, {
        userId: uid,
        opportunityId: oppId,
        kind: slot.kind,
        sendAt: Timestamp.fromDate(new Date(slot.sendAtIso)),
        sentAt: null,
        cancelledAt: null,
        actionToken: randomActionToken(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
    return oppId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `opportunities/${oppId}`);
  }
}

export async function updateOpportunityDetails(
  uid: string,
  oppId: string,
  userTimezone: string,
  updates: {
    title: string;
    category: OpportunityCategory;
    organisation: string;
    deadlineAt: string | null;
    deadlineSourceText: string;
    deadlineConfidence: Opportunity['deadlineConfidence'];
    opensAt: string | null;
    benefits: string;
    eligibility: string[];
    skills?: string[];
    requirements: string[];
    applicationUrl: string;
  },
  existingReminders: Reminder[]
): Promise<void> {
  const path = `opportunities/${oppId}`;
  const oppRef = doc(db, 'opportunities', oppId);
  const batch = writeBatch(db);

  batch.update(oppRef, {
    title: updates.title.trim().slice(0, 200) || 'Untitled opportunity',
    category: updates.category,
    organisation: updates.organisation.trim().slice(0, 200),
    deadlineAt: isoToTs(updates.deadlineAt),
    deadlineSourceText: updates.deadlineSourceText.trim().slice(0, 500),
    deadlineConfidence: updates.deadlineConfidence,
    opensAt: updates.opensAt ? updates.opensAt.trim().slice(0, 60) : null,
    benefits: updates.benefits.trim().slice(0, 2000),
    eligibility: updates.eligibility.map((e) => e.trim().slice(0, 300)).filter(Boolean).slice(0, 6),
    skills: (updates.skills || []).map((s) => s.trim().slice(0, 300)).filter(Boolean).slice(0, 25),
    requirements: updates.requirements.map((r) => r.trim().slice(0, 300)).filter(Boolean).slice(0, 25),
    applicationUrl: updates.applicationUrl.trim().slice(0, 1000),
    updatedAt: serverTimestamp(),
  });

  const existingByKind = new Map(
    existingReminders
      .filter((r) => r.opportunityId === oppId)
      .map((r) => [r.kind, r])
  );

  const schedule = computeReminderSchedule(updates.deadlineAt, userTimezone);
  const upcomingKinds = new Set(schedule.upcoming.map((s) => s.kind));

  for (const slot of schedule.upcoming) {
    const reminderId = `${oppId}_${slot.kind}`;
    const remRef = doc(db, 'reminders', reminderId);
    if (existingByKind.has(slot.kind)) {
      batch.update(remRef, {
        sendAt: Timestamp.fromDate(new Date(slot.sendAtIso)),
        cancelledAt: null,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(remRef, {
        userId: uid,
        opportunityId: oppId,
        kind: slot.kind,
        sendAt: Timestamp.fromDate(new Date(slot.sendAtIso)),
        sentAt: null,
        cancelledAt: null,
        actionToken: randomActionToken(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  for (const [kind, rem] of existingByKind.entries()) {
    if (!upcomingKinds.has(kind) && !rem.sentAt) {
      batch.delete(doc(db, 'reminders', rem.id));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOpportunityChecklist(
  oppId: string,
  completedRequirements: string[]
): Promise<void> {
  const path = `opportunities/${oppId}`;
  const oppRef = doc(db, 'opportunities', oppId);
  const sanitized = completedRequirements
    .map((r) => r.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 25);
  try {
    await updateDoc(oppRef, {
      completedRequirements: sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOpportunityEligibilityOverrides(
  oppId: string,
  overrides: Record<string, EligibilityOverrideValue>
): Promise<void> {
  const path = `opportunities/${oppId}`;
  const oppRef = doc(db, 'opportunities', oppId);
  const sanitized: Record<string, EligibilityOverrideValue> = {};
  for (const [k, v] of Object.entries(overrides).slice(0, 25)) {
    if (/^[a-zA-Z0-9_]+$/.test(k) && (v === 'meets' || v === 'does_not_meet')) {
      sanitized[k] = v;
    }
  }
  try {
    await updateDoc(oppRef, {
      eligibilityOverrides: sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleOpportunityApplied(
  oppId: string,
  nextApplied: boolean,
  relatedReminders: Reminder[]
): Promise<void> {
  const path = `opportunities/${oppId}`;
  const oppRef = doc(db, 'opportunities', oppId);
  const batch = writeBatch(db);

  batch.update(oppRef, {
    status: nextApplied ? 'applied' : 'saved',
    appliedAt: nextApplied ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });

  for (const rem of relatedReminders) {
    const remRef = doc(db, 'reminders', rem.id);
    batch.update(remRef, {
      cancelledAt: nextApplied ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOpportunityWithReminders(
  oppId: string,
  relatedReminders: Reminder[]
): Promise<void> {
  const path = `opportunities/${oppId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'opportunities', oppId));
  for (const rem of relatedReminders) {
    batch.delete(doc(db, 'reminders', rem.id));
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logExtractionClientFallback(params: {
  userId: string;
  inputType: SourceType;
  model: string;
  rawResponse: string;
  rawInput?: string;
  durationMs?: number;
  error: string | null;
}): Promise<void> {
  const path = 'extractionLogs';
  try {
    await addDoc(collection(db, path), {
      userId: params.userId,
      inputType: params.inputType,
      model: params.model.slice(0, 100),
      rawResponse: params.rawResponse.slice(0, 19000),
      rawInput: params.rawInput ? params.rawInput.slice(0, 15000) : null,
      durationMs:
        typeof params.durationMs === 'number' && Number.isFinite(params.durationMs)
          ? Math.min(600000, Math.max(0, Math.round(params.durationMs)))
          : null,
      error: params.error ? params.error.slice(0, 1900) : null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createFeedbackDoc(params: {
  userId: string;
  email: string;
  type: FeedbackType;
  message: string;
  screenshotDataUrl?: string | null;
  canContact: boolean;
  page: string;
  device: string;
  appVersion: string;
}): Promise<string> {
  const path = 'feedback';
  try {
    const docRef = await addDoc(collection(db, path), {
      userId: params.userId,
      email: params.email.slice(0, 200),
      type: params.type,
      message: params.message.slice(0, 2000),
      screenshotDataUrl: params.screenshotDataUrl
        ? params.screenshotDataUrl.slice(0, 449999)
        : null,
      canContact: Boolean(params.canContact),
      page: (params.page || '/').slice(0, 200),
      device: (params.device || 'Unknown').slice(0, 300),
      appVersion: (params.appVersion || '1.0.0').slice(0, 40),
      status: 'new',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchOpportunityRemindersOnce(
  uid: string,
  oppId: string
): Promise<Reminder[]> {
  const path = 'reminders';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      where('opportunityId', '==', oppId),
      limit(10)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapReminderDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
