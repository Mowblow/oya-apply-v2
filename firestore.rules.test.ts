import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules covers every collection in firebase-blueprint.json', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.deepEqual(paths.sort(), [
    '/extractionLogs/{logId}',
    '/opportunities/{opportunityId}',
    '/reminders/{reminderId}',
    '/users/{uid}',
  ]);

  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /match \/users\/\{uid\}/);
  assert.match(rulesText, /match \/opportunities\/\{opportunityId\}/);
  assert.match(rulesText, /match \/reminders\/\{reminderId\}/);
  assert.match(rulesText, /match \/extractionLogs\/\{logId\}/);
});

test('Dirty Dozen security invariants are enforced in firestore.rules', () => {
  // 1 & 2: PII isolation and strict ownership on users
  assert.match(rulesText, /allow list: if false;/);
  assert.match(rulesText, /isOwner\(uid\) && \(resource == null \|\| existing\(\)\.userId == request\.auth\.uid\)/);

  // 3: Verified email required for writes
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);

  // 4 & 5: Strict key allowlists + immutable userId
  assert.match(rulesText, /hasOnly\(/);
  assert.match(rulesText, /incoming\(\)\.userId == existing\(\)\.userId/);

  // 6 & 7: Category enum & bounded requirements list
  assert.match(rulesText, /'scholarship', 'internship', 'job', 'grant', 'fellowship', 'other'/);
  assert.match(rulesText, /reqs\.size\(\) <= 25/);

  // 8 & 9: Reminder ID deduplication and parent opportunity ownership check
  assert.match(rulesText, /reminderId == data\.opportunityId \+ '_' \+ data\.kind/);
  assert.match(rulesText, /existsAfter\(/);
  assert.match(rulesText, /getAfter\(/);

  // 10 & 11: ID regex & server request.time checks
  assert.match(rulesText, /isValidId\(/);
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);

  // 12: Secure list queries enforce resource.data.userId == request.auth.uid
  assert.match(rulesText, /allow list: if isSignedIn\(\) && existing\(\)\.userId == request\.auth\.uid;/);

  // 13: Clients can never create or update is_admin
  assert.match(rulesText, /!\('is_admin' in incoming\(\)\)/);
  const updateBlock = rulesText.match(/allow update: if isVerifiedUser\(\)[\s\S]*?affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/);
  assert.ok(updateBlock);
  assert.doesNotMatch(updateBlock[1], /'is_admin'/);

  // 14: eligibility, skills, and eligibilityOverrides are validated and allowed on opportunity writes
  assert.match(rulesText, /\(!\('eligibility' in data\) \|\| isValidRequirements\(data\.eligibility\)\)/);
  assert.match(rulesText, /\(!\('skills' in data\) \|\| isValidRequirements\(data\.skills\)\)/);
  assert.match(rulesText, /\(!\('eligibilityOverrides' in data\) \|\| \(data\.eligibilityOverrides is map && data\.eligibilityOverrides\.size\(\) <= 25\)\)/);
});
