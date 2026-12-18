import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveFirstName, formatTimezoneOptionLabel, getTimezoneOptions } from './timezones.ts';

test('formatTimezoneOptionLabel formats Africa/Lagos as Lagos (WAT) and UTC cleanly', () => {
  const options = getTimezoneOptions('Africa/Lagos');
  const lagos = options.find((o) => o.iana === 'Africa/Lagos');
  const utc = options.find((o) => o.iana === 'UTC');
  assert.equal(lagos?.label, 'Lagos (WAT)');
  assert.equal(utc?.label, 'UTC');
  assert.equal(formatTimezoneOptionLabel('Africa/Lagos', 'Lagos', 'WAT'), 'Lagos (WAT)');
});

test('getTimezoneOptions prepends custom browser timezone when not in curated list', () => {
  const options = getTimezoneOptions('Asia/Tokyo');
  assert.equal(options[0].iana, 'Asia/Tokyo');
  assert.match(options[0].label, /Tokyo/);
});

test('deriveFirstName extracts first name cleanly', () => {
  assert.equal(deriveFirstName('Ola Adeyemi'), 'Ola');
  assert.equal(deriveFirstName('', 'mowa@example.com'), 'mowa');
});
