import test from 'node:test';
import assert from 'node:assert/strict';
import type { DriverProfile, UserProfile } from '../types';
import { resolveAppBootstrapGate } from './appBootstrapGate';

const passengerUser: UserProfile = {
  uid: 'u_pass_1',
  name: 'Mariana',
  email: 'mariana@example.com',
  phone: '98988881111',
  role: 'passenger',
  createdAt: '2026-01-01T00:00:00.000Z',
  active: true,
  moderationStatus: 'active',
};

const driverUser: UserProfile = {
  uid: 'u_drv_1',
  name: 'Carlos',
  email: 'carlos@example.com',
  phone: '98988882222',
  role: 'driver',
  createdAt: '2026-01-01T00:00:00.000Z',
  active: true,
  moderationStatus: 'active',
};

const approvedDriver: DriverProfile = {
  uid: 'u_drv_1',
  name: 'Carlos',
  online: false,
  available: false,
  approvalStatus: 'approved',
  rating: 5,
  totalRides: 10,
  totalEarnings: 400,
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const pendingDriver: DriverProfile = {
  ...approvedDriver,
  approvalStatus: 'pending_approval',
};

test('keeps splash screen while Firebase Auth persistence has not settled', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: null,
      authSettled: false,
      hasAuthUser: false,
      profileChecked: false,
      user: null,
      driverProfileChecked: false,
      driver: null,
    }),
    'splash'
  );
});

test('shows login screen only after Auth settles with no authenticated user', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: null,
      authSettled: true,
      hasAuthUser: false,
      profileChecked: false,
      user: null,
      driverProfileChecked: false,
      driver: null,
    }),
    'login'
  );
});

test('never flashes login or complete_profile while passenger profile is still loading', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: false,
      user: null,
      driverProfileChecked: false,
      driver: null,
    }),
    'splash'
  );
});

test('routes logged-in passenger straight to workspace once profile loads', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      user: passengerUser,
      driverProfileChecked: false,
      driver: null,
    }),
    'workspace'
  );
});

test('never flashes driver_pending for already-approved driver while driver doc is loading', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      user: driverUser,
      driverProfileChecked: false,
      driver: null,
    }),
    'splash'
  );
});

test('routes approved driver straight to workspace once driver doc finishes loading', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      user: driverUser,
      driverProfileChecked: true,
      driver: approvedDriver,
    }),
    'workspace'
  );
});

test('enforces driver_pending gate once driver doc confirms pending_approval or missing doc', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      user: driverUser,
      driverProfileChecked: true,
      driver: pendingDriver,
    }),
    'driver_pending'
  );

  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      user: driverUser,
      driverProfileChecked: true,
      driver: null,
    }),
    'driver_pending'
  );
});

test('routes genuinely missing Google user profile to complete_profile only without fetch error', () => {
  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      profileFetchError: false,
      user: null,
      driverProfileChecked: false,
      driver: null,
    }),
    'complete_profile'
  );

  assert.equal(
    resolveAppBootstrapGate({
      envMode: 'firebase',
      authSettled: true,
      hasAuthUser: true,
      profileChecked: true,
      profileFetchError: true,
      user: null,
      driverProfileChecked: false,
      driver: null,
    }),
    'splash'
  );
});
