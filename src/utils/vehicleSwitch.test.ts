import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSwitchVehicleMode,
  formatVehicleSummary,
  getActiveDriverVehicle,
  getDriverVehiclesByCategory,
} from './vehicleSwitch';
import type { Vehicle } from '../types';

const sampleCar: Vehicle = {
  id: 'veh_car_1',
  driverId: 'drv_1',
  vehicleType: 'car',
  brand: 'Chevrolet',
  model: 'Onix',
  color: 'Preto',
  plate: 'PIR2B45',
  year: 2023,
};

const sampleMoto: Vehicle = {
  id: 'veh_moto_1',
  driverId: 'drv_1',
  vehicleType: 'moto',
  brand: 'Honda',
  model: 'CG 160 Titan',
  color: 'Vermelha',
  plate: 'PIM4C88',
  year: 2024,
};

test('getDriverVehiclesByCategory separates car and moto without mixing fields', () => {
  const separated = getDriverVehiclesByCategory([sampleCar, sampleMoto], {
    uid: 'drv_1',
    carVehicleId: 'veh_car_1',
    motoVehicleId: 'veh_moto_1',
  });
  assert.equal(separated.car?.model, 'Onix');
  assert.equal(separated.moto?.model, 'CG 160 Titan');
  assert.notEqual(separated.car?.plate, separated.moto?.plate);
});

test('canSwitchVehicleMode blocks switching during active rides or to incomplete vehicle', () => {
  assert.equal(
    canSwitchVehicleMode({
      targetType: 'moto',
      carVehicle: sampleCar,
      motoVehicle: sampleMoto,
      hasActiveRide: true,
    }).allowed,
    false
  );

  assert.equal(
    canSwitchVehicleMode({
      targetType: 'moto',
      carVehicle: sampleCar,
      motoVehicle: null,
      hasActiveRide: false,
    }).allowed,
    false
  );

  assert.equal(
    canSwitchVehicleMode({
      targetType: 'moto',
      carVehicle: sampleCar,
      motoVehicle: sampleMoto,
      hasActiveRide: false,
    }).allowed,
    true
  );
});

test('getActiveDriverVehicle and formatVehicleSummary follow active mode cleanly', () => {
  const activeMoto = getActiveDriverVehicle([sampleCar, sampleMoto], {
    uid: 'drv_1',
    activeVehicleType: 'moto',
    carVehicleId: 'veh_car_1',
    motoVehicleId: 'veh_moto_1',
  });
  assert.equal(activeMoto.activeType, 'moto');
  assert.equal(activeMoto.activeVehicle?.id, 'veh_moto_1');
  assert.equal(
    formatVehicleSummary(sampleMoto),
    'Moto · Honda CG 160 Titan · Vermelha · PIM4C88'
  );
});
