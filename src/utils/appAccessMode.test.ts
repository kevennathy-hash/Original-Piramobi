import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSwitchAppModes,
  DEFAULT_MAINTENANCE_MESSAGE,
  formatMaintenanceMessage,
  isAdminIdentity,
  resolveEffectiveActiveRole,
  resolveInitialSandboxBootstrap,
  shouldShowMaintenanceScreen,
} from './appAccessMode';

const ADMIN_EMAIL = 'topjogosc@gmail.com';

test('isAdminIdentity grants mode switching strictly to admins in Firebase and Sandbox Admin sessions', () => {
  assert.equal(
    isAdminIdentity({
      envMode: 'firebase',
      userRole: 'admin',
      userEmail: 'admin@other.com',
      adminEmail: ADMIN_EMAIL,
    }),
    true
  );

  assert.equal(
    isAdminIdentity({
      envMode: 'firebase',
      userRole: 'passenger',
      userEmail: 'TOPJOGOSC@GMAIL.COM',
      adminEmail: ADMIN_EMAIL,
    }),
    true
  );

  assert.equal(
    isAdminIdentity({
      envMode: 'firebase',
      userRole: 'passenger',
      userEmail: 'passageiro@example.com',
      adminEmail: ADMIN_EMAIL,
    }),
    false
  );

  assert.equal(
    isAdminIdentity({
      envMode: 'firebase',
      userRole: 'driver',
      userEmail: 'motorista@example.com',
      adminEmail: ADMIN_EMAIL,
    }),
    false
  );

  assert.equal(
    canSwitchAppModes({
      envMode: 'sandbox',
      userRole: 'passenger',
      adminEmail: ADMIN_EMAIL,
      sandboxAdminSession: false,
    }),
    false
  );

  assert.equal(
    canSwitchAppModes({
      envMode: 'sandbox',
      userRole: 'passenger',
      adminEmail: ADMIN_EMAIL,
      sandboxAdminSession: true,
    }),
    true
  );
});

test('resolveEffectiveActiveRole locks non-admins to their own role while allowing Admin to preview all 3 modes', () => {
  assert.equal(
    resolveEffectiveActiveRole({
      isAdminSession: false,
      actualRole: 'passenger',
      requestedViewRole: 'admin',
    }),
    'passenger'
  );

  assert.equal(
    resolveEffectiveActiveRole({
      isAdminSession: false,
      actualRole: 'driver',
      requestedViewRole: 'passenger',
    }),
    'driver'
  );

  assert.equal(
    resolveEffectiveActiveRole({
      isAdminSession: true,
      actualRole: 'admin',
      requestedViewRole: 'passenger',
    }),
    'passenger'
  );

  assert.equal(
    resolveEffectiveActiveRole({
      isAdminSession: true,
      actualRole: 'admin',
      requestedViewRole: 'driver',
    }),
    'driver'
  );

  assert.equal(
    resolveEffectiveActiveRole({
      isAdminSession: true,
      actualRole: 'admin',
      requestedViewRole: 'admin',
    }),
    'admin'
  );
});

test('shouldShowMaintenanceScreen blocks passenger and driver views when maintenanceMode is active, never admin', () => {
  assert.equal(shouldShowMaintenanceScreen({ maintenanceMode: false, viewedRole: 'passenger' }), false);
  assert.equal(shouldShowMaintenanceScreen({ maintenanceMode: false, viewedRole: 'driver' }), false);
  assert.equal(shouldShowMaintenanceScreen({ maintenanceMode: true, viewedRole: 'passenger' }), true);
  assert.equal(shouldShowMaintenanceScreen({ maintenanceMode: true, viewedRole: 'driver' }), true);
  assert.equal(shouldShowMaintenanceScreen({ maintenanceMode: true, viewedRole: 'admin' }), false);
});

test('formatMaintenanceMessage falls back cleanly to default PT-BR maintenance notice', () => {
  assert.equal(formatMaintenanceMessage(''), DEFAULT_MAINTENANCE_MESSAGE);
  assert.equal(formatMaintenanceMessage('   '), DEFAULT_MAINTENANCE_MESSAGE);
  assert.equal(
    formatMaintenanceMessage('  Atualizando tarifas e mapa. Voltamos às 14h.  '),
    'Atualizando tarifas e mapa. Voltamos às 14h.'
  );
});

test('resolveInitialSandboxBootstrap defaults autostart to Admin session and supports non-admin role query overrides', () => {
  assert.deepEqual(resolveInitialSandboxBootstrap('?autostart=1'), {
    autostart: true,
    initialRole: 'admin',
    isAdminSession: true,
  });

  assert.deepEqual(resolveInitialSandboxBootstrap('?autostart=1&role=passenger'), {
    autostart: true,
    initialRole: 'passenger',
    isAdminSession: false,
  });

  assert.deepEqual(resolveInitialSandboxBootstrap('?autostart=1&role=driver'), {
    autostart: true,
    initialRole: 'driver',
    isAdminSession: false,
  });

  assert.deepEqual(resolveInitialSandboxBootstrap(''), {
    autostart: false,
    initialRole: 'admin',
    isAdminSession: true,
  });
});
