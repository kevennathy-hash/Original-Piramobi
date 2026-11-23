import React from 'react';
import { Clock, LogOut, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { BRAND_ASSETS } from '../constants';
import type { UserProfile, UserRole } from '../types';
import { formatMaintenanceMessage } from '../utils/appAccessMode';
import type { AppTheme } from '../utils/theme';
import { ThemeToggleButton } from './ThemeToggleButton';

interface MaintenanceScreenProps {
  user: UserProfile;
  viewingRole: 'passenger' | 'driver';
  maintenanceMessage?: string;
  isAdminPreview?: boolean;
  onReturnToAdmin?: () => void;
  onDisableMaintenance?: () => Promise<void>;
  theme: AppTheme;
  onToggleTheme: () => void;
  onLogout: () => Promise<void> | void;
}

export function MaintenanceScreen({
  user,
  viewingRole,
  maintenanceMessage,
  isAdminPreview = false,
  onReturnToAdmin,
  onDisableMaintenance,
  theme,
  onToggleTheme,
  onLogout,
}: MaintenanceScreenProps) {
  const roleLabel = viewingRole === 'driver' ? 'Motorista' : 'Passageiro';
  const message = formatMaintenanceMessage(maintenanceMessage);

  return (
    <div
      data-testid="maintenance-screen"
      className="min-h-[calc(100dvh-6rem)] flex items-center justify-center py-6 px-2"
    >
      <div className="max-w-md w-full pm-card border rounded-3xl p-6 sm:p-7 space-y-5 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border pm-divider shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold truncate">{user.name}</p>
              <p className="text-xs pm-text-muted truncate">Modo {roleLabel}</p>
            </div>
          </div>
          <ThemeToggleButton theme={theme} onToggle={onToggleTheme} compact variant="surface" />
        </div>

        <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3.5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5 text-amber-500" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                Manutenção ou atualização
              </p>
              <h1 className="font-display text-lg font-bold leading-snug mt-0.5">
                Aplicativo em manutenção no momento
              </h1>
            </div>
          </div>

          <p className="text-sm leading-relaxed">{message}</p>

          <div className="p-3 rounded-xl pm-card border flex items-start gap-2.5 text-xs pm-text-muted">
            <Clock className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {viewingRole === 'driver'
                ? 'As funções de ficar online, aceitar corridas e rastreamento estão temporariamente pausadas. A tela será liberada automaticamente quando a atualização terminar.'
                : 'A solicitação de novas corridas está temporariamente pausada. Você poderá usar o aplicativo normalmente assim que a manutenção for concluída.'}
            </p>
          </div>
        </div>

        {isAdminPreview && (
          <div className="p-3.5 rounded-2xl bg-[#2563EB]/10 border border-[#2563EB]/30 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#2563EB] dark:text-blue-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Visualização de Administrador</span>
            </div>
            <p className="text-xs pm-text-muted leading-relaxed">
              É exatamente esta tela que passageiros e motoristas veem enquanto o modo Manutenção estiver ativado.
            </p>
            <div className="flex flex-wrap gap-2">
              {onReturnToAdmin && (
                <button
                  type="button"
                  data-testid="maintenance-return-admin-btn"
                  onClick={onReturnToAdmin}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8]"
                >
                  Voltar ao Painel Admin
                </button>
              )}
              {onDisableMaintenance && (
                <button
                  type="button"
                  data-testid="maintenance-quick-disable-btn"
                  onClick={() => {
                    void onDisableMaintenance();
                  }}
                  className="min-h-[40px] px-3 rounded-xl pm-subcard border text-xs font-semibold hover:opacity-90 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Desativar manutenção</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!isAdminPreview && (
          <button
            type="button"
            onClick={() => {
              void onLogout();
            }}
            className="w-full min-h-[46px] rounded-2xl pm-subcard border text-sm font-bold flex items-center justify-center gap-2 hover:opacity-85"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair da conta</span>
          </button>
        )}
      </div>
    </div>
  );
}
