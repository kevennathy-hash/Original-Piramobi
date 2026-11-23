import React, { useState } from 'react';
import {
  AlertCircle,
  Bike,
  Car,
  CheckCircle2,
  Lock,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { BETA_COMPLIANCE_NOTICE, BRAND_ASSETS } from '../constants';
import {
  loginWithEmailPassword,
  loginWithGoogle,
  registerWithEmailPassword,
  sendPasswordRecovery,
} from '../services/firestoreService';
import { isMedianApp } from '../services/medianBridge';
import type { UserRole, Vehicle, VehicleCategory } from '../types';
import { isValidBrazilianPlate, isValidPhoneBR, normalizePlate } from '../utils/rideEngine';
import type { AppTheme } from '../utils/theme';
import { LegalDocumentPage, type LegalDocType } from './LegalDocumentModal';
import { ThemeToggleButton } from './ThemeToggleButton';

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
  onRegistrationStateChange?: (inProgress: boolean) => void;
  firebaseConnected: boolean;
  theme: AppTheme;
  onToggleTheme: () => void;
}

type AuthTab = 'login' | 'register' | 'recovery';

export function AuthOnboarding({
  onCompleteEmailRegistration,
  onRegistrationStateChange,
  theme,
  onToggleTheme,
}: AuthOnboardingProps) {
  const [selectedRole, setSelectedRole] = useState<'passenger' | 'driver'>('passenger');
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Mandatory legal agreement for account creation
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);

  const isStandaloneOrWebView =
    typeof window !== 'undefined' &&
    (isMedianApp() ||
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

  // Common auth fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Driver vehicle fields (CNH not required in Beta)
  const [vehicleType, setVehicleType] = useState<VehicleCategory>('car');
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
    if (authTab === 'register' && !acceptedLegal) {
      setErrorMsg('Marque a opção de Termos de Uso e Política de Privacidade para criar sua conta.');
      return;
    }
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
      } catch {
        setErrorMsg('Não foi possível enviar o e-mail de recuperação. Confira o endereço digitado.');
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
      } catch {
        setErrorMsg('E-mail ou senha incorretos. Verifique seus dados e tente novamente.');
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
    if (!acceptedLegal) {
      setErrorMsg('Para criar sua conta, você precisa aceitar os Termos de Uso e a Política de Privacidade.');
      return;
    }

    setLoading(true);
    onRegistrationStateChange?.(true);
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
                vehicleType,
                brand: brand.trim(),
                model: model.trim(),
                color: color.trim(),
                plate: normalizePlate(plate),
                year: Number(year),
              }
            : undefined,
      });
      setSuccessMsg('Conta criada com sucesso! Entrando no PiraMobi...');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('email-already-in-use')) {
        setErrorMsg('Este e-mail já possui uma conta. Use a aba "Entrar" para acessar.');
      } else {
        setErrorMsg('Não foi possível concluir o cadastro. Verifique os dados e tente novamente.');
      }
    } finally {
      onRegistrationStateChange?.(false);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0B111C] flex flex-col justify-between safe-pt">
      {/* Native App Dark Brand Header */}
      <div className="relative px-6 pt-7 pb-6 text-center text-white space-y-2.5">
        <div className="absolute top-4 right-4">
          <ThemeToggleButton theme={theme} onToggle={onToggleTheme} />
        </div>

        <div className="w-16 h-16 mx-auto rounded-2xl overflow-hidden border border-white/15 shadow-lg">
          <img
            src={BRAND_ASSETS.appIcon}
            alt="PiraMobi"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            PiraMobi
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Pirapemas - MA e todo o Maranhão
          </p>
        </div>
      </div>

      {/* Native Bottom-Sheet Style Auth Container */}
      <main className="flex-1 pm-canvas border-t pm-divider rounded-t-[28px] px-5 pt-6 pb-8 safe-pb flex flex-col items-center">
        <div className="w-full max-w-md space-y-5">
          {/* Segmented Tabs: Entrar / Criar conta */}
          <div className="grid grid-cols-2 gap-1.5 p-1 pm-muted-well border rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                clearFeedback();
              }}
              className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all active:scale-[0.98] ${
                authTab === 'login'
                  ? 'pm-subcard shadow-xs'
                  : 'pm-text-muted hover:opacity-90'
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
              className={`min-h-[44px] rounded-xl text-sm font-semibold transition-all active:scale-[0.98] ${
                authTab === 'register'
                  ? 'pm-subcard shadow-xs'
                  : 'pm-text-muted hover:opacity-90'
              }`}
            >
              Criar conta
            </button>
          </div>

          {/* Feedback Banners */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-start gap-2 break-words"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Profile Selector on Registration */}
          {authTab === 'register' && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold pm-text-muted">Como você vai usar o app?</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedRole('passenger')}
                  className={`min-h-[48px] rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                    selectedRole === 'passenger'
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : 'pm-card hover:opacity-95'
                  }`}
                >
                  <User className="w-4 h-4" />
                  Passageiro
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRole('driver')}
                  className={`min-h-[48px] rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                    selectedRole === 'driver'
                      ? 'bg-[#0F172A] dark:bg-[#2563EB] border-[#2563EB] text-white'
                      : 'pm-card hover:opacity-95'
                  }`}
                >
                  <Car className="w-4 h-4" />
                  Motorista
                </button>
              </div>
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {authTab === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-semibold pm-text-muted mb-1">
                    Nome completo
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 pm-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome completo"
                      className="w-full min-h-[48px] pl-10 pr-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-semibold pm-text-muted mb-1">
                    Telefone (WhatsApp com DDD)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 pm-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(98) 98888-8888"
                      className="w-full min-h-[48px] pl-10 pr-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold pm-text-muted mb-1">
                E-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 pm-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seuemail@exemplo.com"
                  className="w-full min-h-[48px] pl-10 pr-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            {authTab !== 'recovery' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="block text-xs font-semibold pm-text-muted">
                    Senha
                  </label>
                  {authTab === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('recovery');
                        clearFeedback();
                      }}
                      className="text-xs font-semibold text-[#2563EB] dark:text-blue-400"
                    >
                      Esqueci a senha
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 pm-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full min-h-[48px] pl-10 pr-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
            )}

            {/* Driver Vehicle Section (CNH NOT required in Beta) */}
            {authTab === 'register' && selectedRole === 'driver' && (
              <div className="p-4 rounded-2xl pm-card border space-y-3">
                <p className="text-xs font-bold">Categoria e dados do veículo</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVehicleType('car')}
                    className={`min-h-[42px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      vehicleType === 'car'
                        ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                        : 'pm-subcard pm-text-muted'
                    }`}
                  >
                    <Car className="w-4 h-4" />
                    Carro
                  </button>
                  <button
                    type="button"
                    onClick={() => setVehicleType('moto')}
                    className={`min-h-[42px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      vehicleType === 'moto'
                        ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                        : 'pm-subcard pm-text-muted'
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    Moto (Mototáxi)
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label="Marca do veículo"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder={vehicleType === 'moto' ? 'Marca (ex: Honda)' : 'Marca (ex: Fiat)'}
                    className="min-h-[44px] px-3 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                  />
                  <input
                    type="text"
                    aria-label="Modelo do veículo"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={vehicleType === 'moto' ? 'Modelo (ex: CG 160)' : 'Modelo (ex: Argo)'}
                    className="min-h-[44px] px-3 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                  />
                  <input
                    type="text"
                    aria-label="Cor do veículo"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Cor (ex: Prata)"
                    className="min-h-[44px] px-3 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                  />
                  <input
                    type="text"
                    aria-label="Placa do veículo"
                    value={plate}
                    onChange={(e) => setPlate(e.target.value.toUpperCase())}
                    placeholder="Placa (ABC1D23)"
                    className="min-h-[44px] px-3 rounded-xl border pm-input text-sm font-mono uppercase focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <input
                  type="number"
                  aria-label="Ano do veículo"
                  min={1995}
                  max={2030}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="Ano"
                  className="w-full min-h-[44px] px-3 rounded-xl border pm-input text-sm font-mono focus:outline-none focus:border-[#2563EB]"
                />
                <p className="text-[11px] pm-text-muted leading-relaxed">
                  {BETA_COMPLIANCE_NOTICE}
                </p>
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 leading-relaxed">
                  Após criar sua conta, seu cadastro passará pela aprovação obrigatória do administrador antes de poder ficar online.
                </p>
              </div>
            )}

            {/* Mandatory Privacy Policy & Terms Checkbox on Registration */}
            {authTab === 'register' && (
              <label className="flex items-start gap-2.5 p-3 rounded-2xl pm-card border cursor-pointer">
                <input
                  id="auth-accept-legal"
                  type="checkbox"
                  checked={acceptedLegal}
                  onChange={(e) => {
                    setAcceptedLegal(e.target.checked);
                    if (e.target.checked) clearFeedback();
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-[var(--pm-border-strong)] text-[#2563EB] focus:ring-[#2563EB] shrink-0"
                />
                <span className="text-xs pm-text-muted leading-relaxed">
                  Li e concordo com os{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setOpenLegalDoc('terms');
                    }}
                    className="font-semibold text-[#2563EB] dark:text-blue-400 underline"
                  >
                    Termos de Uso
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setOpenLegalDoc('privacy');
                    }}
                    className="font-semibold text-[#2563EB] dark:text-blue-400 underline"
                  >
                    Política de Privacidade
                  </button>{' '}
                  do PiraMobi.
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[50px] rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 active:scale-[0.98] transition-all shadow-sm"
            >
              {loading
                ? 'Aguarde...'
                : authTab === 'login'
                  ? 'Entrar no app'
                  : authTab === 'register'
                    ? selectedRole === 'driver'
                      ? 'Criar conta de Motorista'
                      : 'Criar conta de Passageiro'
                    : 'Enviar link de recuperação'}
            </button>

            {authTab === 'recovery' && (
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  clearFeedback();
                }}
                className="w-full min-h-[42px] text-xs font-semibold pm-text-muted"
              >
                Voltar para Entrar
              </button>
            )}
          </form>

          {/* Secondary Google Login (hidden if recovery) */}
          {authTab !== 'recovery' && !isStandaloneOrWebView && (
            <>
              <div className="flex items-center gap-3 text-xs pm-text-muted">
                <div className="h-px flex-1 bg-[var(--pm-border)]" />
                <span>ou</span>
                <div className="h-px flex-1 bg-[var(--pm-border)]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full min-h-[48px] px-4 rounded-2xl pm-card border text-sm font-semibold hover:opacity-90 disabled:opacity-60 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              >
                <span>Continuar com Google</span>
              </button>
            </>
          )}

          {/* Clean Legal Footer Links */}
          <div className="pt-3 flex items-center justify-center gap-4 text-xs pm-text-muted">
            <button
              type="button"
              onClick={() => setOpenLegalDoc('terms')}
              className="hover:opacity-80 underline underline-offset-2"
            >
              Termos de Uso
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setOpenLegalDoc('privacy')}
              className="hover:opacity-80 underline underline-offset-2"
            >
              Política de Privacidade
            </button>
          </div>
        </div>
      </main>

      {openLegalDoc && (
        <LegalDocumentPage
          type={openLegalDoc}
          onClose={() => setOpenLegalDoc(null)}
          onSwitchType={setOpenLegalDoc}
        />
      )}
    </div>
  );
}
