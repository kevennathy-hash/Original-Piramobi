import React from 'react';
import { Ban, Clock, LogOut, Mail, ShieldAlert } from 'lucide-react';
import { BRAND_ASSETS, SUPPORT_EMAIL } from '../constants';
import type { UserProfile } from '../types';
import { USER_MODERATION_STATUS_LABELS } from '../utils/moderation';
import type { AppTheme } from '../utils/theme';
import { ThemeToggleButton } from './ThemeToggleButton';

interface AccountRestrictedScreenProps {
  user: UserProfile;
  theme: AppTheme;
  onToggleTheme: () => void;
  onLogout: () => Promise<void>;
}

export function AccountRestrictedScreen({
  user,
  theme,
  onToggleTheme,
  onLogout,
}: AccountRestrictedScreenProps) {
  const status = user.moderationStatus || 'suspended';
  const isBanned = status === 'banned';

  return (
    <div className="min-h-[100dvh] pm-canvas flex items-center justify-center p-4 safe-pt safe-pb">
      <div className="max-w-md w-full pm-card border rounded-3xl p-6 space-y-5 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              className="w-10 h-10 rounded-xl object-cover border pm-divider shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold truncate">{user.name}</p>
              <p className="text-xs pm-text-muted truncate">{user.email}</p>
            </div>
          </div>
          <ThemeToggleButton theme={theme} onToggle={onToggleTheme} compact variant="surface" />
        </div>

        <div className="p-5 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-3">
          <div className="flex items-center gap-3">
            {isBanned ? (
              <Ban className="w-7 h-7 text-red-500 shrink-0" />
            ) : (
              <Clock className="w-7 h-7 text-amber-500 shrink-0" />
            )}
            <div>
              <h1 className="font-display text-lg font-bold text-red-600 dark:text-red-300">
                {isBanned ? 'Conta banida definitivamente' : 'Acesso temporariamente suspenso'}
              </h1>
              <p className="text-xs font-semibold pm-text-muted">
                Situação: {USER_MODERATION_STATUS_LABELS[status] || 'Restrita'}
              </p>
            </div>
          </div>

          <p className="text-sm leading-relaxed">
            {isBanned
              ? 'Esta conta foi banida por decisão administrativa e não pode solicitar corridas, ficar online ou utilizar as funções operacionais do PiraMobi.'
              : 'Sua conta está impedida de realizar solicitações, ficar online ou aceitar corridas durante o período determinado pela equipe administrativa.'}
          </p>

          {user.moderationReason && (
            <div className="p-3 rounded-xl pm-card border text-xs space-y-1">
              <p className="font-bold">Motivo registrado:</p>
              <p className="pm-text-muted">{user.moderationReason}</p>
            </div>
          )}

          {(user.moderationStartsAt || user.moderationEndsAt) && !isBanned && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {user.moderationStartsAt && (
                <div className="p-2.5 rounded-xl pm-card border">
                  <p className="text-[10px] uppercase font-bold pm-text-muted">Início</p>
                  <p className="font-semibold">
                    {new Date(user.moderationStartsAt).toLocaleString('pt-BR')}
                  </p>
                </div>
              )}
              {user.moderationEndsAt && (
                <div className="p-2.5 rounded-xl pm-card border">
                  <p className="text-[10px] uppercase font-bold pm-text-muted">Término previsto</p>
                  <p className="font-semibold">
                    {new Date(user.moderationEndsAt).toLocaleString('pt-BR')}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="p-3.5 rounded-2xl pm-muted-well border flex items-start gap-2 text-xs pm-text-muted">
          <ShieldAlert className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
          <p>
            Históricos e registros anteriores são preservados para auditoria. Para contestar esta decisão, envie e-mail para{' '}
            <span className="font-semibold inline-flex items-center gap-1">
              <Mail className="w-3 h-3" /> {SUPPORT_EMAIL}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[46px] rounded-2xl pm-subcard border text-sm font-bold flex items-center justify-center gap-2 hover:opacity-85"
        >
          <LogOut className="w-4 h-4" />
          Sair da conta
        </button>
      </div>
    </div>
  );
}
