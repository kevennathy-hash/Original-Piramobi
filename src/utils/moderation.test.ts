import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterReports,
  isUserCurrentlyRestricted,
  mapPenaltyToUserModeration,
  validatePenaltyInput,
} from './moderation';
import type { ReportRecord } from '../types';

test('isUserCurrentlyRestricted enforces temporary blocks, suspensions, permanent bans, and respects expiration', () => {
  const now = new Date('2026-11-22T12:00:00.000Z').getTime();

  assert.equal(isUserCurrentlyRestricted({ active: true, moderationStatus: 'active' }, now), false);
  assert.equal(isUserCurrentlyRestricted({ active: true, moderationStatus: 'warned' }, now), false);
  assert.equal(isUserCurrentlyRestricted({ active: false, moderationStatus: 'banned' }, now), true);

  // Active suspension window
  assert.equal(
    isUserCurrentlyRestricted(
      {
        active: false,
        moderationStatus: 'suspended',
        moderationStartsAt: '2026-11-22T10:00:00.000Z',
        moderationEndsAt: '2026-11-23T10:00:00.000Z',
      },
      now
    ),
    true
  );

  // Expired suspension automatically lifts restriction evaluation
  assert.equal(
    isUserCurrentlyRestricted(
      {
        active: false,
        moderationStatus: 'temporarily_blocked',
        moderationStartsAt: '2026-11-20T10:00:00.000Z',
        moderationEndsAt: '2026-11-21T10:00:00.000Z',
      },
      now
    ),
    false
  );
});

test('validatePenaltyInput validates time ranges for suspensions and extra confirmation for permanent ban', () => {
  assert.equal(
    validatePenaltyInput({
      penaltyType: 'suspension',
      reason: 'Reincidência grave',
      startsAt: '2026-11-22T14:00:00.000Z',
      endsAt: '2026-11-22T12:00:00.000Z',
    }).valid,
    false
  );

  assert.equal(
    validatePenaltyInput({
      penaltyType: 'permanent_ban',
      reason: 'Agressão confirmada',
      permanentBanConfirmed: false,
    }).valid,
    false
  );

  assert.equal(
    validatePenaltyInput({
      penaltyType: 'permanent_ban',
      reason: 'Agressão confirmada',
      permanentBanConfirmed: true,
    }).valid,
    true
  );
});

test('mapPenaltyToUserModeration produces accurate user lock fields and filterReports filters by category/status', () => {
  const mod = mapPenaltyToUserModeration({
    penaltyType: 'temporary_block',
    reason: 'Cobrança indevida confirmada',
    startsAt: '2026-11-22T12:00:00.000Z',
    endsAt: '2026-11-24T12:00:00.000Z',
    adminId: 'admin_1',
    nowIso: '2026-11-22T12:00:00.000Z',
  });
  assert.equal(mod.active, false);
  assert.equal(mod.moderationStatus, 'temporarily_blocked');

  const reports: ReportRecord[] = [
    {
      id: 'rep_1',
      rideId: 'r1',
      reporterId: 'p1',
      reporterName: 'Ana',
      reporterRole: 'passenger',
      reportedUserId: 'd1',
      reportedUserName: 'Carlos',
      reportedUserRole: 'driver',
      category: 'payment_issues',
      description: 'Teste',
      status: 'open',
      createdAt: '2026-11-22T10:00:00.000Z',
      updatedAt: '2026-11-22T10:00:00.000Z',
    },
    {
      id: 'rep_2',
      rideId: 'r2',
      reporterId: 'd1',
      reporterName: 'Carlos',
      reporterRole: 'driver',
      reportedUserId: 'p1',
      reportedUserName: 'Ana',
      reportedUserRole: 'passenger',
      category: 'verbal_aggression',
      description: 'Teste 2',
      status: 'archived',
      createdAt: '2026-11-22T11:00:00.000Z',
      updatedAt: '2026-11-22T11:00:00.000Z',
    },
  ];
  assert.equal(filterReports(reports, { category: 'payment_issues', status: 'all' }).length, 1);
  assert.equal(filterReports(reports, { category: 'all', status: 'archived' }).length, 1);
});
