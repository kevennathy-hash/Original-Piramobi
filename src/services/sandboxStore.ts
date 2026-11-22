import {
  DEFAULT_TARIFF_SETTINGS,
  MARANHAO_DESTINATIONS,
  PIRAPEMAS_ORIGIN_POINTS,
} from '../constants';
import type {
  AdminAuditLog,
  AppNotification,
  DriverProfile,
  PushTokenRecord,
  RatingRecord,
  ReportRecord,
  Ride,
  RideChatMessage,
  RideLiveTracking,
  TariffSettings,
  UserProfile,
  UserRatingSummary,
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
  liveTrackings: Record<string, RideLiveTracking>;
  rideMessages: RideChatMessage[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  ratings: RatingRecord[];
  userRatings: UserRatingSummary[];
  reports: ReportRecord[];
  adminAuditLogs: AdminAuditLog[];
  settings: TariffSettings;
}

const STORAGE_KEY = 'piramobi_beta_sandbox_ma_v4';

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
        moderationStatus: 'active',
      },
      {
        uid: 'sandbox_driver_1',
        name: 'Carlos Eduardo Lima',
        email: 'carlos.motorista@piramobi.app',
        phone: '(98) 98744-8821',
        role: 'driver',
        createdAt: yesterday,
        active: true,
        moderationStatus: 'active',
      },
      {
        uid: 'sandbox_driver_pending',
        name: 'Raimundo Nonato Costa',
        email: 'raimundo.moto@piramobi.app',
        phone: '(98) 98801-7723',
        role: 'driver',
        createdAt: twoHoursAgo,
        active: true,
        moderationStatus: 'active',
      },
      {
        uid: 'sandbox_admin_1',
        name: 'Administrador PiraMobi',
        email: 'admin@piramobi.app',
        phone: '(98) 98400-1000',
        role: 'admin',
        createdAt: yesterday,
        active: true,
        moderationStatus: 'active',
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
        carVehicleId: 'sandbox_veh_1',
        motoVehicleId: 'sandbox_veh_1_moto',
        activeVehicleType: 'car',
        vehicleSummary: 'Carro · Chevrolet Onix Plus · Preto · PIR2B45',
        approvalStatus: 'approved',
        submittedAt: yesterday,
        reviewedAt: yesterday,
        reviewedBy: 'sandbox_admin_1',
        reviewedByName: 'Administrador PiraMobi',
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
        motoVehicleId: 'sandbox_veh_2',
        activeVehicleType: 'moto',
        vehicleSummary: 'Moto · Honda CG 160 Titan · Vermelha · PIM4C88',
        approvalStatus: 'approved',
        submittedAt: yesterday,
        reviewedAt: yesterday,
        reviewedBy: 'sandbox_admin_1',
        reviewedByName: 'Administrador PiraMobi',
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
        carVehicleId: 'sandbox_veh_3',
        activeVehicleType: 'car',
        vehicleSummary: 'Carro · Fiat Argo · Branco · PIR9A12',
        approvalStatus: 'approved',
        submittedAt: yesterday,
        reviewedAt: yesterday,
        reviewedBy: 'sandbox_admin_1',
        reviewedByName: 'Administrador PiraMobi',
        rating: 5.0,
        totalRides: 24,
        totalEarnings: 1120.0,
        updatedAt: now.toISOString(),
      },
      {
        uid: 'sandbox_driver_pending',
        name: 'Raimundo Nonato Costa',
        pixKey: 'raimundo.pix@piramobi.app',
        online: false,
        available: false,
        vehicleId: 'sandbox_veh_pending',
        motoVehicleId: 'sandbox_veh_pending',
        activeVehicleType: 'moto',
        vehicleSummary: 'Moto · Honda Bros 160 · Azul · PIR5M90',
        approvalStatus: 'pending_approval',
        submittedAt: twoHoursAgo,
        rating: 5.0,
        totalRides: 0,
        totalEarnings: 0,
        updatedAt: twoHoursAgo,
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
        id: 'sandbox_veh_1_moto',
        driverId: 'sandbox_driver_1',
        vehicleType: 'moto',
        brand: 'Honda',
        model: 'Biz 125',
        color: 'Branca',
        plate: 'PIM7D21',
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
      {
        id: 'sandbox_veh_pending',
        driverId: 'sandbox_driver_pending',
        vehicleType: 'moto',
        brand: 'Honda',
        model: 'NXR 160 Bros',
        color: 'Azul',
        plate: 'PIR5M90',
        year: 2022,
      },
    ],
    rides: [
      {
        id: 'ride_seed_001',
        passengerId: 'sandbox_passenger_1',
        passengerName: 'Mariana Oliveira',
        passengerRatingAverage: 4.9,
        passengerRatingCount: 1,
        driverId: 'sandbox_driver_1',
        driverName: 'Carlos Eduardo Lima',
        driverPhone: '(98) 98744-8821',
        driverPixKey: '(98) 98744-8821',
        driverRating: 4.9,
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
        estimatedPrice: 100.0,
        finalPrice: 100.0,
        paymentMethod: 'pix',
        paymentStatus: 'paid',
        status: 'completed',
        rated: true,
        passengerRated: true,
        driverRated: true,
        createdAt: twoHoursAgo,
        acceptedAt: twoHoursAgo,
        startedAt: twoHoursAgo,
        completedAt: oneHourAgo,
        historyExpiresAt: computeRideHistoryExpiresAtIso(oneHourAgoMs),
      },
    ],
    liveTrackings: {},
    rideMessages: [],
    notifications: [
      {
        id: 'notif_seed_1',
        userId: 'sandbox_passenger_1',
        title: 'Corrida finalizada',
        body: 'Sua viagem de Pirapemas - MA até Cantanhede - MA foi concluída. Valor: R$ 100,00 (Pix).',
        type: 'ride_completed',
        rideId: 'ride_seed_001',
        read: true,
        createdAt: oneHourAgo,
        expiresAt: computeNotificationExpiresAtIso(oneHourAgoMs),
      },
      {
        id: 'notif_seed_2',
        userId: 'sandbox_driver_1',
        title: 'Cadastro aprovado no PiraMobi',
        body: 'Seu perfil já está liberado para aceitar corridas de Carro ou Moto em Pirapemas - MA.',
        type: 'driver_approved',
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
        id: 'rat_p_ride_seed_001',
        rideId: 'ride_seed_001',
        passengerId: 'sandbox_passenger_1',
        driverId: 'sandbox_driver_1',
        raterRole: 'passenger',
        targetUserId: 'sandbox_driver_1',
        raterName: 'Mariana Oliveira',
        score: 5,
        comment: 'Carro limpo, motorista pontual e viagem tranquila até Cantanhede.',
        createdAt: oneHourAgo,
      },
      {
        id: 'rat_d_ride_seed_001',
        rideId: 'ride_seed_001',
        passengerId: 'sandbox_passenger_1',
        driverId: 'sandbox_driver_1',
        raterRole: 'driver',
        targetUserId: 'sandbox_passenger_1',
        raterName: 'Carlos Eduardo Lima',
        score: 5,
        comment: 'Passageira educada e já estava no ponto de embarque.',
        createdAt: oneHourAgo,
      },
    ],
    userRatings: [
      {
        uid: 'sandbox_passenger_1',
        averageRating: 5.0,
        totalRatings: 1,
        updatedAt: oneHourAgo,
      },
      {
        uid: 'sandbox_driver_1',
        averageRating: 4.9,
        totalRatings: 18,
        updatedAt: oneHourAgo,
      },
    ],
    reports: [],
    adminAuditLogs: [
      {
        id: 'aud_seed_1',
        actionType: 'driver_approved',
        targetUserId: 'sandbox_driver_1',
        targetUserName: 'Carlos Eduardo Lima',
        relatedId: 'sandbox_driver_1',
        adminId: 'sandbox_admin_1',
        adminEmail: 'admin@piramobi.app',
        summary: 'Motorista Carlos Eduardo Lima aprovado para operar no PiraMobi.',
        details: 'Documentação e veículos conferidos.',
        createdAt: yesterday,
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

  const expiredIds = new Set(expiredRides.map((r) => r.id));
  const currentTrackings = state.liveTrackings || {};
  const nextTrackings: Record<string, RideLiveTracking> = {};
  let trackingsChanged = false;
  for (const [rideId, lt] of Object.entries(currentTrackings)) {
    const expMs = lt.expiresAt ? new Date(lt.expiresAt).getTime() : NaN;
    const isExpiredByTime = !Number.isNaN(expMs) && expMs <= nowMs;
    if (expiredIds.has(rideId) || isExpiredByTime) {
      trackingsChanged = true;
    } else {
      nextTrackings[rideId] = lt;
    }
  }

  if (expiredRides.length === 0 && expiredNotifications.length === 0 && !trackingsChanged) {
    return state;
  }

  return {
    ...state,
    rides: keptRides,
    liveTrackings: nextTrackings,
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
    const rawExp = parsed.settings.requestExpirationSeconds;
    const normalized: SandboxState = {
      ...parsed,
      liveTrackings:
        parsed.liveTrackings && typeof parsed.liveTrackings === 'object'
          ? parsed.liveTrackings
          : {},
      rideMessages: Array.isArray(parsed.rideMessages) ? parsed.rideMessages : [],
      userRatings: Array.isArray(parsed.userRatings) ? parsed.userRatings : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      adminAuditLogs: Array.isArray(parsed.adminAuditLogs) ? parsed.adminAuditLogs : [],
      settings: {
        ...DEFAULT_TARIFF_SETTINGS,
        ...parsed.settings,
        requestExpirationSeconds:
          !rawExp || rawExp === 45 ? DEFAULT_TARIFF_SETTINGS.requestExpirationSeconds : rawExp,
      },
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
