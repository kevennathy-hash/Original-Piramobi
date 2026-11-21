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
  RideChatMessage,
  TariffSettings,
  UserProfile,
  Vehicle,
} from '../types';
import {
  computeNotificationExpiresAtIso,
  computeRideHistoryExpiresAtIso,
  partitionNotificationsByRetention,
  partitionRidesByRetention,
} from '../utils/rideHistoryRetention';

export interface SandboxState {
  users: UserProfile[];
  drivers: DriverProfile[];
  vehicles: Vehicle[];
  rides: Ride[];
  rideMessages: RideChatMessage[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  ratings: RatingRecord[];
  settings: TariffSettings;
}

const STORAGE_KEY = 'piramobi_beta_sandbox_ma_v3';

export function createInitialSandboxState(): SandboxState {
  const now = new Date();
  const oneHourAgoMs = now.getTime() - 60 * 60 * 1000;
  const oneHourAgo = new Date(oneHourAgoMs).toISOString();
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
        pixKey: '(98) 98744-8821',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7267,
          lng: -44.2225,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_1',
        vehicleSummary: 'Carro · Chevrolet Onix Plus · Preto · PIR2B45 · Pirapemas - MA',
        rating: 4.9,
        totalRides: 18,
        totalEarnings: 845.5,
        updatedAt: now.toISOString(),
      },
      {
        uid: 'sandbox_driver_2',
        name: 'João Paulo Sousa',
        pixKey: 'joaopaulo.moto@piramobi.app',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7242,
          lng: -44.2194,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_2',
        vehicleSummary: 'Moto · Honda CG 160 Titan · Vermelha · Pirapemas - MA',
        rating: 4.8,
        totalRides: 11,
        totalEarnings: 520.0,
        updatedAt: now.toISOString(),
      },
      {
        uid: 'sandbox_driver_3',
        name: 'Francisco Almeida',
        pixKey: 'francisco.pirapemas@piramobi.app',
        online: true,
        available: true,
        currentLocation: {
          lat: -3.7296,
          lng: -44.2258,
          updatedAt: now.toISOString(),
        },
        vehicleId: 'sandbox_veh_3',
        vehicleSummary: 'Carro · Fiat Argo · Branco · Pirapemas - MA',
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
        vehicleType: 'car',
        brand: 'Chevrolet',
        model: 'Onix Plus',
        color: 'Preto',
        plate: 'PIR2B45',
        year: 2023,
      },
      {
        id: 'sandbox_veh_2',
        driverId: 'sandbox_driver_2',
        vehicleType: 'moto',
        brand: 'Honda',
        model: 'CG 160 Titan',
        color: 'Vermelha',
        plate: 'PIM4C88',
        year: 2024,
      },
      {
        id: 'sandbox_veh_3',
        driverId: 'sandbox_driver_3',
        vehicleType: 'car',
        brand: 'Fiat',
        model: 'Argo',
        color: 'Branco',
        plate: 'PIR9A12',
        year: 2022,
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
        driverPixKey: '(98) 98744-8821',
        vehicleType: 'car',
        vehicleInfo: {
          vehicleType: 'car',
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
        historyExpiresAt: computeRideHistoryExpiresAtIso(oneHourAgoMs),
      },
    ],
    rideMessages: [],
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
        expiresAt: computeNotificationExpiresAtIso(oneHourAgoMs),
      },
      {
        id: 'notif_seed_2',
        userId: 'sandbox_driver_1',
        title: 'Bem-vindo ao PiraMobi Beta (Pirapemas - MA)',
        body: 'Fique online para receber corridas locais e intermunicipais para todo o Maranhão.',
        type: 'system',
        read: false,
        createdAt: oneHourAgo,
        expiresAt: computeNotificationExpiresAtIso(oneHourAgoMs),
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

export function purgeExpiredSandboxData(
  state: SandboxState,
  nowMs = Date.now()
): SandboxState {
  const { kept: keptRides, expired: expiredRides } = partitionRidesByRetention(
    state.rides,
    nowMs
  );
  const { kept: keptNotifications, expired: expiredNotifications } =
    partitionNotificationsByRetention(state.notifications, nowMs);

  if (expiredRides.length === 0 && expiredNotifications.length === 0) {
    return state;
  }

  const expiredIds = new Set(expiredRides.map((r) => r.id));
  return {
    ...state,
    rides: keptRides,
    rideMessages: state.rideMessages.filter((m) => !expiredIds.has(m.rideId)),
    notifications: keptNotifications,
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
    const normalized: SandboxState = {
      ...parsed,
      rideMessages: Array.isArray(parsed.rideMessages) ? parsed.rideMessages : [],
    };
    return purgeExpiredSandboxData(normalized);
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
