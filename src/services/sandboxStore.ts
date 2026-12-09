import {
  DEFAULT_TARIFF_SETTINGS,
  MARANHAO_DESTINATIONS,
  PIRAPEMAS_ORIGIN_POINTS,
} from '../constants';
import type {
  AdminAuditLog,
  AppNotification,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  PushTokenRecord,
  RatingRecord,
  ReportRecord,
  Ride,
  RideChatMessage,
  RideLiveTracking,
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
  ScheduledTripTicket,
  TariffSettings,
  UserProfile,
  UserRatingSummary,
  Vehicle,
} from '../types';
import {
  buildDriverMonthlyStatementsFromRecords,
  formatCompetenceMonth,
} from '../utils/driverFinance';
import {
  computeNotificationExpiresAtIso,
  computeRideHistoryExpiresAtIso,
  partitionNotificationsByRetention,
  partitionRidesByRetention,
} from '../utils/rideHistoryRetention';
import { migrateLegacyDefaultTariffSettings } from '../utils/rideEngine';
import { buildDefaultSeatStatuses } from '../utils/scheduledSeats';
import {
  partitionScheduledDataFor24hCleanup,
  toLocalDateInputValue,
} from '../utils/scheduledTrips';

export interface SandboxState {
  users: UserProfile[];
  drivers: DriverProfile[];
  vehicles: Vehicle[];
  rides: Ride[];
  liveTrackings: Record<string, RideLiveTracking>;
  rideMessages: RideChatMessage[];
  scheduledTrips: ScheduledTrip[];
  scheduledTripBookings: ScheduledTripBooking[];
  scheduledTripTickets: ScheduledTripTicket[];
  scheduledTripChats: ScheduledTripChat[];
  scheduledTripMessages: ScheduledTripMessage[];
  notifications: AppNotification[];
  pushTokens: PushTokenRecord[];
  ratings: RatingRecord[];
  userRatings: UserRatingSummary[];
  reports: ReportRecord[];
  adminAuditLogs: AdminAuditLog[];
  driverCommissions: DriverCommissionRecord[];
  driverMonthlyStatements: DriverMonthlyStatement[];
  settings: TariffSettings;
}

const STORAGE_KEY = 'piramobi_beta_sandbox_ma_v5';

function createSeedCommissions(now: Date): DriverCommissionRecord[] {
  const prevMonthDate1 = new Date(now.getFullYear(), now.getMonth() - 1, 8, 10, 15);
  const prevMonthDate2 = new Date(now.getFullYear(), now.getMonth() - 1, 14, 15, 40);
  const prevMonthDate3 = new Date(now.getFullYear(), now.getMonth() - 1, 22, 18, 20);
  const prevMonthPaidAt = new Date(now.getFullYear(), now.getMonth(), 2, 11, 30).toISOString();

  const daysAgo4 = new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000);
  const daysAgo2 = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  const todayMorning = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 30);
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

  return [
    {
      id: 'comm_ride_seed_001',
      rideId: 'ride_seed_001',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Mariana Oliveira',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[0].address,
      destinationAddress: MARANHAO_DESTINATIONS[1].address, // Cantanhede - MA
      vehicleType: 'car',
      paymentMethod: 'pix',
      competenceMonth: formatCompetenceMonth(oneHourAgo),
      rideCompletedAt: oneHourAgo.toISOString(),
      grossAmount: 120.0,
      commissionRate: 10,
      commissionAmount: 12.0,
      netAmount: 108.0,
      status: 'pending',
      createdAt: oneHourAgo.toISOString(),
      updatedAt: oneHourAgo.toISOString(),
    },
    {
      id: 'comm_ride_seed_002',
      rideId: 'ride_seed_002',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Lucas Ferreira',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[1].address,
      destinationAddress: PIRAPEMAS_ORIGIN_POINTS[3].address,
      vehicleType: 'moto',
      paymentMethod: 'cash',
      competenceMonth: formatCompetenceMonth(todayMorning),
      rideCompletedAt: todayMorning.toISOString(),
      grossAmount: 20.0,
      commissionRate: 10,
      commissionAmount: 2.0,
      netAmount: 18.0,
      status: 'pending',
      createdAt: todayMorning.toISOString(),
      updatedAt: todayMorning.toISOString(),
    },
    {
      id: 'comm_ride_seed_003',
      rideId: 'ride_seed_003',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Antônia Silva',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[0].address,
      destinationAddress: MARANHAO_DESTINATIONS[4].address, // Itapecuru Mirim
      vehicleType: 'car',
      paymentMethod: 'pix',
      competenceMonth: formatCompetenceMonth(daysAgo2),
      rideCompletedAt: daysAgo2.toISOString(),
      grossAmount: 300.0,
      commissionRate: 10,
      commissionAmount: 30.0,
      netAmount: 270.0,
      status: 'pending',
      createdAt: daysAgo2.toISOString(),
      updatedAt: daysAgo2.toISOString(),
    },
    {
      id: 'comm_ride_seed_004',
      rideId: 'ride_seed_004',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Pedro Henrique',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[2].address,
      destinationAddress: PIRAPEMAS_ORIGIN_POINTS[4].address,
      vehicleType: 'moto',
      paymentMethod: 'pix',
      competenceMonth: formatCompetenceMonth(daysAgo4),
      rideCompletedAt: daysAgo4.toISOString(),
      grossAmount: 15.0,
      commissionRate: 10,
      commissionAmount: 1.5,
      netAmount: 13.5,
      status: 'pending',
      createdAt: daysAgo4.toISOString(),
      updatedAt: daysAgo4.toISOString(),
    },
    // Previous closed competence month (2 paid, 1 still awaiting payment verification or pending)
    {
      id: 'comm_ride_prev_001',
      rideId: 'ride_prev_001',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Fernanda Costa',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[0].address,
      destinationAddress: MARANHAO_DESTINATIONS[5].address, // Matões do Norte
      vehicleType: 'car',
      paymentMethod: 'pix',
      competenceMonth: formatCompetenceMonth(prevMonthDate1),
      rideCompletedAt: prevMonthDate1.toISOString(),
      grossAmount: 150.0,
      commissionRate: 10,
      commissionAmount: 15.0,
      netAmount: 135.0,
      status: 'paid',
      paidAt: prevMonthPaidAt,
      confirmedBy: 'sandbox_admin_1',
      confirmedByName: 'Administrador PiraMobi',
      createdAt: prevMonthDate1.toISOString(),
      updatedAt: prevMonthPaidAt,
    },
    {
      id: 'comm_ride_prev_002',
      rideId: 'ride_prev_002',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Marcos Vinícius',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[1].address,
      destinationAddress: MARANHAO_DESTINATIONS[3].address, // Miranda do Norte
      vehicleType: 'car',
      paymentMethod: 'cash',
      competenceMonth: formatCompetenceMonth(prevMonthDate2),
      rideCompletedAt: prevMonthDate2.toISOString(),
      grossAmount: 200.0,
      commissionRate: 10,
      commissionAmount: 20.0,
      netAmount: 180.0,
      status: 'paid',
      paidAt: prevMonthPaidAt,
      confirmedBy: 'sandbox_admin_1',
      confirmedByName: 'Administrador PiraMobi',
      createdAt: prevMonthDate2.toISOString(),
      updatedAt: prevMonthPaidAt,
    },
    {
      id: 'comm_ride_prev_003',
      rideId: 'ride_prev_003',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      passengerName: 'Cláudia Ribeiro',
      originAddress: PIRAPEMAS_ORIGIN_POINTS[0].address,
      destinationAddress: MARANHAO_DESTINATIONS[1].address, // Cantanhede
      vehicleType: 'car',
      paymentMethod: 'pix',
      competenceMonth: formatCompetenceMonth(prevMonthDate3),
      rideCompletedAt: prevMonthDate3.toISOString(),
      grossAmount: 120.0,
      commissionRate: 10,
      commissionAmount: 12.0,
      netAmount: 108.0,
      status: 'pending',
      createdAt: prevMonthDate3.toISOString(),
      updatedAt: prevMonthDate3.toISOString(),
    },
  ];
}

function createSeedScheduledTrips(now: Date): {
  scheduledTrips: ScheduledTrip[];
  scheduledTripBookings: ScheduledTripBooking[];
  scheduledTripTickets: ScheduledTripTicket[];
  scheduledTripChats: ScheduledTripChat[];
  scheduledTripMessages: ScheduledTripMessage[];
} {
  const nowMs = now.getTime();
  const tomorrow = new Date(nowMs + 24 * 60 * 60 * 1000);
  tomorrow.setHours(6, 30, 0, 0);
  const inTwoDays = new Date(nowMs + 2 * 24 * 60 * 60 * 1000);
  inTwoDays.setHours(14, 0, 0, 0);

  const scheduledTrips: ScheduledTrip[] = [
    {
      id: 'sch_seed_001',
      driverId: 'sandbox_driver_3',
      driverName: 'Francisco Almeida',
      driverRating: 5.0,
      vehicleType: 'car',
      vehicleInfo: {
        vehicleType: 'car',
        brand: 'Fiat',
        model: 'Argo',
        color: 'Branco',
        plate: 'PIR9A12',
        year: 2022,
      },
      originCity: 'Pirapemas - MA',
      destinationCity: 'São Luís - MA',
      departureDate: toLocalDateInputValue(tomorrow.getTime()),
      departureTime: '06:30',
      departureTimestamp: tomorrow.getTime(),
      departureLocation: 'Praça da Matriz (ao lado da Rodoviária), Pirapemas - MA',
      pricePerSeat: 75,
      totalSeats: 4,
      availableSeats: 3,
      seatStatuses: buildDefaultSeatStatuses(4, 1),
      description: 'Viagem direta pela BR-135 com ar-condicionado e parada rápida em Itapecuru.',
      additionalInfo: 'Bagagem de mão + 1 mala média por passageiro.',
      status: 'partially_reserved',
      createdAt: new Date(nowMs - 3 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(nowMs - 2 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: 'sch_seed_002',
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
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
      originCity: 'Pirapemas - MA',
      destinationCity: 'Itapecuru Mirim - MA',
      departureDate: toLocalDateInputValue(inTwoDays.getTime()),
      departureTime: '14:00',
      departureTimestamp: inTwoDays.getTime(),
      departureLocation: 'Posto São José (Centro), Pirapemas - MA',
      pricePerSeat: 35,
      totalSeats: 4,
      availableSeats: 4,
      seatStatuses: buildDefaultSeatStatuses(4, 0),
      description: 'Saída pontual no período da tarde com busca no endereço em Pirapemas.',
      additionalInfo: 'Pagamento em Pix ou dinheiro ao motorista.',
      status: 'available',
      createdAt: new Date(nowMs - 90 * 60 * 1000).toISOString(),
      updatedAt: new Date(nowMs - 90 * 60 * 1000).toISOString(),
    },
  ];

  return {
    scheduledTrips,
    scheduledTripBookings: [],
    scheduledTripTickets: [],
    scheduledTripChats: [],
    scheduledTripMessages: [],
  };
}

export function createInitialSandboxState(): SandboxState {
  const now = new Date();
  const oneHourAgoMs = now.getTime() - 60 * 60 * 1000;
  const oneHourAgo = new Date(oneHourAgoMs).toISOString();
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const seedCommissions = createSeedCommissions(now);
  const seedStatements = buildDriverMonthlyStatementsFromRecords({
    driverId: 'sandbox_driver_1',
    driverName: 'Carlos Eduardo Lima',
    records: seedCommissions,
    now,
  });
  const seedScheduled = createSeedScheduledTrips(now);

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
        totalEarnings: 796.5,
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
        estimatedPrice: 120.0,
        finalPrice: 120.0,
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
    scheduledTrips: seedScheduled.scheduledTrips,
    scheduledTripBookings: seedScheduled.scheduledTripBookings,
    scheduledTripTickets: seedScheduled.scheduledTripTickets,
    scheduledTripChats: seedScheduled.scheduledTripChats,
    scheduledTripMessages: seedScheduled.scheduledTripMessages,
    notifications: [
      {
        id: 'notif_seed_1',
        userId: 'sandbox_passenger_1',
        title: 'Corrida finalizada',
        body: 'Sua viagem de Pirapemas - MA até Cantanhede - MA foi concluída. Valor: R$ 120,00 (Pix).',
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
    driverCommissions: seedCommissions,
    driverMonthlyStatements: seedStatements,
    settings: { ...DEFAULT_TARIFF_SETTINGS },
  };
}

/**
 * 24h cleanup removes ONLY expired rides, temporary chat messages, liveTrackings, and notifications.
 * driverCommissions and driverMonthlyStatements are permanent financial records and are NEVER expired.
 */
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

  const scheduledCleanup = partitionScheduledDataFor24hCleanup({
    trips: state.scheduledTrips || [],
    bookings: state.scheduledTripBookings || [],
    chats: state.scheduledTripChats || [],
    messages: state.scheduledTripMessages || [],
    nowMs,
  });

  const expiredScheduledTicketsCount = (state.scheduledTripTickets || []).filter((t) =>
    scheduledCleanup.expiredTripIds.has(t.tripId)
  ).length;

  const scheduledChanged =
    scheduledCleanup.tripsToDelete.length > 0 ||
    scheduledCleanup.bookingsToDelete.length > 0 ||
    scheduledCleanup.chatsToDelete.length > 0 ||
    scheduledCleanup.messagesToDelete.length > 0 ||
    expiredScheduledTicketsCount > 0;

  if (
    expiredRides.length === 0 &&
    expiredNotifications.length === 0 &&
    !trackingsChanged &&
    !scheduledChanged
  ) {
    return state;
  }

  return {
    ...state,
    rides: keptRides,
    liveTrackings: nextTrackings,
    rideMessages: state.rideMessages.filter((m) => !expiredIds.has(m.rideId)),
    scheduledTrips: scheduledCleanup.keptTrips,
    scheduledTripBookings: scheduledCleanup.keptBookings,
    scheduledTripTickets: (state.scheduledTripTickets || []).filter(
      (t) => !scheduledCleanup.expiredTripIds.has(t.tripId)
    ),
    scheduledTripChats: scheduledCleanup.keptChats,
    scheduledTripMessages: scheduledCleanup.keptMessages,
    notifications: keptNotifications,
  };
}

export function loadSandboxState(): SandboxState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('piramobi_beta_sandbox_ma_v4');
    if (!raw) return createInitialSandboxState();
    const parsed = JSON.parse(raw) as Partial<SandboxState>;
    if (!parsed || !Array.isArray(parsed.rides) || !parsed.settings) {
      return createInitialSandboxState();
    }
    const now = new Date();
    const seedCommissions = createSeedCommissions(now);
    const seedScheduled = createSeedScheduledTrips(now);
    const driverCommissions =
      Array.isArray(parsed.driverCommissions) && parsed.driverCommissions.length > 0
        ? parsed.driverCommissions
        : seedCommissions;

    const existingStatements = Array.isArray(parsed.driverMonthlyStatements)
      ? parsed.driverMonthlyStatements
      : [];

    const driverMonthlyStatements = buildDriverMonthlyStatementsFromRecords({
      driverId: 'sandbox_driver_1',
      driverName: 'Carlos Eduardo Lima',
      records: driverCommissions,
      existingStatements,
      now,
    });

    const rawExp = parsed.settings.requestExpirationSeconds;
    const normalized: SandboxState = {
      ...(createInitialSandboxState()),
      ...parsed,
      liveTrackings:
        parsed.liveTrackings && typeof parsed.liveTrackings === 'object'
          ? parsed.liveTrackings
          : {},
      rideMessages: Array.isArray(parsed.rideMessages) ? parsed.rideMessages : [],
      scheduledTrips:
        Array.isArray(parsed.scheduledTrips) && parsed.scheduledTrips.length > 0
          ? parsed.scheduledTrips
          : seedScheduled.scheduledTrips,
      scheduledTripBookings: Array.isArray(parsed.scheduledTripBookings)
        ? parsed.scheduledTripBookings
        : [],
      scheduledTripTickets: Array.isArray(parsed.scheduledTripTickets)
        ? parsed.scheduledTripTickets
        : [],
      scheduledTripChats: Array.isArray(parsed.scheduledTripChats)
        ? parsed.scheduledTripChats
        : [],
      scheduledTripMessages: Array.isArray(parsed.scheduledTripMessages)
        ? parsed.scheduledTripMessages
        : [],
      userRatings: Array.isArray(parsed.userRatings) ? parsed.userRatings : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      adminAuditLogs: Array.isArray(parsed.adminAuditLogs) ? parsed.adminAuditLogs : [],
      driverCommissions,
      driverMonthlyStatements,
      settings: migrateLegacyDefaultTariffSettings({
        ...DEFAULT_TARIFF_SETTINGS,
        ...parsed.settings,
        requestExpirationSeconds:
          !rawExp || rawExp === 45 ? DEFAULT_TARIFF_SETTINGS.requestExpirationSeconds : rawExp,
      }),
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
