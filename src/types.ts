export type OpportunityCategory =
  | 'scholarship'
  | 'internship'
  | 'job'
  | 'grant'
  | 'fellowship'
  | 'other';

export type DeadlineConfidence = 'high' | 'low' | 'none';
export type SourceType = 'text' | 'link' | 'screenshot';
export type OpportunityStatus = 'saved' | 'applied' | 'closed';
export type ReminderKind = 'next_day' | 'halfway' | '7d' | '2d' | 'day_of';

export interface UserProfile {
  userId: string;
  fullName: string;
  firstName?: string;
  email: string;
  timezone: string;
  remindersEnabled: boolean;
  onboarded?: boolean;
  nationality?: string;
  countryOfResidence?: string;
  educationLevel?: string;
  institution?: string;
  course?: string;
  level?: string;
  cgpa?: string;
  cgpaScale?: '5.0' | '4.0' | string;
  graduationYear?: string;
  is_admin?: boolean;
  lastActiveAt?: string | null;
}

export type EligibilityOverrideValue = 'meets' | 'does_not_meet';

export interface Opportunity {
  id: string;
  userId: string;
  title: string;
  category: OpportunityCategory;
  organisation: string;
  deadlineAt: string | null; // UTC ISO string
  deadlineSourceText: string;
  deadlineConfidence: DeadlineConfidence;
  opensAt: string | null;
  benefits: string;
  eligibility?: string[]; // Who can apply (location/nationality, education level/year, field, experience, grades, age; max 6)
  eligibilityOverrides?: Record<string, EligibilityOverrideValue>; // Keyed by safe rule hash
  skills?: string[]; // Compact skills/tools list for jobs and internships
  requirements: string[]; // What you need (documents, essays, forms, fees, interviews)
  completedRequirements?: string[];
  applicationUrl: string;
  sourceType: SourceType;
  rawInput: string;
  status: OpportunityStatus;
  appliedAt: string | null; // UTC ISO string
  createdAt: string; // UTC ISO string
  updatedAt?: string;
}

export interface Reminder {
  id: string; // opportunityId + '_' + kind
  userId: string;
  opportunityId: string;
  kind: ReminderKind;
  sendAt: string; // UTC ISO string
  sentAt: string | null;
  cancelledAt: string | null;
  actionToken: string;
}

export interface ExtractedDeadline {
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:mm
  timezone: string | null;
  sourceText: string | null;
  confidence: DeadlineConfidence;
  reason: string | null;
}

export interface OtherDateItem {
  label: string;
  date: string;
}

export interface ExtractionResult {
  isOpportunity: boolean;
  title: string;
  category: OpportunityCategory;
  organisation: string | null;
  deadline: ExtractedDeadline;
  opensOn: string | null;
  otherDates: OtherDateItem[];
  benefits: string[];
  eligibility: string[]; // Who can apply (max 6)
  skills?: string[]; // Wanted skills/tools for jobs and internships
  requirements: string[]; // What you need (documents, essays, forms, fees, interviews)
  applicationUrl: string | null;
  missing: string[];
}

export interface ExtractApiResponse {
  ok: boolean;
  fallbackToText?: boolean;
  message?: string;
  error?: string;
  extraction?: ExtractionResult;
  deadlineAtIso?: string | null;
  resolvedTimezone?: string;
  defaultedTime?: boolean;
  provider?: 'groq' | 'gemini';
  model?: string;
  rawResponse?: string;
  durationMs?: number;
  loggedByServer?: boolean;
}

export type FeedbackType = 'bug' | 'complaint' | 'idea' | 'question';
export type FeedbackStatus = 'new' | 'in_progress' | 'resolved';

export interface FeedbackItem {
  id: string;
  userId: string;
  email: string;
  type: FeedbackType;
  message: string;
  screenshotDataUrl?: string | null;
  canContact: boolean;
  page: string;
  device: string;
  appVersion: string;
  status: FeedbackStatus;
  adminNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewMetrics {
  totalUsers: number;
  newUsersToday: number;
  newUsersThisWeek: number;
  usersWithTwoPlusOpps: number;
  totalOpportunities: number;
  iveAppliedTaps: number;
  readsToday: number;
  readSuccessRate: number | null;
  remindersSentThisWeek: number;
  remindersFailedThisWeek: number;
}

export interface AdminUserRow {
  userId: string;
  fullName: string;
  email: string;
  createdAt: string | null;
  lastActiveAt: string | null;
  opportunitiesCount: number;
  onboarded: boolean;
  remindersEnabled: boolean;
}

export interface AdminAiFailureGroup {
  reason: string;
  count: number;
}

export interface AdminAiProviderBreakdown {
  provider: string;
  model: string;
  total: number;
  succeeded: number;
  failed: number;
  successRate: number | null;
  averageReadTimeMs: number | null;
}

export interface AdminFailedReadItem {
  id: string;
  userId: string;
  inputType: SourceType;
  provider: string;
  model: string;
  error: string;
  createdAt: string;
  rawInput: string | null;
  durationMs: number | null;
}

export interface AdminAiHealthData {
  totalReads: number;
  succeededReads: number;
  failedReadsCount: number;
  successRate: number | null;
  averageReadTimeMs: number | null;
  failuresByReason: AdminAiFailureGroup[];
  providerModelBreakdown: AdminAiProviderBreakdown[];
  failedReads: AdminFailedReadItem[];
}

export type AdminReminderStatus = 'scheduled' | 'sent' | 'failed' | 'cancelled';

export interface AdminReminderItem {
  id: string;
  userId: string;
  userEmail: string;
  opportunityId: string;
  opportunityTitle: string;
  kind: string;
  status: AdminReminderStatus;
  scheduledAt: string;
  timestamp: string;
  error?: string | null;
}

export interface AdminRemindersData {
  dbConfigured: boolean;
  dbReachable: boolean;
  counts: {
    scheduled: number;
    sent: number;
    failed: number;
    cancelled: number;
  };
  items: AdminReminderItem[];
}

export interface AdminDashboardData {
  generatedAt: string;
  timezone: string;
  overview: AdminOverviewMetrics;
  users: AdminUserRow[];
  aiHealth: AdminAiHealthData;
  reminders: AdminRemindersData;
  feedback: FeedbackItem[];
}
