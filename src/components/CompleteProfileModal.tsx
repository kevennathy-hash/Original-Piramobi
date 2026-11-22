import React, { useState } from 'react';
import { Bike, Car, User } from 'lucide-react';
import { BETA_COMPLIANCE_NOTICE, BRAND_ASSETS } from '../constants';
import type { Vehicle, VehicleCategory } from '../types';
import { isValidBrazilianPlate, isValidPhoneBR, normalizePlate } from '../utils/rideEngine';
import type { AppTheme } from '../utils/theme';
import { LegalDocumentPage, type LegalDocType } from './LegalDocumentModal';
import { ThemeToggleButton } from './ThemeToggleButton';

interface CompleteProfileModalProps {
  defaultName: string;
  email: string;
  onComplete: (data: {
    name: string;
    phone: string;
    role: 'passenger' | 'driver';
    vehicle?: Omit<Vehicle, 'id' | 'driverId'>;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  theme?: AppTheme;
  onToggleTheme?: () => void;
}

export function CompleteProfileModal({
  defaultName,
  email,
  onComplete,
  onLogout,
  theme,
  onToggleTheme,
}: CompleteProfileModalProps) {
  const [role, setRole] = useState<'passenger' | 'driver'>('passenger');
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleCategory>('car');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [year, setYear] = useState('2023');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [openLegalDoc, setOpenLegalDoc] = useState<LegalDocType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Informe seu nome completo.');
      return;
    }
    if (!isValidPhoneBR(phone)) {
      setError('Informe um telefone válido com DDD.');
      return;
    }
    if (role === 'driver') {
      if (!brand.trim() || !model.trim() || !color.trim()) {
        setError('Preencha marca, modelo e cor do veículo.');
        return;
      }
      if (!isValidBrazilianPlate(plate)) {
        setError('Informe uma placa válida (ex: ABC1D23 ou ABC-1234).');
        return;
      }
    }
    if (!acceptedLegal) {
      setError('Para concluir o cadastro, aceite os Termos de Uso e a Política de Privacidade.');
      return;
    }
    setSaving(true);
    try {
      await onComplete({
        name: name.trim(),
        phone: phone.trim(),
        role,
        vehicle:
          role === 'driver'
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
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Erro ao salvar perfil.';
      if (raw.includes('Missing or insufficient permissions')) {
        setError('Não foi possível salvar seu cadastro agora. Tente novamente em instantes.');
      } else {
        setError('Não foi possível concluir o cadastro. Verifique seus dados e tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[100dvh] pm-canvas flex items-center justify-center p-4 safe-pt safe-pb">
      <form
        onSubmit={handleSubmit}
        className="max-w-md w-full pm-card border rounded-3xl p-6 space-y-5 shadow-lg"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover shrink-0 border pm-divider"
            />
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold">
                Conclua seu cadastro
              </h1>
              <p className="text-xs pm-text-muted truncate">{email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {theme && onToggleTheme && (
              <ThemeToggleButton theme={theme} onToggle={onToggleTheme} compact variant="surface" />
            )}
            <button
              type="button"
              onClick={onLogout}
              className="text-xs font-semibold pm-text-muted hover:opacity-80 shrink-0"
            >
              Sair
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 pm-muted-well border rounded-2xl">
          <button
            type="button"
            onClick={() => setRole('passenger')}
            className={`min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              role === 'passenger' ? 'pm-subcard shadow-xs' : 'pm-text-muted'
            }`}
          >
            <User className="w-4 h-4" />
            Passageiro
          </button>
          <button
            type="button"
            onClick={() => setRole('driver')}
            className={`min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              role === 'driver' ? 'pm-subcard shadow-xs' : 'pm-text-muted'
            }`}
          >
            <Car className="w-4 h-4" />
            Motorista
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 break-words overflow-hidden"
          >
            {error}
          </p>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="cp-name" className="block text-xs font-semibold pm-text-muted mb-1">
              Nome completo
            </label>
            <input
              id="cp-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
            />
          </div>
          <div>
            <label htmlFor="cp-phone" className="block text-xs font-semibold pm-text-muted mb-1">
              Telefone (com DDD)
            </label>
            <input
              id="cp-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(98) 98888-8888"
              className="w-full min-h-[46px] px-3.5 rounded-2xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {role === 'driver' && (
            <div className="p-4 rounded-2xl pm-subcard border space-y-3">
              <p className="text-xs font-bold">Categoria e dados do veículo</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setVehicleType('car')}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    vehicleType === 'car'
                      ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                      : 'pm-card pm-text-muted'
                  }`}
                >
                  <Car className="w-4 h-4" />
                  Carro
                </button>
                <button
                  type="button"
                  onClick={() => setVehicleType('moto')}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    vehicleType === 'moto'
                      ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                      : 'pm-card pm-text-muted'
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
                  placeholder="Marca"
                  className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                />
                <input
                  type="text"
                  aria-label="Modelo do veículo"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Modelo"
                  className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                />
                <input
                  type="text"
                  aria-label="Cor do veículo"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="Cor"
                  className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                />
                <input
                  type="text"
                  aria-label="Placa do veículo"
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                  placeholder="Placa"
                  className="min-h-[42px] px-3 rounded-xl border pm-input text-sm font-mono uppercase"
                />
              </div>
              <input
                type="number"
                aria-label="Ano do veículo"
                min={1995}
                max={2030}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border pm-input text-sm font-mono"
              />
              <p className="text-[11px] pm-text-muted leading-relaxed">{BETA_COMPLIANCE_NOTICE}</p>
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 leading-relaxed">
                Seu perfil de motorista será analisado e aprovado pelo administrador antes da liberação de corridas.
              </p>
            </div>
          )}

          {/* Mandatory Terms & Privacy Checkbox */}
          <label className="flex items-start gap-2.5 p-3 rounded-2xl pm-subcard border cursor-pointer">
            <input
              id="cp-accept-legal"
              type="checkbox"
              checked={acceptedLegal}
              onChange={(e) => {
                setAcceptedLegal(e.target.checked);
                if (e.target.checked) setError(null);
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
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[48px] rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 active:scale-[0.98] transition-all"
        >
          {saving ? 'Salvando...' : 'Concluir e acessar o PiraMobi'}
        </button>
      </form>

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
