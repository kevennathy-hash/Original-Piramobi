import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  ServerCrash,
  TrendingUp,
} from 'lucide-react';
import { fetchFirestoreCollectionCounts } from '../services/firestoreService';
import { fetchFirebaseMonitoringMetrics } from '../services/oneSignalService';
import type {
  AppEnvironmentMode,
  FirebaseCollectionCount,
  FirebaseMonitoringResponse,
  MonitoringPeriod,
  MonitoringSeriesPoint,
  Ride,
  RideLiveTracking,
} from '../types';
import {
  computeTrackingConsumptionReport,
  formatLastGpsUpdateBR,
  TRACKING_ARCHITECTURE_DECISION,
} from '../utils/smartRideTracking';

interface FirebaseMonitoringPanelProps {
  mode: AppEnvironmentMode;
  sandboxCounts: FirebaseCollectionCount[];
  rides?: Ride[];
  liveTrackings?: RideLiveTracking[];
}

const PERIOD_LABELS: Record<MonitoringPeriod, string> = {
  '24h': 'Últimas 24 horas',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  '90d': 'Últimos 90 dias',
};

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Métrica indisponível';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function SeriesBarChart({
  title,
  points,
  accessor,
  barColor,
}: {
  title: string;
  points: MonitoringSeriesPoint[];
  accessor: (p: MonitoringSeriesPoint) => number | null;
  barColor: string;
}) {
  const validValues = points
    .map(accessor)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (points.length === 0 || validValues.length === 0) {
    return (
      <div className="p-4 rounded-2xl pm-subcard border space-y-2">
        <p className="text-xs font-bold">{title}</p>
        <div className="h-36 rounded-xl pm-muted-well border flex flex-col items-center justify-center text-center px-4 gap-1">
          <ServerCrash className="w-5 h-5 pm-text-muted" />
          <p className="text-xs font-bold">Métrica indisponível</p>
          <p className="text-[11px] pm-text-muted">
            Aguardando série temporal oficial do Google Cloud Monitoring para este período.
          </p>
        </div>
      </div>
    );
  }

  const maxVal = Math.max(1, ...validValues);
  const sliced = points.slice(-14);

  return (
    <div className="p-4 rounded-2xl pm-subcard border space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold">{title}</p>
        <span className="text-[11px] font-mono pm-text-muted">Pico: {maxVal.toLocaleString('pt-BR')}</span>
      </div>
      <div className="h-36 flex items-end gap-1.5 pt-2">
        {sliced.map((pt) => {
          const val = accessor(pt);
          const heightPct = val === null ? 0 : Math.max(4, Math.round((val / maxVal) * 100));
          return (
            <div key={pt.timestamp} className="flex-1 flex flex-col items-center justify-end gap-1 min-w-0">
              <div className="w-full flex items-end justify-center h-28">
                <div
                  title={`${pt.label}: ${val !== null ? val.toLocaleString('pt-BR') : 'Métrica indisponível'}`}
                  style={{ height: `${heightPct}%` }}
                  className={`w-full max-w-[18px] rounded-t-md ${barColor}`}
                />
              </div>
              <span className="text-[9px] pm-text-muted font-mono truncate max-w-full">
                {pt.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FirebaseMonitoringPanel({
  mode,
  sandboxCounts,
  rides = [],
  liveTrackings = [],
}: FirebaseMonitoringPanelProps) {
  const [period, setPeriod] = useState<MonitoringPeriod>('24h');
  const [loading, setLoading] = useState(false);
  const [counts, setCounts] = useState<FirebaseCollectionCount[]>(sandboxCounts);
  const [metrics, setMetrics] = useState<FirebaseMonitoringResponse | null>(null);
  const cacheRef = useRef<
    Map<MonitoringPeriod, { fetchedAtMs: number; report: FirebaseMonitoringResponse; counts: FirebaseCollectionCount[] }>
  >(new Map());

  const trackingReport = useMemo(
    () => computeTrackingConsumptionReport(rides, liveTrackings),
    [rides, liveTrackings]
  );

  const loadData = useCallback(
    async (targetPeriod: MonitoringPeriod, force = false) => {
      const cached = cacheRef.current.get(targetPeriod);
      if (!force && cached && Date.now() - cached.fetchedAtMs < 60_000) {
        setMetrics(cached.report);
        setCounts(cached.counts);
        return;
      }

      setLoading(true);
      try {
        if (mode === 'sandbox') {
          const sandboxReport: FirebaseMonitoringResponse = {
            ok: true,
            period: targetPeriod,
            fetchedAt: new Date().toISOString(),
            projectId: 'round-inkwell-p83d0',
            cloudMonitoringConfigured: false,
            cloudMonitoringError:
              'Ambiente local em modo de demonstração. Métricas oficiais de leituras, gravações, exclusões e armazenamento do Google Cloud Monitoring são exibidas apenas com credencial GCP Monitoring no Firebase.',
            reads: { available: false, value: null, reason: 'Métrica indisponível' },
            writes: { available: false, value: null, reason: 'Métrica indisponível' },
            deletes: { available: false, value: null, reason: 'Métrica indisponível' },
            storageBytes: { available: false, value: null, reason: 'Métrica indisponível' },
            timeSeries: [],
            quotas: {
              planLabel: 'Referência Spark / Free Tier Firestore',
              dailyReadLimit: 50000,
              dailyWriteLimit: 20000,
              dailyDeleteLimit: 20000,
              storageLimitBytes: 1024 * 1024 * 1024,
              readUtilizationPercent: null,
              writeUtilizationPercent: null,
              deleteUtilizationPercent: null,
              storageUtilizationPercent: null,
            },
          };
          cacheRef.current.set(targetPeriod, {
            fetchedAtMs: Date.now(),
            report: sandboxReport,
            counts: sandboxCounts,
          });
          setMetrics(sandboxReport);
          setCounts(sandboxCounts);
          return;
        }

        const [nextCounts, nextReport] = await Promise.all([
          fetchFirestoreCollectionCounts(),
          fetchFirebaseMonitoringMetrics(targetPeriod),
        ]);
        cacheRef.current.set(targetPeriod, {
          fetchedAtMs: Date.now(),
          report: nextReport,
          counts: nextCounts,
        });
        setCounts(nextCounts);
        setMetrics(nextReport);
      } finally {
        setLoading(false);
      }
    },
    [mode, sandboxCounts]
  );

  useEffect(() => {
    loadData(period, false);
  }, [period, loadData]);

  const totalDocs = counts.every((c) => !c.available || c.count === null)
    ? null
    : counts.reduce((acc, c) => acc + (c.available && typeof c.count === 'number' ? c.count : 0), 0);

  const highQuotaAlerts = [
    { label: 'Leituras', pct: metrics?.quotas.readUtilizationPercent ?? null },
    { label: 'Gravações', pct: metrics?.quotas.writeUtilizationPercent ?? null },
    { label: 'Exclusões', pct: metrics?.quotas.deleteUtilizationPercent ?? null },
    { label: 'Armazenamento', pct: metrics?.quotas.storageUtilizationPercent ?? null },
  ].filter((q) => typeof q.pct === 'number' && q.pct >= 70);

  const storagePercent = metrics?.quotas.storageUtilizationPercent ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold flex items-center gap-2">
            <Database className="w-4 h-4 text-[#2563EB]" />
            Monitoramento do Firebase
          </h3>
          <p className="text-xs pm-text-muted">
            Contagem agregada oficial (sem varredura completa de coleções) e métricas do Google Cloud Monitoring quando configuradas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['24h', '7d', '30d', '90d'] as MonitoringPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-all ${
                period === p
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'pm-subcard pm-text-muted hover:opacity-85'
              }`}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
          <button
            type="button"
            onClick={() => loadData(period, true)}
            disabled={loading}
            className="min-h-[36px] px-3 rounded-xl pm-subcard border text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {metrics?.cloudMonitoringError && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Métricas de cota/operações do Cloud Monitoring</p>
            <p className="pm-text-muted">{metrics.cloudMonitoringError}</p>
          </div>
        </div>
      )}

      {highQuotaAlerts.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-red-600 dark:text-red-300">Alerta de aproximação de limites</p>
            <p className="pm-text-muted">
              Consumo elevado detectado:{' '}
              {highQuotaAlerts.map((a) => `${a.label} (${a.pct}%)`).join(' · ')}.
            </p>
          </div>
        </div>
      )}

      {/* Top Official Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-2xl pm-subcard border">
          <p className="text-[11px] font-bold uppercase pm-text-muted">Documentos Firestore</p>
          <p className="text-xl font-display font-bold mt-1">
            {totalDocs !== null ? totalDocs.toLocaleString('pt-BR') : 'Métrica indisponível'}
          </p>
          <p className="text-[11px] pm-text-muted mt-1">Soma de {counts.length} coleções</p>
        </div>

        <div className="p-4 rounded-2xl pm-subcard border">
          <p className="text-[11px] font-bold uppercase pm-text-muted">Leituras ({PERIOD_LABELS[period]})</p>
          <p className="text-xl font-display font-bold mt-1">
            {metrics?.reads.available && metrics.reads.value !== null
              ? metrics.reads.value.toLocaleString('pt-BR')
              : 'Métrica indisponível'}
          </p>
          <p className="text-[11px] pm-text-muted mt-1">
            Uso vs cota:{' '}
            {metrics?.quotas.readUtilizationPercent !== null &&
            metrics?.quotas.readUtilizationPercent !== undefined
              ? `${metrics.quotas.readUtilizationPercent}%`
              : 'Métrica indisponível'}
          </p>
        </div>

        <div className="p-4 rounded-2xl pm-subcard border">
          <p className="text-[11px] font-bold uppercase pm-text-muted">Gravações ({PERIOD_LABELS[period]})</p>
          <p className="text-xl font-display font-bold mt-1">
            {metrics?.writes.available && metrics.writes.value !== null
              ? metrics.writes.value.toLocaleString('pt-BR')
              : 'Métrica indisponível'}
          </p>
          <p className="text-[11px] pm-text-muted mt-1">
            Uso vs cota:{' '}
            {metrics?.quotas.writeUtilizationPercent !== null &&
            metrics?.quotas.writeUtilizationPercent !== undefined
              ? `${metrics.quotas.writeUtilizationPercent}%`
              : 'Métrica indisponível'}
          </p>
        </div>

        <div className="p-4 rounded-2xl pm-subcard border">
          <p className="text-[11px] font-bold uppercase pm-text-muted">Exclusões ({PERIOD_LABELS[period]})</p>
          <p className="text-xl font-display font-bold mt-1">
            {metrics?.deletes.available && metrics.deletes.value !== null
              ? metrics.deletes.value.toLocaleString('pt-BR')
              : 'Métrica indisponível'}
          </p>
          <p className="text-[11px] pm-text-muted mt-1">
            Uso vs cota:{' '}
            {metrics?.quotas.deleteUtilizationPercent !== null &&
            metrics?.quotas.deleteUtilizationPercent !== undefined
              ? `${metrics.quotas.deleteUtilizationPercent}%`
              : 'Métrica indisponível'}
          </p>
        </div>

        <div className="p-4 rounded-2xl pm-subcard border">
          <p className="text-[11px] font-bold uppercase pm-text-muted">Armazenamento</p>
          <p className="text-xl font-display font-bold mt-1">
            {metrics?.storageBytes.available
              ? formatBytes(metrics.storageBytes.value)
              : 'Métrica indisponível'}
          </p>
          <p className="text-[11px] pm-text-muted mt-1">
            Limite plano ref.: {formatBytes(metrics?.quotas.storageLimitBytes ?? 1024 ** 3)}
          </p>
        </div>
      </div>

      {/* 5 Requested Charts / Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SeriesBarChart
          title={`1. Leituras por período (${PERIOD_LABELS[period]})`}
          points={metrics?.timeSeries || []}
          accessor={(p) => p.reads}
          barColor="bg-[#2563EB]"
        />
        <SeriesBarChart
          title={`2. Gravações por período (${PERIOD_LABELS[period]})`}
          points={metrics?.timeSeries || []}
          accessor={(p) => p.writes}
          barColor="bg-emerald-500"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 3. Storage Used */}
        <div className="p-4 rounded-2xl pm-subcard border space-y-3">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <HardDrive className="w-4 h-4 text-[#2563EB]" />
            3. Armazenamento utilizado
          </p>
          {metrics?.storageBytes.available && metrics.storageBytes.value !== null ? (
            <>
              <p className="text-lg font-display font-bold">{formatBytes(metrics.storageBytes.value)}</p>
              <div className="h-2.5 rounded-full pm-muted-well overflow-hidden border">
                <div
                  className="h-full bg-[#2563EB]"
                  style={{ width: `${Math.min(100, storagePercent || 0)}%` }}
                />
              </div>
              <p className="text-[11px] pm-text-muted">
                {storagePercent ?? 0}% do limite de referência (1 GiB)
              </p>
            </>
          ) : (
            <p className="text-xs pm-text-muted py-4">Métrica indisponível nesta instância.</p>
          )}
        </div>

        {/* 4. Consumption Evolution */}
        <div className="p-4 rounded-2xl pm-subcard border space-y-2">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            4. Evolução do consumo
          </p>
          <SeriesBarChart
            title="Operações totais (Leituras + Gravações + Exclusões)"
            points={metrics?.timeSeries || []}
            accessor={(p) =>
              p.reads === null && p.writes === null && p.deletes === null
                ? null
                : (p.reads || 0) + (p.writes || 0) + (p.deletes || 0)
            }
            barColor="bg-amber-500"
          />
        </div>

        {/* 5. Quota Limits & Utilization */}
        <div className="p-4 rounded-2xl pm-subcard border space-y-2.5">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[#2563EB]" />
            5. Indicadores de utilização e limites
          </p>
          <p className="text-[11px] pm-text-muted">
            {metrics?.quotas.planLabel || 'Referência Spark / Free Tier Firestore'}
          </p>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="pm-text-muted">Cota diária leituras</span>
              <span className="font-mono font-bold">
                {(metrics?.quotas.dailyReadLimit ?? 50000).toLocaleString('pt-BR')}/dia
              </span>
            </div>
            <div className="flex justify-between">
              <span className="pm-text-muted">Cota diária gravações</span>
              <span className="font-mono font-bold">
                {(metrics?.quotas.dailyWriteLimit ?? 20000).toLocaleString('pt-BR')}/dia
              </span>
            </div>
            <div className="flex justify-between">
              <span className="pm-text-muted">Cota diária exclusões</span>
              <span className="font-mono font-bold">
                {(metrics?.quotas.dailyDeleteLimit ?? 20000).toLocaleString('pt-BR')}/dia
              </span>
            </div>
            <div className="flex justify-between">
              <span className="pm-text-muted">Armazenamento plano</span>
              <span className="font-mono font-bold">1 GiB</span>
            </div>
          </div>
        </div>
      </div>

      {/* Document counts per collection */}
      <div className="p-4 rounded-2xl pm-subcard border space-y-3">
        <p className="text-xs font-bold">Quantidade de documentos por coleção</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {counts.map((c) => (
            <div
              key={c.collection}
              className="p-3 rounded-xl pm-muted-well border flex items-center justify-between gap-2 text-xs"
            >
              <span className="font-semibold truncate">{c.label}</span>
              <span className="font-mono font-bold shrink-0">
                {c.available && c.count !== null ? c.count.toLocaleString('pt-BR') : 'Métrica indisponível'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 5.11 Smart Ride Tracking Consumption Telemetry */}
      <div
        data-testid="tracking-consumption-panel"
        className="p-4 sm:p-5 rounded-2xl pm-subcard border space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              Economia de Dados &amp; Monitoramento do Rastreamento
            </h4>
            <p className="text-xs pm-text-muted mt-0.5">
              Contadores reais por corrida em <code className="font-mono">rideTracking/&#123;rideId&#125;</code> e marcos em <code className="font-mono">rides</code> — sem histórico de coordenadas.
            </p>
          </div>
          <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg pm-card border self-start sm:self-auto">
            {trackingReport.trackedRidesCount} corrida(s) monitorada(s)
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl pm-muted-well border">
            <p className="text-[11px] font-bold uppercase pm-text-muted">Média atualiz./corrida</p>
            <p className="text-lg font-display font-bold mt-1 tabular-nums">
              {trackingReport.avgUpdatesPerRide !== null
                ? `${trackingReport.avgUpdatesPerRide}`
                : 'Métrica indisponível'}
            </p>
            <p className="text-[11px] pm-text-muted mt-0.5">
              Intervalo médio:{' '}
              {trackingReport.avgIntervalSeconds !== null
                ? `${trackingReport.avgIntervalSeconds} s`
                : '—'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl pm-muted-well border">
            <p className="text-[11px] font-bold uppercase pm-text-muted">Gravações evitadas</p>
            <p className="text-lg font-display font-bold mt-1 text-emerald-600 dark:text-emerald-400 tabular-nums">
              {trackingReport.totalSkippedWrites.toLocaleString('pt-BR')}
            </p>
            <p className="text-[11px] pm-text-muted mt-0.5 tabular-nums">
              Reais gravadas: {trackingReport.estimatedTotalWrites.toLocaleString('pt-BR')}
            </p>
          </div>

          <div className="p-3.5 rounded-xl pm-muted-well border">
            <p className="text-[11px] font-bold uppercase pm-text-muted">Leituras e Push</p>
            <p className="text-lg font-display font-bold mt-1 tabular-nums">
              {trackingReport.estimatedTotalReads.toLocaleString('pt-BR')} leit.
            </p>
            <p className="text-[11px] pm-text-muted mt-0.5 tabular-nums">
              Push marcos: {trackingReport.totalNotificationsSent.toLocaleString('pt-BR')} · Falhas GPS: {trackingReport.totalGpsFailures}
            </p>
          </div>

          <div className="p-3.5 rounded-xl pm-muted-well border">
            <p className="text-[11px] font-bold uppercase pm-text-muted">Custo est. / 1 mil corridas</p>
            <p className="text-lg font-display font-bold mt-1 tabular-nums">
              {trackingReport.estimatedCostPer1kRidesUsd !== null
                ? `US$ ${trackingReport.estimatedCostPer1kRidesUsd.toFixed(4)}`
                : 'US$ 0,0000 (Spark)'}
            </p>
            <p className="text-[11px] pm-text-muted mt-0.5">
              Ref. Spark gratuito: 20 mil grav./dia
            </p>
          </div>
        </div>

        <p className="text-[11px] pm-text-muted leading-relaxed">
          <strong className="text-[var(--pm-text)]">Metodologia transparente:</strong>{' '}
          {trackingReport.methodologyNote}
        </p>

        {/* Active Live GPS Diagnostics (Admin Only) */}
        {liveTrackings.length > 0 && (
          <div className="p-3.5 rounded-xl pm-card border space-y-2.5">
            <p className="text-xs font-bold">
              Diagnóstico GPS ao vivo por corrida (uso interno administrativo)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
              {liveTrackings.map((lt) => (
                <div
                  key={lt.rideId}
                  className="p-2.5 rounded-lg pm-muted-well border space-y-0.5 font-mono"
                >
                  <p className="font-bold text-[var(--pm-text)]">
                    Corrida #{lt.rideId.slice(-6)} · {lt.status}
                  </p>
                  <p className="pm-text-muted">
                    Precisão: {Math.round(lt.accuracyMeters)} m · Leituras chegada:{' '}
                    {lt.consecutiveArrivalReadings}
                  </p>
                  <p className="pm-text-muted">
                    Envios: {lt.updatesCount} · Filtradas:{' '}
                    {lt.skippedStaticCount + lt.skippedLowAccuracyCount} · Último GPS:{' '}
                    {formatLastGpsUpdateBR(lt.updatedAt)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5.3 Architecture Decision Summary */}
        <div className="p-3.5 rounded-xl pm-card border space-y-2">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-[#2563EB]" />
            Arquitetura de Distribuição Escolhida: {TRACKING_ARCHITECTURE_DECISION.chosenArchitecture}
          </p>
          <ul className="space-y-1 text-[11px] pm-text-muted list-disc pl-4">
            {TRACKING_ARCHITECTURE_DECISION.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
