import { DateTime } from 'luxon';
import type {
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
  const display = getCountdownDisplay(deadlineAtIso, userTimezone, nowIso);
  if (display.kind === 'hours') {
    return `${display.value} ${display.value === '1' ? 'hour' : 'hours'}`;
  }
  if (display.kind === 'days') {
    return `${display.value} ${display.value === '1' ? 'day' : 'days'}`;
  }
  if (display.kind === 'closed') {
    return '0 hours';
  }
  return 'soon';
}

export interface CountdownDisplay {
  kind: 'hours' | 'days' | 'none' | 'closed';
  value: string;
  unit: string;
  isUrgent: boolean; // true ONLY when within 3 days (> 0 and <= 72h)
  isClosed: boolean;
  closesLine: string;
}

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
      isUrgent: false,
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
      isUrgent: false,
      isClosed: false,
      closesLine: 'no deadline found yet',
    };
  }

  const diffMs = deadlineDt.toMillis() - nowDt.toMillis();
  const closesDate = deadlineDt.toFormat('ccc d MMM');

  if (diffMs <= 0) {
    return {
      kind: 'closed',
      value: '0',
      unit: 'closed',
      isUrgent: false,
      isClosed: true,
      closesLine: `closed ${closesDate}`,
    };
  }

  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 24) {
    const hrs = Math.max(1, Math.ceil(diffHours));
    return {
      kind: 'hours',
      value: String(hrs),
      unit: hrs === 1 ? 'hour left' : 'hours left',
      isUrgent: true,
      isClosed: false,
      closesLine: `closes ${closesDate}`,
    };
  }

  const calendarDaysDiff = Math.floor(
    deadlineDt.startOf('day').diff(nowDt.startOf('day'), 'days').days
  );
  const floorDays = Math.max(1, Math.floor(diffHours / 24));
  const days = calendarDaysDiff >= 1 ? Math.min(floorDays, calendarDaysDiff) : floorDays;

  // Urgent orange strictly for deadlines within 3 days
  const isUrgent = diffMs <= 3 * 24 * 60 * 60 * 1000 || calendarDaysDiff <= 3;

  return {
    kind: 'days',
    value: String(days),
    unit: days === 1 ? 'day left' : 'days left',
    isUrgent,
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

export interface EligibilityCheckItem {
  requirement: string;
  status: 'match' | 'unknown' | 'mismatch';
  note: string;
  missingProfileField?: 'cgpa' | 'level' | 'nationality' | 'educationLevel';
}

export function checkProfileEligibility(
  requirements: string[],
  profile: UserProfile | null
): EligibilityCheckItem[] {
  return requirements.map((req) => {
    const lower = req.toLowerCase();

    // Check CGPA requirement
    const cgpaMatch = lower.match(/cgpa\s*(?:of|at least|minimum|>=)?\s*(\d+(?:\.\d+)?)/i) ||
      lower.match(/(\d+(?:\.\d+)?)\s*cgpa/i);
    if (cgpaMatch || lower.includes('cgpa')) {
      const requiredVal = cgpaMatch ? parseFloat(cgpaMatch[1]) : null;
      if (!profile?.cgpa) {
        return {
          requirement: req,
          status: 'unknown',
          note: 'Not sure: your profile has no CGPA',
          missingProfileField: 'cgpa',
        };
      }
      const userCgpa = parseFloat(profile.cgpa);
      if (requiredVal !== null && !Number.isNaN(userCgpa)) {
        if (userCgpa >= requiredVal) {
          return {
            requirement: req,
            status: 'match',
            note: `Matches: your CGPA is ${profile.cgpa}`,
          };
        }
        return {
          requirement: req,
          status: 'mismatch',
          note: `Below requirement: your CGPA is ${profile.cgpa}`,
        };
      }
      return {
        requirement: req,
        status: 'match',
        note: `Your CGPA is ${profile.cgpa}`,
      };
    }

    // Check academic level (e.g., 200-400 level, 300 level)
    const levelRange = lower.match(/(\d00)\s*(?:-|to|–)\s*(\d00)\s*level/);
    const singleLevel = lower.match(/(\d00)\s*level/);
    if (levelRange || singleLevel || lower.includes('level')) {
      if (!profile?.level) {
        return {
          requirement: req,
          status: 'unknown',
          note: 'Not sure: your profile has no level',
          missingProfileField: 'level',
        };
      }
      const userLvlMatch = profile.level.match(/(\d00)/);
      const userLvl = userLvlMatch ? parseInt(userLvlMatch[1], 10) : null;
      if (userLvl !== null && levelRange) {
        const minL = parseInt(levelRange[1], 10);
        const maxL = parseInt(levelRange[2], 10);
        if (userLvl >= minL && userLvl <= maxL) {
          return {
            requirement: req,
            status: 'match',
            note: `Matches: you're in ${profile.level}`,
          };
        }
        return {
          requirement: req,
          status: 'mismatch',
          note: `Requires ${minL}-${maxL} level (you're in ${profile.level})`,
        };
      }
      return {
        requirement: req,
        status: 'match',
        note: `Matches: you're in ${profile.level}`,
      };
    }

    // Check Nigerian / nationality / undergraduate
    if (lower.includes('nigerian') || lower.includes('nigeria')) {
      if (!profile?.nationality) {
        return {
          requirement: req,
          status: 'unknown',
          note: 'Not sure: add your nationality to profile',
          missingProfileField: 'nationality',
        };
      }
      if (profile.nationality.toLowerCase().includes('nigeria')) {
        return {
          requirement: req,
          status: 'match',
          note: 'Matches your profile',
        };
      }
      return {
        requirement: req,
        status: 'mismatch',
        note: `Profile nationality is ${profile.nationality}`,
      };
    }

    if (lower.includes('undergraduate') || lower.includes('graduate') || lower.includes('masters') || lower.includes('phd')) {
      if (!profile?.educationLevel) {
        return {
          requirement: req,
          status: 'unknown',
          note: 'Not sure: add education level to profile',
          missingProfileField: 'educationLevel',
        };
      }
      const edLower = profile.educationLevel.toLowerCase();
      if (
        (lower.includes('undergraduate') && edLower.includes('undergrad')) ||
        (lower.includes('graduate') && !lower.includes('undergraduate') && edLower.includes('grad')) ||
        (lower.includes('masters') && edLower.includes('master'))
      ) {
        return {
          requirement: req,
          status: 'match',
          note: 'Matches your profile',
        };
      }
      return {
        requirement: req,
        status: 'unknown',
        note: `Your level is ${profile.educationLevel}`,
      };
    }

    return {
      requirement: req,
      status: 'unknown',
      note: 'Check official post for details',
    };
  });
}
