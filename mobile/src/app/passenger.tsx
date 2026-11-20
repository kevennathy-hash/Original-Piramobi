import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_CITY_COORDS,
  MARANHAO_DESTINATIONS,
  PASSENGER_CANCEL_REASONS,
  PIRAPEMAS_ORIGIN_POINTS,
  RIDE_STATUS_DESCRIPTIONS,
  RIDE_STATUS_LABELS,
} from '../constants';
import { usePiraMobi } from '../context/PiraMobiContext';
import {
  fetchRoadRoute,
  findMatchingMaranhaoDestination,
  formatDurationBR,
  formatFullAddressBR,
  geocodeMaranhaoAddress,
} from '../services/routingService';
import type { GeoPointData, PaymentMethod, VehicleType } from '../types';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  calculateEstimatedFare,
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
} from '../utils/rideEngine';

type PassengerTab = 'home' | 'history' | 'notifications' | 'profile';

export default function PassengerScreen() {
  const router = useRouter();
  const {
    ready,
    user,
    settings,
    passengerRides,
    onlineDrivers,
    notifications,
    pushTokens,
    requestRide,
    cancelRide,
    rateDriver,
    markRead,
    enablePush,
    updateProfile,
    logout,
  } = usePiraMobi();

  const [tab, setTab] = useState<PassengerTab>('home');

  // Blank by default until customer fills them
  const [originCity, setOriginCity] = useState('');
  const [originStreet, setOriginStreet] = useState('');
  const [originNumber, setOriginNumber] = useState('');
  const [originNeighborhood, setOriginNeighborhood] = useState('');
  const [originCoords, setOriginCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [destCity, setDestCity] = useState('');
  const [destStreet, setDestStreet] = useState('');
  const [destNumber, setDestNumber] = useState('');
  const [destNeighborhood, setDestNeighborhood] = useState('');
  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [vehicleType, setVehicleType] = useState<VehicleType>('car');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeDurationMin, setRouteDurationMin] = useState<number | null>(null);
  const [calculatingRoute, setCalculatingRoute] = useState(false);
  const [submittingRide, setSubmittingRide] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);

  // Cancel modal
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState(PASSENGER_CANCEL_REASONS[0]);

  // Rating modal
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingSubmitting, setRatingSubmitting] = useState(false);

  // Profile edit
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [pushStatus, setPushStatus] = useState('');

  useEffect(() => {
    if (ready && !user) {
      router.replace('/');
    } else if (user) {
      setProfileName(user.name);
      setProfilePhone(user.phone);
    }
  }, [ready, user, router]);

  const activeRide = useMemo(
    () => passengerRides.find((r) => isActiveRideStatus(r.status)) || null,
    [passengerRides]
  );

  const unratedCompletedRide = useMemo(
    () => passengerRides.find((r) => r.status === 'completed' && !r.rated && r.driverId) || null,
    [passengerRides]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const onlineCarsCount = useMemo(
    () => onlineDrivers.filter((d) => (d.vehicleType || 'car') === 'car').length,
    [onlineDrivers]
  );

  const onlineMotosCount = useMemo(
    () => onlineDrivers.filter((d) => d.vehicleType === 'moto').length,
    [onlineDrivers]
  );

  const estimatedCarPrice = useMemo(() => {
    if (routeDistanceKm === null) return null;
    return calculateEstimatedFare(routeDistanceKm, settings, 'car');
  }, [routeDistanceKm, settings]);

  const estimatedMotoPrice = useMemo(() => {
    if (routeDistanceKm === null) return null;
    return calculateEstimatedFare(routeDistanceKm, settings, 'moto');
  }, [routeDistanceKm, settings]);

  const estimatedPrice = vehicleType === 'moto' ? estimatedMotoPrice : estimatedCarPrice;

  async function resolvePoint(
    city: string,
    street: string,
    number: string,
    neighborhood: string,
    preset: { lat: number; lng: number } | null
  ): Promise<GeoPointData | null> {
    const fullAddress = formatFullAddressBR({ city, street, number, neighborhood });
    if (!fullAddress) return null;

    if (preset && !street.trim() && !neighborhood.trim()) {
      return { address: fullAddress, lat: preset.lat, lng: preset.lng };
    }

    const catalogMatch =
      findMatchingMaranhaoDestination(city, MARANHAO_DESTINATIONS) ||
      findMatchingMaranhaoDestination(fullAddress, MARANHAO_DESTINATIONS);

    if (street.trim() || neighborhood.trim()) {
      const geo = await geocodeMaranhaoAddress(fullAddress);
      if (geo) return { address: fullAddress, lat: geo.lat, lng: geo.lng };
    }

    if (catalogMatch) {
      return { address: fullAddress, lat: catalogMatch.lat, lng: catalogMatch.lng };
    }

    const geoFallback = await geocodeMaranhaoAddress(fullAddress);
    if (geoFallback) return { address: fullAddress, lat: geoFallback.lat, lng: geoFallback.lng };

    if (preset) return { address: fullAddress, lat: preset.lat, lng: preset.lng };
    return null;
  }

  async function handleCalculateRoute() {
    if (!originCity.trim() || !destCity.trim()) {
      Alert.alert(
        'Preencha os endereços',
        'Informe pelo menos a cidade de origem e a cidade de destino para calcular rota e preço.'
      );
      return;
    }

    setCalculatingRoute(true);
    try {
      const originPoint = await resolvePoint(
        originCity,
        originStreet,
        originNumber,
        originNeighborhood,
        originCoords
      );
      const destPoint = await resolvePoint(
        destCity,
        destStreet,
        destNumber,
        destNeighborhood,
        destCoords
      );

      if (!originPoint || !destPoint) {
        Alert.alert(
          'Endereço não localizado',
          'Verifique o nome da cidade ou rua no Maranhão e tente novamente.'
        );
        return;
      }

      setOriginCoords({ lat: originPoint.lat, lng: originPoint.lng });
      setDestCoords({ lat: destPoint.lat, lng: destPoint.lng });

      const route = await fetchRoadRoute(originPoint, destPoint);
      setRouteDistanceKm(route.distanceKm);
      setRouteDurationMin(route.durationMinutes);
    } finally {
      setCalculatingRoute(false);
    }
  }

  async function handleUseCurrentGps() {
    setGpsLoading(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Permissão negada', 'Autorize o GPS para preencher sua localização atual.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setOriginCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      if (!originCity.trim()) {
        setOriginCity('Pirapemas - MA (GPS atual)');
      }
    } catch {
      setOriginCoords(DEFAULT_CITY_COORDS);
      if (!originCity.trim()) {
        setOriginCity('Centro, Pirapemas - MA');
      }
      Alert.alert('GPS indisponível', 'Usando ponto central de Pirapemas - MA.');
    } finally {
      setGpsLoading(false);
    }
  }

  async function handleRequestRide() {
    if (submittingRide) return;
    if (!originCity.trim() || !destCity.trim()) {
      Alert.alert('Campos obrigatórios', 'Informe origem e destino antes de solicitar a corrida.');
      return;
    }

    setSubmittingRide(true);
    try {
      const originPoint = await resolvePoint(
        originCity,
        originStreet,
        originNumber,
        originNeighborhood,
        originCoords
      );
      const destPoint = await resolvePoint(
        destCity,
        destStreet,
        destNumber,
        destNeighborhood,
        destCoords
      );

      if (!originPoint || !destPoint) {
        Alert.alert('Localização inválida', 'Não foi possível localizar origem ou destino.');
        return;
      }

      const route = await fetchRoadRoute(originPoint, destPoint);
      const fare = calculateEstimatedFare(route.distanceKm, settings, vehicleType);

      setRouteDistanceKm(route.distanceKm);
      setRouteDurationMin(route.durationMinutes);

      await requestRide({
        origin: originPoint,
        destination: destPoint,
        distanceKm: route.distanceKm,
        estimatedPrice: fare,
        paymentMethod,
        vehicleType,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao solicitar corrida.';
      Alert.alert('Erro', msg);
    } finally {
      setSubmittingRide(false);
    }
  }

  async function handleConfirmCancel() {
    if (!activeRide) return;
    try {
      await cancelRide(activeRide.id, cancelReason, 'passenger');
      setCancelModalVisible(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao cancelar corrida.';
      Alert.alert('Erro', msg);
    }
  }

  async function handleSubmitRating() {
    if (!unratedCompletedRide || !unratedCompletedRide.driverId || ratingSubmitting) return;
    setRatingSubmitting(true);
    try {
      await rateDriver({
        rideId: unratedCompletedRide.id,
        driverId: unratedCompletedRide.driverId,
        score: ratingScore,
        comment: ratingComment,
      });
      setRatingComment('');
      setRatingScore(5);
      Alert.alert('Obrigado!', 'Sua avaliação foi registrada.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar avaliação.';
      Alert.alert('Erro', msg);
    } finally {
      setRatingSubmitting(false);
    }
  }

  async function handleEnablePush() {
    const res = await enablePush();
    setPushStatus(res.message);
  }

  async function handleSaveProfile() {
    if (!profileName.trim() || !profilePhone.trim()) {
      Alert.alert('Dados inválidos', 'Nome e telefone são obrigatórios.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({ name: profileName.trim(), phone: profilePhone.trim() });
      Alert.alert('Perfil atualizado', 'Seus dados foram salvos com sucesso.');
    } finally {
      setSavingProfile(false);
    }
  }

  if (!user) return null;

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topTitle}>PiraMobi · Passageiro</Text>
          <Text style={styles.topSub}>Olá, {user.name.split(' ')[0]}</Text>
        </View>
        <View style={styles.onlineChip}>
          <View style={styles.greenDot} />
          <Text style={styles.onlineChipText}>{onlineDrivers.length} online</Text>
        </View>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {tab === 'home' && (
          <>
            {activeRide ? (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.badgeText}>{RIDE_STATUS_LABELS[activeRide.status]}</Text>
                  <Text style={styles.priceText}>{formatBRL(activeRide.estimatedPrice)}</Text>
                </View>
                <Text style={styles.helperText}>
                  {RIDE_STATUS_DESCRIPTIONS[activeRide.status]}
                </Text>

                <View style={styles.routeBox}>
                  <Text style={styles.routeLabel}>Origem</Text>
                  <Text style={styles.routeValue}>{activeRide.origin.address}</Text>
                  <Text style={[styles.routeLabel, { marginTop: 8 }]}>Destino</Text>
                  <Text style={styles.routeValue}>{activeRide.destination.address}</Text>
                  <Text style={styles.routeMeta}>
                    {activeRide.vehicleType === 'moto' ? 'Moto' : 'Carro'} · {activeRide.distanceKm}{' '}
                    km · Pagamento: {activeRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                  </Text>
                </View>

                {activeRide.driverName && (
                  <View style={styles.driverBox}>
                    <Ionicons name="car" size={20} color="#047857" />
                    <View style={styles.flex}>
                      <Text style={styles.driverName}>{activeRide.driverName}</Text>
                      {activeRide.vehicleInfo && (
                        <Text style={styles.driverSub}>
                          {activeRide.vehicleInfo.brand} {activeRide.vehicleInfo.model} ·{' '}
                          {activeRide.vehicleInfo.color} · {activeRide.vehicleInfo.plate}
                        </Text>
                      )}
                      {activeRide.driverPhone && (
                        <Text style={styles.driverSub}>Tel: {activeRide.driverPhone}</Text>
                      )}
                    </View>
                  </View>
                )}

                <View style={styles.rowGap}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      Linking.openURL(
                        buildGoogleMapsDirectionsUrl(activeRide.origin, activeRide.destination)
                      )
                    }
                  >
                    <Ionicons name="navigate" size={16} color="#0F172A" />
                    <Text style={styles.secondaryBtnText}>Google Maps</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      Linking.openURL(buildWazeNavigationUrl(activeRide.destination))
                    }
                  >
                    <Ionicons name="compass" size={16} color="#0F172A" />
                    <Text style={styles.secondaryBtnText}>Waze</Text>
                  </TouchableOpacity>
                </View>

                {activeRide.status !== 'in_progress' && (
                  <TouchableOpacity
                    style={styles.dangerBtn}
                    onPress={() => setCancelModalVisible(true)}
                  >
                    <Text style={styles.dangerBtnText}>Cancelar corrida</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <>
                {/* Origin Card */}
                <View style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>1. Local de partida</Text>
                    <TouchableOpacity
                      style={styles.gpsBtn}
                      onPress={handleUseCurrentGps}
                      disabled={gpsLoading}
                    >
                      <Ionicons name="locate" size={15} color="#047857" />
                      <Text style={styles.gpsBtnText}>
                        {gpsLoading ? 'Localizando...' : 'Usar GPS'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.inputLabel}>Cidade de origem</Text>
                  <TextInput
                    style={styles.input}
                    value={originCity}
                    onChangeText={(txt) => {
                      setOriginCity(txt);
                      setOriginCoords(null);
                    }}
                    placeholder="Ex.: Pirapemas - MA"
                    placeholderTextColor="#94A3B8"
                  />

                  <View style={styles.rowGap}>
                    <View style={styles.twoThirds}>
                      <Text style={styles.inputLabel}>Rua / Avenida (opcional)</Text>
                      <TextInput
                        style={styles.input}
                        value={originStreet}
                        onChangeText={setOriginStreet}
                        placeholder="Ex.: Rua do Comércio"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                    <View style={styles.oneThird}>
                      <Text style={styles.inputLabel}>Número</Text>
                      <TextInput
                        style={styles.input}
                        value={originNumber}
                        onChangeText={setOriginNumber}
                        placeholder="Ex.: 120"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>Bairro (opcional)</Text>
                  <TextInput
                    style={styles.input}
                    value={originNeighborhood}
                    onChangeText={setOriginNeighborhood}
                    placeholder="Ex.: Centro"
                    placeholderTextColor="#94A3B8"
                  />

                  <ScrollView horizontal style={styles.chipsScroll}>
                    <View style={styles.chipsRow}>
                      {PIRAPEMAS_ORIGIN_POINTS.map((pt) => (
                        <TouchableOpacity
                          key={pt.address}
                          style={styles.quickChip}
                          onPress={() => {
                            setOriginCity(pt.address);
                            setOriginCoords({ lat: pt.lat, lng: pt.lng });
                          }}
                        >
                          <Text style={styles.quickChipText}>{pt.address}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>

                {/* Destination Card */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>2. Para onde você vai?</Text>

                  <Text style={styles.inputLabel}>Cidade de destino</Text>
                  <TextInput
                    style={styles.input}
                    value={destCity}
                    onChangeText={(txt) => {
                      setDestCity(txt);
                      setDestCoords(null);
                    }}
                    placeholder="Ex.: São Luís - MA, Cantanhede, Coroatá..."
                    placeholderTextColor="#94A3B8"
                  />

                  <View style={styles.rowGap}>
                    <View style={styles.twoThirds}>
                      <Text style={styles.inputLabel}>Rua / Avenida (opcional)</Text>
                      <TextInput
                        style={styles.input}
                        value={destStreet}
                        onChangeText={setDestStreet}
                        placeholder="Ex.: Av. Colares Moreira"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                    <View style={styles.oneThird}>
                      <Text style={styles.inputLabel}>Número</Text>
                      <TextInput
                        style={styles.input}
                        value={destNumber}
                        onChangeText={setDestNumber}
                        placeholder="Ex.: 45"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>Bairro (opcional)</Text>
                  <TextInput
                    style={styles.input}
                    value={destNeighborhood}
                    onChangeText={setDestNeighborhood}
                    placeholder="Ex.: Renascença"
                    placeholderTextColor="#94A3B8"
                  />

                  <ScrollView horizontal style={styles.chipsScroll}>
                    <View style={styles.chipsRow}>
                      {MARANHAO_DESTINATIONS.slice(0, 10).map((pt) => (
                        <TouchableOpacity
                          key={pt.address}
                          style={styles.quickChip}
                          onPress={() => {
                            setDestCity(pt.address);
                            setDestCoords({ lat: pt.lat, lng: pt.lng });
                          }}
                        >
                          <Text style={styles.quickChipText}>{pt.address}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>

                {/* Category, Fare & Payment */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>3. Veículo, estimativa e pagamento</Text>

                  <View style={styles.rowGap}>
                    <TouchableOpacity
                      style={[
                        styles.payOption,
                        vehicleType === 'car' && styles.payOptionActive,
                      ]}
                      onPress={() => setVehicleType('car')}
                    >
                      <Ionicons
                        name="car"
                        size={18}
                        color={vehicleType === 'car' ? '#047857' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.payText,
                          vehicleType === 'car' && styles.payTextActive,
                        ]}
                      >
                        Carro ({onlineCarsCount})
                      </Text>
                      {estimatedCarPrice !== null && (
                        <Text style={styles.catPrice}>{formatBRL(estimatedCarPrice)}</Text>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.payOption,
                        vehicleType === 'moto' && styles.payOptionActive,
                      ]}
                      onPress={() => setVehicleType('moto')}
                    >
                      <Ionicons
                        name="bicycle"
                        size={18}
                        color={vehicleType === 'moto' ? '#047857' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.payText,
                          vehicleType === 'moto' && styles.payTextActive,
                        ]}
                      >
                        Moto ({onlineMotosCount})
                      </Text>
                      {estimatedMotoPrice !== null && (
                        <Text style={styles.catPrice}>{formatBRL(estimatedMotoPrice)}</Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  <View style={styles.rowGap}>
                    <TouchableOpacity
                      style={[
                        styles.payOption,
                        paymentMethod === 'pix' && styles.payOptionActive,
                      ]}
                      onPress={() => setPaymentMethod('pix')}
                    >
                      <Text
                        style={[
                          styles.payText,
                          paymentMethod === 'pix' && styles.payTextActive,
                        ]}
                      >
                        Pix direto ao motorista
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.payOption,
                        paymentMethod === 'cash' && styles.payOptionActive,
                      ]}
                      onPress={() => setPaymentMethod('cash')}
                    >
                      <Text
                        style={[
                          styles.payText,
                          paymentMethod === 'cash' && styles.payTextActive,
                        ]}
                      >
                        Dinheiro
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {routeDistanceKm !== null && estimatedPrice !== null && (
                    <View style={styles.estimateBox}>
                      <View>
                        <Text style={styles.estimateLabel}>
                          {vehicleType === 'moto' ? 'Corrida de Moto' : 'Corrida de Carro'}
                        </Text>
                        <Text style={styles.estimateValue}>
                          {routeDistanceKm} km · {formatDurationBR(routeDurationMin)}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.estimateLabel}>Valor estimado</Text>
                        <Text style={styles.estimatePrice}>{formatBRL(estimatedPrice)}</Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.rowGap}>
                    <TouchableOpacity
                      style={styles.secondaryBtn}
                      onPress={handleCalculateRoute}
                      disabled={calculatingRoute}
                    >
                      {calculatingRoute ? (
                        <ActivityIndicator size="small" color="#0F172A" />
                      ) : (
                        <Text style={styles.secondaryBtnText}>Calcular rota e valor</Text>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.primaryBtn, submittingRide && styles.btnDisabled]}
                      onPress={handleRequestRide}
                      disabled={submittingRide}
                    >
                      {submittingRide ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          {vehicleType === 'moto' ? 'Chamar Moto' : 'Chamar Carro'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </>
            )}

            {/* Pending rating card */}
            {unratedCompletedRide && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Avalie sua última corrida</Text>
                <Text style={styles.helperText}>
                  Motorista: {unratedCompletedRide.driverName || 'PiraMobi'} ·{' '}
                  {unratedCompletedRide.destination.address}
                </Text>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity key={star} onPress={() => setRatingScore(star)}>
                      <Ionicons
                        name={star <= ratingScore ? 'star' : 'star-outline'}
                        size={30}
                        color="#F59E0B"
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  value={ratingComment}
                  onChangeText={setRatingComment}
                  placeholder="Comentário opcional sobre a viagem"
                  placeholderTextColor="#94A3B8"
                />
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleSubmitRating}
                  disabled={ratingSubmitting}
                >
                  <Text style={styles.primaryBtnText}>
                    {ratingSubmitting ? 'Enviando...' : 'Enviar avaliação'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}

        {tab === 'history' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Histórico de corridas</Text>
            {passengerRides.length === 0 ? (
              <Text style={styles.helperText}>Você ainda não realizou corridas no PiraMobi.</Text>
            ) : (
              passengerRides.map((ride) => (
                <View key={ride.id} style={styles.listItem}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.listStatus}>{RIDE_STATUS_LABELS[ride.status]}</Text>
                    <Text style={styles.listPrice}>
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </Text>
                  </View>
                  <Text style={styles.listAddr}>De: {ride.origin.address}</Text>
                  <Text style={styles.listAddr}>Para: {ride.destination.address}</Text>
                  <Text style={styles.listMeta}>
                    {formatDateTimeBR(ride.createdAt)} · {ride.distanceKm} km
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {tab === 'notifications' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Notificações Push Android (Expo)</Text>
              <Text style={styles.helperText}>
                Receba alertas em tempo real quando o motorista aceitar, chegar ou finalizar sua
                corrida.
              </Text>
              <Text style={styles.listMeta}>
                Dispositivos registrados: {pushTokens.length}
              </Text>
              {pushStatus ? <Text style={styles.pushStatus}>{pushStatus}</Text> : null}
              <TouchableOpacity style={styles.primaryBtn} onPress={handleEnablePush}>
                <Text style={styles.primaryBtnText}>Ativar notificações Push neste celular</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Avisos recentes</Text>
              {notifications.length === 0 ? (
                <Text style={styles.helperText}>Nenhuma notificação até o momento.</Text>
              ) : (
                notifications.map((n) => (
                  <TouchableOpacity
                    key={n.id}
                    style={[styles.listItem, !n.read && styles.unreadItem]}
                    onPress={() => markRead(n.id)}
                  >
                    <Text style={styles.listStatus}>{n.title}</Text>
                    <Text style={styles.listAddr}>{n.body}</Text>
                    <Text style={styles.listMeta}>{formatDateTimeBR(n.createdAt)}</Text>
                  </TouchableOpacity>
                ))
              )}
            </View>
          </>
        )}

        {tab === 'profile' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Meu perfil</Text>
            <Text style={styles.inputLabel}>E-mail</Text>
            <TextInput style={[styles.input, styles.disabledInput]} value={user.email} editable={false} />
            <Text style={styles.inputLabel}>Nome</Text>
            <TextInput style={styles.input} value={profileName} onChangeText={setProfileName} />
            <Text style={styles.inputLabel}>Telefone / WhatsApp</Text>
            <TextInput
              style={styles.input}
              value={profilePhone}
              onChangeText={setProfilePhone}
              keyboardType="phone-pad"
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSaveProfile}
              disabled={savingProfile}
            >
              <Text style={styles.primaryBtnText}>
                {savingProfile ? 'Salvando...' : 'Salvar alterações'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dangerBtn} onPress={logout}>
              <Text style={styles.dangerBtnText}>Sair da conta</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('home')}>
          <Ionicons name="car" size={22} color={tab === 'home' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'home' && styles.tabLabelActive]}>Início</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('history')}>
          <Ionicons name="time" size={22} color={tab === 'history' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'history' && styles.tabLabelActive]}>
            Histórico
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('notifications')}>
          <Ionicons
            name="notifications"
            size={22}
            color={tab === 'notifications' ? '#059669' : '#64748B'}
          />
          <Text style={[styles.tabLabel, tab === 'notifications' && styles.tabLabelActive]}>
            Avisos{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('profile')}>
          <Ionicons name="person" size={22} color={tab === 'profile' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'profile' && styles.tabLabelActive]}>Perfil</Text>
        </TouchableOpacity>
      </View>

      {/* Cancel Modal */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Motivo do cancelamento</Text>
            {PASSENGER_CANCEL_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason}
                style={[styles.reasonRow, cancelReason === reason && styles.reasonRowActive]}
                onPress={() => setCancelReason(reason)}
              >
                <Text style={styles.reasonText}>{reason}</Text>
              </TouchableOpacity>
            ))}
            <View style={styles.rowGap}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setCancelModalVisible(false)}
              >
                <Text style={styles.secondaryBtnText}>Voltar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dangerBtn} onPress={handleConfirmCancel}>
                <Text style={styles.dangerBtnText}>Confirmar cancelamento</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0F172A',
  },
  topTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  topSub: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  onlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  greenDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  onlineChipText: { fontSize: 12, fontWeight: '700', color: '#E2E8F0' },
  scrollContent: { padding: 14, paddingBottom: 28, gap: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  helperText: { fontSize: 13, color: '#475569', lineHeight: 18 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', gap: 10 },
  twoThirds: { flex: 2, gap: 4 },
  oneThird: { flex: 1, gap: 4 },
  inputLabel: { fontSize: 12, fontWeight: '600', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  disabledInput: { backgroundColor: '#F1F5F9', color: '#64748B' },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  gpsBtnText: { fontSize: 12, fontWeight: '700', color: '#047857' },
  chipsScroll: { marginTop: 4 },
  chipsRow: { flexDirection: 'row', gap: 8 },
  quickChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  quickChipText: { fontSize: 12, color: '#334155', fontWeight: '600' },
  payOption: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  payOptionActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  payText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  payTextActive: { color: '#065F46' },
  catPrice: { fontSize: 12, fontWeight: '800', color: '#059669', marginTop: 2 },
  estimateBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  estimateLabel: { fontSize: 11, color: '#64748B', fontWeight: '600' },
  estimateValue: { fontSize: 14, color: '#0F172A', fontWeight: '700', marginTop: 2 },
  estimatePrice: { fontSize: 18, color: '#059669', fontWeight: '800', marginTop: 2 },
  primaryBtn: {
    flex: 1,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: { opacity: 0.65 },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  dangerBtn: {
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  dangerBtnText: { fontSize: 13, fontWeight: '700', color: '#B91C1C' },
  badgeText: { fontSize: 14, fontWeight: '800', color: '#047857' },
  priceText: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  routeBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  routeLabel: { fontSize: 11, fontWeight: '700', color: '#64748B', textTransform: 'uppercase' },
  routeValue: { fontSize: 14, fontWeight: '600', color: '#0F172A', marginTop: 2 },
  routeMeta: { fontSize: 12, color: '#475569', marginTop: 8 },
  driverBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    padding: 12,
  },
  driverName: { fontSize: 14, fontWeight: '700', color: '#065F46' },
  driverSub: { fontSize: 12, color: '#047857', marginTop: 2 },
  starsRow: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  listItem: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
    gap: 3,
  },
  unreadItem: { backgroundColor: '#F0FDF4', padding: 8, borderRadius: 8 },
  listStatus: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  listPrice: { fontSize: 14, fontWeight: '800', color: '#059669' },
  listAddr: { fontSize: 13, color: '#334155' },
  listMeta: { fontSize: 11, color: '#64748B' },
  pushStatus: { fontSize: 12, fontWeight: '600', color: '#047857' },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    paddingVertical: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  tabLabelActive: { color: '#059669' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  reasonRow: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  reasonRowActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  reasonText: { fontSize: 13, color: '#0F172A' },
});
