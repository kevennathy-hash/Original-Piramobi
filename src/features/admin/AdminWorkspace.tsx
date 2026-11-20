import React, { useMemo, useState } from 'react';
import {
  Ban,
  BellRing,
  CheckCircle2,
  Send,
  Settings,
  Shield,
  Smartphone,
  Star,
  Users,
  Car,
} from 'lucide-react';
import type { PushTargetAudience } from '../../services/oneSignalTargeting';
import { RIDE_STATUS_LABELS } from '../../constants';
import type {
  DriverProfile,
  RatingRecord,
  Ride,
  TariffSettings,
  UserProfile,
} from '../../types';
import {
  calculateEstimatedFare,
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
} from '../../utils/rideEngine';

type AdminTab = 'overview' | 'rides' | 'users' | 'ratings' | 'push' | 'settings';

interface AdminWorkspaceProps {
  users: UserProfile[];
  drivers: DriverProfile[];
  rides: Ride[];
  ratings: RatingRecord[];
  settings: TariffSettings;
  onUpdateSettings: (next: TariffSettings) => Promise<void>;
  onToggleUserActive: (uid: string, active: boolean) => Promise<void>;
  onSendBroadcastPush: (params: {
    audience: PushTargetAudience;
    title: string;
    body: string;
  }) => Promise<{ ok: boolean; message: string }>;
}

export function AdminWorkspace({
  users,
  drivers,
  rides,
  ratings,
  settings,
  onUpdateSettings,
  onToggleUserActive,
  onSendBroadcastPush,
}: AdminWorkspaceProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [rideFilter, setRideFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');

  // Broadcast push form
  const [pushAudience, setPushAudience] = useState<PushTargetAudience>('all');
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushSending, setPushSending] = useState(false);
  const [pushResult, setPushResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Settings form
  const [baseFare, setBaseFare] = useState(String(settings.baseFare));
  const [pricePerKm, setPricePerKm] = useState(String(settings.pricePerKm));
  const [pricePerMinute, setPricePerMinute] = useState(String(settings.pricePerMinute ?? 0.42));
  const [extraPassengerFeePercent, setExtraPassengerFeePercent] = useState(
    String(settings.extraPassengerFeePercent ?? 15)
  );
  const [minimumFare, setMinimumFare] = useState(String(settings.minimumFare));
  const [searchRadius, setSearchRadius] = useState(String(settings.searchRadius));
  const [expirationSec, setExpirationSec] = useState(String(settings.requestExpirationSeconds));
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const active = rides.filter((r) => isActiveRideStatus(r.status)).length;
    const completed = rides.filter((r) => r.status === 'completed');
    const cancelled = rides.filter((r) => r.status === 'cancelled').length;
    const gmv = completed.reduce((s, r) => s + (r.finalPrice ?? r.estimatedPrice), 0);
    const onlineDrivers = drivers.filter((d) => d.online).length;
    return {
      totalRides: rides.length,
      active,
      completedCount: completed.length,
      cancelled,
      gmv,
      onlineDrivers,
      totalUsers: users.length,
    };
  }, [rides, drivers, users]);

  const filteredRides = useMemo(() => {
    if (rideFilter === 'active') return rides.filter((r) => isActiveRideStatus(r.status));
    if (rideFilter === 'completed') return rides.filter((r) => r.status === 'completed');
    if (rideFilter === 'cancelled')
      return rides.filter((r) => r.status === 'cancelled' || r.status === 'expired');
    return rides;
  }, [rides, rideFilter]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    await onUpdateSettings({
      baseFare: Number(baseFare),
      pricePerKm: Number(pricePerKm),
      pricePerMinute: Number(pricePerMinute),
      extraPassengerFeePercent: Number(extraPassengerFeePercent),
      minimumFare: Number(minimumFare),
      currency: 'BRL',
      searchRadius: Number(searchRadius),
      requestExpirationSeconds: Number(expirationSec),
    });
    setSavedNotice('Configurações de tarifas e expiração atualizadas com sucesso.');
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPushResult(null);
    const title = pushTitle.trim();
    const body = pushBody.trim();
    if (!title || !body) {
      setPushResult({ ok: false, text: 'Preencha o título e a mensagem do comunicado.' });
      return;
    }
    setPushSending(true);
    try {
      const res = await onSendBroadcastPush({
        audience: pushAudience,
        title,
        body,
      });
      setPushResult({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPushTitle('');
        setPushBody('');
      }
    } finally {
      setPushSending(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Admin Sub-Nav */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'overview' as const, label: 'Visão Geral', icon: Shield },
          { id: 'rides' as const, label: `Corridas (${rides.length})`, icon: Car },
          { id: 'users' as const, label: `Usuários (${users.length})`, icon: Users },
          { id: 'ratings' as const, label: `Avaliações (${ratings.length})`, icon: Star },
          { id: 'push' as const, label: 'Push (Todos)', icon: BellRing },
          { id: 'settings' as const, label: 'Tarifas e App', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0A0D14] text-white'
                  : 'text-slate-600 hover:text-[#0A0D14] hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Corridas em andamento</p>
              <p className="font-mono text-2xl font-bold text-[#2563EB] tabular-nums mt-1">
                {metrics.active}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Corridas finalizadas</p>
              <p className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums mt-1">
                {metrics.completedCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Volume transacionado</p>
              <p className="font-mono text-2xl font-bold text-[#0A0D14] tabular-nums mt-1">
                {formatBRL(metrics.gmv)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-xs text-slate-500">Motoristas online</p>
              <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                {metrics.onlineDrivers} / {drivers.length}
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0A0D14]">
              Corridas recentes
            </h2>
            {rides.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">Nenhuma corrida registrada.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2.5 pr-4 font-semibold">ID</th>
                      <th className="py-2.5 pr-4 font-semibold">Status</th>
                      <th className="py-2.5 pr-4 font-semibold">Passageiro</th>
                      <th className="py-2.5 pr-4 font-semibold">Motorista</th>
                      <th className="py-2.5 pr-4 font-semibold">Destino</th>
                      <th className="py-2.5 text-right font-semibold">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rides.slice(0, 8).map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                          {r.id.slice(-6)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-xs text-[#0A0D14]">
                          {RIDE_STATUS_LABELS[r.status]}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">{r.passengerName}</td>
                        <td className="py-3 pr-4 text-slate-700">{r.driverName || '—'}</td>
                        <td className="py-3 pr-4 text-slate-600 max-w-xs truncate">
                          {r.destination.address}
                        </td>
                        <td className="py-3 text-right font-mono font-semibold tabular-nums">
                          {formatBRL(r.finalPrice ?? r.estimatedPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* RIDES */}
      {tab === 'rides' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Monitoramento de corridas e cancelamentos
            </h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {[
                { id: 'all' as const, label: 'Todas' },
                { id: 'active' as const, label: 'Em andamento' },
                { id: 'completed' as const, label: 'Concluídas' },
                { id: 'cancelled' as const, label: 'Canceladas' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRideFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    rideFilter === f.id
                      ? 'bg-white text-[#0A0D14] shadow-xs'
                      : 'text-slate-600 hover:text-[#0A0D14]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredRides.map((r) => (
              <div
                key={r.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">
                    <strong className="text-[#0A0D14]">{RIDE_STATUS_LABELS[r.status]}</strong> ·{' '}
                    {formatDateTimeBR(r.createdAt)} · {r.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                  </p>
                  <p className="text-sm font-semibold text-[#0A0D14]">
                    {r.origin.address} → {r.destination.address}
                  </p>
                  <p className="text-xs text-slate-600">
                    Passageiro: {r.passengerName} · Motorista: {r.driverName || 'Aguardando'}
                  </p>
                  {r.cancelReason && (
                    <p className="text-xs text-red-600">
                      Cancelado por {r.cancelledBy}: {r.cancelReason}
                    </p>
                  )}
                </div>
                <span className="font-mono text-base font-bold text-[#0A0D14] tabular-nums">
                  {formatBRL(r.finalPrice ?? r.estimatedPrice)}
                </span>
              </div>
            ))}
            {filteredRides.length === 0 && (
              <p className="text-sm text-slate-500 py-8 text-center">
                Nenhuma corrida encontrada para este filtro.
              </p>
            )}
          </div>
        </section>
      )}

      {/* USERS & DRIVERS */}
      {tab === 'users' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0A0D14]">
            Usuários e motoristas cadastrados
          </h2>
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div
                key={u.uid}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#0A0D14]">
                    {u.name}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      · {u.role === 'driver' ? 'Motorista' : u.role === 'admin' ? 'Administrador' : 'Passageiro'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {u.email} · {u.phone}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Status: {u.active ? 'Ativo' : 'Bloqueado'} · Cadastro em{' '}
                    {formatDateTimeBR(u.createdAt)}
                  </p>
                </div>
                {u.role !== 'admin' && (
                  <button
                    type="button"
                    onClick={() => onToggleUserActive(u.uid, !u.active)}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      u.active
                        ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                        : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {u.active ? <Ban className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    {u.active ? 'Bloquear conta' : 'Reativar conta'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* RATINGS */}
      {tab === 'ratings' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0A0D14]">Avaliações de corridas</h2>
          {ratings.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Nenhuma avaliação registrada.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {ratings.map((r) => (
                <div key={r.id} className="py-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-[#0A0D14] flex items-center gap-1">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                      {r.score.toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-500">{formatDateTimeBR(r.createdAt)}</span>
                  </div>
                  <p className="text-sm text-slate-700">
                    {r.comment || 'Sem comentário adicional.'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">Corrida: {r.rideId}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* PUSH BROADCAST */}
      {tab === 'push' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleBroadcastSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0A0D14] text-white flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4 text-blue-400" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#0A0D14]">
                  Enviar Notificação Push
                </h2>
                <p className="text-xs text-slate-600">
                  Disparo imediato de alertas para todos os aparelhos ativos.
                </p>
              </div>
            </div>

            {pushResult && (
              <div
                role="status"
                className={`p-3 rounded-xl text-xs border ${
                  pushResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {pushResult.text}
              </div>
            )}

            <div>
              <label htmlFor="push-audience" className="block text-xs font-semibold text-slate-700 mb-1">
                Público destinatário
              </label>
              <select
                id="push-audience"
                value={pushAudience}
                onChange={(e) => setPushAudience(e.target.value as PushTargetAudience)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-[#0A0D14]"
              >
                <option value="all">Todos os usuários inscritos (Passageiros + Motoristas)</option>
                <option value="passenger">Apenas Passageiros</option>
                <option value="driver">Todos os Motoristas</option>
                <option value="online_drivers">Apenas Motoristas Online agora</option>
              </select>
            </div>

            <div>
              <label htmlFor="push-title" className="block text-xs font-semibold text-slate-700 mb-1">
                Título da notificação
              </label>
              <input
                id="push-title"
                type="text"
                maxLength={100}
                value={pushTitle}
                onChange={(e) => setPushTitle(e.target.value)}
                placeholder="Ex.: PiraMobi ativo em Pirapemas!"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="push-body" className="block text-xs font-semibold text-slate-700 mb-1">
                Mensagem
              </label>
              <textarea
                id="push-body"
                rows={3}
                maxLength={320}
                value={pushBody}
                onChange={(e) => setPushBody(e.target.value)}
                placeholder="Digite o aviso que aparecerá na tela do celular dos usuários..."
                className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">Modelos rápidos:</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: 'Motoristas disponíveis',
                    title: 'Motoristas disponíveis em Pirapemas!',
                    body: 'Precisa sair agora? Peça sua corrida particular pelo PiraMobi com pagamento direto via Pix ou dinheiro.',
                  },
                  {
                    label: 'Horário de pico',
                    title: 'Alta demanda agora em Pirapemas',
                    body: 'Motoristas parceiros: fique online no PiraMobi para receber chamadas de corrida na região.',
                  },
                  {
                    label: 'Aviso geral Beta',
                    title: 'Novidade no PiraMobi Beta',
                    body: 'O aplicativo foi atualizado com alertas instantâneos de corrida. Abra o app para conferir.',
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setPushTitle(tpl.title);
                      setPushBody(tpl.body);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={pushSending}
              className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-60 flex items-center justify-center gap-2 transition-colors"
            >
              <Send className="w-4 h-4" />
              {pushSending ? 'Enviando comunicado...' : 'Enviar push agora'}
            </button>
          </form>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Fluxo automático de alertas no app
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Além dos comunicados manuais acima, o PiraMobi dispara notificações push automaticamente
              para cada etapa das corridas:
            </p>
            <div className="space-y-2.5 text-xs">
              {[
                {
                  event: 'Nova corrida solicitada',
                  target: 'Motoristas online',
                  desc: 'Disparado quando o passageiro confirma origem e destino.',
                },
                {
                  event: 'Corrida aceita',
                  target: 'Passageiro da corrida',
                  desc: 'Envia nome do motorista, modelo e placa do veículo.',
                },
                {
                  event: 'Motorista a caminho / Chegou no embarque',
                  target: 'Passageiro da corrida',
                  desc: 'Avisa em tempo real quando o motorista está chegando.',
                },
                {
                  event: 'Corrida iniciada / Finalizada',
                  target: 'Passageiro da corrida',
                  desc: 'Confirma início e conclusão com resumo do pagamento direto.',
                },
                {
                  event: 'Cancelamento',
                  target: 'Outra parte da corrida',
                  desc: 'Notifica imediatamente o passageiro ou o motorista com o motivo.',
                },
              ].map((item) => (
                <div
                  key={item.event}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0A0D14]">{item.event}</span>
                    <span className="text-[11px] font-semibold text-[#2563EB]">{item.target}</span>
                  </div>
                  <p className="text-slate-600">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SETTINGS & EAS BUILD */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#0A0D14]">
              Configuração de tarifas e expiração
            </h2>
            {savedNotice && (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                {savedNotice}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="s-base" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tarifa base (R$)
                </label>
                <input
                  id="s-base"
                  type="number"
                  step="0.1"
                  min="0"
                  value={baseFare}
                  onChange={(e) => setBaseFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-km" className="block text-xs font-semibold text-slate-700 mb-1">
                  Preço por km (R$)
                </label>
                <input
                  id="s-km"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricePerKm}
                  onChange={(e) => setPricePerKm(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-per-min" className="block text-xs font-semibold text-slate-700 mb-1">
                  Preço por minuto (R$)
                </label>
                <input
                  id="s-per-min"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricePerMinute}
                  onChange={(e) => setPricePerMinute(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-extra-pax" className="block text-xs font-semibold text-slate-700 mb-1">
                  Acréscimo por pessoa extra (%)
                </label>
                <input
                  id="s-extra-pax"
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={extraPassengerFeePercent}
                  onChange={(e) => setExtraPassengerFeePercent(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-min" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tarifa mínima (R$)
                </label>
                <input
                  id="s-min"
                  type="number"
                  step="0.5"
                  min="0"
                  value={minimumFare}
                  onChange={(e) => setMinimumFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-exp" className="block text-xs font-semibold text-slate-700 mb-1">
                  Expiração (segundos)
                </label>
                <input
                  id="s-exp"
                  type="number"
                  min="15"
                  max="300"
                  value={expirationSec}
                  onChange={(e) => setExpirationSec(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-rad" className="block text-xs font-semibold text-slate-700 mb-1">
                  Raio de busca (km)
                </label>
                <input
                  id="s-rad"
                  type="number"
                  min="1"
                  max="100"
                  value={searchRadius}
                  onChange={(e) => setSearchRadius(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-[#0A0D14]">Simulação automática com estes valores:</p>
              <p className="tabular-nums">
                Pirapemas → São Luís (1 pessoa):{' '}
                <strong className="text-[#0A0D14]">
                  {formatBRL(
                    calculateEstimatedFare(
                      169.5,
                      {
                        baseFare: Number(baseFare) || 0,
                        pricePerKm: Number(pricePerKm) || 0,
                        pricePerMinute: Number(pricePerMinute) || 0,
                        extraPassengerFeePercent: Number(extraPassengerFeePercent) || 0,
                        minimumFare: Number(minimumFare) || 0,
                      },
                      187,
                      1
                    )
                  )}
                </strong>{' '}
                · (2 pessoas):{' '}
                <strong className="text-[#0A0D14]">
                  {formatBRL(
                    calculateEstimatedFare(
                      169.5,
                      {
                        baseFare: Number(baseFare) || 0,
                        pricePerKm: Number(pricePerKm) || 0,
                        pricePerMinute: Number(pricePerMinute) || 0,
                        extraPassengerFeePercent: Number(extraPassengerFeePercent) || 0,
                        minimumFare: Number(minimumFare) || 0,
                      },
                      187,
                      2
                    )
                  )}
                </strong>
              </p>
              <p className="tabular-nums">
                Corrida local 2 km (1 pessoa):{' '}
                <strong className="text-[#0A0D14]">
                  {formatBRL(
                    calculateEstimatedFare(
                      2,
                      {
                        baseFare: Number(baseFare) || 0,
                        pricePerKm: Number(pricePerKm) || 0,
                        pricePerMinute: Number(pricePerMinute) || 0,
                        extraPassengerFeePercent: Number(extraPassengerFeePercent) || 0,
                        minimumFare: Number(minimumFare) || 0,
                      },
                      6,
                      1
                    )
                  )}
                </strong>{' '}
                · (2 pessoas):{' '}
                <strong className="text-[#0A0D14]">
                  {formatBRL(
                    calculateEstimatedFare(
                      2,
                      {
                        baseFare: Number(baseFare) || 0,
                        pricePerKm: Number(pricePerKm) || 0,
                        pricePerMinute: Number(pricePerMinute) || 0,
                        extraPassengerFeePercent: Number(extraPassengerFeePercent) || 0,
                        minimumFare: Number(minimumFare) || 0,
                      },
                      6,
                      2
                    )
                  )}
                </strong>
              </p>
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8]"
            >
              Salvar configurações
            </button>
          </form>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#2563EB]" />
              <h2 className="font-display text-lg font-bold text-[#0A0D14]">
                Operação e Regras do Aplicativo
              </h2>
            </div>
            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                <strong>Área de cobertura:</strong> motoristas cadastrados em Pirapemas - MA com
                atendimento local e corridas intermunicipais para todo o Maranhão.
              </p>
              <p>
                <strong>Pagamento direto:</strong> todas as corridas da versão Beta são pagas
                diretamente ao motorista em Pix ou Dinheiro ao final da viagem.
              </p>
              <p>
                <strong>Alertas em tempo real:</strong> motoristas online recebem novas chamadas
                automaticamente e você pode disparar comunicados gerais pela aba{' '}
                <strong>Push (Todos)</strong>.
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
