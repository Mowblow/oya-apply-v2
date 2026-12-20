import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeadlineUtcIso,
  checkProfileEligibility,
  computeReminderSchedule,
  getCountdownDisplay,
  getEligibilityRuleKey,
  groupOpportunities,
  mergeLocationEligibilityRules,
  normalizeEligibilityAndSkills,
  parseChecklistItem,
  splitCommaSeparatedChecklistItems,
  splitEligibilityAndDocuments,
  summarizeEligibility,
} from './deadline.ts';
import { determineTimerCadence } from './useLiveNow.ts';
import type { Opportunity } from '../types.ts';

test('buildDeadlineUtcIso defaults missing time to 23:59 and missing timezone to user timezone', () => {
  const res = buildDeadlineUtcIso({
    date: '2026-12-17',
    time: null,
    timezone: null,
    userTimezone: 'Africa/Lagos',
  });
  // Africa/Lagos is UTC+1, so 23:59 WAT == 22:59 UTC
  assert.equal(res.deadlineAtIso, '2026-12-17T22:59:00.000Z');
  assert.equal(res.resolvedTimezone, 'Africa/Lagos');
  assert.equal(res.defaultedTime, true);
});

test('buildDeadlineUtcIso respects explicit time and timezone', () => {
  const res = buildDeadlineUtcIso({
    date: '2026-12-21',
    time: '17:00',
    timezone: 'Europe/London',
    userTimezone: 'Africa/Lagos',
  });
  assert.equal(res.deadlineAtIso, '2026-12-21T17:00:00.000Z');
  assert.equal(res.resolvedTimezone, 'Europe/London');
  assert.equal(res.defaultedTime, false);
});

test('buildDeadlineUtcIso returns null for missing or rolling deadlines', () => {
  const res = buildDeadlineUtcIso({
    date: null,
    time: null,
    timezone: null,
    userTimezone: 'Africa/Lagos',
  });
  assert.equal(res.deadlineAtIso, null);
});

test('computeReminderSchedule handles closing today, under 3d, 3-14d, 15-45d, and >45d brackets', () => {
  // Closing today -> no reminders and closesToday = true
  const closingToday = computeReminderSchedule(
    '2026-12-14T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(closingToday.closesToday, true);
  assert.deepEqual(closingToday.upcoming, []);

  // Under 3 days (2 days away): next_day (15 Dec) and day_of (16 Dec)
  const twoDays = computeReminderSchedule(
    '2026-12-16T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.deepEqual(twoDays.upcoming.map((u) => u.kind), ['next_day', 'day_of']);
  assert.equal(twoDays.upcoming[0].sendAtIso, '2026-12-15T08:00:00.000Z');
  assert.equal(twoDays.upcoming[1].sendAtIso, '2026-12-16T08:00:00.000Z');

  // 3 to 14 days (10 days away): next_day, 2d, day_of
  const tenDays = computeReminderSchedule(
    '2026-12-24T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.deepEqual(tenDays.upcoming.map((u) => u.kind), ['next_day', '2d', 'day_of']);

  // 15 to 45 days (20 days away): next_day, 7d, 2d, day_of
  const twentyDays = computeReminderSchedule(
    '2027-01-03T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.deepEqual(twentyDays.upcoming.map((u) => u.kind), ['next_day', '7d', '2d', 'day_of']);

  // Over 45 days (60 days away): next_day, halfway, 7d, 2d, day_of (<= 5 max)
  const sixtyDays = computeReminderSchedule(
    '2027-02-12T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.deepEqual(sixtyDays.upcoming.map((u) => u.kind), ['next_day', 'halfway', '7d', '2d', 'day_of']);
  assert.equal(sixtyDays.upcoming.length, 5);
});

test('getCountdownDisplay formats >7d, <=7d, last 24h (orange), and Closed accurately', () => {
  // Last 24 hours: HH:MM:SS left, orange
  const lastDay = getCountdownDisplay(
    '2026-12-15T18:42:08.000Z',
    'Africa/Lagos',
    '2026-12-15T05:00:00.000Z'
  );
  assert.equal(lastDay.kind, 'hours');
  assert.equal(lastDay.value, '13:42:08');
  assert.equal(lastDay.unit, 'left');
  assert.equal(lastDay.liveText, '13:42:08 left');
  assert.equal(lastDay.isUrgent, true);
  assert.equal(lastDay.isWithinThreeDays, true);

  // 2d 14h 32m 15s: <= 7 days -> includes seconds; <= 3 days -> isWithinThreeDays true, isUrgent false
  const underWeek = getCountdownDisplay(
    '2026-12-17T04:32:15.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(underWeek.kind, 'soon');
  assert.equal(underWeek.liveText, '2d 14h 32m 15s');
  assert.deepEqual(underWeek.parts, [
    { num: '2', unit: 'd' },
    { num: '14', unit: 'h' },
    { num: '32', unit: 'm' },
    { num: '15', unit: 's' },
  ]);
  assert.equal(underWeek.isUrgent, false);
  assert.equal(underWeek.isWithinThreeDays, true);

  // 4d 8h 23m 41s: <= 7 days -> shows seconds, > 3 days -> isWithinThreeDays false
  const fourDays = getCountdownDisplay(
    '2026-12-18T22:23:41.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(fourDays.kind, 'soon');
  assert.equal(fourDays.liveText, '4d 8h 23m 41s');
  assert.equal(fourDays.isWithinThreeDays, false);

  // More than 7 days: "23 days left"
  const overWeek = getCountdownDisplay(
    '2027-01-06T14:00:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(overWeek.kind, 'days');
  assert.equal(overWeek.liveText, '23 days left');
  assert.equal(overWeek.isUrgent, false);
  assert.equal(overWeek.isWithinThreeDays, false);

  // Past deadline: "Closed"
  const closed = getCountdownDisplay(
    '2026-12-13T14:00:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(closed.kind, 'closed');
  assert.equal(closed.liveText, 'Closed');
  assert.equal(closed.isClosed, true);
  assert.equal(closed.isWithinThreeDays, false);

  const missing = getCountdownDisplay(null, 'Africa/Lagos');
  assert.equal(missing.kind, 'none');
  assert.equal(missing.value, '?');
  assert.equal(missing.liveText, 'No date');
});

test('determineTimerCadence uses 1s when any active deadline is <= 7 days away and 1m otherwise', () => {
  const now = Date.parse('2026-12-15T12:00:00.000Z');
  assert.equal(determineTimerCadence(['2026-12-15T20:00:00.000Z'], now), 'second');
  assert.equal(determineTimerCadence(['2026-12-18T12:00:00.000Z'], now), 'second');
  assert.equal(determineTimerCadence(['2026-12-22T12:00:00.000Z'], now), 'second');
  assert.equal(determineTimerCadence(['2026-12-23T12:00:00.000Z'], now), 'minute');
  assert.equal(determineTimerCadence(['2026-12-14T12:00:00.000Z', null], now), 'minute');
});

test('groupOpportunities separates This week, Later, and Closed sorted by deadline', () => {
  const now = '2026-12-14T14:00:00.000Z';
  const base: Omit<Opportunity, 'id' | 'title' | 'deadlineAt' | 'status'> = {
    userId: 'u1',
    category: 'scholarship',
    organisation: 'Org',
    deadlineSourceText: '',
    deadlineConfidence: 'high',
    opensAt: null,
    benefits: '',
    requirements: [],
    applicationUrl: '',
    sourceType: 'text',
    rawInput: '',
    appliedAt: null,
    createdAt: now,
  };

  const items: Opportunity[] = [
    { ...base, id: '1', title: 'Later', deadlineAt: '2027-01-03T22:59:00.000Z', status: 'saved' },
    { ...base, id: '2', title: 'This Week', deadlineAt: '2026-12-17T22:59:00.000Z', status: 'saved' },
    { ...base, id: '3', title: 'No Date', deadlineAt: null, status: 'saved' },
    { ...base, id: '4', title: 'Past', deadlineAt: '2026-12-10T22:59:00.000Z', status: 'saved' },
    { ...base, id: '5', title: 'Applied', deadlineAt: '2026-12-16T22:59:00.000Z', status: 'applied' },
  ];

  const grouped = groupOpportunities(items, now);
  assert.deepEqual(grouped.thisWeek.map((o) => o.id), ['2']);
  assert.deepEqual(grouped.later.map((o) => o.id), ['1', '3']);
  assert.deepEqual(grouped.closed.map((o) => o.id), ['4']);
});

test('checkProfileEligibility returns meets, does_not_meet, and unsure plus overall summary', () => {
  const checks = checkProfileEligibility(
    ['Nigerian undergraduate', '200 to 400 level', 'Minimum CGPA of 3.5', 'Computer Science student', 'Under 25 years old'],
    {
      userId: 'u1',
      fullName: 'Ola',
      email: 'ola@example.com',
      timezone: 'Africa/Lagos',
      remindersEnabled: true,
      nationality: 'Nigerian',
      educationLevel: 'Undergraduate',
      level: '400 level',
      course: 'Computer Science',
    }
  );
  assert.equal(checks[0].status, 'meets');
  assert.equal(checks[1].status, 'meets');
  assert.equal(checks[2].status, 'unsure');
  assert.equal(checks[2].missingProfileField, 'cgpa');
  assert.equal(checks[3].status, 'meets');
  assert.equal(checks[4].status, 'unsure');
  assert.equal(summarizeEligibility(checks).overall, 'unsure');

  const failing = checkProfileEligibility(
    ['Minimum CGPA of 4.5'],
    {
      userId: 'u1',
      fullName: 'Ola',
      email: 'ola@example.com',
      timezone: 'Africa/Lagos',
      remindersEnabled: true,
      cgpa: '3.8',
      cgpaScale: '5.0',
    }
  );
  assert.equal(failing[0].status, 'does_not_meet');
  assert.equal(summarizeEligibility(failing).overall, 'does_not_meet');

  const passing = checkProfileEligibility(
    ['Nigerian undergraduate', 'Minimum CGPA of 3.5'],
    {
      userId: 'u1',
      fullName: 'Ola',
      email: 'ola@example.com',
      timezone: 'Africa/Lagos',
      remindersEnabled: true,
      nationality: 'Nigerian',
      educationLevel: 'Undergraduate',
      cgpa: '4.1',
      cgpaScale: '5.0',
    }
  );
  assert.equal(summarizeEligibility(passing).overall, 'meets');
});

test('splitEligibilityAndDocuments keeps eligibility rules out of What you need', () => {
  const legacy = splitEligibilityAndDocuments(undefined, [
    'Nigerian undergraduate',
    'Minimum CGPA of 3.5',
    'Academic transcript',
    'Personal statement (500 words, PDF)',
    'Two recommendation letters',
    'Under 25 years old',
  ]);
  assert.deepEqual(legacy.eligibility, [
    'Nigerian undergraduate',
    'Minimum CGPA of 3.5',
    'Under 25 years old',
  ]);
  assert.deepEqual(legacy.requirements, [
    'Academic transcript',
    'Personal statement (500 words, PDF)',
    'Two recommendation letters',
  ]);

  const noDocs = splitEligibilityAndDocuments(
    ['Nigerian graduate', 'Minimum Second Class Upper (2:1)'],
    ['Must be under 30 years old']
  );
  assert.deepEqual(noDocs.requirements, []);
  assert.equal(noDocs.eligibility.length, 3);
});

test('splitCommaSeparatedChecklistItems splits legacy lists safely and preserves details', () => {
  assert.deepEqual(
    splitCommaSeparatedChecklistItems([
      'CV, Academic transcript, Passport photo, and Recommendation letter (2)',
    ]),
    ['CV', 'Academic transcript', 'Passport photo', 'Recommendation letter (2)']
  );

  assert.deepEqual(
    splitCommaSeparatedChecklistItems([
      'Required documents: CV, Personal statement (500 words, PDF), Academic transcript',
    ]),
    ['CV', 'Personal statement (500 words, PDF)', 'Academic transcript']
  );

  assert.deepEqual(
    splitCommaSeparatedChecklistItems([
      'Essay: 500 words on leadership, impact, and goals',
    ]),
    ['Essay: 500 words on leadership, impact, and goals']
  );
});

test('parseChecklistItem separates item title and muted detail while keeping counts in title', () => {
  assert.deepEqual(parseChecklistItem('Essay: 500 words on leadership'), {
    label: 'Essay',
    detail: '500 words on leadership',
  });
  assert.deepEqual(parseChecklistItem('Personal statement (500 words, PDF)'), {
    label: 'Personal statement',
    detail: '500 words, PDF',
  });
  assert.deepEqual(parseChecklistItem('Recommendation letter (2)'), {
    label: 'Recommendation letter (2)',
    detail: null,
  });
  assert.deepEqual(parseChecklistItem('CV'), {
    label: 'CV',
    detail: null,
  });
});

test('mergeLocationEligibilityRules merges related regions into one rule', () => {
  assert.deepEqual(
    mergeLocationEligibilityRules([
      'Based in LATAM',
      'Africa',
      'Eastern Europe',
      '3+ years of experience',
    ]),
    ['Location: LATAM, Africa or Eastern Europe', '3+ years of experience']
  );
});

test('normalizeEligibilityAndSkills cleans noisy Full-Stack Developer job post and caps at 6 rules', () => {
  const result = normalizeEligibilityAndSkills({
    category: 'job',
    eligibility: [
      'Based in LATAM',
      'Africa',
      'Eastern Europe',
      '3+ years of full-stack experience',
      'Experience with Python, REST APIs, PostgreSQL, and Rust',
      'Familiarity with HubSpot CRM and AWS cloud',
      'Must overlap with US business hours',
      'Strong communication skills',
      'Computer Science degree',
      'Minimum CGPA of 3.0',
      'Under 35 years old',
      'Master’s degree',
      'Extra rule beyond six',
    ],
    requirements: ['CV', 'GitHub portfolio'],
  });

  assert.equal(result.eligibility.length, 6);
  assert.equal(result.eligibility[0], 'Location: LATAM, Africa or Eastern Europe');
  assert.ok(result.eligibility.includes('3+ years of full-stack experience'));
  assert.ok(!result.eligibility.some((e) => /business hours/i.test(e)));
  assert.ok(!result.eligibility.some((e) => /python|rust|hubspot/i.test(e)));
  assert.ok(result.skills.includes('Python'));
  assert.ok(result.skills.includes('Rust'));
  assert.ok(result.skills.includes('PostgreSQL'));
  assert.deepEqual(result.requirements, ['CV', 'GitHub portfolio']);
});

test('checkProfileEligibility ignores business hours for course check, omits generic noise, and applies user overrides', () => {
  const profile = {
    userId: 'u1',
    fullName: 'Ola',
    email: 'ola@example.com',
    timezone: 'Africa/Lagos',
    remindersEnabled: true,
    nationality: 'Nigerian',
    countryOfResidence: 'Nigeria',
    course: 'Business Administration',
  };

  const hoursCheck = checkProfileEligibility(
    ['Must overlap with US business hours', 'Custom obscure criterion'],
    profile
  );
  assert.equal(hoursCheck[0].status, 'unsure');
  assert.equal(hoursCheck[0].note, '');
  assert.equal(hoursCheck[1].note, '');

  const rule = '3+ years of experience';
  const ruleKey = getEligibilityRuleKey(rule);
  const auto = checkProfileEligibility([rule, 'Location: LATAM, Africa or Eastern Europe'], profile);
  assert.equal(auto[0].status, 'unsure');
  assert.equal(auto[1].status, 'meets');
  assert.equal(summarizeEligibility(auto).overall, 'unsure');

  const overriddenMet = checkProfileEligibility(
    [rule, 'Location: LATAM, Africa or Eastern Europe'],
    profile,
    { [ruleKey]: 'meets' }
  );
  assert.equal(overriddenMet[0].status, 'meets');
  assert.equal(overriddenMet[0].overridden, true);
  assert.equal(summarizeEligibility(overriddenMet).overall, 'meets');

  const overriddenNo = checkProfileEligibility(
    [rule, 'Location: LATAM, Africa or Eastern Europe'],
    profile,
    { [ruleKey]: 'does_not_meet' }
  );
  assert.equal(overriddenNo[0].status, 'does_not_meet');
  assert.equal(summarizeEligibility(overriddenNo).overall, 'does_not_meet');
});
