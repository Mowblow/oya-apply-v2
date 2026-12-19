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
  loggedByServer?: boolean;
}
