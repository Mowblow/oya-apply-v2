import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseThemePreference,
  resolveEffectiveTheme,
  toggleEffectiveTheme,
} from './theme';

test('parseThemePreference defaults invalid values to system', () => {
  assert.equal(parseThemePreference(null), 'system');
  assert.equal(parseThemePreference(undefined), 'system');
  assert.equal(parseThemePreference('midnight'), 'system');
  assert.equal(parseThemePreference('light'), 'light');
  assert.equal(parseThemePreference('dark'), 'dark');
  assert.equal(parseThemePreference('system'), 'system');
});

test('resolveEffectiveTheme honors explicit light/dark and falls back to system', () => {
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
});

test('toggleEffectiveTheme flips between dark and light', () => {
  assert.equal(toggleEffectiveTheme('light'), 'dark');
  assert.equal(toggleEffectiveTheme('dark'), 'light');
});
