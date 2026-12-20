import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminDashboardData,
  normalizeExtractionFailureReason,
  parseProviderAndModel,
  usersRowsToCsv,
} from './adminMetrics.ts';

test('parseProviderAndModel parses prefixed provider:model strings and strips link fetch metadata', () => {
  assert.deepEqual(parseProviderAndModel('groq:openai/gpt-oss-120b|reader:200:4500'), {
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
  });
  assert.deepEqual(parseProviderAndModel('gemini:gemini-4-hydrogen'), {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
  });
  assert.deepEqual(parseProviderAndModel('gemini-4-hydrogen'), {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
  });
});

test('normalizeExtractionFailureReason groups common failure messages cleanly', () => {
  assert.equal(
    normalizeExtractionFailureReason("We couldn't read enough text from that link"),
    'Link could not be fetched'
  );
  assert.equal(
    normalizeExtractionFailureReason('Schema validation failed: Field "title" must be a string.'),
    'Invalid AI JSON output'
  );
  assert.equal(normalizeExtractionFailureReason('HTTP 429 rate limit exceeded'), 'Rate limit (429)');
});

test('computeAdminDashboardData computes overview, users, AI health (last 50 failed), and sorted feedback', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
  const dashboard = computeAdminDashboardData({
    nowMs,
    timezone: 'Africa/Lagos',
    users: [
      {
        id: 'u1',
        userId: 'u1',
        fullName: 'Tolu Adeyemi',
        email: 'tolu@example.com',
        createdAt: '2026-12-20T09:00:00.000Z',
        lastActiveAt: '2026-12-20T11:30:00.000Z',
        onboarded: true,
        remindersEnabled: true,
      },
      {
        id: 'u2',
        userId: 'u2',
        fullName: 'Adaeze Obi',
        email: 'ada@example.com',
        createdAt: '2026-12-16T09:00:00.000Z',
        lastActiveAt: null,
        onboarded: false,
        remindersEnabled: false,
      },
      {
        id: 'u3',
        userId: 'u3',
        fullName: 'Chidi Eze',
        email: 'chidi@example.com',
        createdAt: '2026-12-01T09:00:00.000Z',
        onboarded: true,
        remindersEnabled: true,
      },
    ],
    opportunities: [
      { id: 'o1', userId: 'u1', status: 'applied', appliedAt: '2026-12-20T10:00:00.000Z' },
      { id: 'o2', userId: 'u1', status: 'saved', appliedAt: null },
      { id: 'o3', userId: 'u2', status: 'saved', appliedAt: null },
    ],
    extractionLogs: [
      {
        id: 'l1',
        userId: 'u1',
        inputType: 'text',
        model: 'groq:openai/gpt-oss-120b',
        durationMs: 1200,
        error: null,
        createdAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'l2',
        userId: 'u1',
        inputType: 'link',
        model: 'groq:openai/gpt-oss-120b|reader:403:0',
        durationMs: 2400,
        rawInput: 'https://example.com/opp',
        error: 'direct=403(0) | reader=403(0)',
        createdAt: '2026-12-20T11:00:00.000Z',
      },
      {
        id: 'l3',
        userId: 'u2',
        inputType: 'screenshot',
        model: 'gemini:gemini-4-hydrogen',
        durationMs: 1800,
        error: null,
        createdAt: '2026-12-18T11:00:00.000Z',
      },
    ],
    feedback: [
      {
        id: 'f1',
        userId: 'u1',
        email: 'tolu@example.com',
        type: 'bug',
        message: 'Older message',
        canContact: true,
        page: '/tracker',
        device: 'Chrome on Android',
        appVersion: '1.0.0',
        status: 'new',
        createdAt: '2026-12-18T10:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
      {
        id: 'f2',
        userId: 'u2',
        email: 'ada@example.com',
        type: 'idea',
        message: 'Newer message',
        canContact: false,
        page: '/profile',
        device: 'Safari on iOS',
        appVersion: '1.0.0',
        status: 'in_progress',
        adminNote: 'Reviewing',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
    ],
    reminders: {
      dbConfigured: true,
      dbReachable: true,
      counts: { scheduled: 4, sent: 9, failed: 2, cancelled: 1 },
      items: [],
    },
  });

  assert.equal(dashboard.overview.totalUsers, 3);
  assert.equal(dashboard.overview.newUsersToday, 1);
  assert.equal(dashboard.overview.newUsersThisWeek, 2);
  assert.equal(dashboard.overview.usersWithTwoPlusOpps, 1);
  assert.equal(dashboard.overview.totalOpportunities, 3);
  assert.equal(dashboard.overview.iveAppliedTaps, 1);
  assert.equal(dashboard.overview.readsToday, 2);
  assert.equal(dashboard.overview.readSuccessRate, 66.7);
  assert.equal(dashboard.overview.remindersSentThisWeek, 9);
  assert.equal(dashboard.overview.remindersFailedThisWeek, 2);

  assert.equal(dashboard.aiHealth.averageReadTimeMs, 1800);
  assert.equal(dashboard.aiHealth.failedReads.length, 1);
  assert.equal(dashboard.aiHealth.failedReads[0].rawInput, 'https://example.com/opp');
  assert.equal(dashboard.feedback[0].id, 'f2'); // newest first
  assert.equal(dashboard.feedback[1].id, 'f1');
});

test('usersRowsToCsv escapes quotes, commas, and spreadsheet formula prefixes', () => {
  const csv = usersRowsToCsv([
    {
      userId: 'u1',
      fullName: '=HYPERLINK("bad"), "Tolu"',
      email: 'tolu@example.com',
      createdAt: '2026-12-20T09:00:00.000Z',
      lastActiveAt: null,
      opportunitiesCount: 3,
      onboarded: true,
      remindersEnabled: false,
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^"'=HYPERLINK\(""bad""\), ""Tolu""",tolu@example\.com,/);
});
