export type UserRole = 'passenger' | 'driver' | 'admin';

export type RideStatus =
  | 'requested'
  | 'searching_driver'
  | 'accepted'
  | 'driver_arriving'
  | 'driver_arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type PaymentMethod = 'cash' | 'pix';
export type PaymentStatus = 'pending' | 'paid';
export type VehicleCategory = 'car' | 'moto';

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
    updatedAt?: string;
  };
  vehicleId?: string;
  vehicleSummary?: string;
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

export interface Ride {
  id: string;
  passengerId: string;
  passengerName: string;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  driverPhotoURL?: string;
  driverPixKey?: string;
  vehicleType?: VehicleCategory;
  vehicleInfo?: RideVehicleInfo;
  driverLocation?: {
    lat: number;
    lng: number;
  };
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
    | 'driver_arriving'
    | 'driver_arrived'
    | 'ride_started'
    | 'ride_completed'
    | 'ride_cancelled'
    | 'ride_chat'
    | 'system';
  rideId?: string;
  read: boolean;
  createdAt: string;
  expiresAt?: string;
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
  score: number;
  comment?: string;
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
  updatedAt?: string;
}

export type AppEnvironmentMode = 'firebase' | 'sandbox';
