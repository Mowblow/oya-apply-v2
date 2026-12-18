import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReminderEmail,
  escapeHtml,
  sanitizeHttpUrl,
  selectRequirementsForEmail,
} from './emailTemplate.ts';
import { describeRemindersDbError, validateRemindersDbUrl } from './remindersDb.ts';
import { isCronSecretMatch } from './remindersService.ts';

test('escapeHtml and sanitizeHttpUrl block unsafe HTML and javascript: URLs', () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,hi'), null);
  assert.equal(sanitizeHttpUrl('https://example.com/apply?id=1'), 'https://example.com/apply?id=1');
});

test('selectRequirementsForEmail lists all items on first email and only unticked items on later emails', () => {
  const reqs = ['Transcript', 'Recommendation letter', 'Personal statement'];
  const done = ['Transcript', 'Personal statement'];

  assert.deepEqual(selectRequirementsForEmail(reqs, done, true), reqs);
  assert.deepEqual(selectRequirementsForEmail(reqs, done, false), ['Recommendation letter']);
});

test('buildReminderEmail formats subject, checklist, action links, and footer cleanly', () => {
  const email = buildReminderEmail({
    firstName: 'Ola',
    timezone: 'Africa/Lagos',
    appBaseUrl: 'https://oyaapply.example',
    unsubscribeToken: 'unsub_token_1234567890',
    nowIso: '2026-12-17T08:00:00.000Z',
    items: [
      {
        opportunityId: 'opp1',
        title: 'Bright Futures Scholarship',
        benefits: '₦500,000 tuition support',
        requirements: ['Transcript', 'CGPA 3.5'],
        completedRequirements: ['Transcript'],
        isFirstEmailForOpportunity: false,
        applicationUrl: 'https://bright.example/apply',
        deadlineAtIso: '2026-12-19T22:59:00.000Z',
        actionToken: 'act_token_1234567890',
      },
    ],
  });

  assert.equal(email.subject, 'Ola, Bright Futures Scholarship closes in 2 days');
  assert.match(email.html, /https:\/\/oyaapply\.example\/api\/applied\?token=act_token_1234567890/);
  assert.match(email.html, /https:\/\/oyaapply\.example\/api\/unsubscribe\?token=unsub_token_1234567890/);
  assert.match(email.html, /CGPA 3\.5/);
  assert.doesNotMatch(email.html, /<li>Transcript<\/li>/);
});

test('isCronSecretMatch enforces constant-time exact secret match', () => {
  assert.equal(isCronSecretMatch('my-secret-123', 'my-secret-123'), true);
  assert.equal(isCronSecretMatch('my-secret-124', 'my-secret-123'), false);
  assert.equal(isCronSecretMatch('', 'my-secret-123'), false);
  assert.equal(isCronSecretMatch(undefined, 'my-secret-123'), false);
});

test('validateRemindersDbUrl rejects https project URLs and accepts postgres URLs', () => {
  assert.equal(validateRemindersDbUrl('https://abc.supabase.co').valid, false);
  assert.equal(
    validateRemindersDbUrl('postgresql://postgres.abc:secret@aws-0-eu-west-2.pooler.supabase.com:6543/postgres').valid,
    true
  );
});

test('describeRemindersDbError explains ETIMEDOUT AggregateErrors without crashing', () => {
  const agg = new AggregateError(
    [new Error('connect ETIMEDOUT 104.18.38.10:5432'), new Error('connect ETIMEDOUT 172.64.149.246:5432')],
    ''
  );
  const msg = describeRemindersDbError(agg);
  assert.match(msg, /Session Pooler/i);
  assert.match(
    describeRemindersDbError(new Error('Connection terminated due to connection timeout')),
    /Session Pooler/i
  );
});
