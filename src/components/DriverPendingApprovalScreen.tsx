import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { BRAND_ASSETS, SUPPORT_EMAIL } from '../constants';
import type { DriverProfile, UserProfile, Vehicle, VehicleCategory } from '../types';
import {
  DRIVER_APPROVAL_PENDING_MESSAGE,
  DRIVER_APPROVAL_STATUS_LABELS,
  DRIVER_APPROVAL_TITLE,
  normalizeDriverApprovalStatus,
} from '../utils/driverApproval';
import { isValidBrazilianPlate, normalizePlate } from '../utils/rideEngine';
import type { AppTheme } from '../utils/theme';
import { ThemeToggleButton } from './ThemeToggleButton';

interface DriverPendingApprovalScreenProps {
  user: UserProfile;
  driver: DriverProfile | null;
  vehicle: Vehicle | null;
  theme: AppTheme;
  onToggleTheme: () => void;
  onRefreshStatus: () => Promise<void>;
  onResubmitCorrection: (data: {
    name: string;
    phone: string;
    vehicle: Omit<Vehicle, 'id' | 'driverId'>;
    existingVehicleId?: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
}

export function DriverPendingApprovalScreen({
  user,
  driver,
  vehicle,
  theme,
  onToggleTheme,
  onRefreshStatus,
  onResubmitCorrection,
  onLogout,
}: DriverPendingApprovalScreenProps) {
  const status = normalizeDriverApprovalStatus(driver?.approvalStatus);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [vehicleType, setVehicleType] = useState<VehicleCategory>(
    vehicle?.vehicleType === 'moto' ? 'moto' : 'car'
  );
  const [brand, setBrand] = useState(vehicle?.brand || '');
  const [model, setModel] = useState(vehicle?.model || '');
  const [color, setColor] = useState(vehicle?.color || '');
  const [plate, setPlate] = useState(vehicle?.plate || '');
  const [year, setYear] = useState(String(vehicle?.year || 2023));

  useEffect(() => {
    setName(user.name);
    setPhone(user.phone);
    if (vehicle) {
      setVehicleType(vehicle.vehicleType === 'moto' ? 'moto' : 'car');
      setBrand(vehicle.brand);
      setModel(vehicle.model);
      setColor(vehicle.color);
      setPlate(vehicle.plate);
      setYear(String(vehicle.year));
    }
  }, [user.name, user.phone, vehicle]);

  const submittedLabel = driver?.submittedAt
    ? new Date(driver.submittedAt).toLocaleString('pt-BR')
    : new Date(user.createdAt).toLocaleString('pt-BR');

  const handleRefresh = async () => {
    setRefreshing(true);
    setFeedback(null);
    try {
      await onRefreshStatus();
      setFeedback({ type: 'ok', text: 'Status consultado agora.' });
    } catch {
      setFeedback({ type: 'err', text: 'Não foi possível atualizar o status no momento.' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (name.trim().length < 2 || phone.trim().length < 8) {
      setFeedback({ type: 'err', text: 'Informe nome completo e telefone válido.' });
      return;
    }
    if (!brand.trim() || !model.trim() || !color.trim() || !isValidBrazilianPlate(plate)) {
      setFeedback({ type: 'err', text: 'Verifique marca, modelo, cor e placa válida.' });
      return;
    }
    setSavingCorrection(true);
    try {
      await onResubmitCorrection({
        name: name.trim(),
        phone: phone.trim(),
        existingVehicleId: vehicle?.id,
        vehicle: {
          vehicleType,
          brand: brand.trim(),
          model: model.trim(),
          color: color.trim(),
          plate: normalizePlate(plate),
          year: Number(year),
        },
      });
      setEditing(false);
      setFeedback({
        type: 'ok',
        text: 'Dados atualizados e reenviados para análise administrativa.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao reenviar informações.',
      });
    } finally {
      setSavingCorrection(false);
    }
  };

  return (
    <div className="min-h-[100dvh] pm-canvas flex items-center justify-center p-4 safe-pt safe-pb">
      <div className="max-w-lg w-full pm-card border rounded-3xl p-6 sm:p-7 space-y-5 shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              className="w-11 h-11 rounded-2xl object-cover border pm-divider shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                PiraMobi Motorista
              </p>
              <p className="text-xs pm-text-muted truncate">{user.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleButton theme={theme} onToggle={onToggleTheme} compact variant="surface" />
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-3 rounded-xl pm-subcard border text-xs font-semibold flex items-center gap-1.5 hover:opacity-85"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>

        {/* Status Icon + Title */}
        <div className="p-5 rounded-2xl pm-subcard border space-y-3">
          <div className="flex items-start gap-3">
            {status === 'rejected' ? (
              <div className="w-11 h-11 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                <XCircle className="w-6 h-6 text-red-500" />
              </div>
            ) : status === 'correction_requested' ? (
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6 text-amber-500" />
              </div>
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[#2563EB]/15 border border-[#2563EB]/30 flex items-center justify-center shrink-0">
                <Clock className="w-6 h-6 text-[#2563EB] dark:text-blue-400" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-display text-xl font-bold leading-tight">
                {status === 'rejected'
                  ? 'Cadastro não aprovado'
                  : status === 'correction_requested'
                    ? 'Correção solicitada no cadastro'
                    : DRIVER_APPROVAL_TITLE}
              </h1>
              <p className="text-xs font-semibold pm-text-muted mt-1">
                Status:{' '}
                <span
                  className={
                    status === 'rejected'
                      ? 'text-red-500'
                      : status === 'correction_requested'
                        ? 'text-amber-500'
                        : 'text-[#2563EB] dark:text-blue-400'
                  }
                >
                  {DRIVER_APPROVAL_STATUS_LABELS[status]}
                </span>
              </p>
            </div>
          </div>

          <p className="text-sm leading-relaxed">
            {status === 'pending_approval'
              ? DRIVER_APPROVAL_PENDING_MESSAGE
              : status === 'correction_requested'
                ? 'Nossa equipe solicitou ajustes em algumas informações antes da liberação da sua conta de motorista.'
                : 'Seu cadastro foi analisado pela equipe administrativa e não foi aprovado para operação no momento.'}
          </p>

          {driver?.reviewNotes && (
            <div className="p-3 rounded-xl pm-muted-well border text-xs space-y-1">
              <p className="font-bold">Observação da administração:</p>
              <p className="pm-text-muted">{driver.reviewNotes}</p>
            </div>
          )}

          <div className="pt-2 border-t pm-divider grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="pm-muted-well rounded-xl p-2.5 border">
              <p className="text-[10px] uppercase font-bold pm-text-muted">Data de envio</p>
              <p className="font-semibold mt-0.5">{submittedLabel}</p>
            </div>
            <div className="pm-muted-well rounded-xl p-2.5 border">
              <p className="text-[10px] uppercase font-bold pm-text-muted">Veículo enviado</p>
              <p className="font-semibold mt-0.5 truncate">
                {driver?.vehicleSummary || 'Aguardando conferência'}
              </p>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-3 rounded-2xl border text-xs flex items-center gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {status === 'correction_requested' && (
          <div className="space-y-3">
            {!editing ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="w-full min-h-[46px] rounded-2xl bg-amber-500 text-slate-950 font-bold text-sm hover:bg-amber-400 transition-colors"
              >
                Corrigir informações e reenviar
              </button>
            ) : (
              <form onSubmit={handleSubmitCorrection} className="p-4 rounded-2xl pm-subcard border space-y-3">
                <p className="text-xs font-bold">Atualizar dados para nova análise</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nome completo"
                    aria-label="Nome completo"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Telefone"
                    aria-label="Telefone"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  />
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value === 'moto' ? 'moto' : 'car')}
                    aria-label="Categoria do veículo"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  >
                    <option value="car">Carro</option>
                    <option value="moto">Moto (Mototáxi)</option>
                  </select>
                  <input
                    type="text"
                    value={plate}
                    onChange={(e) => setPlate(e.target.value.toUpperCase())}
                    placeholder="Placa"
                    aria-label="Placa"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm font-mono uppercase"
                  />
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Marca"
                    aria-label="Marca"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  />
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Modelo"
                    aria-label="Modelo"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Cor"
                    aria-label="Cor"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm"
                  />
                  <input
                    type="number"
                    min={1995}
                    max={2030}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    aria-label="Ano"
                    className="min-h-[42px] px-3 rounded-xl border pm-input text-sm font-mono"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingCorrection}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] disabled:opacity-60"
                  >
                    {savingCorrection ? 'Reenviando...' : 'Reenviar para análise'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-4 min-h-[44px] rounded-xl pm-muted-well border text-xs font-semibold"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="w-full min-h-[48px] rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Verificando aprovação...' : 'Atualizar status'}
        </button>

        <div className="p-3.5 rounded-2xl pm-muted-well border flex items-start gap-2.5 text-xs pm-text-muted">
          <ShieldAlert className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--pm-text)]">Suporte ao motorista parceiro</p>
            <p>
              Operação em Pirapemas - MA e Maranhão. Dúvidas sobre análise de cadastro:{' '}
              <span className="font-semibold inline-flex items-center gap-1">
                <Mail className="w-3 h-3" /> {SUPPORT_EMAIL}
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
