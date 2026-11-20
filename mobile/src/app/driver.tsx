import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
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
  BETA_COMPLIANCE_NOTICE,
  DEFAULT_CITY_COORDS,
  DRIVER_CANCEL_REASONS,
  RIDE_STATUS_LABELS,
} from '../constants';
import { usePiraMobi } from '../context/PiraMobiContext';
import type { VehicleType } from '../types';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeNavigationUrl,
  formatBRL,
  formatDateTimeBR,
  getNextDriverStatus,
  isActiveRideStatus,
  isValidBrazilianPlate,
  normalizePlate,
} from '../utils/rideEngine';

type DriverTab = 'ops' | 'earnings' | 'vehicle' | 'notifications' | 'profile';

export default function DriverScreen() {
  const router = useRouter();
  const {
    ready,
    user,
    driver,
    vehicle,
    driverRides,
    openRides,
    notifications,
    pushTokens,
    toggleDriverOnline,
    syncDriverGps,
    acceptRide,
    declineRide,
    advanceRide,
    cancelRide,
    saveVehicle,
    markRead,
    enablePush,
    updateProfile,
    logout,
  } = usePiraMobi();

  const [tab, setTab] = useState<DriverTab>('ops');
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [driverLoc, setDriverLoc] = useState(DEFAULT_CITY_COORDS);
  const watchRef = useRef<{ remove(): void } | null>(null);

  // Cancel modal
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState(DRIVER_CANCEL_REASONS[0]);

  // Vehicle form
  const [vehicleType, setVehicleType] = useState<VehicleType>(vehicle?.vehicleType || 'car');
  const [brand, setBrand] = useState(vehicle?.brand || '');
  const [model, setModel] = useState(vehicle?.model || '');
  const [color, setColor] = useState(vehicle?.color || '');
  const [plate, setPlate] = useState(vehicle?.plate || '');
  const [year, setYear] = useState(vehicle ? String(vehicle.year) : '2022');
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Profile form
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

  useEffect(() => {
    if (vehicle) {
      setVehicleType(vehicle.vehicleType || 'car');
      setBrand(vehicle.brand);
      setModel(vehicle.model);
      setColor(vehicle.color);
      setPlate(vehicle.plate);
      setYear(String(vehicle.year));
    }
  }, [vehicle]);

  // Throttled GPS watcher when online: updates Firestore only every 25s or >= 50m
  // to minimize Firebase writes while keeping street presence accurate.
  useEffect(() => {
    if (!driver?.online) {
      watchRef.current?.remove();
      watchRef.current = null;
      setGpsActive(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted' || cancelled) {
          setGpsActive(false);
          return;
        }
        setGpsActive(true);
        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 25000,
            distanceInterval: 50,
          },
          (loc) => {
            const coords = { lat: loc.coords.latitude, lng: loc.coords.longitude };
            setDriverLoc(coords);
            syncDriverGps(coords, true).catch(() => {});
          }
        );
        if (cancelled) {
          sub.remove();
        } else {
          watchRef.current = sub;
        }
      } catch {
        setGpsActive(false);
      }
    })();

    return () => {
      cancelled = true;
      watchRef.current?.remove();
      watchRef.current = null;
    };
  }, [driver?.online]);

  const activeRide = useMemo(
    () => driverRides.find((r) => isActiveRideStatus(r.status)) || null,
    [driverRides]
  );

  const visibleOpenRides = useMemo(() => {
    if (!user || !driver?.online || activeRide) return [];
    const myType: VehicleType = vehicle?.vehicleType || 'car';
    return openRides.filter(
      (r) => !(r.declinedBy || []).includes(user.uid) && (r.vehicleType || 'car') === myType
    );
  }, [openRides, user, driver?.online, activeRide, vehicle?.vehicleType]);

  const completedRides = useMemo(
    () => driverRides.filter((r) => r.status === 'completed'),
    [driverRides]
  );

  const totalEarnings = useMemo(
    () => completedRides.reduce((sum, r) => sum + (r.finalPrice ?? r.estimatedPrice), 0),
    [completedRides]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  async function handleToggleOnline(nextOnline: boolean) {
    if (togglingOnline) return;
    if (nextOnline && !vehicle) {
      Alert.alert('Cadastre seu veículo', 'Preencha os dados do veículo antes de ficar online.');
      setTab('vehicle');
      return;
    }
    setTogglingOnline(true);
    try {
      let coords = driverLoc;
      let hasGps = false;
      if (nextOnline) {
        try {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (perm.status === 'granted') {
            const pos = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setDriverLoc(coords);
            hasGps = true;
          }
        } catch {
          hasGps = false;
        }
      }
      setGpsActive(nextOnline && hasGps);
      await toggleDriverOnline(nextOnline, coords, hasGps);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao alterar status online.';
      Alert.alert('Erro', msg);
    } finally {
      setTogglingOnline(false);
    }
  }

  async function handleAccept(rideId: string) {
    const res = await acceptRide(rideId, driverLoc);
    if (!res.accepted) {
      Alert.alert('Não foi possível aceitar', res.reason || 'Corrida indisponível.');
    }
  }

  async function handleAdvance() {
    if (!activeRide) return;
    const next = getNextDriverStatus(activeRide.status);
    if (!next) return;
    try {
      await advanceRide(activeRide, next.nextStatus, driverLoc);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao avançar status da corrida.';
      Alert.alert('Erro', msg);
    }
  }

  async function handleConfirmCancel() {
    if (!activeRide) return;
    try {
      await cancelRide(activeRide.id, cancelReason, 'driver');
      setCancelModalVisible(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao cancelar corrida.';
      Alert.alert('Erro', msg);
    }
  }

  async function handleSaveVehicle() {
    const cleanPlate = normalizePlate(plate);
    const parsedYear = Number(year);
    if (!brand.trim() || !model.trim() || !color.trim() || !isValidBrazilianPlate(cleanPlate)) {
      Alert.alert('Dados inválidos', 'Verifique marca, modelo, cor e placa brasileira.');
      return;
    }
    setSavingVehicle(true);
    try {
      await saveVehicle({
        vehicleType,
        brand: brand.trim(),
        model: model.trim(),
        color: color.trim(),
        plate: cleanPlate,
        year: Number.isFinite(parsedYear) ? parsedYear : 2022,
      });
      Alert.alert('Veículo salvo', 'Dados do veículo atualizados com sucesso.');
    } finally {
      setSavingVehicle(false);
    }
  }

  async function handleSaveProfile() {
    if (!profileName.trim() || !profilePhone.trim()) return;
    setSavingProfile(true);
    try {
      await updateProfile({ name: profileName.trim(), phone: profilePhone.trim() });
      Alert.alert('Perfil atualizado', 'Seus dados foram salvos.');
    } finally {
      setSavingProfile(false);
    }
  }

  if (!user) return null;

  const nextAction = activeRide ? getNextDriverStatus(activeRide.status) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topTitle}>PiraMobi · Motorista</Text>
          <Text style={styles.topSub}>
            {driver?.online
              ? gpsActive
                ? 'Online · GPS ativo (economia de dados)'
                : 'Online · Aguardando GPS'
              : 'Offline'}
          </Text>
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{driver?.online ? 'Online' : 'Offline'}</Text>
          <Switch
            value={Boolean(driver?.online)}
            onValueChange={handleToggleOnline}
            disabled={togglingOnline}
            trackColor={{ false: '#475569', true: '#10B981' }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent}>
        {tab === 'ops' && (
          <>
            {activeRide ? (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.badgeText}>{RIDE_STATUS_LABELS[activeRide.status]}</Text>
                  <Text style={styles.priceText}>{formatBRL(activeRide.estimatedPrice)}</Text>
                </View>
                <Text style={styles.passengerLine}>
                  Passageiro: {activeRide.passengerName} ·{' '}
                  {activeRide.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                </Text>

                <View style={styles.routeBox}>
                  <Text style={styles.routeLabel}>Embarque</Text>
                  <Text style={styles.routeValue}>{activeRide.origin.address}</Text>
                  <Text style={[styles.routeLabel, { marginTop: 8 }]}>Destino</Text>
                  <Text style={styles.routeValue}>{activeRide.destination.address}</Text>
                  <Text style={styles.routeMeta}>{activeRide.distanceKm} km estimados</Text>
                </View>

                <View style={styles.rowGap}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      Linking.openURL(
                        buildGoogleMapsDirectionsUrl(
                          activeRide.status === 'in_progress' ? activeRide.origin : driverLoc,
                          activeRide.status === 'in_progress'
                            ? activeRide.destination
                            : activeRide.origin
                        )
                      )
                    }
                  >
                    <Ionicons name="navigate" size={16} color="#0F172A" />
                    <Text style={styles.secondaryBtnText}>Google Maps</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      Linking.openURL(
                        buildWazeNavigationUrl(
                          activeRide.status === 'in_progress'
                            ? activeRide.destination
                            : activeRide.origin
                        )
                      )
                    }
                  >
                    <Ionicons name="compass" size={16} color="#0F172A" />
                    <Text style={styles.secondaryBtnText}>Waze</Text>
                  </TouchableOpacity>
                </View>

                {nextAction && (
                  <TouchableOpacity style={styles.primaryBtn} onPress={handleAdvance}>
                    <Text style={styles.primaryBtnText}>{nextAction.actionLabel}</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.dangerBtn}
                  onPress={() => setCancelModalVisible(true)}
                >
                  <Text style={styles.dangerBtnText}>Cancelar corrida</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Corridas disponíveis</Text>
                {!driver?.online ? (
                  <Text style={styles.helperText}>
                    Ative o botão Online no topo da tela para aparecer no mapa e receber chamadas de
                    passageiros em Pirapemas - MA.
                  </Text>
                ) : visibleOpenRides.length === 0 ? (
                  <Text style={styles.helperText}>
                    Você está online. Novas solicitações aparecerão aqui automaticamente.
                  </Text>
                ) : (
                  visibleOpenRides.map((ride) => (
                    <View key={ride.id} style={styles.rideOffer}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.listStatus}>{ride.passengerName}</Text>
                        <Text style={styles.listPrice}>{formatBRL(ride.estimatedPrice)}</Text>
                      </View>
                      <Text style={styles.listAddr}>Embarque: {ride.origin.address}</Text>
                      <Text style={styles.listAddr}>Destino: {ride.destination.address}</Text>
                      <Text style={styles.listMeta}>
                        {ride.vehicleType === 'moto' ? 'Moto' : 'Carro'} · {ride.distanceKm} km ·{' '}
                        {ride.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                      </Text>
                      <View style={styles.rowGap}>
                        <TouchableOpacity
                          style={styles.secondaryBtn}
                          onPress={() => declineRide(ride.id)}
                        >
                          <Text style={styles.secondaryBtnText}>Recusar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.primaryBtn}
                          onPress={() => handleAccept(ride.id)}
                        >
                          <Text style={styles.primaryBtnText}>Aceitar corrida</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}
              </View>
            )}
          </>
        )}

        {tab === 'earnings' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Resumo de ganhos</Text>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Corridas concluídas</Text>
                <Text style={styles.kpiValue}>{completedRides.length}</Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Total recebido</Text>
                <Text style={styles.kpiValueGreen}>{formatBRL(totalEarnings)}</Text>
              </View>
            </View>
            {driverRides.map((ride) => (
              <View key={ride.id} style={styles.listItem}>
                <View style={styles.rowBetween}>
                  <Text style={styles.listStatus}>{RIDE_STATUS_LABELS[ride.status]}</Text>
                  <Text style={styles.listPrice}>
                    {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                  </Text>
                </View>
                <Text style={styles.listAddr}>{ride.destination.address}</Text>
                <Text style={styles.listMeta}>{formatDateTimeBR(ride.createdAt)}</Text>
              </View>
            ))}
          </View>
        )}

        {tab === 'vehicle' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Meu veículo</Text>
            <View style={styles.noticeBox}>
              <Ionicons name="information-circle" size={18} color="#92400E" />
              <Text style={styles.noticeText}>{BETA_COMPLIANCE_NOTICE}</Text>
            </View>
            <Text style={styles.inputLabel}>Tipo de veículo</Text>
            <View style={styles.rowGap}>
              <TouchableOpacity
                style={[styles.typeBtn, vehicleType === 'car' && styles.typeBtnActive]}
                onPress={() => setVehicleType('car')}
              >
                <Ionicons
                  name="car"
                  size={18}
                  color={vehicleType === 'car' ? '#047857' : '#64748B'}
                />
                <Text
                  style={[styles.typeBtnText, vehicleType === 'car' && styles.typeBtnTextActive]}
                >
                  Carro
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.typeBtn, vehicleType === 'moto' && styles.typeBtnActive]}
                onPress={() => setVehicleType('moto')}
              >
                <Ionicons
                  name="bicycle"
                  size={18}
                  color={vehicleType === 'moto' ? '#047857' : '#64748B'}
                />
                <Text
                  style={[styles.typeBtnText, vehicleType === 'moto' && styles.typeBtnTextActive]}
                >
                  Moto
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.inputLabel}>Marca</Text>
            <TextInput
              style={styles.input}
              value={brand}
              onChangeText={setBrand}
              placeholder={vehicleType === 'moto' ? 'Ex.: Honda' : 'Ex.: Fiat'}
              placeholderTextColor="#94A3B8"
            />
            <Text style={styles.inputLabel}>Modelo</Text>
            <TextInput
              style={styles.input}
              value={model}
              onChangeText={setModel}
              placeholder={vehicleType === 'moto' ? 'Ex.: CG 160' : 'Ex.: Argo'}
              placeholderTextColor="#94A3B8"
            />
            <Text style={styles.inputLabel}>Cor</Text>
            <TextInput style={styles.input} value={color} onChangeText={setColor} />
            <Text style={styles.inputLabel}>Ano</Text>
            <TextInput
              style={styles.input}
              value={year}
              onChangeText={setYear}
              keyboardType="numeric"
            />
            <Text style={styles.inputLabel}>Placa</Text>
            <TextInput
              style={styles.input}
              value={plate}
              onChangeText={(txt) => setPlate(normalizePlate(txt))}
              autoCapitalize="characters"
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSaveVehicle}
              disabled={savingVehicle}
            >
              {savingVehicle ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Salvar veículo</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {tab === 'notifications' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Push de novas corridas (Expo Android)</Text>
              <Text style={styles.listMeta}>Dispositivos ativos: {pushTokens.length}</Text>
              {pushStatus ? <Text style={styles.pushStatus}>{pushStatus}</Text> : null}
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={async () => {
                  const res = await enablePush();
                  setPushStatus(res.message);
                }}
              >
                <Text style={styles.primaryBtnText}>Ativar alertas Push</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Avisos</Text>
              {notifications.length === 0 ? (
                <Text style={styles.helperText}>Sem notificações no momento.</Text>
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
            <Text style={styles.cardTitle}>Perfil do motorista</Text>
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
                {savingProfile ? 'Salvando...' : 'Salvar perfil'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dangerBtn} onPress={logout}>
              <Text style={styles.dangerBtnText}>Sair da conta</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('ops')}>
          <Ionicons name="car-sport" size={21} color={tab === 'ops' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'ops' && styles.tabLabelActive]}>Operação</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('earnings')}>
          <Ionicons name="wallet" size={21} color={tab === 'earnings' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'earnings' && styles.tabLabelActive]}>Ganhos</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('vehicle')}>
          <Ionicons name="construct" size={21} color={tab === 'vehicle' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'vehicle' && styles.tabLabelActive]}>Veículo</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('notifications')}>
          <Ionicons
            name="notifications"
            size={21}
            color={tab === 'notifications' ? '#059669' : '#64748B'}
          />
          <Text style={[styles.tabLabel, tab === 'notifications' && styles.tabLabelActive]}>
            Avisos{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('profile')}>
          <Ionicons name="person" size={21} color={tab === 'profile' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'profile' && styles.tabLabelActive]}>Perfil</Text>
        </TouchableOpacity>
      </View>

      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Motivo do cancelamento</Text>
            {DRIVER_CANCEL_REASONS.map((reason) => (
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
                <Text style={styles.dangerBtnText}>Confirmar</Text>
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  switchLabel: { fontSize: 12, fontWeight: '700', color: '#E2E8F0' },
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
  badgeText: { fontSize: 14, fontWeight: '800', color: '#047857' },
  priceText: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  passengerLine: { fontSize: 13, fontWeight: '600', color: '#334155' },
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
  rideOffer: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 6,
  },
  kpiGrid: { flexDirection: 'row', gap: 10 },
  kpiBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  kpiLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  kpiValue: { fontSize: 20, fontWeight: '800', color: '#0F172A', marginTop: 4 },
  kpiValueGreen: { fontSize: 20, fontWeight: '800', color: '#059669', marginTop: 4 },
  noticeBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
  },
  noticeText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17 },
  typeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
  },
  typeBtnActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  typeBtnText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  typeBtnTextActive: { color: '#065F46' },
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
  primaryBtn: {
    flex: 1,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  listItem: { borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 10, gap: 3 },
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
  tabLabel: { fontSize: 10, fontWeight: '600', color: '#64748B' },
  tabLabelActive: { color: '#059669' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 10 },
  reasonRow: { padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' },
  reasonRowActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  reasonText: { fontSize: 13, color: '#0F172A' },
});
