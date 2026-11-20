import React, { useState } from 'react';
import {
  ArrowRight,
  Car,
  Lock,
  Mail,
  Phone,
  Shield,
  User,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { BETA_COMPLIANCE_NOTICE, BRAND_ASSETS } from '../constants';
import {
  loginWithEmailPassword,
  loginWithGoogle,
  registerWithEmailPassword,
  sendPasswordRecovery,
} from '../services/firestoreService';
import type { UserRole, Vehicle } from '../types';
import { isValidBrazilianPlate, isValidPhoneBR, normalizePlate } from '../utils/rideEngine';

interface AuthOnboardingProps {
  onEnterSandbox: (role: UserRole) => void;
  onCompleteEmailRegistration: (data: {
    uid: string;
    name: string;
    email: string;
    phone: string;
    role: 'passenger' | 'driver';
    vehicle?: Omit<Vehicle, 'id' | 'driverId'>;
  }) => Promise<void>;
  firebaseConnected: boolean;
}

type AuthTab = 'login' | 'register' | 'recovery';

export function AuthOnboarding({
  onEnterSandbox,
  onCompleteEmailRegistration,
  firebaseConnected,
}: AuthOnboardingProps) {
  const [selectedRole, setSelectedRole] = useState<'passenger' | 'driver'>('passenger');
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Common auth fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Driver vehicle fields (CNH not required in Beta)
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [year, setYear] = useState('2023');

  const clearFeedback = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setLoading(true);
    try {
      await loginWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Não foi possível entrar com Google.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    if (authTab === 'recovery') {
      setLoading(true);
      try {
        await sendPasswordRecovery(email);
        setSuccessMsg('Enviamos um link de recuperação de senha para o seu e-mail.');
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Não foi possível enviar o e-mail de recuperação. Verifique se o provedor E-mail/Senha está ativado no Firebase Console.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('A senha deve ter pelo menos 6 caracteres.');
      return;
    }

    if (authTab === 'login') {
      setLoading(true);
      try {
        await loginWithEmailPassword(email, password);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? `Erro no login: ${err.message}. Caso use E-mail/Senha pela primeira vez, ative esse provedor no Firebase Console ou entre com Google.`
            : 'Falha ao entrar.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    // Registration validation
    if (name.trim().length < 2) {
      setErrorMsg('Informe seu nome completo.');
      return;
    }
    if (!isValidPhoneBR(phone)) {
      setErrorMsg('Informe um telefone válido com DDD (ex: (98) 98888-8888).');
      return;
    }
    if (selectedRole === 'driver') {
      if (brand.trim().length < 2 || model.trim().length < 1 || color.trim().length < 2) {
        setErrorMsg('Preencha marca, modelo e cor do veículo.');
        return;
      }
      if (!isValidBrazilianPlate(plate)) {
        setErrorMsg('Informe uma placa válida no padrão Mercosul (ABC1D23) ou antigo (ABC-1234).');
        return;
      }
      const yr = Number(year);
      if (!Number.isFinite(yr) || yr < 1995 || yr > 2030) {
        setErrorMsg('Informe um ano de veículo válido entre 1995 e 2030.');
        return;
      }
    }

    setLoading(true);
    try {
      const uid = await registerWithEmailPassword(email, password, name);
      await onCompleteEmailRegistration({
        uid,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role: selectedRole,
        vehicle:
          selectedRole === 'driver'
            ? {
                brand: brand.trim(),
                model: model.trim(),
                color: color.trim(),
                plate: normalizePlate(plate),
                year: Number(year),
              }
            : undefined,
      });
      setSuccessMsg('Cadastro criado! Verifique seu e-mail para liberar todas as gravações.');
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? `Não foi possível concluir o cadastro: ${err.message}`
          : 'Erro ao criar conta.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0A0D14] flex flex-col">
      {/* Top Bar */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 shrink-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="Logotipo PiraMobi Beta"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border border-slate-200"
            />
            <span className="font-display text-lg font-bold tracking-tight text-[#0A0D14] whitespace-nowrap">
              PiraMobi Beta
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="hidden sm:inline whitespace-nowrap">
              Motoristas de Pirapemas - MA · Destinos em todo o Maranhão
            </span>
            <button
              type="button"
              onClick={() => onEnterSandbox('admin')}
              className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0A0D14] hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Painel Admin
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left Editorial Hero & Sandbox Quick Access */}
        <section className="lg:col-span-7 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#2563EB]">
              Motoristas de Pirapemas - MA · Destinos para todas as cidades do Maranhão
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-[#0A0D14] max-w-xl [text-wrap:balance]">
              Transporte particular de Pirapemas - MA para todo o Maranhão.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 max-w-xl leading-relaxed">
              Solicite corridas particulares com motoristas exclusivamente de Pirapemas - MA para
              viagens locais ou qualquer cidade do Estado do Maranhão, com estimativa em reais.
            </p>
          </div>

          <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-[#0A0D14] h-[220px] sm:h-[260px]">
            <img
              src={BRAND_ASSETS.heroBanner}
              alt="Veículo particular PiraMobi circulando em avenida urbana"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col justify-end p-5 sm:p-6">
              <p className="text-white font-display font-semibold text-base sm:text-lg">
                Arquitetura real com Firebase + OpenStreetMap
              </p>
              <p className="text-slate-200 text-xs sm:text-sm mt-1">
                GPS nativo · Navegação externa Google Maps e Waze · Pagamento em Dinheiro ou Pix
              </p>
            </div>
          </div>

          {/* Isolated Sandbox Environment Panel */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#0A0D14]">
                  Ambiente de Testes (Sandbox Local)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Dados de teste separados da produção para testar Passageiro, Motorista e Admin imediatamente.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                {firebaseConnected ? 'Firebase pronto' : 'Verificando Firebase'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => onEnterSandbox('passenger')}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-[#2563EB] text-white text-sm font-semibold flex items-center justify-between hover:bg-[#1D4ED8] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <User className="w-4 h-4" />
                  Testar Passageiro
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onEnterSandbox('driver')}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0A0D14] text-white text-sm font-semibold flex items-center justify-between hover:bg-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Car className="w-4 h-4" />
                  Testar Motorista
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onEnterSandbox('admin')}
                className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 bg-white text-[#0A0D14] text-sm font-semibold flex items-center justify-between hover:bg-slate-50 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#2563EB]" />
                  Testar Admin
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>
        </section>

        {/* Right Firebase Auth Card */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between">
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0A0D14]">
                Acesso Firebase Produção
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Entre com sua conta para sincronizar corridas reais no Firestore.
              </p>
            </div>

            {/* Profile Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700">
                Qual perfil você deseja utilizar?
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSelectedRole('passenger')}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                    selectedRole === 'passenger'
                      ? 'bg-white text-[#0A0D14] shadow-sm'
                      : 'text-slate-600 hover:text-[#0A0D14]'
                  }`}
                >
                  <User className="w-4 h-4" />
                  Passageiro
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRole('driver')}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                    selectedRole === 'driver'
                      ? 'bg-white text-[#0A0D14] shadow-sm'
                      : 'text-slate-600 hover:text-[#0A0D14]'
                  }`}
                >
                  <Car className="w-4 h-4" />
                  Motorista
                </button>
              </div>
            </div>

            {/* Primary Google Login */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#0A0D14] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5"
            >
              <span>Continuar com Google (Firebase Auth)</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <div className="h-px flex-1 bg-slate-200" />
              <span>ou use e-mail e senha</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            {/* Auth Mode Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  clearFeedback();
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  authTab === 'login'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-[#0A0D14]'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  clearFeedback();
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  authTab === 'register'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-[#0A0D14]'
                }`}
              >
                Criar conta
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('recovery');
                  clearFeedback();
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  authTab === 'recovery'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-[#0A0D14]'
                }`}
              >
                Recuperar senha
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
              {authTab === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Nome completo
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex: João Pedro Santos"
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Telefone (WhatsApp)
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="(98) 98888-8888"
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com.br"
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {authTab !== 'recovery' && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              )}

              {authTab === 'register' && selectedRole === 'driver' && (
                <div className="pt-2 border-t border-slate-200 space-y-3">
                  <p className="text-xs font-semibold text-[#0A0D14]">
                    Dados do veículo (Exclusivo para motoristas de Pirapemas - MA)
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      aria-label="Marca do veículo"
                      type="text"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Marca (ex: Fiat)"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                    <input
                      aria-label="Modelo do veículo"
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="Modelo (ex: Cronos)"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <input
                      aria-label="Cor do veículo"
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      placeholder="Cor"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                    <input
                      aria-label="Placa do veículo"
                      type="text"
                      value={plate}
                      onChange={(e) => setPlate(normalizePlate(e.target.value))}
                      placeholder="ABC1D23"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:border-[#2563EB]"
                    />
                    <input
                      aria-label="Ano do veículo"
                      type="number"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      placeholder="Ano"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3">
                    {BETA_COMPLIANCE_NOTICE}
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
              >
                {loading
                  ? 'Processando...'
                  : authTab === 'login'
                    ? 'Entrar com e-mail'
                    : authTab === 'register'
                      ? `Cadastrar como ${selectedRole === 'driver' ? 'motorista' : 'passageiro'}`
                      : 'Enviar link de recuperação'}
              </button>
            </form>
          </div>

          <p className="text-[11px] text-slate-500 mt-6 pt-4 border-t border-slate-100">
            PiraMobi Beta v1.0.0 · Exclusivo para corridas particulares.
          </p>
        </section>
      </main>
    </div>
  );
}
