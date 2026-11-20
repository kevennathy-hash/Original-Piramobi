import React, { useState } from 'react';
import { Car, User } from 'lucide-react';
import { BETA_COMPLIANCE_NOTICE, BRAND_ASSETS } from '../constants';
import type { Vehicle } from '../types';
import { isValidBrazilianPlate, isValidPhoneBR, normalizePlate } from '../utils/rideEngine';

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
}

export function CompleteProfileModal({
  defaultName,
  email,
  onComplete,
  onLogout,
}: CompleteProfileModalProps) {
  const [role, setRole] = useState<'passenger' | 'driver'>('passenger');
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [year, setYear] = useState('2023');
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
    setSaving(true);
    try {
      await onComplete({
        name: name.trim(),
        phone: phone.trim(),
        role,
        vehicle:
          role === 'driver'
            ? {
                brand: brand.trim(),
                model: model.trim(),
                color: color.trim(),
                plate: normalizePlate(plate),
                year: Number(year),
              }
            : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi Beta"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover"
            />
            <div>
              <h1 className="font-display text-lg font-bold text-[#0A0D14]">
                Conclua seu cadastro
              </h1>
              <p className="text-xs text-slate-500">{email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="text-xs font-semibold text-slate-500 hover:text-[#0A0D14]"
          >
            Sair
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setRole('passenger')}
            className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 ${
              role === 'passenger' ? 'bg-white text-[#0A0D14] shadow-xs' : 'text-slate-600'
            }`}
          >
            <User className="w-4 h-4" />
            Passageiro
          </button>
          <button
            type="button"
            onClick={() => setRole('driver')}
            className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 ${
              role === 'driver' ? 'bg-white text-[#0A0D14] shadow-xs' : 'text-slate-600'
            }`}
          >
            <Car className="w-4 h-4" />
            Motorista
          </button>
        </div>

        {error && (
          <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="cp-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Nome completo
            </label>
            <input
              id="cp-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label htmlFor="cp-phone" className="block text-xs font-semibold text-slate-700 mb-1">
              Telefone (com DDD)
            </label>
            <input
              id="cp-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(98) 98888-8888"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        {role === 'driver' && (
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <p className="text-xs font-semibold text-[#0A0D14]">
              Dados do veículo (Exclusivo para motoristas de Pirapemas - MA)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                aria-label="Marca"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Marca"
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
              <input
                aria-label="Modelo"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Modelo"
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <input
                aria-label="Cor"
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Cor"
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
              <input
                aria-label="Placa"
                type="text"
                value={plate}
                onChange={(e) => setPlate(normalizePlate(e.target.value))}
                placeholder="ABC1D23"
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono uppercase"
              />
              <input
                aria-label="Ano"
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
              {BETA_COMPLIANCE_NOTICE}
            </p>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[48px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60"
        >
          {saving ? 'Salvando...' : 'Concluir e acessar o PiraMobi Beta'}
        </button>
      </form>
    </div>
  );
}
