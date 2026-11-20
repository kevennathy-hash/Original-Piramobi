import React, { useState } from 'react';
import { BellRing, CheckCircle2, Send, Smartphone } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';
import { getPublicOneSignalAppId } from '../services/oneSignalService';
import type { PushTokenRecord } from '../types';

interface PushNotificationPanelProps {
  pushTokens: PushTokenRecord[];
  onRegisterWebPush: () => Promise<void>;
  onRegisterExpoToken: (deviceId: string) => Promise<void>;
  onSendTestPush: () => Promise<{ ok: boolean; message: string }>;
}

export function PushNotificationPanel({
  pushTokens,
  onRegisterWebPush,
  onRegisterExpoToken,
  onSendTestPush,
}: PushNotificationPanelProps) {
  const [deviceIdInput, setDeviceIdInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const runningInMedian = isMedianApp();
  const oneSignalAppId = getPublicOneSignalAppId();
  const browserPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const androidTokens = pushTokens.filter((t) => t.platform === 'android' && t.active);

  const handleSaveManualId = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = deviceIdInput.trim();
    if (trimmed.length < 8) {
      setFeedback({
        type: 'error',
        text: 'Informe um OneSignal Subscription ID válido (mínimo 8 caracteres).',
      });
      return;
    }
    setBusy(true);
    try {
      await onRegisterExpoToken(trimmed);
      setDeviceIdInput('');
      setFeedback({
        type: 'ok',
        text: 'Dispositivo Android (OneSignal / Median) vinculado à sua conta.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestPush = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const result = await onSendTestPush();
      setFeedback({ type: result.ok ? 'ok' : 'error', text: result.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0A0D14] text-white flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-blue-400" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-[#0A0D14]">
              Notificações Push (OneSignal · Median Android + Web)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {runningInMedian
                ? 'Executando dentro do app Android (Median.co) com integração nativa OneSignal.'
                : 'Alertas nativos via OneSignal no app Android (Median.co) e notificações em tempo real no navegador.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setFeedback(null);
              await onRegisterWebPush();
              setFeedback({
                type: 'ok',
                text:
                  browserPermission === 'denied' && !runningInMedian
                    ? 'Permissão bloqueada no navegador. Libere nas configurações do site.'
                    : 'Dispositivo sincronizado com o canal de notificações do PiraMobi.',
              });
            }}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#0A0D14] hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            {runningInMedian
              ? 'Sincronizar Android'
              : browserPermission === 'granted'
                ? 'Navegador ativo'
                : 'Ativar notificações'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleTestPush}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Enviar push de teste
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Optional manual OneSignal Subscription ID registration */}
      <form onSubmit={handleSaveManualId} className="space-y-2">
        <label
          htmlFor="onesignal-subscription-input"
          className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#2563EB]" />
          Vincular OneSignal Subscription ID manualmente (opcional)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="onesignal-subscription-input"
            type="text"
            value={deviceIdInput}
            onChange={(e) => setDeviceIdInput(e.target.value)}
            placeholder="Ex.: os-sub-xxxxxxxx-xxxx-xxxx-xxxx"
            className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="submit"
            disabled={busy || !deviceIdInput.trim()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0A0D14] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            Vincular ID
          </button>
        </div>
      </form>

      {/* Registered Devices Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          <strong>{pushTokens.length}</strong> dispositivo{pushTokens.length === 1 ? '' : 's'}{' '}
          registrado{pushTokens.length === 1 ? '' : 's'} ({androidTokens.length} Android)
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          {oneSignalAppId ? `OneSignal App: ${oneSignalAppId.slice(0, 8)}...` : 'Aguardando ONESIGNAL_APP_ID'}
        </span>
      </div>

      {pushTokens.length > 0 && (
        <div className="space-y-1.5">
          {pushTokens.slice(0, 4).map((tok) => (
            <div
              key={tok.id}
              className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="font-semibold text-[#0A0D14] uppercase">
                {tok.platform === 'android' ? 'Android (Median / OneSignal)' : tok.platform}
              </span>
              <span className="font-mono text-slate-500 truncate max-w-[240px]">
                {tok.token}
              </span>
            </div>
          ))}
        </div>
      )}

      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-[#2563EB] hover:underline">
          Configuração do OneSignal no Cloudflare Pages + Median.co
        </summary>
        <ol className="list-decimal list-inside space-y-1 mt-2 text-[11px] leading-relaxed text-slate-600">
          <li>
            No painel do <strong>OneSignal</strong>, crie o app Android com FCM v1 (chave privada do projeto Firebase) e copie o <code className="font-mono bg-white px-1 rounded border border-slate-200">App ID</code> e a <code className="font-mono bg-white px-1 rounded border border-slate-200">REST API Key</code>.
          </li>
          <li>
            No <strong>Cloudflare Pages → Settings → Environment Variables</strong>, defina <code className="font-mono bg-white px-1 rounded border border-slate-200">VITE_ONESIGNAL_APP_ID</code>, <code className="font-mono bg-white px-1 rounded border border-slate-200">ONESIGNAL_APP_ID</code> e a chave secreta <code className="font-mono bg-white px-1 rounded border border-slate-200">ONESIGNAL_REST_API_KEY</code>.
          </li>
          <li>
            No <strong>Median.co → Push Notifications → OneSignal</strong>, ative o SDK nativo informando o mesmo <code className="font-mono bg-white px-1 rounded border border-slate-200">OneSignal App ID</code>. Ao fazer login, o PiraMobi vincula automaticamente o usuário via <code className="font-mono">median.onesignal.login(uid)</code>.
          </li>
        </ol>
      </details>
    </div>
  );
}
