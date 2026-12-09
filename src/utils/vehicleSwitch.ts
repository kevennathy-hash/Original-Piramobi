import type { DriverProfile, Vehicle, VehicleCategory } from '../types';
import { isValidBrazilianPlate, normalizePlate } from './rideEngine';

export function getVehicleCategoryValue(
  vehicle: Pick<Vehicle, 'vehicleType'> | null | undefined
): VehicleCategory {
  if (vehicle?.vehicleType === 'moto') return 'moto';
  if (vehicle?.vehicleType === 'van') return 'van';
  return 'car';
}

export function isVehicleComplete(
  vehicle: Partial<Vehicle> | null | undefined
): vehicle is Vehicle {
  if (!vehicle) return false;
  return Boolean(
    vehicle.brand?.trim() &&
      vehicle.model?.trim() &&
      vehicle.color?.trim() &&
      vehicle.plate?.trim() &&
      isValidBrazilianPlate(normalizePlate(vehicle.plate)) &&
      typeof vehicle.year === 'number' &&
      vehicle.year >= 1995 &&
      vehicle.year <= 2030
  );
}

/**
 * Separates registered vehicles strictly by category so Car, Moto and Van data are never mixed.
 */
export function getDriverVehiclesByCategory(
  vehicles: Vehicle[],
  driver?: Pick<DriverProfile, 'uid' | 'carVehicleId' | 'motoVehicleId' | 'vanVehicleId'> | null
): { car: Vehicle | null; moto: Vehicle | null; van: Vehicle | null } {
  const scoped = driver?.uid
    ? vehicles.filter((v) => v.driverId === driver.uid)
    : vehicles;

  const car =
    (driver?.carVehicleId
      ? scoped.find((v) => v.id === driver.carVehicleId && getVehicleCategoryValue(v) === 'car')
      : undefined) ||
    scoped.find((v) => getVehicleCategoryValue(v) === 'car') ||
    null;

  const moto =
    (driver?.motoVehicleId
      ? scoped.find((v) => v.id === driver.motoVehicleId && getVehicleCategoryValue(v) === 'moto')
      : undefined) ||
    scoped.find((v) => getVehicleCategoryValue(v) === 'moto') ||
    null;

  const van =
    (driver?.vanVehicleId
      ? scoped.find((v) => v.id === driver.vanVehicleId && getVehicleCategoryValue(v) === 'van')
      : undefined) ||
    scoped.find((v) => getVehicleCategoryValue(v) === 'van') ||
    null;

  return { car, moto, van };
}

export function getActiveDriverVehicle(
  vehicles: Vehicle[],
  driver: Pick<
    DriverProfile,
    'uid' | 'activeVehicleType' | 'vehicleId' | 'carVehicleId' | 'motoVehicleId' | 'vanVehicleId'
  > | null | undefined
): {
  activeType: VehicleCategory;
  activeVehicle: Vehicle | null;
  car: Vehicle | null;
  moto: Vehicle | null;
  van: Vehicle | null;
} {
  const { car, moto, van } = getDriverVehiclesByCategory(vehicles, driver);
  const preferred: VehicleCategory =
    driver?.activeVehicleType === 'moto'
      ? 'moto'
      : driver?.activeVehicleType === 'van'
        ? 'van'
        : driver?.activeVehicleType === 'car'
          ? 'car'
          : car
            ? 'car'
            : van
              ? 'van'
              : moto
                ? 'moto'
                : 'car';

  const activeVehicle = preferred === 'moto' ? moto : preferred === 'van' ? van : car;
  return {
    activeType: preferred,
    activeVehicle,
    car,
    moto,
    van,
  };
}

export function canSwitchVehicleMode(params: {
  targetType: VehicleCategory;
  carVehicle: Vehicle | null;
  motoVehicle: Vehicle | null;
  vanVehicle?: Vehicle | null;
  hasActiveRide: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.hasActiveRide) {
    return {
      allowed: false,
      reason: 'Não é possível alternar de veículo durante uma corrida em andamento.',
    };
  }
  const targetVehicle =
    params.targetType === 'moto'
      ? params.motoVehicle
      : params.targetType === 'van'
        ? params.vanVehicle || null
        : params.carVehicle;
  if (!isVehicleComplete(targetVehicle)) {
    const label =
      params.targetType === 'moto' ? 'Moto' : params.targetType === 'van' ? 'Van' : 'Carro';
    return {
      allowed: false,
      reason: `Cadastre e salve os dados completos de ${label} antes de ativar esta modalidade.`,
    };
  }
  return { allowed: true };
}

export function formatVehicleSummary(
  vehicle: Pick<Vehicle, 'vehicleType' | 'brand' | 'model' | 'color' | 'plate'>
): string {
  const catType = getVehicleCategoryValue(vehicle);
  const cat = catType === 'moto' ? 'Moto' : catType === 'van' ? 'Van' : 'Carro';
  return `${cat} · ${vehicle.brand.trim()} ${vehicle.model.trim()} · ${vehicle.color.trim()} · ${normalizePlate(vehicle.plate)}`.slice(
    0,
    160
  );
}
