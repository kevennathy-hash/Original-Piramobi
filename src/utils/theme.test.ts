import assert from 'node:assert/strict';
import test from 'node:test';
import { getNextTheme, resolveInitialTheme } from './theme';

test('resolveInitialTheme defaults to dark when no saved preference exists', () => {
  assert.equal(resolveInitialTheme(null), 'dark');
  assert.equal(resolveInitialTheme(undefined), 'dark');
  assert.equal(resolveInitialTheme('invalid'), 'dark');
});

test('resolveInitialTheme respects saved light or dark preference', () => {
  assert.equal(resolveInitialTheme('light'), 'light');
  assert.equal(resolveInitialTheme('dark'), 'dark');
});

test('getNextTheme toggles cleanly between dark and light', () => {
  assert.equal(getNextTheme('dark'), 'light');
  assert.equal(getNextTheme('light'), 'dark');
});
