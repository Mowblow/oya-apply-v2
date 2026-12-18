import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeadlineUtcIso,
  checkProfileEligibility,
  computeReminderSchedule,
  getCountdownDisplay,
  groupOpportunities,
} from './deadline.ts';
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

test('getCountdownDisplay shows hours on last day and marks <= 3 days urgent', () => {
  const lastDay = getCountdownDisplay(
    '2026-12-15T12:00:00.000Z',
    'Africa/Lagos',
    '2026-12-15T05:00:00.000Z'
  );
  assert.equal(lastDay.kind, 'hours');
  assert.equal(lastDay.value, '7');
  assert.equal(lastDay.unit, 'hours left');
  assert.equal(lastDay.isUrgent, true);

  const sixDays = getCountdownDisplay(
    '2026-12-21T22:59:00.000Z',
    'Africa/Lagos',
    '2026-12-14T14:00:00.000Z'
  );
  assert.equal(sixDays.kind, 'days');
  assert.equal(sixDays.isUrgent, false);

  const missing = getCountdownDisplay(null, 'Africa/Lagos');
  assert.equal(missing.kind, 'none');
  assert.equal(missing.value, '?');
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

test('checkProfileEligibility identifies matches and missing profile fields', () => {
  const checks = checkProfileEligibility(
    ['Nigerian undergraduate', '200 to 400 level', 'Minimum CGPA of 3.5'],
    {
      userId: 'u1',
      fullName: 'Ola',
      email: 'ola@example.com',
      timezone: 'Africa/Lagos',
      remindersEnabled: true,
      nationality: 'Nigerian',
      educationLevel: 'Undergraduate',
      level: '400 level',
    }
  );
  assert.equal(checks[0].status, 'match');
  assert.equal(checks[1].status, 'match');
  assert.equal(checks[2].status, 'unknown');
  assert.equal(checks[2].missingProfileField, 'cgpa');
});
