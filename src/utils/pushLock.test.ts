import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePushProtectionState } from './pushLock';

test('evaluatePushProtectionState prompts on first entry when browser permission is default', () => {
  const state = evaluatePushProtectionState({
    runningInMedianApp: false,
    browserPermission: 'default',
    hasRegisteredToken: false,
    storedLockFlag: false,
  });
  assert.equal(state.isEnabled, false);
  assert.equal(state.isLocked, false);
  assert.equal(state.canPromptFirstEntry, true);
});

test('evaluatePushProtectionState locks notifications permanently once granted', () => {
  const state = evaluatePushProtectionState({
    runningInMedianApp: false,
    browserPermission: 'granted',
    hasRegisteredToken: false,
    storedLockFlag: false,
  });
  assert.equal(state.isEnabled, true);
  assert.equal(state.isLocked, true);
  assert.equal(state.canPromptFirstEntry, false);
});

test('evaluatePushProtectionState locks notifications inside Median Android app', () => {
  const state = evaluatePushProtectionState({
    runningInMedianApp: true,
    browserPermission: 'unsupported',
    hasRegisteredToken: false,
    storedLockFlag: false,
  });
  assert.equal(state.isEnabled, true);
  assert.equal(state.isLocked, true);
  assert.equal(state.canPromptFirstEntry, false);
});

test('evaluatePushProtectionState does not show first-entry prompt if already locked', () => {
  const state = evaluatePushProtectionState({
    runningInMedianApp: false,
    browserPermission: 'default',
    hasRegisteredToken: false,
    storedLockFlag: true,
  });
  assert.equal(state.isLocked, true);
  assert.equal(state.canPromptFirstEntry, false);
});
