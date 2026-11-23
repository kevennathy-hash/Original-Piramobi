import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  Lock,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  CommissionPaymentStatus,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  FinancePeriodPreset,
  TariffSettings,
} from '../types';
import {
  buildCommissionHistorySeries,
  buildEarningsChartSeries,
  COMMISSION_STATUS_LABELS,
  DEFAULT_COMMISSION_PERCENT,
  filterCommissionRecordsByPeriod,
  formatCompetenceMonth,
  formatCompetenceMonthLabelBR,
  formatCurrencyBRL,
  sumCommissionBucket,
  summarizeDriverFinance,
} from '../utils/driverFinance';

interface DriverFinancePanelProps {
  commissions: DriverCommissionRecord[];
  monthlyStatements: DriverMonthlyStatement[];
  settings: TariffSettings;
  onReportCommissionPayment: (params: {
    commissionIds: string[];
    paymentNote?: string;
  }) => Promise<void>;
  onCopySuccess?: (msg: string) => void;
}

const PERIOD_FILTERS: Array<{ id: FinancePeriodPreset; label: string }> = [
  { id: 'today', label: 'Hoje' },
  { id: 'last_7_days', label: 'Últimos 7 dias' },
  { id: 'this_month', label: 'Este mês' },
  { id: 'previous_month', label: 'Mês anterior' },
  { id: 'custom', label: 'Personalizado' },
];

const HISTORY_PAGE_SIZE = 6;

function statusBadgeStyles(status: CommissionPaymentStatus): string {
  if (status === 'paid') {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  }
  if (status === 'awaiting_confirmation') {
    return 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30';
  }
  return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30';
}

export const DriverFinancePanel: React.FC<DriverFinancePanelProps> = ({
  commissions,
  monthlyStatements,
  settings,
  onReportCommissionPayment,
  onCopySuccess,
}) => {
  const now = useMemo(() => new Date(), []);
  const defaultCustomStart = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth(), 1);
    return d.toISOString().slice(0, 10);
  }, [now]);
  const defaultCustomEnd = useMemo(() => now.toISOString().slice(0, 10), [now]);

  const [periodPreset, setPeriodPreset] = useState<FinancePeriodPreset>('this_month');
  const [customStart, setCustomStart] = useState<string>(defaultCustomStart);
  const [customEnd, setCustomEnd] = useState<string>(defaultCustomEnd);
  const [hoveredEarningsIdx, setHoveredEarningsIdx] = useState<number | null>(null);
  const [hoveredCommIdx, setHoveredCommIdx] = useState<number | null>(null);

  const [selectedPayMonth, setSelectedPayMonth] = useState<string>('ALL_PENDING');
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [copiedPix, setCopiedPix] = useState<boolean>(false);
  const [submittingPayment, setSubmittingPayment] = useState<boolean>(false);

  const [historyMonthFilter, setHistoryMonthFilter] = useState<string>('ALL');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | CommissionPaymentStatus>('ALL');
  const [historyPage, setHistoryPage] = useState<number>(1);

  const activeCommissionRate = settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT;
  const companyPixKey = (settings.companyPixKey || 'financeiro@piramobi.app').trim();
  const companyReceiver = (settings.companyPixReceiverName || 'PiraMobi Mobilidade Urbana').trim();

  const overview = useMemo(() => summarizeDriverFinance(commissions, now), [commissions, now]);

  const periodRecords = useMemo(
    () => filterCommissionRecordsByPeriod(commissions, periodPreset, customStart, customEnd, now),
    [commissions, periodPreset, customStart, customEnd, now]
  );
  const periodSummary = useMemo(() => sumCommissionBucket(periodRecords), [periodRecords]);

  const earningsSeries = useMemo(
    () => buildEarningsChartSeries(commissions, periodPreset, customStart, customEnd, now),
    [commissions, periodPreset, customStart, customEnd, now]
  );

  const commissionHistorySeries = useMemo(
    () => buildCommissionHistorySeries(commissions, monthlyStatements, now, 6),
    [commissions, monthlyStatements, now]
  );

  // Months with pending commission for Pix payment selector
  const pendingByMonth = useMemo(() => {
    const map = new Map<string, DriverCommissionRecord[]>();
    for (const rec of commissions) {
      if (rec.status !== 'pending') continue;
      const list = map.get(rec.competenceMonth) || [];
      list.push(rec);
      map.set(rec.competenceMonth, list);
    }
    return map;
  }, [commissions]);

  const pendingMonthKeys = useMemo(
    () => Array.from(pendingByMonth.keys()).sort((a, b) => b.localeCompare(a)),
    [pendingByMonth]
  );

  const targetPendingRecords = useMemo(() => {
    if (selectedPayMonth === 'ALL_PENDING') {
      return commissions.filter((r) => r.status === 'pending');
    }
    return pendingByMonth.get(selectedPayMonth) || [];
  }, [commissions, pendingByMonth, selectedPayMonth]);

  const targetPendingAmount = useMemo(
    () =>
      Math.round(
        (targetPendingRecords.reduce((acc, r) => acc + r.commissionAmount, 0) + Number.EPSILON) *
          100
      ) / 100,
    [targetPendingRecords]
  );

  // Current month progress indicator
  const currentMonthTotal = overview.thisMonth.commissionTotal;
  const currentMonthPaidPct =
    currentMonthTotal > 0 ? Math.min(100, (overview.thisMonth.paidCommission / currentMonthTotal) * 100) : 0;
  const currentMonthAwaitingPct =
    currentMonthTotal > 0
      ? Math.min(100 - currentMonthPaidPct, (overview.thisMonth.awaitingConfirmationCommission / currentMonthTotal) * 100)
      : 0;
  const currentMonthPendingPct = Math.max(0, 100 - currentMonthPaidPct - currentMonthAwaitingPct);

  // History filtering + pagination
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of commissions) set.add(r.competenceMonth);
    for (const s of monthlyStatements) set.add(s.competenceMonth);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [commissions, monthlyStatements]);

  const filteredHistory = useMemo(() => {
    return commissions.filter((rec) => {
      if (historyMonthFilter !== 'ALL' && rec.competenceMonth !== historyMonthFilter) return false;
      if (historyStatusFilter !== 'ALL' && rec.status !== historyStatusFilter) return false;
      return true;
    });
  }, [commissions, historyMonthFilter, historyStatusFilter]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedHistory = useMemo(() => {
    const start = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
    return filteredHistory.slice(start, start + HISTORY_PAGE_SIZE);
  }, [filteredHistory, safeHistoryPage]);

  const handleCopyPixKey = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(companyPixKey);
      }
      setCopiedPix(true);
      onCopySuccess?.('Chave Pix do PiraMobi copiada!');
      window.setTimeout(() => setCopiedPix(false), 2600);
    } catch {
      setCopiedPix(true);
      window.setTimeout(() => setCopiedPix(false), 2600);
    }
  };

  const handleInformPayment = async () => {
    if (targetPendingRecords.length === 0 || submittingPayment) return;
    setSubmittingPayment(true);
    try {
      await onReportCommissionPayment({
        commissionIds: targetPendingRecords.map((r) => r.id),
        paymentNote: paymentNote.trim() || undefined,
      });
      setPaymentNote('');
    } finally {
      setSubmittingPayment(false);
    }
  };

  // SVG scales for Chart 1
  const maxEarningsVal = useMemo(() => {
    const m = Math.max(10, ...earningsSeries.map((p) => p.gross));
    return Math.ceil(m / 10) * 10;
  }, [earningsSeries]);

  // SVG scales for Chart 2
  const maxCommVal = useMemo(() => {
    const m = Math.max(10, ...commissionHistorySeries.map((p) => p.totalCommission));
    return Math.ceil(m / 5) * 5;
  }, [commissionHistorySeries]);

  const activeEarnPoint =
    hoveredEarningsIdx !== null && earningsSeries[hoveredEarningsIdx]
      ? earningsSeries[hoveredEarningsIdx]
      : null;

  const activeCommPoint =
    hoveredCommIdx !== null && commissionHistorySeries[hoveredCommIdx]
      ? commissionHistorySeries[hoveredCommIdx]
      : null;

  const currentMonthKey = formatCompetenceMonth(now);

  return (
    <div className="space-y-4" data-testid="driver-finance-panel">
      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="pm-card rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide pm-text-muted">
              Ganhos brutos
            </span>
            <DollarSign className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div
            className="text-xl sm:text-2xl font-bold text-blue-600 dark:text-blue-400 font-mono tabular-nums mt-1.5"
            data-testid="kpi-gross-total"
          >
            {formatCurrencyBRL(overview.allTime.grossTotal)}
          </div>
          <p className="text-[11px] pm-text-muted mt-1">
            {overview.allTime.ridesCount} corrida(s) concluída(s)
          </p>
        </div>

        <div className="pm-card rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide pm-text-muted">
              Comissão ({activeCommissionRate}%)
            </span>
            <BarChart3 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div
            className="text-xl sm:text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-1.5"
            data-testid="kpi-commission-total"
          >
            {formatCurrencyBRL(overview.allTime.commissionTotal)}
          </div>
          <p className="text-[11px] pm-text-muted mt-1">
            Pago: {formatCurrencyBRL(overview.allTime.paidCommission)}
          </p>
        </div>

        <div className="pm-card rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide pm-text-muted">
              Ganhos líquidos
            </span>
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div
            className="text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-1.5"
            data-testid="kpi-net-total"
          >
            {formatCurrencyBRL(overview.allTime.netTotal)}
          </div>
          <p className="text-[11px] pm-text-muted mt-1">
            Ficou com você após taxa
          </p>
        </div>

        <div className="pm-card rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide pm-text-muted">
              Comissão pendente
            </span>
            <Clock className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
          </div>
          <div
            className="text-xl sm:text-2xl font-bold text-orange-600 dark:text-orange-400 font-mono tabular-nums mt-1.5"
            data-testid="kpi-pending-commission"
          >
            {formatCurrencyBRL(overview.allTime.pendingCommission)}
          </div>
          <p className="text-[11px] pm-text-muted mt-1">
            {overview.allTime.awaitingConfirmationCommission > 0
              ? `Em conferência: ${formatCurrencyBRL(overview.allTime.awaitingConfirmationCommission)}`
              : 'Repasse devido ao PiraMobi'}
          </p>
        </div>
      </div>

      {/* Charts Row: Chart 1 ("Meus ganhos") + Chart 2 ("Comissão do PiraMobi") */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* CHART 1: Meus ganhos */}
        <section className="pm-card rounded-2xl p-4 sm:p-5 space-y-4" data-testid="chart-my-earnings">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Meus ganhos
              </h3>
              <p className="text-xs pm-text-muted">
                Somente corridas concluídas · Bruto, comissão ({activeCommissionRate}%) e valor líquido
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
              {periodSummary.ridesCount} corrida(s) no período
            </span>
          </div>

          {/* Period Filter Buttons */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtro de período dos ganhos">
            {PERIOD_FILTERS.map((f) => {
              const active = periodPreset === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`earnings-filter-${f.id}`}
                  onClick={() => {
                    setPeriodPreset(f.id);
                    setHoveredEarningsIdx(null);
                  }}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition border whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'pm-subcard pm-text-muted hover:opacity-90'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {periodPreset === 'custom' && (
            <div className="grid grid-cols-2 gap-2 pm-muted-well rounded-xl p-2.5">
              <label className="text-[11px] font-medium pm-text-muted flex flex-col gap-1">
                Data inicial
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="pm-input rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="text-[11px] font-medium pm-text-muted flex flex-col gap-1">
                Data final
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="pm-input rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
            </div>
          )}

          {/* Period Summary Strip */}
          <div className="grid grid-cols-3 gap-2 pm-muted-well rounded-xl p-3 text-center">
            <div>
              <div className="text-[11px] pm-text-muted">Bruto</div>
              <div className="text-sm sm:text-base font-bold text-blue-600 dark:text-blue-400 font-mono tabular-nums">
                {formatCurrencyBRL(periodSummary.grossTotal)}
              </div>
            </div>
            <div>
              <div className="text-[11px] pm-text-muted">Comissão</div>
              <div className="text-sm sm:text-base font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                {formatCurrencyBRL(periodSummary.commissionTotal)}
              </div>
            </div>
            <div>
              <div className="text-[11px] pm-text-muted">Líquido</div>
              <div className="text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                {formatCurrencyBRL(periodSummary.netTotal)}
              </div>
            </div>
          </div>

          {/* Interactive SVG Grouped Bar Chart */}
          <div className="relative">
            {earningsSeries.length === 0 ? (
              <div className="pm-muted-well rounded-xl py-10 text-center text-xs pm-text-muted">
                Nenhuma corrida concluída encontrada para o período selecionado.
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox="0 0 540 210"
                  className="w-full min-w-[340px] h-52 select-none"
                  role="img"
                  aria-label="Gráfico Meus ganhos"
                >
                  {/* Y Gridlines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                    const y = 170 - ratio * 140;
                    const val = Math.round(maxEarningsVal * ratio);
                    return (
                      <g key={idx}>
                        <line
                          x1="46"
                          y1={y}
                          x2="526"
                          y2={y}
                          stroke="currentColor"
                          strokeOpacity={0.1}
                          strokeDasharray={ratio > 0 ? '3 3' : undefined}
                        />
                        <text
                          x="40"
                          y={y + 4}
                          textAnchor="end"
                          className="fill-current opacity-55 text-[10px] font-mono"
                        >
                          R${val}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bars */}
                  {earningsSeries.map((pt, i) => {
                    const slotWidth = 470 / Math.max(1, earningsSeries.length);
                    const centerX = 52 + i * slotWidth + slotWidth / 2;
                    const barW = Math.min(12, Math.max(5, slotWidth / 4.5));
                    const grossH = Math.max(pt.gross > 0 ? 3 : 0, (pt.gross / maxEarningsVal) * 140);
                    const netH = Math.max(pt.net > 0 ? 3 : 0, (pt.net / maxEarningsVal) * 140);
                    const commH = Math.max(
                      pt.commission > 0 ? 3 : 0,
                      (pt.commission / maxEarningsVal) * 140
                    );
                    const isHovered = hoveredEarningsIdx === i;

                    return (
                      <g
                        key={pt.key}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredEarningsIdx(i)}
                        onMouseLeave={() => setHoveredEarningsIdx(null)}
                        onClick={() => setHoveredEarningsIdx(hoveredEarningsIdx === i ? null : i)}
                      >
                        <rect
                          x={centerX - slotWidth / 2}
                          y={20}
                          width={slotWidth}
                          height={165}
                          fill="currentColor"
                          fillOpacity={isHovered ? 0.05 : 0}
                          rx={6}
                        />
                        {/* Gross (Blue) */}
                        <rect
                          x={centerX - barW * 1.65}
                          y={170 - grossH}
                          width={barW}
                          height={grossH}
                          rx={3}
                          fill="#2563EB"
                        />
                        {/* Net (Emerald) */}
                        <rect
                          x={centerX - barW * 0.5}
                          y={170 - netH}
                          width={barW}
                          height={netH}
                          rx={3}
                          fill="#10B981"
                        />
                        {/* Commission (Orange) */}
                        <rect
                          x={centerX + barW * 0.65}
                          y={170 - commH}
                          width={barW}
                          height={commH}
                          rx={3}
                          fill="#F59E0B"
                        />
                        <text
                          x={centerX}
                          y={192}
                          textAnchor="middle"
                          className="fill-current opacity-70 text-[10px] font-medium"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {/* Legend & Interactive Detail Readout */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" /> Bruto
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Líquido
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Comissão ({activeCommissionRate}%)
                </span>
              </div>
              {activeEarnPoint && (
                <div className="font-mono text-[11px] font-semibold">
                  {activeEarnPoint.fullLabel}: Bruto {formatCurrencyBRL(activeEarnPoint.gross)} · Líq{' '}
                  {formatCurrencyBRL(activeEarnPoint.net)} ({activeEarnPoint.ridesCount}x)
                </div>
              )}
            </div>
          </div>

          {/* Quick Timeframe Readout: Hoje / Semana / Mês / Mês anterior */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t pm-divider text-xs">
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Hoje (Líquido)</div>
              <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrencyBRL(overview.today.netTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Semana (Líquido)</div>
              <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrencyBRL(overview.last7Days.netTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Este mês</div>
              <div className="font-mono font-bold text-blue-600 dark:text-blue-400">
                {formatCurrencyBRL(overview.thisMonth.netTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Mês anterior</div>
              <div className="font-mono font-bold">
                {formatCurrencyBRL(overview.previousMonth.netTotal)}
              </div>
            </div>
          </div>
        </section>

        {/* CHART 2: Comissão do PiraMobi */}
        <section className="pm-card rounded-2xl p-4 sm:p-5 space-y-4" data-testid="chart-piramobi-commission">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Comissão do PiraMobi
              </h3>
              <p className="text-xs pm-text-muted">
                Histórico mensal de {activeCommissionRate}% devido ao aplicativo · Pago vs pendente
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-orange-600 dark:text-orange-400 tabular-nums">
              Pendente: {formatCurrencyBRL(overview.allTime.pendingCommission)}
            </span>
          </div>

          {/* Accumulated Month Progress Visual Indicator */}
          <div className="pm-muted-well rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                Acumulado em {formatCompetenceMonthLabelBR(currentMonthKey, false)}
              </span>
              <span className="font-mono font-bold tabular-nums">
                {formatCurrencyBRL(overview.thisMonth.commissionTotal)}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
              {currentMonthPaidPct > 0 && (
                <div
                  className="bg-emerald-500 h-full transition-all"
                  style={{ width: `${currentMonthPaidPct}%` }}
                  title="Pago"
                />
              )}
              {currentMonthAwaitingPct > 0 && (
                <div
                  className="bg-blue-500 h-full transition-all"
                  style={{ width: `${currentMonthAwaitingPct}%` }}
                  title="Aguardando confirmação"
                />
              )}
              {currentMonthTotal > 0 && currentMonthPendingPct > 0 && (
                <div
                  className="bg-amber-500 h-full transition-all"
                  style={{ width: `${currentMonthPendingPct}%` }}
                  title="Pendente"
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pm-text-muted">
              <span>Pago no mês: {formatCurrencyBRL(overview.thisMonth.paidCommission)}</span>
              <span>
                Falta repassar no mês:{' '}
                <strong className="text-orange-600 dark:text-orange-400 font-mono">
                  {formatCurrencyBRL(overview.thisMonth.pendingCommission)}
                </strong>
              </span>
            </div>
          </div>

          {/* Timeframe breakdown cards for Commission */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Dia (Hoje)</div>
              <div className="font-mono font-bold text-amber-600 dark:text-amber-400">
                {formatCurrencyBRL(overview.today.commissionTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Semana (7d)</div>
              <div className="font-mono font-bold text-amber-600 dark:text-amber-400">
                {formatCurrencyBRL(overview.last7Days.commissionTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Mês anterior</div>
              <div className="font-mono font-bold">
                {formatCurrencyBRL(overview.previousMonth.commissionTotal)}
              </div>
            </div>
            <div className="pm-subcard rounded-lg px-2.5 py-2">
              <div className="text-[10px] pm-text-muted">Já pago total</div>
              <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrencyBRL(overview.allTime.paidCommission)}
              </div>
            </div>
          </div>

          {/* Interactive SVG Stacked Monthly Commission Chart */}
          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 540 210"
              className="w-full min-w-[340px] h-52 select-none"
              role="img"
              aria-label="Gráfico Comissão do PiraMobi por mês"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = 170 - ratio * 140;
                const val = Math.round(maxCommVal * ratio);
                return (
                  <g key={idx}>
                    <line
                      x1="46"
                      y1={y}
                      x2="526"
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity={0.1}
                      strokeDasharray={ratio > 0 ? '3 3' : undefined}
                    />
                    <text
                      x="40"
                      y={y + 4}
                      textAnchor="end"
                      className="fill-current opacity-55 text-[10px] font-mono"
                    >
                      R${val}
                    </text>
                  </g>
                );
              })}

              {commissionHistorySeries.map((pt, i) => {
                const slotWidth = 470 / Math.max(1, commissionHistorySeries.length);
                const centerX = 52 + i * slotWidth + slotWidth / 2;
                const barW = Math.min(34, Math.max(18, slotWidth * 0.48));
                const paidH = (pt.paid / maxCommVal) * 140;
                const awaitH = (pt.awaitingConfirmation / maxCommVal) * 140;
                const pendH = (pt.pending / maxCommVal) * 140;
                const yPaid = 170 - paidH;
                const yAwait = yPaid - awaitH;
                const yPend = yAwait - pendH;
                const isHovered = hoveredCommIdx === i;

                return (
                  <g
                    key={pt.competenceMonth}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredCommIdx(i)}
                    onMouseLeave={() => setHoveredCommIdx(null)}
                    onClick={() => setHoveredCommIdx(hoveredCommIdx === i ? null : i)}
                  >
                    <rect
                      x={centerX - slotWidth / 2}
                      y={20}
                      width={slotWidth}
                      height={165}
                      fill="currentColor"
                      fillOpacity={isHovered ? 0.05 : 0}
                      rx={6}
                    />
                    {/* Base subtle track */}
                    <rect
                      x={centerX - barW / 2}
                      y={30}
                      width={barW}
                      height={140}
                      rx={4}
                      fill="currentColor"
                      fillOpacity={0.04}
                    />
                    {paidH > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yPaid}
                        width={barW}
                        height={Math.max(3, paidH)}
                        rx={3}
                        fill="#10B981"
                      />
                    )}
                    {awaitH > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yAwait}
                        width={barW}
                        height={Math.max(3, awaitH)}
                        rx={3}
                        fill="#2563EB"
                      />
                    )}
                    {pendH > 0 && (
                      <rect
                        x={centerX - barW / 2}
                        y={yPend}
                        width={barW}
                        height={Math.max(3, pendH)}
                        rx={3}
                        fill="#F59E0B"
                      />
                    )}
                    <text
                      x={centerX}
                      y={192}
                      textAnchor="middle"
                      className="fill-current opacity-75 text-[10px] font-medium"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Pago
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" /> Em conferência
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Pendente
              </span>
            </div>
            {activeCommPoint && (
              <div className="font-mono text-[11px] font-semibold">
                {activeCommPoint.fullLabel}: Total {formatCurrencyBRL(activeCommPoint.totalCommission)} (Pago{' '}
                {formatCurrencyBRL(activeCommPoint.paid)} · Pend {formatCurrencyBRL(activeCommPoint.pending)})
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Pix Payment & Transfer Box */}
      <section className="pm-card rounded-2xl p-4 sm:p-5 space-y-4" data-testid="commission-pix-box">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Repasse da comissão PiraMobi via Pix
            </h3>
            <p className="text-xs pm-text-muted">
              Transfira sua comissão pendente para a chave Pix oficial abaixo e informe o pagamento para análise administrativa.
            </p>
          </div>
          {pendingMonthKeys.length > 0 && (
            <select
              aria-label="Selecionar mês de referência para repasse"
              value={selectedPayMonth}
              onChange={(e) => setSelectedPayMonth(e.target.value)}
              className="pm-input rounded-xl px-3 py-2 text-xs font-semibold min-h-[40px]"
            >
              <option value="ALL_PENDING">
                Todo saldo pendente ({formatCurrencyBRL(overview.allTime.pendingCommission)})
              </option>
              {pendingMonthKeys.map((m) => {
                const items = pendingByMonth.get(m) || [];
                const amt = items.reduce((s, r) => s + r.commissionAmount, 0);
                return (
                  <option key={m} value={m}>
                    {formatCompetenceMonthLabelBR(m, false)} ({formatCurrencyBRL(amt)})
                  </option>
                );
              })}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-7 pm-muted-well rounded-xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="pm-text-muted">Favorecido oficial</span>
              <span className="font-semibold">{companyReceiver}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="pm-text-muted">Mês de referência</span>
              <span className="font-semibold">
                {selectedPayMonth === 'ALL_PENDING'
                  ? 'Competências em aberto'
                  : formatCompetenceMonthLabelBR(selectedPayMonth, false)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t pm-divider">
              <span className="text-xs pm-text-muted">Chave Pix do PiraMobi</span>
              <div className="flex items-center gap-2">
                <code className="text-xs sm:text-sm font-mono font-bold px-2.5 py-1 rounded-lg pm-subcard">
                  {companyPixKey}
                </code>
                <button
                  type="button"
                  data-testid="copy-company-pix-btn"
                  onClick={handleCopyPixKey}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  {copiedPix ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPix ? 'Copiada!' : 'Copiar chave Pix'}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 pm-subcard rounded-xl p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs pm-text-muted">Valor a repassar</span>
              <span
                className="text-2xl font-bold text-orange-600 dark:text-orange-400 font-mono tabular-nums"
                data-testid="pix-due-amount"
              >
                {formatCurrencyBRL(targetPendingAmount)}
              </span>
            </div>

            {targetPendingRecords.length > 0 ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  maxLength={140}
                  placeholder="Obs. opcional (ID do Pix)"
                  className="pm-input w-full rounded-xl px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  data-testid="report-commission-paid-btn"
                  disabled={submittingPayment}
                  onClick={handleInformPayment}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submittingPayment
                    ? 'Enviando aviso...'
                    : `Informar que realizei o pagamento (${targetPendingRecords.length} corrida${targetPendingRecords.length > 1 ? 's' : ''})`}
                </button>
              </div>
            ) : overview.allTime.awaitingConfirmationCommission > 0 ? (
              <div className="rounded-xl bg-blue-500/10 border border-blue-500/25 px-3 py-2.5 text-xs text-blue-700 dark:text-blue-300 font-medium">
                Você possui{' '}
                <strong className="font-mono">
                  {formatCurrencyBRL(overview.allTime.awaitingConfirmationCommission)}
                </strong>{' '}
                em status <strong>Aguardando confirmação</strong> administrativa.
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                Todas as comissões até o momento estão quitadas.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Automatic Monthly Closing Overview */}
      {monthlyStatements.length > 0 && (
        <section className="pm-card rounded-2xl p-4 sm:p-5 space-y-3" data-testid="monthly-statements-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Fechamentos mensais automáticos
              </h3>
              <p className="text-xs pm-text-muted">
                Competências encerradas ficam registradas em definitivo e nunca perdem saldos pendentes até confirmação do Pix.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {monthlyStatements.slice(0, 6).map((stmt) => (
              <div key={stmt.id} className="pm-subcard rounded-xl p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm">
                    {formatCompetenceMonthLabelBR(stmt.competenceMonth, false)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
                      stmt.closed
                        ? 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/25'
                        : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25'
                    }`}
                  >
                    {stmt.closed && <Lock className="w-2.5 h-2.5" />}
                    {stmt.closed ? 'Mês fechado' : 'Em andamento'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-1 border-t pm-divider">
                  <div>
                    <span className="pm-text-muted block">Corridas / Bruto</span>
                    <span className="font-mono font-semibold">
                      {stmt.completedRidesCount}x · {formatCurrencyBRL(stmt.grossTotal)}
                    </span>
                  </div>
                  <div>
                    <span className="pm-text-muted block">Comissão PiraMobi</span>
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {formatCurrencyBRL(stmt.commissionTotal)}
                    </span>
                  </div>
                  <div>
                    <span className="pm-text-muted block">Pago ao app</span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCurrencyBRL(stmt.paidCommissionTotal)}
                    </span>
                  </div>
                  <div>
                    <span className="pm-text-muted block">Pendente / Conf.</span>
                    <span className="font-mono font-semibold text-orange-600 dark:text-orange-400">
                      {formatCurrencyBRL(stmt.pendingCommissionTotal + stmt.awaitingConfirmationTotal)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Paginated Detailed Financial History */}
      <section className="pm-card rounded-2xl p-4 sm:p-5 space-y-3" data-testid="finance-history-table">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold">Histórico financeiro detalhado</h3>
            <p className="text-xs pm-text-muted">
              Registro permanente de corridas concluídas e repasses ({filteredHistory.length} lançamento(s))
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar histórico por competência"
              value={historyMonthFilter}
              onChange={(e) => {
                setHistoryMonthFilter(e.target.value);
                setHistoryPage(1);
              }}
              className="pm-input rounded-lg px-2.5 py-1.5 text-xs min-h-[38px]"
            >
              <option value="ALL">Todos os meses</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatCompetenceMonthLabelBR(m, false)}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar histórico por status da comissão"
              value={historyStatusFilter}
              onChange={(e) => {
                setHistoryStatusFilter(e.target.value as 'ALL' | CommissionPaymentStatus);
                setHistoryPage(1);
              }}
              className="pm-input rounded-lg px-2.5 py-1.5 text-xs min-h-[38px]"
            >
              <option value="ALL">Todos os status</option>
              <option value="pending">Pendente</option>
              <option value="awaiting_confirmation">Aguardando confirmação</option>
              <option value="paid">Pago</option>
            </select>
          </div>
        </div>

        {paginatedHistory.length === 0 ? (
          <div className="pm-muted-well rounded-xl py-8 text-center text-xs pm-text-muted">
            Nenhum lançamento financeiro para os filtros selecionados.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Ledger Cards */}
            <div className="sm:hidden space-y-2.5" data-testid="finance-history-mobile-cards">
              {paginatedHistory.map((rec) => (
                <div key={rec.id} className="pm-subcard rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{rec.destinationAddress}</p>
                      <p className="text-[11px] pm-text-muted">
                        {new Date(rec.rideCompletedAt).toLocaleDateString('pt-BR')} ·{' '}
                        {rec.vehicleType === 'moto' ? 'Moto' : 'Carro'} ·{' '}
                        {rec.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'} · #{rec.rideId.slice(-6)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${statusBadgeStyles(
                        rec.status
                      )}`}
                    >
                      {COMMISSION_STATUS_LABELS[rec.status]}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t pm-divider text-[11px]">
                    <div>
                      <span className="pm-text-muted block">Bruto</span>
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {formatCurrencyBRL(rec.grossAmount)}
                      </span>
                    </div>
                    <div>
                      <span className="pm-text-muted block">Taxa ({rec.commissionRate}%)</span>
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                        {formatCurrencyBRL(rec.commissionAmount)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="pm-text-muted block">Líquido</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCurrencyBRL(rec.netAmount)}
                      </span>
                    </div>
                  </div>
                  {(rec.paidAt || rec.driverReportedPaidAt) && (
                    <p className="text-[10px] pm-text-muted">
                      {rec.paidAt
                        ? `Pago confirmado em ${new Date(rec.paidAt).toLocaleDateString('pt-BR')}`
                        : `Pagamento informado em ${new Date(rec.driverReportedPaidAt!).toLocaleDateString('pt-BR')}`}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Ledger Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b pm-divider pm-text-muted text-[11px]">
                    <th className="py-2.5 pr-3 font-semibold">Data / ID</th>
                    <th className="py-2.5 pr-3 font-semibold">Trajeto</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">Bruto</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">Comissão</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">Líquido</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 font-semibold">Pago em</th>
                  </tr>
                </thead>
                <tbody className="divide-y pm-divider">
                  {paginatedHistory.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-500/[0.04]">
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="font-medium">
                          {new Date(rec.rideCompletedAt).toLocaleDateString('pt-BR')}
                        </div>
                        <div className="text-[10px] font-mono pm-text-muted">#{rec.rideId.slice(-8)}</div>
                      </td>
                      <td className="py-2.5 pr-3 max-w-[220px]">
                        <div className="truncate font-medium">{rec.destinationAddress}</div>
                        <div className="truncate text-[10px] pm-text-muted">
                          {rec.vehicleType === 'moto' ? 'Moto' : 'Carro'} · {rec.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {formatCurrencyBRL(rec.grossAmount)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                        {formatCurrencyBRL(rec.commissionAmount)}
                        <span className="block text-[10px] pm-text-muted font-normal">
                          {rec.commissionRate}%
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {formatCurrencyBRL(rec.netAmount)}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${statusBadgeStyles(
                            rec.status
                          )}`}
                        >
                          {COMMISSION_STATUS_LABELS[rec.status]}
                        </span>
                      </td>
                      <td className="py-2.5 whitespace-nowrap text-[11px] pm-text-muted">
                        {rec.paidAt
                          ? new Date(rec.paidAt).toLocaleDateString('pt-BR')
                          : rec.driverReportedPaidAt
                            ? `Inf. ${new Date(rec.driverReportedPaidAt).toLocaleDateString('pt-BR')}`
                            : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination Controls */}
        {totalHistoryPages > 1 && (
          <div className="flex items-center justify-between pt-2 border-t pm-divider text-xs">
            <span className="pm-text-muted">
              Página {safeHistoryPage} de {totalHistoryPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeHistoryPage <= 1}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] px-3 py-1 rounded-lg pm-subcard disabled:opacity-40 inline-flex items-center gap-1 font-medium"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Anterior
              </button>
              <button
                type="button"
                disabled={safeHistoryPage >= totalHistoryPages}
                onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                className="min-h-[36px] px-3 py-1 rounded-lg pm-subcard disabled:opacity-40 inline-flex items-center gap-1 font-medium"
              >
                Próxima
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
