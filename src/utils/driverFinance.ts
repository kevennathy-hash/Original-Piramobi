import type {
  CommissionPaymentStatus,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  FinancePeriodPreset,
  Ride,
} from '../types';

export const DEFAULT_COMMISSION_PERCENT = 10;

const PT_BR_MONTHS_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const PT_BR_MONTHS_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrencyBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function normalizeCommissionRate(rate?: number | null): number {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) {
    return DEFAULT_COMMISSION_PERCENT;
  }
  return Math.min(50, Math.max(0, roundCurrency(rate)));
}

export function calculateRideFinancialSplit(
  grossAmount: number,
  commissionPercent: number = DEFAULT_COMMISSION_PERCENT
): {
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
} {
  const gross = Math.max(0, roundCurrency(grossAmount));
  const rate = normalizeCommissionRate(commissionPercent);
  const commission = roundCurrency((gross * rate) / 100);
  const net = roundCurrency(Math.max(0, gross - commission));
  return {
    grossAmount: gross,
    commissionRate: rate,
    commissionAmount: commission,
    netAmount: net,
  };
}

export function getCommissionRecordId(rideId: string): string {
  return `comm_${rideId.trim()}`;
}

export function getMonthlyStatementId(driverId: string, competenceMonth: string): string {
  return `stmt_${driverId.trim()}_${competenceMonth.trim()}`;
}

export function isRideEligibleForCommission(ride: Pick<Ride, 'status' | 'driverId'>): boolean {
  return ride.status === 'completed' && Boolean(ride.driverId && ride.driverId.trim());
}

/**
 * Formats a Date or ISO timestamp into `YYYY-MM` using local calendar date
 * (or UTC if explicitly passed ISO date without ambiguity).
 */
export function formatCompetenceMonth(input: Date | string = new Date()): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const month = String(safe.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatCompetenceMonthLabelBR(competenceMonth: string, short = false): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competenceMonth.trim());
  if (!match) return competenceMonth;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const names = short ? PT_BR_MONTHS_SHORT : PT_BR_MONTHS_FULL;
  const label = names[monthIdx] || match[2];
  return short ? `${label}/${year.slice(2)}` : `${label} de ${year}`;
}

export function toLocalDateKey(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const y = safe.getFullYear();
  const m = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortDateBR(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

export function buildCommissionRecordFromRide(params: {
  ride: Ride;
  commissionRate?: number;
  nowIso?: string;
}): DriverCommissionRecord {
  const { ride } = params;
  if (!ride.driverId) {
    throw new Error('Corrida concluída sem motorista vinculado.');
  }
  const grossRaw =
    typeof ride.finalPrice === 'number' && Number.isFinite(ride.finalPrice) && ride.finalPrice > 0
      ? ride.finalPrice
      : ride.estimatedPrice;
  const split = calculateRideFinancialSplit(grossRaw, params.commissionRate ?? DEFAULT_COMMISSION_PERCENT);
  const completedAt = ride.completedAt || params.nowIso || new Date().toISOString();
  const nowIso = params.nowIso || completedAt;

  return {
    id: getCommissionRecordId(ride.id),
    rideId: ride.id,
    driverId: ride.driverId,
    driverName: ride.driverName || 'Motorista PiraMobi',
    passengerName: ride.passengerName || 'Passageiro',
    originAddress: ride.origin?.address || 'Pirapemas - MA',
    destinationAddress: ride.destination?.address || 'Destino não informado',
    vehicleType: ride.vehicleType || 'car',
    paymentMethod: ride.paymentMethod || 'pix',
    competenceMonth: formatCompetenceMonth(completedAt),
    rideCompletedAt: completedAt,
    grossAmount: split.grossAmount,
    commissionRate: split.commissionRate,
    commissionAmount: split.commissionAmount,
    netAmount: split.netAmount,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function getPeriodDateRange(
  preset: FinancePeriodPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): { start: Date; end: Date } {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (preset === 'today') {
    return { start: startOfToday, end: endOfToday };
  }
  if (preset === 'last_7_days') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 6);
    return { start, end: endOfToday };
  }
  if (preset === 'this_month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
      end: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999),
    };
  }
  if (preset === 'previous_month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0),
      end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999),
    };
  }

  // custom
  const parsedStart = customStart ? new Date(`${customStart}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const parsedEnd = customEnd ? new Date(`${customEnd}T23:59:59.999`) : endOfToday;
  const safeStart = Number.isNaN(parsedStart.getTime()) ? startOfToday : parsedStart;
  const safeEnd = Number.isNaN(parsedEnd.getTime()) ? endOfToday : parsedEnd;
  return safeStart <= safeEnd ? { start: safeStart, end: safeEnd } : { start: safeEnd, end: safeStart };
}

export function filterCommissionRecordsByPeriod(
  records: DriverCommissionRecord[],
  preset: FinancePeriodPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): DriverCommissionRecord[] {
  const { start, end } = getPeriodDateRange(preset, customStart, customEnd, now);
  const startMs = start.getTime();
  const endMs = end.getTime();
  return records
    .filter((rec) => {
      const ms = new Date(rec.rideCompletedAt).getTime();
      return Number.isFinite(ms) && ms >= startMs && ms <= endMs;
    })
    .sort((a, b) => new Date(b.rideCompletedAt).getTime() - new Date(a.rideCompletedAt).getTime());
}

export interface FinanceBucketSummary {
  ridesCount: number;
  grossTotal: number;
  commissionTotal: number;
  netTotal: number;
  pendingCommission: number;
  awaitingConfirmationCommission: number;
  paidCommission: number;
}

export function sumCommissionBucket(records: DriverCommissionRecord[]): FinanceBucketSummary {
  let grossTotal = 0;
  let commissionTotal = 0;
  let netTotal = 0;
  let pendingCommission = 0;
  let awaitingConfirmationCommission = 0;
  let paidCommission = 0;

  for (const r of records) {
    grossTotal += r.grossAmount;
    commissionTotal += r.commissionAmount;
    netTotal += r.netAmount;
    if (r.status === 'paid') {
      paidCommission += r.commissionAmount;
    } else if (r.status === 'awaiting_confirmation') {
      awaitingConfirmationCommission += r.commissionAmount;
    } else {
      pendingCommission += r.commissionAmount;
    }
  }

  return {
    ridesCount: records.length,
    grossTotal: roundCurrency(grossTotal),
    commissionTotal: roundCurrency(commissionTotal),
    netTotal: roundCurrency(netTotal),
    pendingCommission: roundCurrency(pendingCommission),
    awaitingConfirmationCommission: roundCurrency(awaitingConfirmationCommission),
    paidCommission: roundCurrency(paidCommission),
  };
}

export interface DriverFinanceOverview {
  today: FinanceBucketSummary;
  last7Days: FinanceBucketSummary;
  thisMonth: FinanceBucketSummary;
  previousMonth: FinanceBucketSummary;
  allTime: FinanceBucketSummary;
}

export function summarizeDriverFinance(
  records: DriverCommissionRecord[],
  now: Date = new Date()
): DriverFinanceOverview {
  return {
    today: sumCommissionBucket(filterCommissionRecordsByPeriod(records, 'today', undefined, undefined, now)),
    last7Days: sumCommissionBucket(filterCommissionRecordsByPeriod(records, 'last_7_days', undefined, undefined, now)),
    thisMonth: sumCommissionBucket(filterCommissionRecordsByPeriod(records, 'this_month', undefined, undefined, now)),
    previousMonth: sumCommissionBucket(filterCommissionRecordsByPeriod(records, 'previous_month', undefined, undefined, now)),
    allTime: sumCommissionBucket(records),
  };
}

export interface EarningsChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  gross: number;
  commission: number;
  net: number;
  ridesCount: number;
}

export function buildEarningsChartSeries(
  records: DriverCommissionRecord[],
  preset: FinancePeriodPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): EarningsChartPoint[] {
  const { start, end } = getPeriodDateRange(preset, customStart, customEnd, now);
  const filtered = filterCommissionRecordsByPeriod(records, preset, customStart, customEnd, now);

  if (preset === 'today') {
    // Group by 4-hour intervals across today so even a single day renders an informative breakdown
    const blocks = [
      { id: '00', label: '00h-05h', min: 0, max: 5 },
      { id: '06', label: '06h-11h', min: 6, max: 11 },
      { id: '12', label: '12h-17h', min: 12, max: 17 },
      { id: '18', label: '18h-23h', min: 18, max: 23 },
    ];
    return blocks.map((b) => {
      const items = filtered.filter((rec) => {
        const h = new Date(rec.rideCompletedAt).getHours();
        return h >= b.min && h <= b.max;
      });
      const sum = sumCommissionBucket(items);
      return {
        key: b.id,
        label: b.label,
        fullLabel: `Hoje · ${b.label}`,
        gross: sum.grossTotal,
        commission: sum.commissionTotal,
        net: sum.netTotal,
        ridesCount: sum.ridesCount,
      };
    });
  }

  const dayDiff = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1
  );

  // For ranges up to 14 days (last_7_days or short custom): daily bars with complete timeline
  if (dayDiff <= 14) {
    const byDate = new Map<string, DriverCommissionRecord[]>();
    for (const rec of filtered) {
      const k = toLocalDateKey(rec.rideCompletedAt);
      const list = byDate.get(k) || [];
      list.push(rec);
      byDate.set(k, list);
    }

    const points: EarningsChartPoint[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (cursor <= endDay) {
      const k = toLocalDateKey(cursor);
      const sum = sumCommissionBucket(byDate.get(k) || []);
      const dd = String(cursor.getDate()).padStart(2, '0');
      const mm = String(cursor.getMonth() + 1).padStart(2, '0');
      points.push({
        key: k,
        label: `${dd}/${mm}`,
        fullLabel: `${dd}/${mm}/${cursor.getFullYear()}`,
        gross: sum.grossTotal,
        commission: sum.commissionTotal,
        net: sum.netTotal,
        ridesCount: sum.ridesCount,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    return points;
  }

  // For month/longer custom periods (15-62 days): bucket by week of period
  if (dayDiff <= 65) {
    const bucketMap = new Map<number, DriverCommissionRecord[]>();
    const startDayMs = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    for (const rec of filtered) {
      const recDate = new Date(rec.rideCompletedAt);
      const recDayMs = new Date(recDate.getFullYear(), recDate.getMonth(), recDate.getDate()).getTime();
      const weekIdx = Math.max(0, Math.floor((recDayMs - startDayMs) / (7 * 24 * 60 * 60 * 1000)));
      const list = bucketMap.get(weekIdx) || [];
      list.push(rec);
      bucketMap.set(weekIdx, list);
    }
    const totalWeeks = Math.max(1, Math.ceil(dayDiff / 7));
    const points: EarningsChartPoint[] = [];
    for (let w = 0; w < totalWeeks; w++) {
      const wStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7);
      const wEnd = new Date(
        Math.min(end.getTime(), new Date(wStart.getFullYear(), wStart.getMonth(), wStart.getDate() + 6).getTime())
      );
      const sum = sumCommissionBucket(bucketMap.get(w) || []);
      const sLabel = `${String(wStart.getDate()).padStart(2, '0')}/${String(wStart.getMonth() + 1).padStart(2, '0')}`;
      const eLabel = `${String(wEnd.getDate()).padStart(2, '0')}/${String(wEnd.getMonth() + 1).padStart(2, '0')}`;
      points.push({
        key: `w_${w}`,
        label: `Sem ${w + 1}`,
        fullLabel: `Semana ${w + 1} (${sLabel} – ${eLabel})`,
        gross: sum.grossTotal,
        commission: sum.commissionTotal,
        net: sum.netTotal,
        ridesCount: sum.ridesCount,
      });
    }
    return points;
  }

  // Multi-month custom ranges: group by competenceMonth
  const byMonth = new Map<string, DriverCommissionRecord[]>();
  for (const rec of filtered) {
    const m = rec.competenceMonth || formatCompetenceMonth(rec.rideCompletedAt);
    const list = byMonth.get(m) || [];
    list.push(rec);
    byMonth.set(m, list);
  }
  const sortedMonths = Array.from(byMonth.keys()).sort();
  return sortedMonths.map((m) => {
    const sum = sumCommissionBucket(byMonth.get(m) || []);
    return {
      key: m,
      label: formatCompetenceMonthLabelBR(m, true),
      fullLabel: formatCompetenceMonthLabelBR(m, false),
      gross: sum.grossTotal,
      commission: sum.commissionTotal,
      net: sum.netTotal,
      ridesCount: sum.ridesCount,
    };
  });
}

export interface CommissionHistoryPoint {
  competenceMonth: string;
  label: string;
  fullLabel: string;
  totalCommission: number;
  paid: number;
  awaitingConfirmation: number;
  pending: number;
  ridesCount: number;
  closed: boolean;
}

export function buildCommissionHistorySeries(
  records: DriverCommissionRecord[],
  statements: DriverMonthlyStatement[] = [],
  now: Date = new Date(),
  monthsCount = 6
): CommissionHistoryPoint[] {
  const currentMonth = formatCompetenceMonth(now);
  const statementMap = new Map<string, DriverMonthlyStatement>();
  for (const stmt of statements) {
    statementMap.set(stmt.competenceMonth, stmt);
  }

  const byMonth = new Map<string, DriverCommissionRecord[]>();
  for (const rec of records) {
    const m = rec.competenceMonth || formatCompetenceMonth(rec.rideCompletedAt);
    const list = byMonth.get(m) || [];
    list.push(rec);
    byMonth.set(m, list);
  }

  // Always include the last N calendar months ending at currentMonth
  const monthsWindow: string[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthsWindow.push(formatCompetenceMonth(d));
  }

  return monthsWindow.map((month) => {
    const monthRecords = byMonth.get(month) || [];
    const stmt = statementMap.get(month);
    if (monthRecords.length > 0) {
      const sum = sumCommissionBucket(monthRecords);
      return {
        competenceMonth: month,
        label: formatCompetenceMonthLabelBR(month, true),
        fullLabel: formatCompetenceMonthLabelBR(month, false),
        totalCommission: sum.commissionTotal,
        paid: sum.paidCommission,
        awaitingConfirmation: sum.awaitingConfirmationCommission,
        pending: sum.pendingCommission,
        ridesCount: sum.ridesCount,
        closed: stmt ? stmt.closed : month < currentMonth,
      };
    }
    return {
      competenceMonth: month,
      label: formatCompetenceMonthLabelBR(month, true),
      fullLabel: formatCompetenceMonthLabelBR(month, false),
      totalCommission: stmt?.commissionTotal ?? 0,
      paid: stmt?.paidCommissionTotal ?? 0,
      awaitingConfirmation: stmt?.awaitingConfirmationTotal ?? 0,
      pending: stmt?.pendingCommissionTotal ?? 0,
      ridesCount: stmt?.completedRidesCount ?? 0,
      closed: stmt ? stmt.closed : month < currentMonth,
    };
  });
}

/**
 * Reconciles monthly statements for a driver from their commission ledger.
 * Automatic closing marks past months (< currentMonth) as `closed: true`,
 * preserving historical figures and NEVER marking pending commissions as paid.
 */
export function buildDriverMonthlyStatementsFromRecords(params: {
  driverId: string;
  driverName: string;
  records: DriverCommissionRecord[];
  existingStatements?: DriverMonthlyStatement[];
  now?: Date;
  commissionRateDefault?: number;
}): DriverMonthlyStatement[] {
  const now = params.now || new Date();
  const nowIso = now.toISOString();
  const currentMonth = formatCompetenceMonth(now);
  const existingMap = new Map<string, DriverMonthlyStatement>();
  for (const s of params.existingStatements || []) {
    if (s.driverId === params.driverId) {
      existingMap.set(s.competenceMonth, s);
    }
  }

  const byMonth = new Map<string, DriverCommissionRecord[]>();
  for (const r of params.records) {
    if (r.driverId !== params.driverId) continue;
    const m = r.competenceMonth || formatCompetenceMonth(r.rideCompletedAt);
    const list = byMonth.get(m) || [];
    list.push(r);
    byMonth.set(m, list);
  }

  // Ensure current month & all existing statement months are evaluated
  for (const m of existingMap.keys()) {
    if (!byMonth.has(m)) byMonth.set(m, []);
  }
  if (!byMonth.has(currentMonth)) {
    byMonth.set(currentMonth, []);
  }

  const statements: DriverMonthlyStatement[] = [];
  for (const [month, monthRecords] of byMonth.entries()) {
    const prev = existingMap.get(month);
    const sum = sumCommissionBucket(monthRecords);
    const shouldClose = month < currentMonth;
    const avgRate =
      monthRecords.length > 0
        ? roundCurrency(
            monthRecords.reduce((acc, r) => acc + r.commissionRate, 0) / monthRecords.length
          )
        : prev?.commissionRateSnapshot ?? params.commissionRateDefault ?? DEFAULT_COMMISSION_PERCENT;

    statements.push({
      id: getMonthlyStatementId(params.driverId, month),
      driverId: params.driverId,
      driverName: params.driverName || prev?.driverName || 'Motorista PiraMobi',
      competenceMonth: month,
      closed: shouldClose || Boolean(prev?.closed),
      closedAt:
        shouldClose && !prev?.closedAt
          ? nowIso
          : prev?.closedAt,
      completedRidesCount: sum.ridesCount,
      grossTotal: sum.grossTotal,
      commissionRateSnapshot: avgRate,
      commissionTotal: sum.commissionTotal,
      paidCommissionTotal: sum.paidCommission,
      awaitingConfirmationTotal: sum.awaitingConfirmationCommission,
      pendingCommissionTotal: sum.pendingCommission,
      netTotal: sum.netTotal,
      updatedAt: nowIso,
    });
  }

  return statements.sort((a, b) => b.competenceMonth.localeCompare(a.competenceMonth));
}

export interface AdminDriverFinanceSummary {
  driverId: string;
  driverName: string;
  completedRidesCount: number;
  grossTotal: number;
  commissionTotal: number;
  netTotal: number;
  paidCommission: number;
  awaitingConfirmationCommission: number;
  pendingCommission: number;
  latestCompletedAt?: string;
}

export interface AdminFinanceOverview {
  totals: FinanceBucketSummary & { driversWithPendingCount: number; driversAwaitingCount: number };
  drivers: AdminDriverFinanceSummary[];
}

export function summarizeDriversForAdmin(params: {
  drivers: Array<Pick<DriverProfile, 'uid' | 'name'>>;
  records: DriverCommissionRecord[];
  competenceMonthFilter?: string;
}): AdminFinanceOverview {
  const filteredRecords = params.competenceMonthFilter
    ? params.records.filter((r) => r.competenceMonth === params.competenceMonthFilter)
    : params.records;

  const totals = sumCommissionBucket(filteredRecords);
  const byDriver = new Map<string, DriverCommissionRecord[]>();
  const nameById = new Map<string, string>();

  for (const d of params.drivers) {
    nameById.set(d.uid, d.name);
    if (!byDriver.has(d.uid)) byDriver.set(d.uid, []);
  }
  for (const rec of filteredRecords) {
    const list = byDriver.get(rec.driverId) || [];
    list.push(rec);
    byDriver.set(rec.driverId, list);
    if (!nameById.has(rec.driverId) && rec.driverName) {
      nameById.set(rec.driverId, rec.driverName);
    }
  }

  const summaries: AdminDriverFinanceSummary[] = [];
  let driversWithPendingCount = 0;
  let driversAwaitingCount = 0;

  for (const [driverId, list] of byDriver.entries()) {
    const sum = sumCommissionBucket(list);
    if (sum.ridesCount === 0 && !nameById.has(driverId)) continue;
    if (sum.pendingCommission > 0) driversWithPendingCount += 1;
    if (sum.awaitingConfirmationCommission > 0) driversAwaitingCount += 1;

    const latest = [...list].sort(
      (a, b) => new Date(b.rideCompletedAt).getTime() - new Date(a.rideCompletedAt).getTime()
    )[0]?.rideCompletedAt;

    summaries.push({
      driverId,
      driverName: nameById.get(driverId) || 'Motorista PiraMobi',
      completedRidesCount: sum.ridesCount,
      grossTotal: sum.grossTotal,
      commissionTotal: sum.commissionTotal,
      netTotal: sum.netTotal,
      paidCommission: sum.paidCommission,
      awaitingConfirmationCommission: sum.awaitingConfirmationCommission,
      pendingCommission: sum.pendingCommission,
      latestCompletedAt: latest,
    });
  }

  // Prioritize drivers awaiting admin confirmation, then highest pending commission, then gross volume
  summaries.sort((a, b) => {
    if (b.awaitingConfirmationCommission !== a.awaitingConfirmationCommission) {
      return b.awaitingConfirmationCommission - a.awaitingConfirmationCommission;
    }
    if (b.pendingCommission !== a.pendingCommission) {
      return b.pendingCommission - a.pendingCommission;
    }
    return b.grossTotal - a.grossTotal;
  });

  return {
    totals: {
      ...totals,
      driversWithPendingCount,
      driversAwaitingCount,
    },
    drivers: summaries,
  };
}

export const COMMISSION_STATUS_LABELS: Record<CommissionPaymentStatus, string> = {
  pending: 'Pendente de pagamento',
  awaiting_confirmation: 'Aguardando confirmação',
  paid: 'Pago',
};

/**
 * Escapes CSV cells against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * and wraps fields in RFC 4180 quotes.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = formulaSafe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCommissionLedgerCsv(records: DriverCommissionRecord[]): string {
  const header = [
    'ID Comissão',
    'ID Corrida',
    'Mês Competência',
    'Data Conclusão',
    'Motorista',
    'Passageiro',
    'Origem',
    'Destino',
    'Categoria',
    'Pagamento Passageiro',
    'Valor Bruto (R$)',
    'Taxa (%)',
    'Comissão PiraMobi (R$)',
    'Líquido Motorista (R$)',
    'Status Comissão',
    'Informado Pago Em',
    'Data Pagamento Confirmado',
    'Confirmado Por',
  ];

  const rows = [...records]
    .sort((a, b) => new Date(b.rideCompletedAt).getTime() - new Date(a.rideCompletedAt).getTime())
    .map((r) => [
      r.id,
      r.rideId,
      r.competenceMonth,
      new Date(r.rideCompletedAt).toLocaleString('pt-BR'),
      r.driverName,
      r.passengerName || 'Passageiro',
      r.originAddress,
      r.destinationAddress,
      r.vehicleType === 'moto' ? 'Moto' : 'Carro',
      r.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro',
      r.grossAmount.toFixed(2).replace('.', ','),
      `${r.commissionRate}%`,
      r.commissionAmount.toFixed(2).replace('.', ','),
      r.netAmount.toFixed(2).replace('.', ','),
      COMMISSION_STATUS_LABELS[r.status] || r.status,
      r.driverReportedPaidAt ? new Date(r.driverReportedPaidAt).toLocaleString('pt-BR') : '',
      r.paidAt ? new Date(r.paidAt).toLocaleString('pt-BR') : '',
      r.confirmedByName || '',
    ]);

  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
}
