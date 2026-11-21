import { useState } from 'react';
import { BellRing, Lock, ShieldCheck } from 'lucide-react';
import type { UserRole } from '../types';

interface PushActivationModalProps {
  open: boolean;
  role: UserRole;
  onActivate: () => Promise<void>;
  onDismissForNow: () => void;
}

export function PushActivationModal({
  open,
  role,
  onActivate,
  onDismissForNow,
}: PushActivationModalProps) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const headline =
    role === 'driver'
      ? 'Ative os alertas de novas corridas'
      : 'Ative os alertas da sua corrida';

  const description =
    role === 'driver'
      ? 'Para receber chamadas em tempo real mesmo com a tela bloqueada ou fora do aplicativo, ative as notificações.'
      : 'Receba avisos imediatos quando o motorista aceitar, estiver a caminho ou chegar ao seu ponto de embarque.';

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onActivate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ativar notificações do PiraMobi"
      data-testid="first-entry-push-modal"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
    >
      <div className="pm-card border rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-md">
            <BellRing className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold">{headline}</h2>
            <p className="text-xs pm-text-muted leading-relaxed">{description}</p>
          </div>
        </div>

        <div className="pm-subcard border rounded-2xl p-3.5 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Alertas em tempo real dentro e fora do app</span>
          </div>
          <div className="flex items-start gap-2 pm-text-muted">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#2563EB]" />
            <span>
              Após aceitar, as notificações permanecem ativas e protegidas para você não perder
              nenhuma atualização de corrida.
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            data-testid="first-entry-push-accept-btn"
            className="w-full min-h-[48px] rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 active:scale-[0.98] transition-all"
          >
            {busy ? 'Ativando notificações...' : 'Permitir notificações agora'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onDismissForNow}
            className="w-full min-h-[38px] rounded-xl text-xs font-medium pm-text-muted hover:opacity-80"
          >
            Lembrar depois
          </button>
        </div>
      </div>
    </div>
  );
}
