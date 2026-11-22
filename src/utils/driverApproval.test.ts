import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDriverOperate,
  DEFAULT_INITIAL_DRIVER_APPROVAL,
  DRIVER_APPROVED_PUSH_BODY,
  getApprovalPushPayload,
  isDriverApproved,
  normalizeDriverApprovalStatus,
} from './driverApproval';

test('new driver defaults to pending_approval and is blocked from operating', () => {
  assert.equal(DEFAULT_INITIAL_DRIVER_APPROVAL, 'pending_approval');
  assert.equal(normalizeDriverApprovalStatus(undefined), 'pending_approval');
  assert.equal(isDriverApproved({ approvalStatus: 'pending_approval' }), false);
  assert.equal(isDriverApproved({ approvalStatus: 'rejected' }), false);
  assert.equal(isDriverApproved({ approvalStatus: 'correction_requested' }), false);
  assert.equal(isDriverApproved({ approvalStatus: 'approved' }), true);
});

test('canDriverOperate requires both approved driver profile and unrestricted user account', () => {
  const activeUser = { active: true, moderationStatus: 'active' as const };
  assert.equal(canDriverOperate({ approvalStatus: 'pending_approval' }, activeUser), false);
  assert.equal(canDriverOperate({ approvalStatus: 'approved' }, activeUser), true);
  assert.equal(
    canDriverOperate(
      { approvalStatus: 'approved' },
      { active: false, moderationStatus: 'banned' }
    ),
    false
  );
});

test('getApprovalPushPayload produces exact required copy and deterministic idempotency key', () => {
  const p1 = getApprovalPushPayload({
    driverId: 'drv_123',
    reviewedAt: '2026-11-22T12:00:00.000Z',
  });
  const p2 = getApprovalPushPayload({
    driverId: 'drv_123',
    reviewedAt: '2026-11-22T12:00:00.000Z',
  });
  assert.equal(p1.body, DRIVER_APPROVED_PUSH_BODY);
  assert.deepEqual(p1.externalUserIds, ['drv_123']);
  assert.equal(p1.idempotencyKey, p2.idempotencyKey);
});
