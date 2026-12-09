export type UserRole = 'passenger' | 'driver' | 'admin';

export type RideStatus =
  | 'requested'
  | 'searching_driver'
  | 'accepted'
  | 'driver_en_route'
  | 'driver_arriving'
  | 'driver_nearby'
  | 'driver_arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type PaymentMethod = 'cash' | 'pix';
export type PaymentStatus = 'pending' | 'paid';
export type VehicleCategory = 'car' | 'moto' | 'van';

export type DriverApprovalStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'correction_requested';

export type UserModerationStatus =
  | 'active'
  | 'warned'
  | 'temporarily_blocked'
  | 'suspended'
  | 'banned';

export type ReportCategory =
  | 'inappropriate_behavior'
  | 'verbal_aggression'
  | 'threats'
  | 'harassment'
  | 'discrimination'
  | 'disrespect'
  | 'payment_issues'
  | 'false_information'
  | 'app_misuse'
  | 'other';

export type ReportStatus =
  | 'open'
  | 'in_review'
  | 'upheld'
  | 'dismissed'
  | 'archived';

export type ModerationPenaltyType =
  | 'warning'
  | 'temporary_block'
  | 'suspension'
  | 'permanent_ban';

export type MonitoringPeriod = '24h' | '7d' | '30d' | '90d';

export interface GeoPointData {
  address: string;
  lat: number;
  lng: number;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  photoURL?: string;
  createdAt: string;
  active: boolean;
  moderationStatus?: UserModerationStatus;
  moderationReason?: string;
  moderationStartsAt?: string;
  moderationEndsAt?: string;
  moderationUpdatedAt?: string;
  moderationUpdatedBy?: string;
  rating?: number;
  ratingCount?: number;
}

export interface Vehicle {
  id: string;
  driverId: string;
  vehicleType?: VehicleCategory;
  brand: string;
  model: string;
  color: string;
  plate: string;
  year: number;
}

export interface DriverProfile {
  uid: string;
  name: string;
  photoURL?: string;
  pixKey?: string;
  online: boolean;
  available: boolean;
  currentLocation?: {
    lat: number;
    lng: number;
    heading?: number;
    accuracy?: number;
    updatedAt?: string;
  };
  vehicleId?: string;
  carVehicleId?: string;
  motoVehicleId?: string;
  vanVehicleId?: string;
  activeVehicleType?: VehicleCategory;
  vehicleSummary?: string;
  approvalStatus?: DriverApprovalStatus;
  submittedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewNotes?: string;
  rating: number;
  totalRides: number;
  totalEarnings: number;
  updatedAt: string;
}

export interface OnlineDriverPresence {
  uid: string;
  online: boolean;
  available: boolean;
  gpsActive: boolean;
  lat: number;
  lng: number;
  vehicleType?: VehicleCategory;
  vehicleLabel?: string;
  updatedAt: string;
}

export interface RideVehicleInfo {
  vehicleType?: VehicleCategory;
  brand: string;
  model: string;
  color: string;
  plate: string;
  year: number;
}

export interface RideTrackingMetrics {
  updatesCount: number;
  skippedCount: number;
  skippedStaticCount?: number;
  skippedLowAccuracyCount?: number;
  gpsFailuresCount: number;
  notificationsSentCount: number;
  avgIntervalSeconds: number;
  estimatedWrites: number;
  estimatedReads: number;
}

export interface RideLiveTracking {
  rideId: string;
  passengerId: string;
  driverId: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedMps?: number | null;
  heading?: number | null;
  status: RideStatus;
  trackingActive: boolean;
  distanceToPickupMeters?: number;
  distanceToDestMeters?: number;
  etaMinutes?: number | null;
  etaDistanceKm?: number | null;
  etaUnavailable?: boolean;
  etaUpdatedAt?: string;
  updatesCount: number;
  skippedStaticCount: number;
  skippedLowAccuracyCount: number;
  gpsFailuresCount: number;
  intervalSumMs: number;
  intervalCount: number;
  notificationsSentCount: number;
  consecutiveArrivalReadings: number;
  updatedAt: string;
  expiresAt?: string;
}

export interface Ride {
  id: string;
  passengerId: string;
  passengerName: string;
  passengerRatingAverage?: number;
  passengerRatingCount?: number;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  driverPhotoURL?: string;
  driverPixKey?: string;
  driverRating?: number;
  vehicleType?: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  driverLocation?: {
    lat: number;
    lng: number;
  };
  driverLocationUpdatedAt?: string;
  lastDriverGpsAccuracyMeters?: number;
  proximityNotifiedAt?: string;
  arrivedNotifiedAt?: string;
  trackingMetrics?: RideTrackingMetrics;
  origin: GeoPointData;
  destination: GeoPointData;
  distanceKm: number;
  passengerCount?: number;
  estimatedPrice: number;
  finalPrice?: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: RideStatus;
  cancelReason?: string;
  cancelledBy?: 'passenger' | 'driver' | 'admin' | 'system';
  declinedBy?: string[];
  expiresAt?: number;
  rated?: boolean;
  passengerRated?: boolean;
  driverRated?: boolean;
  createdAt: string;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  historyExpiresAt?: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type:
    | 'ride_requested'
    | 'ride_accepted'
    | 'driver_en_route'
    | 'driver_arriving'
    | 'driver_nearby'
    | 'driver_arrived'
    | 'ride_started'
    | 'ride_completed'
    | 'ride_cancelled'
    | 'ride_chat'
    | 'driver_approved'
    | 'driver_rejected'
    | 'driver_correction'
    | 'moderation_notice'
    | 'admin_broadcast'
    | 'commission_confirmed'
    | 'scheduled_trip_booked'
    | 'scheduled_trip_booking_cancelled'
    | 'scheduled_trip_cancelled'
    | 'scheduled_trip_updated'
    | 'scheduled_trip_started'
    | 'scheduled_trip_completed'
    | 'scheduled_trip_chat'
    | 'scheduled_ticket_issued'
    | 'scheduled_ticket_validated'
    | 'system';
  rideId?: string;
  scheduledTripId?: string;
  scheduledBookingId?: string;
  scheduledTicketId?: string;
  scheduledChatId?: string;
  read: boolean;
  createdAt: string;
  expiresAt?: string;
}

export type ScheduledTripStatus =
  | 'available'
  | 'partially_reserved'
  | 'full'
  | 'reservations_closed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type ScheduledBookingStatus = 'confirmed' | 'cancelled' | 'completed';

export type ScheduledTripChatStatus = 'active' | 'closed';

export type SeatStatus = 'available' | 'reserved' | 'validated' | 'blocked';

export type ScheduledSeatHistoryAction =
  | 'configured'
  | 'blocked'
  | 'unblocked'
  | 'reserved'
  | 'released'
  | 'validated';

export interface ScheduledSeatHistoryEntry {
  at: string;
  seatNumber: number;
  action: ScheduledSeatHistoryAction;
  actorId: string;
  actorRole: 'driver' | 'passenger' | 'admin' | 'system';
  note?: string;
}

export type BoardingModality = 'door_to_door' | 'meeting_point';

export type ScheduledTicketStatus = 'reserved' | 'validated' | 'cancelled' | 'completed';

export interface ScheduledTrip {
  id: string;
  driverId: string;
  driverName: string;
  driverPhotoURL?: string;
  driverRating?: number;
  vehicleType: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  originCity: string;
  destinationCity: string;
  departureDate: string; // YYYY-MM-DD (America/Fortaleza)
  departureTime: string; // HH:mm (America/Fortaleza)
  departureTimestamp: number;
  departureLocation: string;
  pricePerSeat: number;
  totalSeats: number;
  availableSeats: number;
  seatNumbers?: number[];
  availableSeatNumbers?: number[];
  blockedSeatNumbers?: number[];
  seatStatuses?: Record<string, SeatStatus>;
  seatHistory?: ScheduledSeatHistoryEntry[];
  description?: string;
  additionalInfo?: string;
  status: ScheduledTripStatus;
  reservationsClosed?: boolean;
  bookingsClosedAt?: string;
  autoStartedAt?: string;
  autoStartPushSentAt?: string;
  cancelReason?: string;
  cancelledAt?: string;
  startedAt?: string;
  completedAt?: string;
  completedBy?: string;
  completedByName?: string;
  createdAt: string;
  updatedAt: string;
  historyExpiresAt?: string;
  ttlDeleteAt?: string;
}

export interface ScheduledTripBooking {
  id: string;
  tripId: string;
  driverId: string;
  passengerId: string;
  passengerName: string;
  passengerPhotoURL?: string;
  passengerPhone?: string;
  pickupAddress: string;
  pickupReference?: string;
  pickupNotes?: string;
  boardingModality?: BoardingModality;
  dropoffLocation?: string;
  seatsReserved: number;
  seatNumbers?: number[];
  ticketIds?: string[];
  pricePerSeat: number;
  totalPrice?: number;
  tripOriginCity: string;
  tripDestinationCity: string;
  tripDepartureDate: string;
  tripDepartureTime: string;
  tripDepartureTimestamp: number;
  tripDepartureLocation: string;
  driverName: string;
  driverPhotoURL?: string;
  driverRating?: number;
  vehicleInfo?: RideVehicleInfo;
  status: ScheduledBookingStatus;
  cancelReason?: string;
  cancelledBy?: 'passenger' | 'driver' | 'admin' | 'system';
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
  ttlDeleteAt?: string;
}

export interface ScheduledTripTicket {
  id: string;
  ticketNumber: string;
  qrToken: string;
  bookingId: string;
  tripId: string;
  driverId: string;
  driverName: string;
  driverPhotoURL?: string;
  passengerId: string;
  passengerName: string;
  passengerPhone?: string;
  vehicleType: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  originCity: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  departureTimestamp: number;
  departureLocation: string;
  pickupAddress: string;
  pickupReference?: string;
  dropoffLocation?: string;
  boardingModality: BoardingModality;
  seatNumber: number;
  totalSeatsInBooking: number;
  unitPrice: number;
  totalBookingValue: number;
  status: ScheduledTicketStatus;
  purchasedAt: string;
  validatedAt?: string;
  validatedBy?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
  ttlDeleteAt?: string;
}

export interface ScheduledTripChat {
  id: string;
  tripId: string;
  bookingId: string;
  driverId: string;
  driverName: string;
  passengerId: string;
  passengerName: string;
  tripOriginCity: string;
  tripDestinationCity: string;
  tripDepartureDate: string;
  tripDepartureTime: string;
  status: ScheduledTripChatStatus;
  lastMessageText?: string;
  lastMessageAt?: string;
  lastMessageSenderId?: string;
  unreadByDriver: number;
  unreadByPassenger: number;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  ttlDeleteAt?: string;
}

export interface ScheduledTripMessage {
  id: string;
  chatId: string;
  tripId: string;
  bookingId: string;
  driverId: string;
  passengerId: string;
  senderId: string;
  senderName: string;
  senderRole: 'passenger' | 'driver';
  text: string;
  createdAt: string;
  ttlDeleteAt?: string;
}

export interface RideChatMessage {
  id: string;
  rideId: string;
  passengerId: string;
  driverId: string;
  senderId: string;
  senderName: string;
  senderRole: 'passenger' | 'driver';
  text: string;
  createdAt: string;
}

export interface PushTokenRecord {
  id: string;
  userId: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  active: boolean;
  registeredAt: string;
}

export interface RatingRecord {
  id: string;
  rideId: string;
  passengerId: string;
  driverId: string;
  raterRole?: 'passenger' | 'driver';
  targetUserId?: string;
  raterName?: string;
  score: number;
  comment?: string;
  createdAt: string;
}

export interface UserRatingSummary {
  uid: string;
  averageRating: number;
  totalRatings: number;
  updatedAt: string;
}

export interface ReportRecord {
  id: string;
  rideId: string;
  reporterId: string;
  reporterName: string;
  reporterRole: 'passenger' | 'driver';
  reportedUserId: string;
  reportedUserName: string;
  reportedUserRole: 'passenger' | 'driver';
  category: ReportCategory;
  description: string;
  evidenceText?: string;
  evidenceDataUrl?: string;
  status: ReportStatus;
  adminNotes?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  penaltyApplied?: ModerationPenaltyType;
  penaltyStartsAt?: string;
  penaltyEndsAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditLog {
  id: string;
  actionType:
    | 'driver_approved'
    | 'driver_rejected'
    | 'driver_correction_requested'
    | 'report_status_updated'
    | 'penalty_applied'
    | 'account_reactivated'
    | 'commission_paid_confirmed'
    | 'commission_monthly_closed'
    | 'finance_settings_updated';
  targetUserId: string;
  targetUserName?: string;
  relatedId?: string;
  adminId: string;
  adminEmail: string;
  summary: string;
  details?: string;
  createdAt: string;
}

export interface TariffSettings {
  baseFare: number;
  pricePerKm: number;
  pricePerMinute: number;
  extraPassengerFeePercent: number;
  minimumFare: number;
  motoBaseFare: number;
  motoPricePerKm: number;
  motoPricePerMinute: number;
  motoMinimumFare: number;
  currency: string;
  searchRadius: number;
  requestExpirationSeconds: number;
  proximityAlertMeters?: number;
  arrivalRadiusMeters?: number;
  maxGpsAccuracyMeters?: number;
  distantUpdateIntervalSeconds?: number;
  nearUpdateIntervalSeconds?: number;
  inProgressUpdateIntervalSeconds?: number;
  minDisplacementMeters?: number;
  arrivalConsecutiveReadings?: number;
  staleLocationThresholdSeconds?: number;
  maxPlausibleSpeedMps?: number;
  commissionPercent?: number;
  companyPixKey?: string;
  companyPixReceiverName?: string;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  maintenanceUpdatedAt?: string;
  maintenanceUpdatedBy?: string;
  updatedAt?: string;
}

export type CommissionPaymentStatus =
  | 'pending'
  | 'awaiting_confirmation'
  | 'paid';

export type FinancePeriodPreset =
  | 'today'
  | 'last_7_days'
  | 'this_month'
  | 'previous_month'
  | 'custom';

export interface DriverCommissionRecord {
  id: string;
  rideId: string;
  driverId: string;
  driverName: string;
  passengerName?: string;
  originAddress: string;
  destinationAddress: string;
  vehicleType?: VehicleCategory;
  paymentMethod: PaymentMethod;
  competenceMonth: string; // YYYY-MM
  rideCompletedAt: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  status: CommissionPaymentStatus;
  driverReportedPaidAt?: string;
  driverPaymentNote?: string;
  paidAt?: string;
  confirmedBy?: string;
  confirmedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriverMonthlyStatement {
  id: string;
  driverId: string;
  driverName: string;
  competenceMonth: string; // YYYY-MM
  closed: boolean;
  closedAt?: string;
  completedRidesCount: number;
  grossTotal: number;
  commissionRateSnapshot: number;
  commissionTotal: number;
  paidCommissionTotal: number;
  awaitingConfirmationTotal: number;
  pendingCommissionTotal: number;
  netTotal: number;
  updatedAt: string;
}

export interface MonitoringSeriesPoint {
  label: string;
  timestamp: string;
  reads: number | null;
  writes: number | null;
  deletes: number | null;
}

export interface FirebaseMonitoringMetric {
  available: boolean;
  value: number | null;
  unit?: string;
  reason?: string;
}

export interface FirebaseCollectionCount {
  collection: string;
  label: string;
  count: number | null;
  available: boolean;
  reason?: string;
}

export interface FirebaseMonitoringResponse {
  ok: boolean;
  period: MonitoringPeriod;
  fetchedAt: string;
  projectId: string;
  cloudMonitoringConfigured: boolean;
  cloudMonitoringError?: string;
  reads: FirebaseMonitoringMetric;
  writes: FirebaseMonitoringMetric;
  deletes: FirebaseMonitoringMetric;
  storageBytes: FirebaseMonitoringMetric;
  timeSeries: MonitoringSeriesPoint[];
  quotas: {
    planLabel: string;
    dailyReadLimit: number | null;
    dailyWriteLimit: number | null;
    dailyDeleteLimit: number | null;
    storageLimitBytes: number | null;
    readUtilizationPercent: number | null;
    writeUtilizationPercent: number | null;
    deleteUtilizationPercent: number | null;
    storageUtilizationPercent: number | null;
  };
}

export type FavoriteAddressSlot = 'home' | 'work';

export interface FavoriteAddress {
  id: string;
  uid: string;
  slot: FavoriteAddressSlot;
  label: string;
  address: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city: string;
  lat: number;
  lng: number;
  createdAt?: string;
  updatedAt?: string;
}

export type AppEnvironmentMode = 'firebase' | 'sandbox';
