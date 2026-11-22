import type { DriverProfile, Vehicle, VehicleCategory } from '../types';
import { isValidBrazilianPlate, normalizePlate } from './rideEngine';

export function getVehicleCategoryValue(
  vehicle: Pick<Vehicle, 'vehicleType'> | null | undefined
): VehicleCategory {
  return vehicle?.vehicleType === 'moto' ? 'moto' : 'car';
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
 * Separates registered vehicles strictly by category so Car and Moto data are never mixed.
 */
export function getDriverVehiclesByCategory(
  vehicles: Vehicle[],
  driver?: Pick<DriverProfile, 'uid' | 'carVehicleId' | 'motoVehicleId'> | null
): { car: Vehicle | null; moto: Vehicle | null } {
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

  return { car, moto };
}

export function getActiveDriverVehicle(
  vehicles: Vehicle[],
  driver: Pick<
    DriverProfile,
    'uid' | 'activeVehicleType' | 'vehicleId' | 'carVehicleId' | 'motoVehicleId'
  > | null | undefined
): { activeType: VehicleCategory; activeVehicle: Vehicle | null; car: Vehicle | null; moto: Vehicle | null } {
  const { car, moto } = getDriverVehiclesByCategory(vehicles, driver);
  const preferred: VehicleCategory =
    driver?.activeVehicleType === 'moto'
      ? 'moto'
      : driver?.activeVehicleType === 'car'
        ? 'car'
        : car
          ? 'car'
          : moto
            ? 'moto'
            : 'car';

  const activeVehicle = preferred === 'moto' ? moto : car;
  return {
    activeType: preferred,
    activeVehicle,
    car,
    moto,
  };
}

export function canSwitchVehicleMode(params: {
  targetType: VehicleCategory;
  carVehicle: Vehicle | null;
  motoVehicle: Vehicle | null;
  hasActiveRide: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.hasActiveRide) {
    return {
      allowed: false,
      reason: 'Não é possível alternar entre Carro e Moto durante uma corrida em andamento.',
    };
  }
  const targetVehicle =
    params.targetType === 'moto' ? params.motoVehicle : params.carVehicle;
  if (!isVehicleComplete(targetVehicle)) {
    const label = params.targetType === 'moto' ? 'Moto' : 'Carro';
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
  const cat = getVehicleCategoryValue(vehicle) === 'moto' ? 'Moto' : 'Carro';
  return `${cat} · ${vehicle.brand.trim()} ${vehicle.model.trim()} · ${vehicle.color.trim()} · ${normalizePlate(vehicle.plate)}`.slice(
    0,
    160
  );
}
