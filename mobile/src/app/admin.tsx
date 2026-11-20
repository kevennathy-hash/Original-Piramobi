import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { RIDE_STATUS_LABELS } from '../constants';
import { usePiraMobi } from '../context/PiraMobiContext';
import { formatBRL, formatDateTimeBR } from '../utils/rideEngine';

type AdminTab = 'overview' | 'users' | 'tariffs';

export default function AdminScreen() {
  const router = useRouter();
  const {
    ready,
    user,
    settings,
    adminUsers,
    adminRides,
    adminRatings,
    onlineDrivers,
    updateSettings,
    toggleUserActive,
    logout,
  } = usePiraMobi();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [baseFare, setBaseFare] = useState(String(settings.baseFare));
  const [pricePerKm, setPricePerKm] = useState(String(settings.pricePerKm));
  const [minimumFare, setMinimumFare] = useState(String(settings.minimumFare));
  const [searchRadius, setSearchRadius] = useState(String(settings.searchRadius));
  const [expiration, setExpiration] = useState(String(settings.requestExpirationSeconds));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (ready && (!user || user.role !== 'admin')) {
      router.replace('/');
    }
  }, [ready, user, router]);

  useEffect(() => {
    setBaseFare(String(settings.baseFare));
    setPricePerKm(String(settings.pricePerKm));
    setMinimumFare(String(settings.minimumFare));
    setSearchRadius(String(settings.searchRadius));
    setExpiration(String(settings.requestExpirationSeconds));
  }, [settings]);

  const metrics = useMemo(() => {
    const completed = adminRides.filter((r) => r.status === 'completed');
    const cancelled = adminRides.filter((r) => r.status === 'cancelled');
    const revenue = completed.reduce((acc, r) => acc + (r.finalPrice ?? r.estimatedPrice), 0);
    const avgRating =
      adminRatings.length > 0
        ? (adminRatings.reduce((acc, r) => acc + r.score, 0) / adminRatings.length).toFixed(1)
        : '5.0';
    return {
      totalUsers: adminUsers.length,
      totalRides: adminRides.length,
      completedCount: completed.length,
      cancelledCount: cancelled.length,
      revenue,
      avgRating,
    };
  }, [adminUsers, adminRides, adminRatings]);

  async function handleSaveSettings() {
    setSaving(true);
    try {
      await updateSettings({
        baseFare: Number(baseFare) || settings.baseFare,
        pricePerKm: Number(pricePerKm) || settings.pricePerKm,
        minimumFare: Number(minimumFare) || settings.minimumFare,
        currency: 'BRL',
        searchRadius: Number(searchRadius) || settings.searchRadius,
        requestExpirationSeconds: Number(expiration) || settings.requestExpirationSeconds,
      });
      Alert.alert('Tarifas atualizadas', 'Os novos parâmetros já estão ativos no PiraMobi.');
    } finally {
      setSaving(false);
    }
  }

  if (!user || user.role !== 'admin') return null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topTitle}>PiraMobi · Administração</Text>
          <Text style={styles.topSub}>Pirapemas - MA · {onlineDrivers.length} motorista(s) online</Text>
        </View>
        <TouchableOpacity style={styles.logoutChip} onPress={logout}>
          <Ionicons name="log-out-outline" size={16} color="#FFFFFF" />
          <Text style={styles.logoutText}>Sair</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent}>
        {tab === 'overview' && (
          <>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Usuários</Text>
                <Text style={styles.kpiValue}>{metrics.totalUsers}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Corridas</Text>
                <Text style={styles.kpiValue}>{metrics.totalRides}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Concluídas</Text>
                <Text style={styles.kpiValueGreen}>{metrics.completedCount}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Canceladas</Text>
                <Text style={styles.kpiValueRed}>{metrics.cancelledCount}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Volume BRL</Text>
                <Text style={styles.kpiValueGreen}>{formatBRL(metrics.revenue)}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Nota média</Text>
                <Text style={styles.kpiValue}>{metrics.avgRating}</Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Últimas corridas</Text>
              {adminRides.slice(0, 15).map((ride) => (
                <View key={ride.id} style={styles.listItem}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.listStatus}>{RIDE_STATUS_LABELS[ride.status]}</Text>
                    <Text style={styles.listPrice}>
                      {formatBRL(ride.finalPrice ?? ride.estimatedPrice)}
                    </Text>
                  </View>
                  <Text style={styles.listAddr}>
                    {ride.passengerName} → {ride.destination.address}
                  </Text>
                  <Text style={styles.listMeta}>{formatDateTimeBR(ride.createdAt)}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {tab === 'users' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Gestão de usuários</Text>
            {adminUsers.map((u) => (
              <View key={u.uid} style={styles.userRow}>
                <View style={styles.flex}>
                  <Text style={styles.listStatus}>{u.name}</Text>
                  <Text style={styles.listAddr}>
                    {u.email} · {u.role}
                  </Text>
                </View>
                {u.role !== 'admin' && (
                  <TouchableOpacity
                    style={u.active ? styles.blockBtn : styles.unblockBtn}
                    onPress={() => toggleUserActive(u.uid, !u.active)}
                  >
                    <Text style={u.active ? styles.blockBtnText : styles.unblockBtnText}>
                      {u.active ? 'Bloquear' : 'Reativar'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        )}

        {tab === 'tariffs' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Parâmetros de tarifa (BRL)</Text>
            <Text style={styles.inputLabel}>Tarifa base (R$)</Text>
            <TextInput
              style={styles.input}
              value={baseFare}
              onChangeText={setBaseFare}
              keyboardType="numeric"
            />
            <Text style={styles.inputLabel}>Valor por km (R$)</Text>
            <TextInput
              style={styles.input}
              value={pricePerKm}
              onChangeText={setPricePerKm}
              keyboardType="numeric"
            />
            <Text style={styles.inputLabel}>Tarifa mínima (R$)</Text>
            <TextInput
              style={styles.input}
              value={minimumFare}
              onChangeText={setMinimumFare}
              keyboardType="numeric"
            />
            <Text style={styles.inputLabel}>Raio de busca (km)</Text>
            <TextInput
              style={styles.input}
              value={searchRadius}
              onChangeText={setSearchRadius}
              keyboardType="numeric"
            />
            <Text style={styles.inputLabel}>Expiração da chamada (segundos)</Text>
            <TextInput
              style={styles.input}
              value={expiration}
              onChangeText={setExpiration}
              keyboardType="numeric"
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSaveSettings}
              disabled={saving}
            >
              <Text style={styles.primaryBtnText}>
                {saving ? 'Salvando...' : 'Salvar configurações'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('overview')}>
          <Ionicons name="stats-chart" size={21} color={tab === 'overview' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'overview' && styles.tabLabelActive]}>Painel</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('users')}>
          <Ionicons name="people" size={21} color={tab === 'users' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'users' && styles.tabLabelActive]}>Usuários</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('tariffs')}>
          <Ionicons name="settings" size={21} color={tab === 'tariffs' ? '#059669' : '#64748B'} />
          <Text style={[styles.tabLabel, tab === 'tariffs' && styles.tabLabelActive]}>Tarifas</Text>
        </TouchableOpacity>
      </View>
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
  logoutChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  logoutText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  scrollContent: { padding: 14, paddingBottom: 28, gap: 14 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  kpiLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  kpiValue: { fontSize: 20, fontWeight: '800', color: '#0F172A', marginTop: 4 },
  kpiValueGreen: { fontSize: 20, fontWeight: '800', color: '#059669', marginTop: 4 },
  kpiValueRed: { fontSize: 20, fontWeight: '800', color: '#DC2626', marginTop: 4 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listItem: { borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 10, gap: 3 },
  listStatus: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  listPrice: { fontSize: 14, fontWeight: '800', color: '#059669' },
  listAddr: { fontSize: 12, color: '#475569' },
  listMeta: { fontSize: 11, color: '#64748B' },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
  },
  blockBtn: { backgroundColor: '#FEE2E2', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  blockBtnText: { fontSize: 12, fontWeight: '700', color: '#B91C1C' },
  unblockBtn: { backgroundColor: '#ECFDF5', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  unblockBtnText: { fontSize: 12, fontWeight: '700', color: '#047857' },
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
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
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
});
