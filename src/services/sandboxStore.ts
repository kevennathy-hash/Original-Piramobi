import {
  DEFAULT_TARIFF_SETTINGS,
  MARANHAO_DESTINATIONS,
  PIRAPEMAS_ORIGIN_POINTS,
} from '../constants';
import type {
  AppNotification,
  DriverProfile,
  PushTokenRecord,
  RatingRecord,
  Ride,
  TariffSettings,
  UserProfile,
  Vehicle,
} from '../types';

export interface SandboxState {
  users: UserProfile[];
  drivers: DriverProfile[];
  vehicles: Vehicle[];
  rides: Ride[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  ratings: RatingRecord[];
  settings: TariffSettings;
}

const STORAGE_KEY = 'piramobi_beta_sandbox_ma_v3';

export function createInitialSandboxState(): SandboxState {
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  return {
    users: [
      {
        uid: 'sandbox_passenger_1',
        name: 'Mariana Oliveira',
        email: 'mariana.teste@piramobi.app',
        phone: '(98) 98812-4410',
        role: 'passenger',
        createdAt: yesterday,
        active: true,
      },
      {
        uid: 'sandbox_driver_1',
        name: 'Carlos Eduardo Lima',
        email: 'carlos.motorista@piramobi.app',
        phone: '(98) 98744-8821',
        role: 'driver',
        createdAt: yesterday,
        active: true,
      },
      {
        uid: 'sandbox_admin_1',
        name: 'Administrador PiraMobi',
        email: 'admin@piramobi.app',
        phone: '(98) 98400-1000',
        role: 'admin',
        createdAt: yesterday,
        active: true,
      },
    ],
    drivers: [
      {
        uid: 'sandbox_driver_1',
        name: 'Carlos Eduardo Lima',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7267,
          lng: -44.2225,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_1',
        vehicleSummary: 'Chevrolet Onix Plus · Preto · PIR2B45 · Pirapemas - MA',
        rating: 4.9,
        totalRides: 18,
        totalEarnings: 845.5,
        updatedAt: now.toISOString(),
      },
      {
        uid: 'sandbox_driver_2',
        name: 'João Paulo Sousa',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7242,
          lng: -44.2194,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_2',
        vehicleSummary: 'Volkswagen Polo · Prata · Pirapemas - MA',
        rating: 4.8,
        totalRides: 11,
        totalEarnings: 520.0,
        updatedAt: now.toISOString(),
      },
      {
        uid: 'sandbox_driver_3',
        name: 'Francisco Almeida',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7296,
          lng: -44.2258,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_3',
        vehicleSummary: 'Fiat Argo · Branco · Pirapemas - MA',
        rating: 5.0,
        totalRides: 24,
        totalEarnings: 1120.0,
        updatedAt: now.toISOString(),
      },
    ],
    vehicles: [
      {
        id: 'sandbox_veh_1',
        driverId: 'sandbox_driver_1',
        brand: 'Chevrolet',
        model: 'Onix Plus',
        color: 'Preto',
        plate: 'PIR2B45',
        year: 2023,
      },
    ],
    rides: [
      {
        id: 'ride_seed_001',
        passengerId: 'sandbox_passenger_1',
        passengerName: 'Mariana Oliveira',
        driverId: 'sandbox_driver_1',
        driverName: 'Carlos Eduardo Lima',
        driverPhone: '(98) 98744-8821',
        vehicleInfo: {
          brand: 'Chevrolet',
          model: 'Onix Plus',
          color: 'Preto',
          plate: 'PIR2B45',
          year: 2023,
        },
        driverLocation: { lat: -3.6336, lng: -44.3769 },
        origin: PIRAPEMAS_ORIGIN_POINTS[0],
        destination: MARANHAO_DESTINATIONS[1], // Cantanhede - MA
        distanceKm: 25.1,
        estimatedPrice: 68.75,
        finalPrice: 68.75,
        paymentMethod: 'pix',
        paymentStatus: 'paid',
        status: 'completed',
        rated: true,
        createdAt: twoHoursAgo,
        acceptedAt: twoHoursAgo,
        startedAt: twoHoursAgo,
        completedAt: oneHourAgo,
      },
    ],
    notifications: [
      {
        id: 'notif_seed_1',
        userId: 'sandbox_passenger_1',
        title: 'Corrida finalizada',
        body: 'Sua viagem de Pirapemas - MA até Cantanhede - MA foi concluída. Valor: R$ 68,75 (Pix).',
        type: 'ride_completed',
        rideId: 'ride_seed_001',
        read: true,
        createdAt: oneHourAgo,
      },
      {
        id: 'notif_seed_2',
        userId: 'sandbox_driver_1',
        title: 'Bem-vindo ao PiraMobi Beta (Pirapemas - MA)',
        body: 'Fique online para receber corridas locais e intermunicipais para todo o Maranhão.',
        type: 'system',
        read: false,
        createdAt: oneHourAgo,
      },
    ],
    pushTokens: [
      {
        id: 'tok_seed_1',
        userId: 'sandbox_passenger_1',
        token: 'ExponentPushToken[sandbox-android-passenger-ma-01]',
        platform: 'android',
        active: true,
        registeredAt: yesterday,
      },
      {
        id: 'tok_seed_2',
        userId: 'sandbox_driver_1',
        token: 'ExponentPushToken[sandbox-android-driver-ma-01]',
        platform: 'android',
        active: true,
        registeredAt: yesterday,
      },
    ],
    ratings: [
      {
        id: 'rat_seed_1',
        rideId: 'ride_seed_001',
        passengerId: 'sandbox_passenger_1',
        driverId: 'sandbox_driver_1',
        score: 5,
        comment: 'Carro limpo, motorista pontual e viagem tranquila até Cantanhede.',
        createdAt: oneHourAgo,
      },
    ],
    settings: { ...DEFAULT_TARIFF_SETTINGS },
  };
}

export function loadSandboxState(): SandboxState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialSandboxState();
    const parsed = JSON.parse(raw) as SandboxState;
    if (!parsed || !Array.isArray(parsed.rides) || !parsed.settings) {
      return createInitialSandboxState();
    }
    return parsed;
  } catch {
    return createInitialSandboxState();
  }
}

export function saveSandboxState(state: SandboxState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetSandboxState(): SandboxState {
  const fresh = createInitialSandboxState();
  saveSandboxState(fresh);
  return fresh;
}
