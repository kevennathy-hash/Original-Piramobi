import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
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
import { BETA_COMPLIANCE_NOTICE } from '../constants';
import { usePiraMobi } from '../context/PiraMobiContext';
import type { VehicleType } from '../types';
import { isValidBrazilianPlate, normalizePlate } from '../utils/rideEngine';

type AuthMode = 'login' | 'register' | 'recover';
type SelectedRole = 'passenger' | 'driver';

export default function PiraMobiEntryScreen() {
  const router = useRouter();
  const { ready, firebaseConnected, user, onlineDrivers, login, register, recoverPassword } =
    usePiraMobi();

  const [role, setRole] = useState<SelectedRole>('passenger');
  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Driver vehicle fields (beta: CNH not required)
  const [vehicleType, setVehicleType] = useState<VehicleType>('car');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [year, setYear] = useState('2022');

  useEffect(() => {
    if (!ready || !user) return;
    if (!user.active) return;
    if (user.role === 'admin') {
      router.replace('/admin');
    } else if (user.role === 'driver') {
      router.replace('/driver');
    } else {
      router.replace('/passenger');
    }
  }, [ready, user, router]);

  async function handleSubmit() {
    if (loading) return;
    const cleanEmail = email.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      Alert.alert('E-mail inválido', 'Informe um endereço de e-mail válido.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'recover') {
        await recoverPassword(cleanEmail);
        Alert.alert(
          'Recuperação enviada',
          'Verifique sua caixa de entrada para redefinir sua senha no PiraMobi.'
        );
        setMode('login');
        return;
      }

      if (password.length < 6) {
        Alert.alert('Senha curta', 'A senha precisa ter pelo menos 6 caracteres.');
        return;
      }

      if (mode === 'login') {
        await login(cleanEmail, password);
        return;
      }

      // Register mode
      if (!name.trim() || !phone.trim()) {
        Alert.alert('Dados incompletos', 'Preencha seu nome completo e telefone com DDD.');
        return;
      }

      if (role === 'driver') {
        const cleanPlate = normalizePlate(plate);
        const parsedYear = Number(year);
        if (!brand.trim() || !model.trim() || !color.trim() || !cleanPlate) {
          Alert.alert('Dados do veículo', 'Preencha marca, modelo, cor e placa do veículo.');
          return;
        }
        if (!isValidBrazilianPlate(cleanPlate)) {
          Alert.alert('Placa inválida', 'Use o padrão brasileiro (ABC1D23 ou ABC-1234).');
          return;
        }
        if (!Number.isFinite(parsedYear) || parsedYear < 1990 || parsedYear > 2030) {
          Alert.alert('Ano inválido', 'Informe um ano válido para o veículo.');
          return;
        }

        await register({
          name: name.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          password,
          role: 'driver',
          vehicle: {
            vehicleType,
            brand: brand.trim(),
            model: model.trim(),
            color: color.trim(),
            plate: cleanPlate,
            year: parsedYear,
          },
        });
      } else {
        await register({
          name: name.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          password,
          role: 'passenger',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível concluir a autenticação.';
      Alert.alert('Atenção', msg);
    } finally {
      setLoading(false);
    }
  }

  if (!ready) {
    return (
      <SafeAreaView style={styles.splashContainer}>
        <View style={styles.logoMarkLarge}>
          <Ionicons name="car-sport" size={38} color="#FFFFFF" />
        </View>
        <Text style={styles.splashTitle}>PiraMobi</Text>
        <Text style={styles.splashSubtitle}>Pirapemas - MA · Mobilidade Regional</Text>
        <ActivityIndicator size="large" color="#059669" />
      </SafeAreaView>
    );
  }

  if (user && !user.active) {
    return (
      <SafeAreaView style={styles.splashContainer}>
        <Ionicons name="shield-outline" size={48} color="#DC2626" />
        <Text style={styles.blockedTitle}>Conta temporariamente suspensa</Text>
        <Text style={styles.blockedText}>
          Entre em contato com a administração do PiraMobi em Pirapemas - MA para reativar seu
          acesso.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Brand Header */}
          <View style={styles.header}>
            <View style={styles.brandRow}>
              <View style={styles.logoMark}>
                <Ionicons name="car-sport" size={24} color="#FFFFFF" />
              </View>
              <View>
                <View style={styles.titleRow}>
                  <Text style={styles.brandTitle}>PiraMobi</Text>
                  <View style={styles.betaTag}>
                    <Text style={styles.betaTagText}>BETA</Text>
                  </View>
                </View>
                <Text style={styles.brandSub}>Pirapemas - MA e cidades do Maranhão</Text>
              </View>
            </View>

            <View style={styles.liveRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: firebaseConnected ? '#10B981' : '#F59E0B' },
                ]}
              />
              <Text style={styles.liveText}>
                {onlineDrivers.length > 0
                  ? `${onlineDrivers.length} motorista(s) online com GPS ativo`
                  : 'Corridas locais e intermunicipais · Pix ou Dinheiro'}
              </Text>
            </View>
          </View>

          {/* Role Chooser */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>COMO VOCÊ QUER USAR O PIRAMOBI?</Text>
            <View style={styles.roleGrid}>
              <TouchableOpacity
                style={[styles.roleCard, role === 'passenger' && styles.roleCardActive]}
                onPress={() => setRole('passenger')}
                activeOpacity={0.85}
              >
                <Ionicons
                  name="person"
                  size={24}
                  color={role === 'passenger' ? '#047857' : '#64748B'}
                />
                <Text
                  style={[styles.roleTitle, role === 'passenger' && styles.roleTitleActive]}
                >
                  Passageiro
                </Text>
                <Text style={styles.roleDesc}>Solicitar corridas com rota e preço estimado</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.roleCard, role === 'driver' && styles.roleCardActive]}
                onPress={() => setRole('driver')}
                activeOpacity={0.85}
              >
                <Ionicons
                  name="car"
                  size={24}
                  color={role === 'driver' ? '#047857' : '#64748B'}
                />
                <Text style={[styles.roleTitle, role === 'driver' && styles.roleTitleActive]}>
                  Motorista
                </Text>
                <Text style={styles.roleDesc}>Carro ou Moto · ficar online e aceitar corridas</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Auth Card */}
          <View style={styles.authCard}>
            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
                onPress={() => setMode('login')}
              >
                <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>
                  Entrar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
                onPress={() => setMode('register')}
              >
                <Text
                  style={[styles.modeTabText, mode === 'register' && styles.modeTabTextActive]}
                >
                  Criar conta
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'register' && (
              <>
                <Text style={styles.inputLabel}>Nome completo</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="Ex.: Maria Silva"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.inputLabel}>Telefone / WhatsApp</Text>
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="(98) 99999-0000"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                />
              </>
            )}

            <Text style={styles.inputLabel}>E-mail</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="seuemail@exemplo.com"
              placeholderTextColor="#94A3B8"
              keyboardType="email-address"
              autoCapitalize="none"
            />

            {mode !== 'recover' && (
              <>
                <Text style={styles.inputLabel}>Senha</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Mínimo 6 caracteres"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry
                />
              </>
            )}

            {mode === 'register' && role === 'driver' && (
              <View style={styles.vehicleBox}>
                <Text style={styles.vehicleHeading}>Dados do veículo</Text>
                <Text style={styles.inputLabel}>Tipo de veículo</Text>
                <View style={styles.rowGap}>
                  <TouchableOpacity
                    style={[styles.typeOption, vehicleType === 'car' && styles.typeOptionActive]}
                    onPress={() => setVehicleType('car')}
                  >
                    <Ionicons
                      name="car"
                      size={18}
                      color={vehicleType === 'car' ? '#047857' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.typeOptionText,
                        vehicleType === 'car' && styles.typeOptionTextActive,
                      ]}
                    >
                      Carro
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.typeOption, vehicleType === 'moto' && styles.typeOptionActive]}
                    onPress={() => setVehicleType('moto')}
                  >
                    <Ionicons
                      name="bicycle"
                      size={18}
                      color={vehicleType === 'moto' ? '#047857' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.typeOptionText,
                        vehicleType === 'moto' && styles.typeOptionTextActive,
                      ]}
                    >
                      Moto
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.rowGap}>
                  <View style={styles.half}>
                    <Text style={styles.inputLabel}>Marca</Text>
                    <TextInput
                      style={styles.input}
                      value={brand}
                      onChangeText={setBrand}
                      placeholder={vehicleType === 'moto' ? 'Ex.: Honda' : 'Ex.: Fiat'}
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={styles.inputLabel}>Modelo</Text>
                    <TextInput
                      style={styles.input}
                      value={model}
                      onChangeText={setModel}
                      placeholder={vehicleType === 'moto' ? 'Ex.: CG 160' : 'Ex.: Argo'}
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                </View>

                <View style={styles.rowGap}>
                  <View style={styles.half}>
                    <Text style={styles.inputLabel}>Cor</Text>
                    <TextInput
                      style={styles.input}
                      value={color}
                      onChangeText={setColor}
                      placeholder="Ex.: Prata"
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={styles.inputLabel}>Ano</Text>
                    <TextInput
                      style={styles.input}
                      value={year}
                      onChangeText={setYear}
                      placeholder="2022"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <Text style={styles.inputLabel}>Placa</Text>
                <TextInput
                  style={styles.input}
                  value={plate}
                  onChangeText={(txt) => setPlate(normalizePlate(txt))}
                  placeholder="ABC1D23"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="characters"
                />

                <View style={styles.noticeBox}>
                  <Ionicons name="information-circle" size={18} color="#92400E" />
                  <Text style={styles.noticeText}>{BETA_COMPLIANCE_NOTICE}</Text>
                </View>
              </View>
            )}

            <TouchableOpacity
              style={[styles.primaryButton, loading && styles.buttonDisabled]}
              onPress={handleSubmit}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {mode === 'login'
                    ? 'Entrar no PiraMobi'
                    : mode === 'register'
                      ? role === 'driver'
                        ? 'Criar conta de Motorista'
                        : 'Criar conta de Passageiro'
                      : 'Enviar link de recuperação'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.linkButton}
              onPress={() => setMode(mode === 'recover' ? 'login' : 'recover')}
            >
              <Text style={styles.linkText}>
                {mode === 'recover' ? 'Voltar para login' : 'Esqueci minha senha'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 18, paddingBottom: 36, gap: 16 },
  splashContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  logoMarkLarge: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashTitle: { fontSize: 28, fontWeight: '800', color: '#0F172A' },
  splashSubtitle: { fontSize: 14, color: '#64748B', marginBottom: 8 },
  blockedTitle: { fontSize: 20, fontWeight: '700', color: '#0F172A', textAlign: 'center' },
  blockedText: { fontSize: 14, color: '#475569', textAlign: 'center', lineHeight: 20 },
  header: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoMark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  betaTag: {
    backgroundColor: '#065F46',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  betaTagText: { fontSize: 10, fontWeight: '700', color: '#6EE7B7', letterSpacing: 0.8 },
  brandSub: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { fontSize: 12, color: '#CBD5E1', flex: 1 },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#64748B', letterSpacing: 0.8 },
  roleGrid: { flexDirection: 'row', gap: 10 },
  roleCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    padding: 14,
    gap: 6,
  },
  roleCardActive: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  roleTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  roleTitleActive: { color: '#065F46' },
  roleDesc: { fontSize: 12, color: '#64748B', lineHeight: 16 },
  authCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 4,
    marginBottom: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  modeTabActive: { backgroundColor: '#FFFFFF' },
  modeTabText: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  modeTabTextActive: { color: '#0F172A' },
  inputLabel: { fontSize: 12, fontWeight: '600', color: '#334155', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  vehicleBox: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  vehicleHeading: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  typeOption: {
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
  typeOptionActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  typeOptionText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  typeOptionTextActive: { color: '#065F46' },
  rowGap: { flexDirection: 'row', gap: 10 },
  half: { flex: 1, gap: 4 },
  noticeBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
  },
  noticeText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17 },
  primaryButton: {
    backgroundColor: '#059669',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.65 },
  primaryButtonText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  linkButton: { alignItems: 'center', paddingVertical: 8 },
  linkText: { fontSize: 13, fontWeight: '600', color: '#047857' },
});
