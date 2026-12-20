import { DateTime } from 'luxon';
import type {
  EligibilityOverrideValue,
  Opportunity,
  OpportunityCategory,
  ReminderKind,
  UserProfile,
} from '../types.ts';

export interface DeadlineBuildInput {
  date: string | null | undefined;
  time: string | null | undefined;
  timezone: string | null | undefined;
  userTimezone: string;
}

export interface DeadlineBuildResult {
  deadlineAtIso: string | null;
  resolvedTimezone: string;
  defaultedTime: boolean;
}

export function resolveValidTimezone(tz: string | null | undefined, fallback = 'Africa/Lagos'): string {
  if (tz && tz.trim()) {
    const candidate = tz.trim();
    const dt = DateTime.now().setZone(candidate);
    if (dt.isValid) return candidate;
  }
  const fb = DateTime.now().setZone(fallback);
  if (fb.isValid) return fallback;
  return 'UTC';
}

/**
 * Normalizes extracted date/time/timezone into a UTC ISO string using luxon.
 * - Missing/invalid date => null
 * - Missing/invalid time => 23:59
 * - Missing/invalid timezone => user's timezone
 */
export function buildDeadlineUtcIso(input: DeadlineBuildInput): DeadlineBuildResult {
  const resolvedTimezone = resolveValidTimezone(input.timezone, resolveValidTimezone(input.userTimezone));

  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim())) {
    return {
      deadlineAtIso: null,
      resolvedTimezone,
      defaultedTime: false,
    };
  }

  const dateStr = input.date.trim();
  let timeStr = '23:59';
  let defaultedTime = true;

  if (input.time && /^\d{1,2}:\d{2}$/.test(input.time.trim())) {
    const [hStr, mStr] = input.time.trim().split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      defaultedTime = false;
    }
  }

  const dt = DateTime.fromISO(`${dateStr}T${timeStr}:00`, { zone: resolvedTimezone });
  if (!dt.isValid) {
    return {
      deadlineAtIso: null,
      resolvedTimezone,
      defaultedTime: false,
    };
  }

  return {
    deadlineAtIso: dt.toUTC().toISO(),
    resolvedTimezone,
    defaultedTime,
  };
}

export interface ScheduledReminderSlot {
  kind: ReminderKind;
  sendAtIso: string;
  localDate: string; // YYYY-MM-DD in user's timezone
  localLabel: string;
  passed: boolean;
}

const KIND_PRIORITY: Record<ReminderKind, number> = {
  day_of: 5,
  '2d': 4,
  '7d': 3,
  halfway: 2,
  next_day: 1,
};

const KIND_LABEL: Record<ReminderKind, string> = {
  next_day: 'next morning',
  halfway: 'halfway',
  '7d': '7-day',
  '2d': '2-day',
  day_of: 'day-of',
};

export function computeReminderSchedule(
  deadlineAtIso: string | null,
  userTimezone: string,
  nowIso?: string
): {
  upcoming: ScheduledReminderSlot[];
  passedLabels: string[];
  closesToday: boolean;
  isClosed: boolean;
  summaryText: string;
} {
  if (!deadlineAtIso) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: false,
      summaryText: 'No reminders scheduled until a deadline is added.',
    };
  }

  const tz = resolveValidTimezone(userTimezone);
  const deadlineDt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(tz);
  const nowDt = nowIso
    ? DateTime.fromISO(nowIso, { zone: 'utc' }).setZone(tz)
    : DateTime.now().setZone(tz);

  if (!deadlineDt.isValid) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: false,
      summaryText: 'Invalid deadline date.',
    };
  }

  if (deadlineDt <= nowDt) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: true,
      summaryText: 'This deadline has already passed.',
    };
  }

  const nowDay = nowDt.startOf('day');
  const deadlineDay = deadlineDt.startOf('day');
  const daysAway = Math.round(deadlineDay.diff(nowDay, 'days').days);

  if (daysAway <= 0) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: true,
      isClosed: false,
      summaryText: 'Closing today — no reminder will be scheduled. Apply today before it closes.',
    };
  }

  const candidates: Array<{ kind: ReminderKind; day: DateTime }> = [];
  if (daysAway < 3) {
    candidates.push({ kind: 'next_day', day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: 'day_of', day: deadlineDay });
  } else if (daysAway <= 14) {
    candidates.push({ kind: 'next_day', day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: '2d', day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: 'day_of', day: deadlineDay });
  } else if (daysAway <= 45) {
    candidates.push({ kind: 'next_day', day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: '7d', day: deadlineDay.minus({ days: 7 }) });
    candidates.push({ kind: '2d', day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: 'day_of', day: deadlineDay });
  } else {
    candidates.push({ kind: 'next_day', day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: 'halfway', day: nowDay.plus({ days: Math.floor(daysAway / 2) }) });
    candidates.push({ kind: '7d', day: deadlineDay.minus({ days: 7 }) });
    candidates.push({ kind: '2d', day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: 'day_of', day: deadlineDay });
  }

  const passedLabels: string[] = [];
  const byLocalDate = new Map<string, { kind: ReminderKind; sendDt: DateTime }>();

  for (const c of candidates) {
    const sendDt = c.day.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
    if (sendDt <= nowDt) {
      passedLabels.push(KIND_LABEL[c.kind]);
      continue;
    }
    if (sendDt >= deadlineDt) {
      continue;
    }

    const localDate = sendDt.toISODate() || sendDt.toFormat('yyyy-MM-dd');
    const existing = byLocalDate.get(localDate);
    if (!existing || KIND_PRIORITY[c.kind] > KIND_PRIORITY[existing.kind]) {
      byLocalDate.set(localDate, { kind: c.kind, sendDt });
    }
  }

  const upcoming: ScheduledReminderSlot[] = Array.from(byLocalDate.entries())
    .sort((a, b) => a[1].sendDt.toMillis() - b[1].sendDt.toMillis())
    .slice(0, 5)
    .map(([localDate, item]) => ({
      kind: item.kind,
      sendAtIso: item.sendDt.toUTC().toISO() || '',
      localDate,
      localLabel: item.sendDt.toFormat('ccc d MMM'),
      passed: false,
    }));

  if (upcoming.length === 0) {
    return {
      upcoming: [],
      passedLabels,
      closesToday: false,
      isClosed: false,
      summaryText: 'This deadline closes before the next 9am reminder.',
    };
  }

  const dateList = upcoming.map((u) => u.localLabel);
  const formattedDates =
    dateList.length === 1
      ? dateList[0]
      : `${dateList.slice(0, -1).join(', ')} and ${dateList[dateList.length - 1]}`;

  const timeNote =
    upcoming.length === 1
      ? 'at 9am'
      : upcoming.length === 2
        ? 'both at 9am'
        : 'all at 9am';

  return {
    upcoming,
    passedLabels,
    closesToday: false,
    isClosed: false,
    summaryText: `By email on ${formattedDates}, ${timeNote}.`,
  };
}

export function formatTimeLeftForSubject(
  deadlineAtIso: string | null,
  userTimezone: string,
  nowIso?: string
): string {
  if (!deadlineAtIso) return 'soon';
  const tz = resolveValidTimezone(userTimezone);
  const deadlineDt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(tz);
  const nowDt = nowIso
    ? DateTime.fromISO(nowIso, { zone: 'utc' }).setZone(tz)
    : DateTime.now().setZone(tz);
  if (!deadlineDt.isValid) return 'soon';
  const diffMs = deadlineDt.toMillis() - nowDt.toMillis();
  if (diffMs <= 0) return '0 hours';
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 24) {
    const hrs = Math.max(1, Math.ceil(diffHours));
    return `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  }
  const calendarDaysDiff = Math.floor(
    deadlineDt.startOf('day').diff(nowDt.startOf('day'), 'days').days
  );
  const floorDays = Math.max(1, Math.floor(diffHours / 24));
  const days = calendarDaysDiff >= 1 ? Math.min(floorDays, calendarDaysDiff) : floorDays;
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export interface CountdownPart {
  num: string;
  unit: string;
}

export interface CountdownDisplay {
  kind: 'hours' | 'soon' | 'days' | 'none' | 'closed';
  value: string;
  unit: string;
  liveText: string; // Full formatted text: "23 days left", "2d 14h 32m", "13:42:08 left", "Closed"
  parts?: CountdownPart[]; // Structured number + unit chunks for large hero countdown
  isUrgent: boolean; // true ONLY in last 24 hours (> 0 and <= 24h)
  isWithinThreeDays: boolean; // true in last 3 days (> 0 and <= 72h)
  isClosed: boolean;
  closesLine: string;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const THREE_DAYS_MS = 3 * DAY_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;

export function getCountdownDisplay(
  deadlineAtIso: string | null,
  userTimezone: string,
  nowIso?: string
): CountdownDisplay {
  const tz = resolveValidTimezone(userTimezone);
  if (!deadlineAtIso) {
    return {
      kind: 'none',
      value: '?',
      unit: 'add date',
      liveText: 'No date',
      isUrgent: false,
      isWithinThreeDays: false,
      isClosed: false,
      closesLine: 'no deadline found yet',
    };
  }

  const deadlineDt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(tz);
  const nowDt = nowIso
    ? DateTime.fromISO(nowIso, { zone: 'utc' }).setZone(tz)
    : DateTime.now().setZone(tz);

  if (!deadlineDt.isValid) {
    return {
      kind: 'none',
      value: '?',
      unit: 'add date',
      liveText: 'No date',
      isUrgent: false,
      isWithinThreeDays: false,
      isClosed: false,
      closesLine: 'no deadline found yet',
    };
  }

  const diffMs = deadlineDt.toMillis() - nowDt.toMillis();
  const closesDate = deadlineDt.toFormat('ccc d MMM');

  if (diffMs <= 0) {
    return {
      kind: 'closed',
      value: 'Closed',
      unit: '',
      liveText: 'Closed',
      isUrgent: false,
      isWithinThreeDays: false,
      isClosed: true,
      closesLine: `closed ${closesDate}`,
    };
  }

  const isWithinThreeDays = diffMs <= THREE_DAYS_MS;

  // Last 24 hours: "13:42:08 left", ticking every second, tile orange
  if (diffMs <= DAY_MS) {
    const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const clock = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return {
      kind: 'hours',
      value: clock,
      unit: 'left',
      liveText: `${clock} left`,
      parts: [{ num: clock, unit: 'left' }],
      isUrgent: true,
      isWithinThreeDays,
      isClosed: false,
      closesLine: `closes ${closesDate}`,
    };
  }

  // 7 days or less (and > 24 hours): "4d 8h 23m 41s", ticking every second
  if (diffMs <= SEVEN_DAYS_MS) {
    const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const formatted = `${days}d ${hours}h ${mins}m ${secs}s`;
    return {
      kind: 'soon',
      value: formatted,
      unit: 'left',
      liveText: formatted,
      parts: [
        { num: String(days), unit: 'd' },
        { num: String(hours), unit: 'h' },
        { num: String(mins), unit: 'm' },
        { num: String(secs), unit: 's' },
      ],
      isUrgent: false,
      isWithinThreeDays,
      isClosed: false,
      closesLine: `closes ${closesDate}`,
    };
  }

  // More than 7 days left: "23 days left"
  const days = Math.max(8, Math.floor(diffMs / DAY_MS));
  return {
    kind: 'days',
    value: String(days),
    unit: 'days left',
    liveText: `${days} days left`,
    parts: [{ num: String(days), unit: 'days left' }],
    isUrgent: false,
    isWithinThreeDays: false,
    isClosed: false,
    closesLine: `closes ${closesDate}`,
  };
}

export function formatDeadlineFull(deadlineAtIso: string | null, userTimezone: string): string {
  if (!deadlineAtIso) return 'No deadline set';
  const tz = resolveValidTimezone(userTimezone);
  const dt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(tz);
  if (!dt.isValid) return 'No deadline set';
  const city = tz.includes('/') ? tz.split('/').pop()?.replace(/_/g, ' ') : tz;
  return `${dt.toFormat('ccc d MMM yyyy')}, ${dt.toFormat('h:mma').toLowerCase()} ${city} time`;
}

export function formatDeadlineShort(deadlineAtIso: string | null, userTimezone: string): string {
  if (!deadlineAtIso) return 'No deadline';
  const tz = resolveValidTimezone(userTimezone);
  const dt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(tz);
  if (!dt.isValid) return 'No deadline';
  return `${dt.toFormat('ccc d MMM')}, ${dt.toFormat('h:mma').toLowerCase()}`;
}

export function formatCategoryLabel(cat: OpportunityCategory): string {
  const map: Record<OpportunityCategory, string> = {
    scholarship: 'Scholarship',
    internship: 'Internship',
    job: 'Job',
    grant: 'Grant',
    fellowship: 'Fellowship',
    other: 'Other',
  };
  return map[cat] || 'Other';
}

export interface GroupedOpportunities {
  thisWeek: Opportunity[];
  later: Opportunity[];
  closed: Opportunity[];
}

export function groupOpportunities(
  opportunities: Opportunity[],
  nowIso?: string
): GroupedOpportunities {
  const nowMs = nowIso ? DateTime.fromISO(nowIso).toMillis() : Date.now();
  const sevenDaysMs = nowMs + 7 * 24 * 60 * 60 * 1000;

  const thisWeek: Opportunity[] = [];
  const later: Opportunity[] = [];
  const closed: Opportunity[] = [];

  for (const opp of opportunities) {
    if (opp.status === 'applied') continue;

    if (opp.status === 'closed') {
      closed.push(opp);
      continue;
    }

    if (!opp.deadlineAt) {
      later.push(opp);
      continue;
    }

    const dlMs = DateTime.fromISO(opp.deadlineAt).toMillis();
    if (Number.isNaN(dlMs)) {
      later.push(opp);
      continue;
    }

    if (dlMs <= nowMs) {
      closed.push(opp);
    } else if (dlMs <= sevenDaysMs) {
      thisWeek.push(opp);
    } else {
      later.push(opp);
    }
  }

  const sortByDeadlineAsc = (a: Opportunity, b: Opportunity) => {
    if (!a.deadlineAt && !b.deadlineAt) return 0;
    if (!a.deadlineAt) return 1;
    if (!b.deadlineAt) return -1;
    return DateTime.fromISO(a.deadlineAt).toMillis() - DateTime.fromISO(b.deadlineAt).toMillis();
  };

  const sortClosedDesc = (a: Opportunity, b: Opportunity) => {
    if (!a.deadlineAt && !b.deadlineAt) return 0;
    if (!a.deadlineAt) return 1;
    if (!b.deadlineAt) return -1;
    return DateTime.fromISO(b.deadlineAt).toMillis() - DateTime.fromISO(a.deadlineAt).toMillis();
  };

  thisWeek.sort(sortByDeadlineAsc);
  later.sort(sortByDeadlineAsc);
  closed.sort(sortClosedDesc);

  return { thisWeek, later, closed };
}

export type EligibilityStatus = 'meets' | 'does_not_meet' | 'unsure';

export interface EligibilityCheckItem {
  key: string;
  requirement: string;
  status: EligibilityStatus;
  autoStatus: EligibilityStatus;
  overridden: boolean;
  note: string;
  missingProfileField?: 'cgpa' | 'level' | 'nationality' | 'educationLevel' | 'course';
}

export interface EligibilitySummary {
  overall: EligibilityStatus;
  label: string;
  detail: string;
}

export const MAX_ELIGIBILITY_RULES = 6;

/**
 * Deterministic alphanumeric key safe for Firestore map fields and React keys.
 */
export function getEligibilityRuleKey(rule: string): string {
  const normalized = rule.trim().toLowerCase().replace(/\s+/g, ' ');
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `r_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

const SUBMISSION_ITEM_RE =
  /\b(cv|resume|curriculum vitae|transcript|passport|national id|nin\b|id card|valid id|student id|admission letter|acceptance letter|recommendation|reference letter|referee|photo|photograph|headshot|essay|personal statement|statement of purpose|sop\b|motivation letter|cover letter|research proposal|writing sample|portfolio|certificate|diploma|degree copy|birth certificate|application form|online form|fee\b|payment|receipt|interview|video|pitch deck|ielts|toefl|gre\b|gmat\b|english proficiency|proof of|copy of|letter of|word limit|words\b|pdf\b|doc\b|docx\b|submit|upload|attach|send a|prepare)\b/i;

const ELIGIBILITY_RULE_RE =
  /\b(citizen|citizenship|nationality|national of|nigerian|nigeria|african|africa|latam|latin america|eastern europe|european|west africa|sub[- ]saharan|international student|resident|residing|living in|based in|located in|location:|undergraduate|postgraduate|graduate\b|masters?|m\.?sc|phd|doctoral|doctorate|secondary school|high school|final[- ]year|fresh graduate|\d00\s*level|\byear\s*[1-6]\b|cgpa|gpa|2:1|2:2|first class|second class|third class|honours|honors|grade|minimum score|age\b|years? old|under \d{2}|aged \d{2}|born (after|before|on)|no older than|female|women|male|gender|stem\b|degree in|field of|major in|enrolled in|years? of experience|\d+\+?\s*years?\b|open to|must be|applicants must|eligible|no prior)\b/i;

const WORKING_HOURS_NOISE_RE =
  /\b(working hours|business hours|core hours|overlap\s+with|time\s*zone\s+overlap|hours\s+per\s+week|hours\/week|shift|flexible\s+hours|availability|work\s+(?:in|during)\s+(?:us|uk|eu|est|pst|cet|gmt|utc)\s+hours)\b/i;

const SOFT_SKILL_NOISE_RE =
  /\b(strong communication|excellent communication|team player|self[- ]starter|detail[- ]oriented|problem[- ]solving|fast learner|passion for|ability to work independently|proactive|collaborative mindset)\b/i;

const TECH_SKILL_WORD_RE =
  /\b(python|javascript|typescript|node\.?js|nodejs|react(?:\.js)?|next\.?js|vue(?:\.js)?|angular|svelte|rust|golang|\bgo\b|java\b|kotlin|swift|c\+\+|c#|php|ruby|rails|django|flask|fastapi|express(?:\.js)?|nest\.?js|laravel|spring\s*boot|sql|postgres(?:ql)?|mysql|mariadb|mongodb|redis|sqlite|firebase|supabase|dynamodb|graphql|rest\s*apis?|apis?|grpc|microservices|docker|kubernetes|k8s|terraform|aws|gcp|google cloud|azure|cloud\b|ci\/cd|git\b|github|gitlab|linux|html|css|tailwind|sass|webpack|vite|prisma|drizzle|sequelize|crm|salesforce|hubspot|zendesk|jira|notion|figma|power\s*bi|tableau|excel|spark|airflow|kafka|pandas|numpy|pytorch|tensorflow|machine learning|llm|ai tools|frameworks?|databases?|backend|frontend|full[- ]?stack|devops|testing|jest|playwright|cypress|unit test|oauth|jwt|stripe|webhooks?|saas|erp)\b/i;

const PURE_ELIGIBILITY_WITHOUT_SKILL_RE =
  /\b(citizen|citizenship|nationality|national of|based in|located in|living in|residing in|resident|location:|latam|latin america|eastern europe|africa|nigeria|nigerian|europe|asia|undergraduate|postgraduate|graduate\b|masters?|m\.?sc|phd|doctoral|doctorate|secondary school|high school|\d00\s*level|\byear\s*[1-6]\b|final[- ]year|cgpa|gpa|2:1|2:2|first class|second class|third class|age\b|years? old|under \d{2}|aged \d{2}|born (after|before|on)|no older than|female|women|male|gender)\b/i;

const EXPERIENCE_YEARS_RE =
  /\b(\d+\s*\+?\s*(?:[-–]\s*\d+\s*)?years?(?:\s+of)?(?:\s+[\w/-]+){0,3}\s+experience|years?\s+of\s+experience|minimum\s+\d+\s*\+?\s*years?)\b/i;

const LOCATION_ONLY_REGION_RE =
  /^(?:location\s*:\s*)?(?:based in|located in|living in|residing in|residents? of|open to|from|candidates? in|applicants? in|must be in|citizens? of|nationals? of)?\s*(?:latam|latin america|africa|sub[- ]saharan africa|west africa|east africa|north africa|south africa|eastern europe|western europe|europe|eu|asia|southeast asia|south asia|middle east|mena|north america|south america|nigeria|ghana|kenya|rwanda|egypt|morocco|uk|united kingdom|us|usa|united states|canada|remote|emea|apac|global|worldwide)(?:\s*(?:,|\/|or|and)\s*(?:latam|latin america|africa|sub[- ]saharan africa|west africa|east africa|north africa|south africa|eastern europe|western europe|europe|eu|asia|southeast asia|south asia|middle east|mena|north america|south america|nigeria|ghana|kenya|rwanda|egypt|morocco|uk|united kingdom|us|usa|united states|canada|remote|emea|apac|global|worldwide))*$/i;

const LOCATION_PREFIX_RE =
  /^(?:location\s*:\s*|based\s+in\s+|located\s+in\s+|living\s+in\s+|residing\s+in\s+|residents?\s+of\s+|must\s+be\s+(?:based|located|living|residing)\s+in\s+|open\s+to\s+(?:candidates|applicants|residents)\s+(?:in|from)\s+|from\s+|candidates?\s+in\s+|applicants?\s+in\s+)/i;

const KNOWN_REGIONS_MAP: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(latam|latin america)\b/i, canonical: 'LATAM' },
  { pattern: /\bsub[- ]saharan africa\b/i, canonical: 'Sub-Saharan Africa' },
  { pattern: /\bwest africa\b/i, canonical: 'West Africa' },
  { pattern: /\beast africa\b/i, canonical: 'East Africa' },
  { pattern: /\bnorth africa\b/i, canonical: 'North Africa' },
  { pattern: /\bsouth africa\b/i, canonical: 'South Africa' },
  { pattern: /\bafrica\b/i, canonical: 'Africa' },
  { pattern: /\beastern europe\b/i, canonical: 'Eastern Europe' },
  { pattern: /\bwestern europe\b/i, canonical: 'Western Europe' },
  { pattern: /\beurope\b/i, canonical: 'Europe' },
  { pattern: /\bnigeria\b/i, canonical: 'Nigeria' },
  { pattern: /\bghana\b/i, canonical: 'Ghana' },
  { pattern: /\bkenya\b/i, canonical: 'Kenya' },
  { pattern: /\brwanda\b/i, canonical: 'Rwanda' },
  { pattern: /\bmena\b/i, canonical: 'MENA' },
  { pattern: /\bmiddle east\b/i, canonical: 'Middle East' },
  { pattern: /\bemea\b/i, canonical: 'EMEA' },
  { pattern: /\bapac\b/i, canonical: 'APAC' },
  { pattern: /\b(?:uk|united kingdom)\b/i, canonical: 'UK' },
  { pattern: /\b(?:usa|united states|\bus\b)\b/i, canonical: 'US' },
  { pattern: /\bcanada\b/i, canonical: 'Canada' },
  { pattern: /\bsoutheast asia\b/i, canonical: 'Southeast Asia' },
  { pattern: /\bsouth asia\b/i, canonical: 'South Asia' },
  { pattern: /\basia\b/i, canonical: 'Asia' },
];

const AFRICAN_COUNTRIES_RE =
  /\b(nigeria|nigerian|ghana|ghanaian|kenya|kenyan|rwanda|rwandan|south africa|south african|egypt|egyptian|morocco|moroccan|ethiopia|ethiopian|tanzania|tanzanian|uganda|ugandan|senegal|cameroon|ivory coast|côte d'ivoire|algeria|tunisia|zambia|zimbabwe|botswana|namibia|africa|african)\b/i;

const KNOWN_COURSE_KEYWORDS = [
  'computer science',
  'software engineering',
  'electrical engineering',
  'mechanical engineering',
  'civil engineering',
  'chemical engineering',
  'engineering',
  'medicine',
  'nursing',
  'pharmacy',
  'dentistry',
  'public health',
  'law',
  'economics',
  'accounting',
  'finance',
  'business administration',
  'business',
  'mathematics',
  'statistics',
  'physics',
  'chemistry',
  'biology',
  'biochemistry',
  'microbiology',
  'agriculture',
  'architecture',
  'mass communication',
  'journalism',
  'political science',
  'international relations',
  'psychology',
  'sociology',
  'history',
  'education',
  'humanities',
  'social sciences',
  'data science',
  'information technology',
];

const STEM_COURSE_RE =
  /\b(computer|software|data|information|it\b|cyber|engineering|math|stat|physics|chem|bio|microbio|biochem|science|tech|geolog|agric|survey|estate|architec|medic|nurs|pharm|dent|vet|health)\b/i;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordMatch(haystack: string, keyword: string): boolean {
  const re = new RegExp(`\\b${escapeRegExp(keyword)}\\b`, 'i');
  return re.test(haystack);
}

/**
 * Classifies a legacy requirement line as either an eligibility rule ("Can you apply?")
 * or a submission/preparation item ("What you need").
 */
export function isSubmissionItem(item: string): boolean {
  const trimmed = item.trim();
  if (!trimmed) return false;
  if (SUBMISSION_ITEM_RE.test(trimmed)) return true;
  if (ELIGIBILITY_RULE_RE.test(trimmed)) return false;
  return false;
}

export function isWorkingHoursOrSoftRule(item: string): boolean {
  const trimmed = item.trim();
  if (!trimmed) return true;
  if (WORKING_HOURS_NOISE_RE.test(trimmed)) return true;
  if (SOFT_SKILL_NOISE_RE.test(trimmed) && !PURE_ELIGIBILITY_WITHOUT_SKILL_RE.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Detects whether a line is a technical skill/tool requirement rather than a true eligibility rule.
 */
export function isSkillOrToolItem(item: string): boolean {
  const trimmed = item.trim();
  if (!trimmed) return false;
  if (!TECH_SKILL_WORD_RE.test(trimmed)) return false;
  // Pure years-of-experience rule like "3+ years of full-stack experience" stays in eligibility
  if (EXPERIENCE_YEARS_RE.test(trimmed)) {
    // Only treat as pure eligibility if it isn't a long laundry list of tools
    const skillMatches = trimmed.match(new RegExp(TECH_SKILL_WORD_RE.source, 'gi')) || [];
    if (skillMatches.length <= 1) return false;
  }
  if (PURE_ELIGIBILITY_WITHOUT_SKILL_RE.test(trimmed)) return false;
  return true;
}

export function extractSkillNames(raw: string): string[] {
  const cleaned = raw
    .trim()
    .replace(/^(?:experience\s+(?:with|in)|proficiency\s+(?:with|in)|strong\s+(?:knowledge|experience|skills?)\s+(?:of|in|with)|knowledge\s+of|familiarity\s+with|hands[- ]on\s+(?:experience\s+)?(?:with|in)|skills?\s*:\s*|tools?\s*:\s*|tech\s*stack\s*:\s*|must\s+know|proficient\s+in|working\s+knowledge\s+of)\s*/i, '')
    .replace(/^(?:required|preferred|bonus|nice\s+to\s+have)\s*:\s*/i, '')
    .replace(/\.$/, '')
    .trim();

  if (!cleaned) return [];

  // Split by commas, slashes (except CI/CD), "and", "or"
  const protectedStr = cleaned.replace(/ci\/cd/gi, 'CI__CD');
  const tokens = splitOutsideParens(protectedStr, new Set([',', ';', '/']))
    .flatMap((part) => part.split(/\s+(?:and|or)\s+/i))
    .map((t) =>
      t
        .replace(/CI__CD/g, 'CI/CD')
        .replace(/^[\s•*\-–—]+/, '')
        .replace(/^(?:a|an|the)\s+/i, '')
        .replace(/\s+(?:experience|skills?|knowledge|proficiency|expertise|background|tools?)$/i, '')
        .trim()
    )
    .filter((t) => t.length >= 2 && t.length <= 40);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    if (isWorkingHoursOrSoftRule(t)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function isPureLocationRule(rule: string): boolean {
  const trimmed = rule.trim().replace(/\.$/, '');
  if (!trimmed) return false;
  if (
    /\b(undergraduate|postgraduate|graduate|masters?|phd|level|cgpa|gpa|2:1|2:2|first class|second class|age|years? old|under \d{2}|years?\s+of\s+experience|experience|female|women|male|degree|course|computer science|engineering)\b/i.test(
      trimmed
    )
  ) {
    return false;
  }
  if (/^location\s*:/i.test(trimmed)) return true;
  if (LOCATION_ONLY_REGION_RE.test(trimmed)) return true;
  return false;
}

function extractLocationTokens(rule: string): string[] {
  const stripped = rule.trim().replace(/\.$/, '').replace(LOCATION_PREFIX_RE, '').trim();
  if (!stripped) return [];
  const parts = splitOutsideParens(stripped, new Set([',', ';', '/']))
    .flatMap((p) => p.split(/\s+(?:or|and)\s+/i))
    .map((p) => p.trim())
    .filter(Boolean);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const matched = KNOWN_REGIONS_MAP.find((r) => r.pattern.test(part));
    const label = matched ? matched.canonical : part;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

function formatLocationList(places: string[]): string {
  if (places.length === 0) return '';
  if (places.length === 1) return `Location: ${places[0]}`;
  if (places.length === 2) return `Location: ${places[0]} or ${places[1]}`;
  return `Location: ${places.slice(0, -1).join(', ')} or ${places[places.length - 1]}`;
}

/**
 * Merges multiple location/region eligibility entries into a single rule:
 * e.g. ["Based in LATAM", "Africa", "Eastern Europe"] -> ["Location: LATAM, Africa or Eastern Europe"]
 */
export function mergeLocationEligibilityRules(rules: string[]): string[] {
  const locationPlaces: string[] = [];
  const seenPlaces = new Set<string>();
  let firstLocationIndex = -1;
  let locationRuleCount = 0;
  const nonLocation: Array<{ index: number; text: string }> = [];

  for (let i = 0; i < rules.length; i += 1) {
    const r = rules[i].trim();
    if (!r) continue;
    if (isPureLocationRule(r)) {
      if (firstLocationIndex === -1) firstLocationIndex = i;
      locationRuleCount += 1;
      for (const place of extractLocationTokens(r)) {
        const key = place.toLowerCase();
        if (!seenPlaces.has(key)) {
          seenPlaces.add(key);
          locationPlaces.push(place);
        }
      }
    } else {
      nonLocation.push({ index: i, text: r });
    }
  }

  if (locationRuleCount <= 1) {
    return rules.map((r) => r.trim()).filter(Boolean);
  }

  const mergedLocation = formatLocationList(locationPlaces);
  const result: string[] = [];
  let inserted = false;
  for (const item of nonLocation) {
    if (!inserted && item.index > firstLocationIndex) {
      result.push(mergedLocation);
      inserted = true;
    }
    result.push(item.text);
  }
  if (!inserted && mergedLocation) {
    result.push(mergedLocation);
  }
  return result;
}

function splitOutsideParens(input: string, delimiters: Set<string>): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') {
      depth += 1;
      buf += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (depth === 0 && delimiters.has(ch)) {
      parts.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

function cleanChecklistToken(token: string): string {
  return token
    .replace(/^[\s•*\-–—]+/, '')
    .replace(/^(?:and|or)\s+/i, '')
    .replace(/[.;:\s]+$/, '')
    .trim();
}

const GENERIC_LIST_PREFIX_RE =
  /^(?:required\s+documents|documents\s+required|documents\s+needed|supporting\s+documents|application\s+documents|documents|what\s+you\s+need|you(?:'ll|\s+will)\s+need|requirements|required|attachments|submit|checklist)\s*:\s*/i;

/**
 * Splits comma-separated, semicolon-separated, or bulleted requirement strings
 * into individual checklist items, keeping commas inside parentheses and
 * "Item: detail" descriptions intact.
 */
export function splitCommaSeparatedChecklistItems(rawItems: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (val: string) => {
    const clean = cleanChecklistToken(val);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  for (const raw of rawItems || []) {
    const str = String(raw || '').trim();
    if (!str) continue;

    // Split on newlines, semicolons, or bullet characters outside parentheses
    const coarseSegments = splitOutsideParens(str, new Set(['\n', ';', '•']));
    for (const seg of coarseSegments) {
      const trimmedSeg = seg.trim().replace(GENERIC_LIST_PREFIX_RE, '');
      if (!trimmedSeg) continue;

      // Preserve "Label: detail" (e.g. "Essay: 500 words on leadership, impact, and goals")
      const colonIdx = trimmedSeg.indexOf(':');
      if (colonIdx > 0 && colonIdx < 45 && !trimmedSeg.slice(0, colonIdx).includes(',')) {
        pushUnique(trimmedSeg);
        continue;
      }

      // Split top-level comma-separated lists outside parentheses
      const commaParts = splitOutsideParens(trimmedSeg, new Set([',']));
      if (commaParts.length > 1) {
        for (const part of commaParts) {
          pushUnique(part);
        }
      } else {
        pushUnique(trimmedSeg);
      }
    }
  }

  return out;
}

const PURE_COUNT_PAREN_RE = /^(?:\d+(?:\s*[-–to]+\s*\d+)?|one|two|three|four|five|six)$/i;

/**
 * Splits a checklist item into its main label and optional smaller muted detail.
 * Examples:
 * - "Essay: 500 words on leadership" -> { label: "Essay", detail: "500 words on leadership" }
 * - "Personal statement (500 words, PDF)" -> { label: "Personal statement", detail: "500 words, PDF" }
 * - "Recommendation letter (2)" -> { label: "Recommendation letter (2)", detail: null }
 */
export function parseChecklistItem(raw: string): { label: string; detail: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { label: '', detail: null };

  // "Label: detail"
  const colonMatch = trimmed.match(/^([^:()]{2,55}):\s+(.+)$/);
  if (colonMatch) {
    return {
      label: colonMatch[1].trim(),
      detail: colonMatch[2].trim(),
    };
  }

  // "Label — detail" or "Label - detail" (with surrounding spaces)
  const dashMatch = trimmed.match(/^(.{2,55}?)\s+[–—-]\s+(.+)$/);
  if (dashMatch) {
    return {
      label: dashMatch[1].trim(),
      detail: dashMatch[2].trim(),
    };
  }

  // "Label (descriptive detail)" — keep short counts like "(2)" inside the label
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const inside = parenMatch[2].trim();
    if (!PURE_COUNT_PAREN_RE.test(inside) && inside.length >= 3) {
      return {
        label: parenMatch[1].trim(),
        detail: inside,
      };
    }
  }

  return { label: trimmed, detail: null };
}

/**
 * Ensures eligibility rules and required documents/submissions stay strictly separated.
 * Also safely separates legacy opportunities saved before `eligibility` existed
 * and splits any legacy comma-separated requirement strings into separate checklist items.
 */
export function splitEligibilityAndDocuments(
  rawEligibility: string[] | undefined,
  rawRequirements: string[] | undefined
): { eligibility: string[]; requirements: string[] } {
  const eligibility: string[] = [];
  const requirements: string[] = [];
  const seenElig = new Set<string>();
  const seenReq = new Set<string>();

  const pushElig = (val: string) => {
    const clean = val.trim();
    const key = clean.toLowerCase();
    if (!clean || seenElig.has(key)) return;
    seenElig.add(key);
    eligibility.push(clean);
  };

  const pushReq = (val: string) => {
    const clean = val.trim();
    const key = clean.toLowerCase();
    if (!clean || seenReq.has(key)) return;
    seenReq.add(key);
    requirements.push(clean);
  };

  const hasExplicitEligibility = Array.isArray(rawEligibility);

  for (const item of rawEligibility || []) {
    pushElig(String(item));
  }

  const expandedRequirements = splitCommaSeparatedChecklistItems(
    (rawRequirements || []).map((r) => String(r))
  );

  for (const clean of expandedRequirements) {
    if (!clean) continue;
    if (isSubmissionItem(clean)) {
      pushReq(clean);
    } else if (!hasExplicitEligibility || ELIGIBILITY_RULE_RE.test(clean)) {
      pushElig(clean);
    } else {
      pushReq(clean);
    }
  }

  return { eligibility, requirements };
}

/**
 * Full cleanup pipeline for opportunities:
 * - Splits documents ("What you need") from eligibility ("Can you apply?")
 * - Extracts skills/tools into `skills[]` (kept for jobs and internships)
 * - Drops working-hours / soft-skill noise from eligibility
 * - Merges related location rules into one ("Location: LATAM, Africa or Eastern Europe")
 * - Caps eligibility at MAX_ELIGIBILITY_RULES (6)
 */
export function normalizeEligibilityAndSkills(params: {
  category?: OpportunityCategory;
  eligibility?: string[];
  requirements?: string[];
  skills?: string[];
}): { eligibility: string[]; requirements: string[]; skills: string[] } {
  const isJobOrInternship =
    params.category === 'job' || params.category === 'internship';

  const separated = splitEligibilityAndDocuments(params.eligibility, params.requirements);

  const skillList: string[] = [];
  const seenSkills = new Set<string>();
  const pushSkill = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenSkills.has(key)) return;
    seenSkills.add(key);
    skillList.push(clean);
  };

  for (const s of params.skills || []) {
    for (const part of extractSkillNames(String(s))) {
      pushSkill(part);
    }
  }

  const filteredEligibility: string[] = [];
  for (const rule of separated.eligibility) {
    if (isWorkingHoursOrSoftRule(rule)) {
      continue;
    }
    if (isSkillOrToolItem(rule)) {
      if (isJobOrInternship) {
        for (const skill of extractSkillNames(rule)) {
          pushSkill(skill);
        }
      }
      continue;
    }
    filteredEligibility.push(rule);
  }

  const mergedEligibility = mergeLocationEligibilityRules(filteredEligibility).slice(
    0,
    MAX_ELIGIBILITY_RULES
  );

  return {
    eligibility: mergedEligibility,
    requirements: separated.requirements,
    skills: isJobOrInternship ? skillList.slice(0, 20) : [],
  };
}

export function separateLegacyEligibilityAndDocs(opp: {
  category?: OpportunityCategory;
  eligibility?: string[];
  requirements?: string[];
  skills?: string[];
}): { eligibility: string[]; requirements: string[]; skills: string[] } {
  return normalizeEligibilityAndSkills(opp);
}

export function checkProfileEligibility(
  eligibilityItems: string[],
  profile: UserProfile | null,
  overrides?: Record<string, EligibilityOverrideValue>
): EligibilityCheckItem[] {
  return eligibilityItems.map((req) => {
    const key = getEligibilityRuleKey(req);
    const lower = req.toLowerCase();

    const applyOverride = (
      base: Omit<EligibilityCheckItem, 'key' | 'autoStatus' | 'overridden'>
    ): EligibilityCheckItem => {
      const userChoice = overrides?.[key];
      if (userChoice === 'meets' || userChoice === 'does_not_meet') {
        return {
          ...base,
          key,
          autoStatus: base.status,
          status: userChoice,
          overridden: true,
          note: userChoice === 'meets' ? 'You marked: meet this' : "You marked: don't meet",
        };
      }
      return {
        ...base,
        key,
        autoStatus: base.status,
        overridden: false,
      };
    };

    // Never compare working-hours/availability rules with unrelated profile fields
    if (isWorkingHoursOrSoftRule(req)) {
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: '',
      });
    }

    // 1. Check CGPA / grades requirement
    const cgpaMatch =
      lower.match(/(?:c?gpa)\s*(?:of|at least|minimum|>=|:)?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?/i) ||
      lower.match(/(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?\s*(?:c?gpa)/i);
    if (cgpaMatch || /\bc?gpa\b/.test(lower)) {
      const requiredVal = cgpaMatch ? parseFloat(cgpaMatch[1]) : null;
      const requiredScale = cgpaMatch?.[2] ? parseFloat(cgpaMatch[2]) : null;
      if (!profile?.cgpa) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your CGPA',
          missingProfileField: 'cgpa',
        });
      }
      const userCgpa = parseFloat(profile.cgpa);
      const userScale = profile.cgpaScale ? parseFloat(profile.cgpaScale) : null;
      if (requiredVal !== null && !Number.isNaN(userCgpa)) {
        if (requiredScale && userScale && Math.abs(requiredScale - userScale) > 0.1) {
          return applyOverride({
            requirement: req,
            status: 'unsure',
            note: `Scale mismatch (${requiredScale.toFixed(1)} vs ${profile.cgpaScale})`,
          });
        }
        if (userCgpa >= requiredVal) {
          return applyOverride({
            requirement: req,
            status: 'meets',
            note: `Your CGPA: ${profile.cgpa}${profile.cgpaScale ? `/${profile.cgpaScale}` : ''}`,
          });
        }
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `Your CGPA: ${profile.cgpa}${profile.cgpaScale ? `/${profile.cgpaScale}` : ''}`,
        });
      }
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `Your CGPA: ${profile.cgpa}${profile.cgpaScale ? `/${profile.cgpaScale}` : ''}`,
      });
    }

    // Check class of degree (e.g., First Class, Second Class Upper / 2:1)
    if (/(first class|second class upper|\b2:1\b|second class lower|\b2:2\b)/i.test(lower)) {
      if (!profile?.cgpa) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your CGPA',
          missingProfileField: 'cgpa',
        });
      }
      const userCgpa = parseFloat(profile.cgpa);
      const scale = profile.cgpaScale ? parseFloat(profile.cgpaScale) : 5.0;
      if (!Number.isNaN(userCgpa) && (scale === 5 || scale === 4)) {
        const isFirst = /first class/i.test(lower);
        const is21 = /second class upper|\b2:1\b/i.test(lower);
        const is22 = /second class lower|\b2:2\b/i.test(lower);
        const threshold = isFirst
          ? scale === 5 ? 4.5 : 3.5
          : is21
            ? scale === 5 ? 3.5 : 3.0
            : is22
              ? scale === 5 ? 2.4 : 2.0
              : null;
        if (threshold !== null) {
          if (userCgpa >= threshold) {
            return applyOverride({
              requirement: req,
              status: 'meets',
              note: `Your CGPA: ${profile.cgpa}/${scale.toFixed(1)}`,
            });
          }
          return applyOverride({
            requirement: req,
            status: 'does_not_meet',
            note: `Your CGPA: ${profile.cgpa}/${scale.toFixed(1)}`,
          });
        }
      }
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `Your CGPA: ${profile.cgpa}`,
      });
    }

    // 2. Check age restriction (profile does not collect age)
    if (/\b(age|years? old|under \d{2}|aged \d{2}|born (after|before|on)|no older than)\b/i.test(lower)) {
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: "Age isn't in your profile",
      });
    }

    // 3. Check years of experience (profile does not collect experience years)
    if (EXPERIENCE_YEARS_RE.test(lower)) {
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: "Experience isn't in your profile",
      });
    }

    // 4. Check academic level (e.g., 200-400 level, 300 level, final year)
    const levelRange = lower.match(/(\d00)\s*(?:-|to|–|or|and)\s*(\d00)\s*level/);
    const singleLevel = lower.match(/(\d00)\s*level/);
    if (levelRange || singleLevel || /\b(?:level|year\s*[1-6])\b/.test(lower)) {
      if (!profile?.level) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your level',
          missingProfileField: 'level',
        });
      }
      const userLvlMatch = profile.level.match(/(\d00)/);
      const userLvl = userLvlMatch ? parseInt(userLvlMatch[1], 10) : null;
      if (userLvl !== null && levelRange) {
        const minL = Math.min(parseInt(levelRange[1], 10), parseInt(levelRange[2], 10));
        const maxL = Math.max(parseInt(levelRange[1], 10), parseInt(levelRange[2], 10));
        if (userLvl >= minL && userLvl <= maxL) {
          return applyOverride({
            requirement: req,
            status: 'meets',
            note: `You're in ${profile.level}`,
          });
        }
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `You're in ${profile.level}`,
        });
      }
      if (userLvl !== null && singleLevel) {
        const reqLvl = parseInt(singleLevel[1], 10);
        if (userLvl === reqLvl) {
          return applyOverride({
            requirement: req,
            status: 'meets',
            note: `You're in ${profile.level}`,
          });
        }
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `You're in ${profile.level}`,
        });
      }
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `You're in ${profile.level}`,
      });
    }

    // 5. Check nationality / location
    if (/\bnigerian\b|\bnigeria\b/.test(lower)) {
      const checksResidence = /\b(living in|residing in|resident in|based in|located in|location:|in nigeria)\b/i.test(lower);
      if (checksResidence) {
        const res = profile?.countryOfResidence || profile?.nationality;
        if (!res) {
          return applyOverride({
            requirement: req,
            status: 'unsure',
            note: 'Add your country',
            missingProfileField: 'nationality',
          });
        }
        if (res.toLowerCase().includes('nigeria')) {
          return applyOverride({
            requirement: req,
            status: 'meets',
            note: 'Matches your location',
          });
        }
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `Profile lists ${res}`,
        });
      }
      if (!profile?.nationality) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your nationality',
          missingProfileField: 'nationality',
        });
      }
      if (profile.nationality.toLowerCase().includes('nigeria')) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: 'Matches your nationality',
        });
      }
      return applyOverride({
        requirement: req,
        status: 'does_not_meet',
        note: `Nationality: ${profile.nationality}`,
      });
    }

    if (
      /^location\s*:/i.test(req) ||
      isPureLocationRule(req) ||
      /\b(citizen|citizenship|nationality|national of|african|africa|latam|latin america|eastern europe|international student|developing countr|based in|located in|living in|residing in)\b/i.test(
        lower
      )
    ) {
      const residence = profile?.countryOfResidence || '';
      const nationality = profile?.nationality || '';
      if (!residence && !nationality) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your location',
          missingProfileField: 'nationality',
        });
      }
      const userPlace = residence || nationality;
      const ruleAllowsAfrica = /\b(africa|african|sub[- ]saharan africa)\b/i.test(lower);
      const userIsAfrican = AFRICAN_COUNTRIES_RE.test(residence) || AFRICAN_COUNTRIES_RE.test(nationality);
      if (ruleAllowsAfrica && userIsAfrican) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Matches ${userPlace}`,
        });
      }
      if (/\b(remote|global|worldwide)\b/i.test(lower)) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: 'Open globally',
        });
      }
      if (residence && lower.includes(residence.toLowerCase())) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Matches ${residence}`,
        });
      }
      if (nationality && lower.includes(nationality.toLowerCase())) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Matches ${nationality}`,
        });
      }
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `Check if ${userPlace} qualifies`,
      });
    }

    // 6. Check education level
    if (
      /\b(undergraduate|postgraduate|graduate|masters?|m\.?sc|phd|doctoral|doctorate|secondary school|high school)\b/i.test(
        lower
      )
    ) {
      if (!profile?.educationLevel) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your education level',
          missingProfileField: 'educationLevel',
        });
      }
      const edLower = profile.educationLevel.toLowerCase();
      const wantsUndergrad = lower.includes('undergraduate');
      const wantsGrad = /\bgraduate\b/.test(lower) && !wantsUndergrad;
      const wantsMastersOrPostgrad = /\b(masters?|m\.?sc|postgraduate)\b/.test(lower);
      const wantsPhd = /\b(phd|doctoral|doctorate)\b/.test(lower);
      const wantsSecondary = /\b(secondary|high school)\b/.test(lower);

      const userIsUndergrad = edLower.includes('undergrad');
      const userIsGrad = edLower === 'graduate' || (edLower.includes('grad') && !userIsUndergrad && !edLower.includes('post'));
      const userIsPostgrad = edLower.includes('postgrad') || edLower.includes('master') || edLower.includes('phd');
      const userIsSecondary = edLower.includes('secondary');

      if (
        (wantsUndergrad && userIsUndergrad) ||
        (wantsGrad && (userIsGrad || userIsPostgrad)) ||
        (wantsMastersOrPostgrad && (userIsGrad || userIsPostgrad)) ||
        (wantsPhd && userIsPostgrad) ||
        (wantsSecondary && userIsSecondary)
      ) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Education: ${profile.educationLevel}`,
        });
      }

      if (wantsUndergrad && (userIsGrad || userIsPostgrad || userIsSecondary)) {
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `Education: ${profile.educationLevel}`,
        });
      }

      if ((wantsMastersOrPostgrad || wantsPhd) && (userIsSecondary || userIsUndergrad)) {
        return applyOverride({
          requirement: req,
          status: 'does_not_meet',
          note: `Education: ${profile.educationLevel}`,
        });
      }

      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `Education: ${profile.educationLevel}`,
      });
    }

    // 7. Check course / field of study (strict word boundaries; never match working-hours text)
    const mentionsStem = /\bstem\b/i.test(lower);
    const matchedCourses = KNOWN_COURSE_KEYWORDS.filter((kw) => hasWordMatch(lower, kw));
    if (mentionsStem || matchedCourses.length > 0) {
      if (!profile?.course) {
        return applyOverride({
          requirement: req,
          status: 'unsure',
          note: 'Add your course',
          missingProfileField: 'course',
        });
      }
      const userCourseLower = profile.course.toLowerCase();
      if (mentionsStem && STEM_COURSE_RE.test(userCourseLower)) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Course: ${profile.course}`,
        });
      }
      if (matchedCourses.some((kw) => hasWordMatch(userCourseLower, kw))) {
        return applyOverride({
          requirement: req,
          status: 'meets',
          note: `Course: ${profile.course}`,
        });
      }
      return applyOverride({
        requirement: req,
        status: 'unsure',
        note: `Course: ${profile.course}`,
      });
    }

    return applyOverride({
      requirement: req,
      status: 'unsure',
      note: '',
    });
  });
}

export function summarizeEligibility(checks: EligibilityCheckItem[]): EligibilitySummary {
  if (checks.length === 0) {
    return {
      overall: 'unsure',
      label: 'No eligibility rules listed',
      detail: 'Check the official page to confirm who can apply.',
    };
  }
  const hasDoesNotMeet = checks.some((c) => c.status === 'does_not_meet');
  if (hasDoesNotMeet) {
    const count = checks.filter((c) => c.status === 'does_not_meet').length;
    return {
      overall: 'does_not_meet',
      label: 'Does not meet',
      detail:
        count === 1
          ? '1 rule may not match your profile.'
          : `${count} rules may not match your profile.`,
    };
  }
  const allMeets = checks.every((c) => c.status === 'meets');
  if (allMeets) {
    return {
      overall: 'meets',
      label: 'Meets all listed rules',
      detail: `Matches all ${checks.length} ${checks.length === 1 ? 'rule' : 'rules'}.`,
    };
  }
  const unsureCount = checks.filter((c) => c.status === 'unsure').length;
  return {
    overall: 'unsure',
    label: 'Unsure',
    detail:
      unsureCount === 1
        ? '1 rule needs your confirmation.'
        : `${unsureCount} rules need your confirmation.`,
  };
}
