import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  BellRing,
  Car,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  Download,
  FileWarning,
  RefreshCw,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Star,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  XCircle,
} from 'lucide-react';
import { FirebaseMonitoringPanel } from '../../components/FirebaseMonitoringPanel';
import {
  DEFAULT_CITY_CENTER,
  DEFAULT_TARIFF_SETTINGS,
  MARANHAO_DESTINATIONS,
  REGIONAL_INTERCITY_TARIFFS,
  RIDE_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
} from '../../constants';
import type { PushTargetAudience } from '../../services/oneSignalTargeting';
import type {
  AdminAuditLog,
  AppEnvironmentMode,
  DriverApprovalStatus,
  DriverCommissionRecord,
  DriverMonthlyStatement,
  DriverProfile,
  FirebaseCollectionCount,
  ModerationPenaltyType,
  RatingRecord,
  ReportCategory,
  ReportRecord,
  ReportStatus,
  Ride,
  RideLiveTracking,
  TariffSettings,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types';
import {
  DRIVER_APPROVAL_STATUS_LABELS,
  normalizeDriverApprovalStatus,
} from '../../utils/driverApproval';
import {
  buildCommissionLedgerCsv,
  COMMISSION_STATUS_LABELS,
  DEFAULT_COMMISSION_PERCENT,
  formatCompetenceMonthLabelBR,
  formatCurrencyBRL,
  summarizeDriversForAdmin,
} from '../../utils/driverFinance';
import {
  filterReports,
  PENALTY_TYPE_LABELS,
  REPORT_CATEGORY_LABELS,
  REPORT_STATUS_LABELS,
  USER_MODERATION_STATUS_LABELS,
  validatePenaltyInput,
} from '../../utils/moderation';
import {
  calculateEstimatedFare,
  calculateHaversineKm,
  estimateDurationMinutesFromKm,
  formatBRL,
  formatDateTimeBR,
  isActiveRideStatus,
} from '../../utils/rideEngine';
import {
  DEFAULT_ARRIVAL_RADIUS_METERS,
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  DEFAULT_PROXIMITY_ALERT_METERS,
} from '../../utils/rideTracking';
import {
  DEFAULT_ARRIVAL_CONSECUTIVE_READINGS,
  DEFAULT_DISTANT_INTERVAL_SEC,
  DEFAULT_IN_PROGRESS_INTERVAL_SEC,
  DEFAULT_MIN_DISPLACEMENT_METERS,
  DEFAULT_NEAR_INTERVAL_SEC,
  DEFAULT_STALE_LOCATION_THRESHOLD_SEC,
} from '../../utils/smartRideTracking';
import { DEFAULT_MAINTENANCE_MESSAGE } from '../../utils/appAccessMode';

type AdminTab =
  | 'overview'
  | 'approvals'
  | 'finance'
  | 'monitoring'
  | 'reports'
  | 'rides'
  | 'users'
  | 'ratings'
  | 'push'
  | 'settings';

interface AdminWorkspaceProps {
  envMode: AppEnvironmentMode;
  users: UserProfile[];
  drivers: DriverProfile[];
  vehicles: Vehicle[];
  rides: Ride[];
  liveTrackings?: RideLiveTracking[];
  ratings: RatingRecord[];
  reports: ReportRecord[];
  auditLogs: AdminAuditLog[];
  commissions?: DriverCommissionRecord[];
  monthlyStatements?: DriverMonthlyStatement[];
  settings: TariffSettings;
  onUpdateSettings: (next: TariffSettings) => Promise<void>;
  onToggleMaintenance?: (enabled: boolean, message?: string) => Promise<void>;
  onToggleUserActive: (uid: string, active: boolean) => Promise<void>;
  onReviewDriverApproval: (params: {
    driverId: string;
    driverName: string;
    decision: Exclude<DriverApprovalStatus, 'pending_approval'>;
    notes?: string;
  }) => Promise<void>;
  onUpdateReportReview: (params: {
    reportId: string;
    status: ReportStatus;
    adminNotes: string;
    targetUserId: string;
    targetUserName: string;
  }) => Promise<void>;
  onApplyModerationPenalty: (params: {
    targetUserId: string;
    targetUserName: string;
    targetRole: UserRole;
    penaltyType: ModerationPenaltyType | 'reactivate';
    reason: string;
    startsAtIso?: string;
    endsAtIso?: string;
    relatedReportId?: string;
  }) => Promise<void>;
  onSendBroadcastPush: (params: {
    audience: PushTargetAudience;
    title: string;
    body: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onConfirmCommissionPayment?: (params: {
    commissionIds: string[];
    driverId: string;
    driverName: string;
  }) => Promise<void>;
}

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AdminWorkspace({
  envMode,
  users,
  drivers,
  vehicles,
  rides,
  liveTrackings = [],
  ratings,
  reports,
  auditLogs,
  commissions = [],
  monthlyStatements = [],
  settings,
  onUpdateSettings,
  onToggleMaintenance,
  onToggleUserActive,
  onReviewDriverApproval,
  onUpdateReportReview,
  onApplyModerationPenalty,
  onSendBroadcastPush,
  onConfirmCommissionPayment,
}: AdminWorkspaceProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [rideFilter, setRideFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');

  // Driver approval queue state
  const [approvalFilter, setApprovalFilter] = useState<DriverApprovalStatus | 'all'>('all');
  const [approvalNotesById, setApprovalNotesById] = useState<Record<string, string>>({});
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);
  const [approvalFeedback, setApprovalFeedback] = useState<string | null>(null);

  // Reports & Moderation state
  const [reportCategoryFilter, setReportCategoryFilter] = useState<ReportCategory | 'all'>('all');
  const [reportStatusFilter, setReportStatusFilter] = useState<ReportStatus | 'all'>('all');
  const [reportNotesById, setReportNotesById] = useState<Record<string, string>>({});
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [reportFeedback, setReportFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Penalty drafting state (shared modal for any report or user)
  const [penaltyDraft, setPenaltyDraft] = useState<{
    targetUserId: string;
    targetUserName: string;
    targetRole: UserRole;
    relatedReportId?: string;
    penaltyType: ModerationPenaltyType | 'reactivate';
    reason: string;
    startsAt: string;
    endsAt: string;
  } | null>(null);
  const [penaltyError, setPenaltyError] = useState<string | null>(null);
  const [permanentBanConfirmOpen, setPermanentBanConfirmOpen] = useState(false);
  const [applyingPenalty, setApplyingPenalty] = useState(false);

  // Broadcast push form
  const [pushAudience, setPushAudience] = useState<PushTargetAudience>('all');
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushSending, setPushSending] = useState(false);
  const [pushResult, setPushResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Settings form
  const [baseFare, setBaseFare] = useState(String(settings.baseFare));
  const [pricePerKm, setPricePerKm] = useState(String(settings.pricePerKm));
  const [pricePerMinute, setPricePerMinute] = useState(
    String(settings.pricePerMinute ?? DEFAULT_TARIFF_SETTINGS.pricePerMinute)
  );
  const [extraPassengerFeePercent, setExtraPassengerFeePercent] = useState(
    String(settings.extraPassengerFeePercent ?? DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent)
  );
  const [minimumFare, setMinimumFare] = useState(String(settings.minimumFare));
  const [motoBaseFare, setMotoBaseFare] = useState(
    String(settings.motoBaseFare ?? DEFAULT_TARIFF_SETTINGS.motoBaseFare)
  );
  const [motoPricePerKm, setMotoPricePerKm] = useState(
    String(settings.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm)
  );
  const [motoPricePerMinute, setMotoPricePerMinute] = useState(
    String(settings.motoPricePerMinute ?? DEFAULT_TARIFF_SETTINGS.motoPricePerMinute)
  );
  const [motoMinimumFare, setMotoMinimumFare] = useState(
    String(settings.motoMinimumFare ?? DEFAULT_TARIFF_SETTINGS.motoMinimumFare)
  );
  const [searchRadius, setSearchRadius] = useState(String(settings.searchRadius));
  const [expirationSec, setExpirationSec] = useState(String(settings.requestExpirationSeconds));
  const [proximityAlertMeters, setProximityAlertMeters] = useState(
    String(settings.proximityAlertMeters ?? DEFAULT_PROXIMITY_ALERT_METERS)
  );
  const [arrivalRadiusMeters, setArrivalRadiusMeters] = useState(
    String(settings.arrivalRadiusMeters ?? DEFAULT_ARRIVAL_RADIUS_METERS)
  );
  const [maxGpsAccuracyMeters, setMaxGpsAccuracyMeters] = useState(
    String(settings.maxGpsAccuracyMeters ?? DEFAULT_MAX_GPS_ACCURACY_METERS)
  );
  const [distantUpdateIntervalSeconds, setDistantUpdateIntervalSeconds] = useState(
    String(settings.distantUpdateIntervalSeconds ?? DEFAULT_DISTANT_INTERVAL_SEC)
  );
  const [nearUpdateIntervalSeconds, setNearUpdateIntervalSeconds] = useState(
    String(settings.nearUpdateIntervalSeconds ?? DEFAULT_NEAR_INTERVAL_SEC)
  );
  const [inProgressUpdateIntervalSeconds, setInProgressUpdateIntervalSeconds] = useState(
    String(settings.inProgressUpdateIntervalSeconds ?? DEFAULT_IN_PROGRESS_INTERVAL_SEC)
  );
  const [minDisplacementMeters, setMinDisplacementMeters] = useState(
    String(settings.minDisplacementMeters ?? DEFAULT_MIN_DISPLACEMENT_METERS)
  );
  const [arrivalConsecutiveReadings, setArrivalConsecutiveReadings] = useState(
    String(settings.arrivalConsecutiveReadings ?? DEFAULT_ARRIVAL_CONSECUTIVE_READINGS)
  );
  const [staleLocationThresholdSeconds, setStaleLocationThresholdSeconds] = useState(
    String(settings.staleLocationThresholdSeconds ?? DEFAULT_STALE_LOCATION_THRESHOLD_SEC)
  );
  const [commissionPercent, setCommissionPercent] = useState(
    String(settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT)
  );
  const [companyPixReceiverName, setCompanyPixReceiverName] = useState(
    settings.companyPixReceiverName ?? 'PiraMobi Mobilidade Urbana'
  );
  const [companyPixKey, setCompanyPixKey] = useState(
    settings.companyPixKey ?? 'financeiro@piramobi.app'
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    settings.maintenanceMessage ?? DEFAULT_MAINTENANCE_MESSAGE
  );
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  const [maintenanceFeedback, setMaintenanceFeedback] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Finance management state
  const [financeDriverFilter, setFinanceDriverFilter] = useState<
    'all' | 'awaiting' | 'pending' | 'settled'
  >('all');
  const [financeMonthFilter, setFinanceMonthFilter] = useState<string>('ALL');
  const [busyFinanceDriverId, setBusyFinanceDriverId] = useState<string | null>(null);
  const [financeFeedback, setFinanceFeedback] = useState<string | null>(null);

  React.useEffect(() => {
    setBaseFare(String(settings.baseFare));
    setPricePerKm(String(settings.pricePerKm));
    setPricePerMinute(String(settings.pricePerMinute ?? DEFAULT_TARIFF_SETTINGS.pricePerMinute));
    setExtraPassengerFeePercent(
      String(settings.extraPassengerFeePercent ?? DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent)
    );
    setMinimumFare(String(settings.minimumFare));
    setMotoBaseFare(String(settings.motoBaseFare ?? DEFAULT_TARIFF_SETTINGS.motoBaseFare));
    setMotoPricePerKm(String(settings.motoPricePerKm ?? DEFAULT_TARIFF_SETTINGS.motoPricePerKm));
    setMotoPricePerMinute(
      String(settings.motoPricePerMinute ?? DEFAULT_TARIFF_SETTINGS.motoPricePerMinute)
    );
    setMotoMinimumFare(String(settings.motoMinimumFare ?? DEFAULT_TARIFF_SETTINGS.motoMinimumFare));
    setSearchRadius(String(settings.searchRadius));
    setExpirationSec(String(settings.requestExpirationSeconds));
    setProximityAlertMeters(
      String(settings.proximityAlertMeters ?? DEFAULT_PROXIMITY_ALERT_METERS)
    );
    setArrivalRadiusMeters(
      String(settings.arrivalRadiusMeters ?? DEFAULT_ARRIVAL_RADIUS_METERS)
    );
    setMaxGpsAccuracyMeters(
      String(settings.maxGpsAccuracyMeters ?? DEFAULT_MAX_GPS_ACCURACY_METERS)
    );
    setDistantUpdateIntervalSeconds(
      String(settings.distantUpdateIntervalSeconds ?? DEFAULT_DISTANT_INTERVAL_SEC)
    );
    setNearUpdateIntervalSeconds(
      String(settings.nearUpdateIntervalSeconds ?? DEFAULT_NEAR_INTERVAL_SEC)
    );
    setInProgressUpdateIntervalSeconds(
      String(settings.inProgressUpdateIntervalSeconds ?? DEFAULT_IN_PROGRESS_INTERVAL_SEC)
    );
    setMinDisplacementMeters(
      String(settings.minDisplacementMeters ?? DEFAULT_MIN_DISPLACEMENT_METERS)
    );
    setArrivalConsecutiveReadings(
      String(settings.arrivalConsecutiveReadings ?? DEFAULT_ARRIVAL_CONSECUTIVE_READINGS)
    );
    setStaleLocationThresholdSeconds(
      String(settings.staleLocationThresholdSeconds ?? DEFAULT_STALE_LOCATION_THRESHOLD_SEC)
    );
    setCommissionPercent(String(settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT));
    setCompanyPixReceiverName(settings.companyPixReceiverName ?? 'PiraMobi Mobilidade Urbana');
    setCompanyPixKey(settings.companyPixKey ?? 'financeiro@piramobi.app');
    setMaintenanceMessage(settings.maintenanceMessage ?? DEFAULT_MAINTENANCE_MESSAGE);
  }, [
    settings.baseFare,
    settings.pricePerKm,
    settings.pricePerMinute,
    settings.extraPassengerFeePercent,
    settings.minimumFare,
    settings.motoBaseFare,
    settings.motoPricePerKm,
    settings.motoPricePerMinute,
    settings.motoMinimumFare,
    settings.searchRadius,
    settings.requestExpirationSeconds,
    settings.proximityAlertMeters,
    settings.arrivalRadiusMeters,
    settings.maxGpsAccuracyMeters,
    settings.distantUpdateIntervalSeconds,
    settings.nearUpdateIntervalSeconds,
    settings.inProgressUpdateIntervalSeconds,
    settings.minDisplacementMeters,
    settings.arrivalConsecutiveReadings,
    settings.staleLocationThresholdSeconds,
    settings.commissionPercent,
    settings.companyPixReceiverName,
    settings.companyPixKey,
    settings.maintenanceMessage,
  ]);

  const metrics = useMemo(() => {
    const active = rides.filter((r) => isActiveRideStatus(r.status)).length;
    const completed = rides.filter((r) => r.status === 'completed');
    const cancelled = rides.filter((r) => r.status === 'cancelled').length;
    const gmv = completed.reduce((s, r) => s + (r.finalPrice ?? r.estimatedPrice), 0);
    const onlineDrivers = drivers.filter((d) => d.online).length;
    const pendingDrivers = drivers.filter(
      (d) => normalizeDriverApprovalStatus(d.approvalStatus) === 'pending_approval'
    ).length;
    const openReports = reports.filter(
      (r) => r.status === 'open' || r.status === 'in_review'
    ).length;
    return {
      totalRides: rides.length,
      active,
      completedCount: completed.length,
      cancelled,
      gmv,
      onlineDrivers,
      totalUsers: users.length,
      pendingDrivers,
      openReports,
    };
  }, [rides, drivers, users, reports]);

  const filteredRides = useMemo(() => {
    if (rideFilter === 'active') return rides.filter((r) => isActiveRideStatus(r.status));
    if (rideFilter === 'completed') return rides.filter((r) => r.status === 'completed');
    if (rideFilter === 'cancelled')
      return rides.filter((r) => r.status === 'cancelled' || r.status === 'expired');
    return rides;
  }, [rides, rideFilter]);

  const filteredDriversForApproval = useMemo(() => {
    const sorted = [...drivers].sort((a, b) => {
      const sa = normalizeDriverApprovalStatus(a.approvalStatus) === 'pending_approval' ? 0 : 1;
      const sb = normalizeDriverApprovalStatus(b.approvalStatus) === 'pending_approval' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    if (approvalFilter === 'all') return sorted;
    return sorted.filter(
      (d) => normalizeDriverApprovalStatus(d.approvalStatus) === approvalFilter
    );
  }, [drivers, approvalFilter]);

  const filteredReports = useMemo(
    () =>
      filterReports(reports, {
        category: reportCategoryFilter,
        status: reportStatusFilter,
      }),
    [reports, reportCategoryFilter, reportStatusFilter]
  );

  const sandboxCollectionCounts: FirebaseCollectionCount[] = useMemo(
    () => [
      { collection: 'users', label: 'Usuários (users)', count: users.length, available: true },
      { collection: 'drivers', label: 'Motoristas (drivers)', count: drivers.length, available: true },
      { collection: 'vehicles', label: 'Veículos (vehicles)', count: vehicles.length, available: true },
      {
        collection: 'activeDrivers',
        label: 'Online agora (activeDrivers)',
        count: drivers.filter((d) => d.online).length,
        available: true,
      },
      { collection: 'rides', label: 'Corridas (rides)', count: rides.length, available: true },
      {
        collection: 'rideTracking',
        label: 'Posição ativa (rideTracking)',
        count: liveTrackings.length,
        available: true,
      },
      {
        collection: 'notifications',
        label: 'Notificações (notifications)',
        count: null,
        available: false,
        reason: 'Métrica indisponível',
      },
      { collection: 'ratings', label: 'Avaliações (ratings)', count: ratings.length, available: true },
      { collection: 'reports', label: 'Denúncias (reports)', count: reports.length, available: true },
      {
        collection: 'adminAuditLogs',
        label: 'Trilha de Auditoria (adminAuditLogs)',
        count: auditLogs.length,
        available: true,
      },
      {
        collection: 'driverCommissions',
        label: 'Comissões (driverCommissions)',
        count: commissions.length,
        available: true,
      },
      {
        collection: 'driverMonthlyStatements',
        label: 'Fechamentos Mensais (driverMonthlyStatements)',
        count: monthlyStatements.length,
        available: true,
      },
    ],
    [
      users.length,
      drivers,
      vehicles.length,
      rides.length,
      liveTrackings.length,
      ratings.length,
      reports.length,
      auditLogs.length,
      commissions.length,
      monthlyStatements.length,
    ]
  );

  const financeOverview = useMemo(
    () =>
      summarizeDriversForAdmin({
        drivers,
        records: commissions,
        competenceMonthFilter: financeMonthFilter === 'ALL' ? undefined : financeMonthFilter,
      }),
    [drivers, commissions, financeMonthFilter]
  );

  const financeMonths = useMemo(() => {
    const s = new Set<string>();
    for (const c of commissions) s.add(c.competenceMonth);
    for (const st of monthlyStatements) s.add(st.competenceMonth);
    return Array.from(s).sort((a, b) => b.localeCompare(a));
  }, [commissions, monthlyStatements]);

  const filteredFinanceDrivers = useMemo(() => {
    return financeOverview.drivers.filter((d) => {
      if (financeDriverFilter === 'awaiting') return d.awaitingConfirmationCommission > 0;
      if (financeDriverFilter === 'pending') return d.pendingCommission > 0;
      if (financeDriverFilter === 'settled') {
        return d.pendingCommission === 0 && d.awaitingConfirmationCommission === 0 && d.commissionTotal > 0;
      }
      return true;
    });
  }, [financeOverview.drivers, financeDriverFilter]);

  const handleConfirmDriverPix = async (driverId: string, driverName: string, mode: 'awaiting' | 'all_unpaid') => {
    if (!onConfirmCommissionPayment) return;
    setFinanceFeedback(null);
    const matching = commissions.filter((c) => {
      if (c.driverId !== driverId) return false;
      if (financeMonthFilter !== 'ALL' && c.competenceMonth !== financeMonthFilter) return false;
      if (mode === 'awaiting') return c.status === 'awaiting_confirmation';
      return c.status === 'pending' || c.status === 'awaiting_confirmation';
    });
    if (matching.length === 0) return;

    setBusyFinanceDriverId(driverId);
    try {
      await onConfirmCommissionPayment({
        commissionIds: matching.map((c) => c.id),
        driverId,
        driverName,
      });
      const totalAmt = matching.reduce((s, c) => s + c.commissionAmount, 0);
      setFinanceFeedback(
        `Recebimento Pix de ${formatCurrencyBRL(totalAmt)} confirmado para ${driverName} (${matching.length} lançamento(s)).`
      );
    } finally {
      setBusyFinanceDriverId(null);
    }
  };

  const handleExportFinanceCsv = () => {
    const targetRecords =
      financeMonthFilter === 'ALL'
        ? commissions
        : commissions.filter((c) => c.competenceMonth === financeMonthFilter);
    const csv = buildCommissionLedgerCsv(targetRecords);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `piramobi-comissoes-${financeMonthFilter === 'ALL' ? 'completo' : financeMonthFilter}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFinanceFeedback(`Relatório CSV exportado (${targetRecords.length} lançamento(s)).`);
  };

  const isMaintenanceActive = Boolean(settings.maintenanceMode);

  const handleToggleMaintenance = async () => {
    setMaintenanceFeedback(null);
    setTogglingMaintenance(true);
    const nextEnabled = !isMaintenanceActive;
    const nextMessage = maintenanceMessage.trim().slice(0, 300) || DEFAULT_MAINTENANCE_MESSAGE;
    try {
      if (onToggleMaintenance) {
        await onToggleMaintenance(nextEnabled, nextMessage);
      } else {
        await onUpdateSettings({
          ...settings,
          maintenanceMode: nextEnabled,
          maintenanceMessage: nextMessage,
        });
      }
      setMaintenanceFeedback(
        nextEnabled
          ? 'Modo Manutenção ativado: telas de passageiro e motorista agora exibem o aviso de manutenção/atualização.'
          : 'Modo Manutenção desativado: passageiro e motorista voltaram ao funcionamento normal.'
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      setMaintenanceFeedback(
        detail.includes('permission') || detail.includes('PERMISSION_DENIED')
          ? 'Sem permissão no Firestore para alterar o Modo Manutenção. Verifique se entrou com a conta administradora verificada.'
          : 'Não foi possível alterar o Modo Manutenção agora. Tente novamente.'
      );
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    await onUpdateSettings({
      baseFare: Number(baseFare),
      pricePerKm: Number(pricePerKm),
      pricePerMinute: Number(pricePerMinute),
      extraPassengerFeePercent: Number(extraPassengerFeePercent),
      minimumFare: Number(minimumFare),
      motoBaseFare: Number(motoBaseFare),
      motoPricePerKm: Number(motoPricePerKm),
      motoPricePerMinute: Number(motoPricePerMinute),
      motoMinimumFare: Number(motoMinimumFare),
      currency: 'BRL',
      searchRadius: Number(searchRadius),
      requestExpirationSeconds: Number(expirationSec),
      proximityAlertMeters: Number(proximityAlertMeters) || DEFAULT_PROXIMITY_ALERT_METERS,
      arrivalRadiusMeters: Number(arrivalRadiusMeters) || DEFAULT_ARRIVAL_RADIUS_METERS,
      maxGpsAccuracyMeters: Number(maxGpsAccuracyMeters) || DEFAULT_MAX_GPS_ACCURACY_METERS,
      distantUpdateIntervalSeconds:
        Number(distantUpdateIntervalSeconds) || DEFAULT_DISTANT_INTERVAL_SEC,
      nearUpdateIntervalSeconds:
        Number(nearUpdateIntervalSeconds) || DEFAULT_NEAR_INTERVAL_SEC,
      inProgressUpdateIntervalSeconds:
        Number(inProgressUpdateIntervalSeconds) || DEFAULT_IN_PROGRESS_INTERVAL_SEC,
      minDisplacementMeters:
        Number(minDisplacementMeters) || DEFAULT_MIN_DISPLACEMENT_METERS,
      arrivalConsecutiveReadings:
        Number(arrivalConsecutiveReadings) || DEFAULT_ARRIVAL_CONSECUTIVE_READINGS,
      staleLocationThresholdSeconds:
        Number(staleLocationThresholdSeconds) || DEFAULT_STALE_LOCATION_THRESHOLD_SEC,
      commissionPercent: Math.min(50, Math.max(0, Number(commissionPercent) || DEFAULT_COMMISSION_PERCENT)),
      companyPixReceiverName: companyPixReceiverName.trim() || 'PiraMobi Mobilidade Urbana',
      companyPixKey: companyPixKey.trim() || 'financeiro@piramobi.app',
      maintenanceMode: isMaintenanceActive,
      maintenanceMessage:
        maintenanceMessage.trim().slice(0, 300) || DEFAULT_MAINTENANCE_MESSAGE,
    });
    setSavedNotice(
      'Configurações de tarifas (Carro e Moto), comissão Pix, manutenção e rastreamento GPS atualizadas com sucesso.'
    );
  };

  const handleApplyRegionalTariffDefaults = () => {
    setBaseFare(String(DEFAULT_TARIFF_SETTINGS.baseFare));
    setPricePerKm(String(DEFAULT_TARIFF_SETTINGS.pricePerKm));
    setPricePerMinute(String(DEFAULT_TARIFF_SETTINGS.pricePerMinute));
    setExtraPassengerFeePercent(String(DEFAULT_TARIFF_SETTINGS.extraPassengerFeePercent));
    setMinimumFare(String(DEFAULT_TARIFF_SETTINGS.minimumFare));
    setMotoBaseFare(String(DEFAULT_TARIFF_SETTINGS.motoBaseFare));
    setMotoPricePerKm(String(DEFAULT_TARIFF_SETTINGS.motoPricePerKm));
    setMotoPricePerMinute(String(DEFAULT_TARIFF_SETTINGS.motoPricePerMinute));
    setMotoMinimumFare(String(DEFAULT_TARIFF_SETTINGS.motoMinimumFare));
    setSavedNotice(
      'Valores padrão regionais (Carro e Moto) preenchidos. Clique em "Salvar configurações" para gravar.'
    );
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

  const handleDriverDecision = async (
    d: DriverProfile,
    decision: Exclude<DriverApprovalStatus, 'pending_approval'>
  ) => {
    setApprovalFeedback(null);
    const notes = (approvalNotesById[d.uid] || '').trim();
    if (decision === 'correction_requested' && notes.length < 4) {
      setApprovalFeedback('Informe uma observação explicando o que o motorista precisa corrigir.');
      return;
    }
    setBusyDriverId(d.uid);
    try {
      await onReviewDriverApproval({
        driverId: d.uid,
        driverName: d.name,
        decision,
        notes,
      });
      setApprovalFeedback(
        decision === 'approved'
          ? `Motorista ${d.name} aprovado! Notificações interna e push acionadas.`
          : decision === 'correction_requested'
            ? `Solicitação de correção registrada para ${d.name}.`
            : `Cadastro de ${d.name} marcado como rejeitado.`
      );
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleReportStatusChange = async (rep: ReportRecord, status: ReportStatus) => {
    setReportFeedback(null);
    setBusyReportId(rep.id);
    try {
      const notes = reportNotesById[rep.id] ?? rep.adminNotes ?? '';
      await onUpdateReportReview({
        reportId: rep.id,
        status,
        adminNotes: notes,
        targetUserId: rep.reportedUserId,
        targetUserName: rep.reportedUserName,
      });
      setReportFeedback({
        ok: true,
        text: `Denúncia #${rep.id.slice(-6)} atualizada para "${REPORT_STATUS_LABELS[status]}" e registrada na auditoria.`,
      });
    } catch (err) {
      setReportFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao atualizar denúncia.',
      });
    } finally {
      setBusyReportId(null);
    }
  };

  const openPenaltyModal = (params: {
    targetUserId: string;
    targetUserName: string;
    targetRole: UserRole;
    relatedReportId?: string;
    defaultType?: ModerationPenaltyType | 'reactivate';
  }) => {
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    setPenaltyError(null);
    setPermanentBanConfirmOpen(false);
    setPenaltyDraft({
      targetUserId: params.targetUserId,
      targetUserName: params.targetUserName,
      targetRole: params.targetRole,
      relatedReportId: params.relatedReportId,
      penaltyType: params.defaultType || 'warning',
      reason: '',
      startsAt: toLocalDatetimeInputValue(now),
      endsAt: toLocalDatetimeInputValue(tomorrow),
    });
  };

  const submitPenalty = async (confirmedPermanentBan: boolean) => {
    if (!penaltyDraft) return;
    setPenaltyError(null);

    if (penaltyDraft.penaltyType !== 'reactivate') {
      const validation = validatePenaltyInput({
        penaltyType: penaltyDraft.penaltyType,
        reason: penaltyDraft.reason,
        startsAt: penaltyDraft.startsAt
          ? new Date(penaltyDraft.startsAt).toISOString()
          : undefined,
        endsAt: penaltyDraft.endsAt ? new Date(penaltyDraft.endsAt).toISOString() : undefined,
        permanentBanConfirmed: confirmedPermanentBan,
      });
      if (!validation.valid) {
        if (penaltyDraft.penaltyType === 'permanent_ban' && !confirmedPermanentBan) {
          setPermanentBanConfirmOpen(true);
          return;
        }
        setPenaltyError(validation.error || 'Verifique os campos da medida.');
        return;
      }
    } else if (penaltyDraft.reason.trim().length < 5) {
      setPenaltyError('Informe o motivo da reativação (mínimo 5 caracteres).');
      return;
    }

    setApplyingPenalty(true);
    try {
      await onApplyModerationPenalty({
        targetUserId: penaltyDraft.targetUserId,
        targetUserName: penaltyDraft.targetUserName,
        targetRole: penaltyDraft.targetRole,
        penaltyType: penaltyDraft.penaltyType,
        reason: penaltyDraft.reason.trim(),
        startsAtIso:
          penaltyDraft.penaltyType === 'temporary_block' ||
          penaltyDraft.penaltyType === 'suspension'
            ? new Date(penaltyDraft.startsAt).toISOString()
            : undefined,
        endsAtIso:
          penaltyDraft.penaltyType === 'temporary_block' ||
          penaltyDraft.penaltyType === 'suspension'
            ? new Date(penaltyDraft.endsAt).toISOString()
            : undefined,
        relatedReportId: penaltyDraft.relatedReportId,
      });
      setReportFeedback({
        ok: true,
        text: `Medida administrativa aplicada a ${penaltyDraft.targetUserName} e gravada na trilha de auditoria.`,
      });
      setPenaltyDraft(null);
      setPermanentBanConfirmOpen(false);
    } catch (err) {
      setPenaltyError(err instanceof Error ? err.message : 'Erro ao aplicar medida.');
    } finally {
      setApplyingPenalty(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Admin Control Strip: Maintenance Mode Toggle & Admin-Only Mode Switcher */}
      <div
        className={`rounded-2xl border p-4 space-y-3 transition-colors ${
          isMaintenanceActive
            ? 'bg-amber-500/10 border-amber-500/40'
            : 'pm-card'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isMaintenanceActive
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-500'
                  : 'pm-subcard text-[#2563EB] dark:text-blue-400'
              }`}
            >
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-sm font-bold">
                  {isMaintenanceActive
                    ? 'Manutenção ATIVA no aplicativo'
                    : 'Controle de Manutenção'}
                </p>
                <span
                  data-testid="admin-maintenance-status"
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    isMaintenanceActive
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  {isMaintenanceActive ? 'Ativada' : 'Operação normal'}
                </span>
              </div>
              <p className="text-xs pm-text-muted mt-0.5 leading-relaxed">
                {isMaintenanceActive
                  ? 'As telas de Passageiro e Motorista estão mostrando que o aplicativo está em manutenção ou atualização.'
                  : 'Ao ativar, passageiros e motoristas ficam impedidos de operar e veem o aviso de manutenção/atualização.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isMaintenanceActive}
              aria-label={
                isMaintenanceActive ? 'Desativar Modo Manutenção' : 'Ativar Modo Manutenção'
              }
              data-testid="admin-maintenance-toggle-btn"
              disabled={togglingMaintenance}
              onClick={() => {
                void handleToggleMaintenance();
              }}
              className={`min-h-[42px] pl-3 pr-4 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors whitespace-nowrap disabled:opacity-60 border ${
                isMaintenanceActive
                  ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-500 text-white'
                  : 'bg-amber-500 hover:bg-amber-600 border-amber-400 text-slate-950'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-9 h-5 rounded-full p-0.5 flex items-center transition-colors ${
                  isMaintenanceActive ? 'bg-white/25 justify-end' : 'bg-slate-950/20 justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
              </span>
              <span>
                {togglingMaintenance
                  ? 'Atualizando...'
                  : isMaintenanceActive
                    ? 'Desativar Manutenção'
                    : 'Ativar Manutenção'}
              </span>
            </button>
          </div>
        </div>

        {maintenanceFeedback && (
          <p
            role="status"
            className="text-xs font-medium px-3 py-2 rounded-xl pm-subcard border"
          >
            {maintenanceFeedback}
          </p>
        )}
      </div>

      {/* Admin Sub-Nav */}
      <div className="flex flex-wrap items-center gap-2 border-b pm-divider pb-3">
        {[
          { id: 'overview' as const, label: 'Visão Geral', icon: Shield, badge: 0 },
          {
            id: 'approvals' as const,
            label: 'Aprovação de Motoristas',
            icon: UserCheck,
            badge: metrics.pendingDrivers,
          },
          {
            id: 'finance' as const,
            label: 'Financeiro & Comissões',
            icon: Wallet,
            badge: financeOverview.totals.driversAwaitingCount,
          },
          {
            id: 'monitoring' as const,
            label: 'Monitoramento do Firebase',
            icon: Database,
            badge: 0,
          },
          {
            id: 'reports' as const,
            label: 'Central de Denúncias',
            icon: FileWarning,
            badge: metrics.openReports,
          },
          { id: 'rides' as const, label: `Corridas (${rides.length})`, icon: Car, badge: 0 },
          { id: 'users' as const, label: `Usuários (${users.length})`, icon: Users, badge: 0 },
          { id: 'ratings' as const, label: `Avaliações (${ratings.length})`, icon: Star, badge: 0 },
          { id: 'push' as const, label: 'Push (Todos)', icon: BellRing, badge: 0 },
          { id: 'settings' as const, label: 'Tarifas e App', icon: Settings, badge: 0 },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`admin-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'pm-text-muted hover:opacity-90 pm-card border border-transparent hover:border-[var(--pm-border)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span
                  className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-500'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Corridas em andamento</p>
              <p className="font-mono text-2xl font-bold text-[#2563EB] dark:text-blue-400 tabular-nums mt-1">
                {metrics.active}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Corridas finalizadas</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1">
                {metrics.completedCount}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Volume transacionado</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1">
                {formatBRL(metrics.gmv)}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-5">
              <p className="text-xs pm-text-muted">Motoristas online / aguardando</p>
              <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {metrics.onlineDrivers} / {metrics.pendingDrivers} pend.
              </p>
            </div>
          </div>

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Corridas recentes</h2>
            {rides.length === 0 ? (
              <p className="text-sm pm-text-muted py-4">Nenhuma corrida registrada.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b pm-divider text-xs pm-text-muted">
                      <th className="py-2.5 pr-4 font-semibold">ID</th>
                      <th className="py-2.5 pr-4 font-semibold">Status</th>
                      <th className="py-2.5 pr-4 font-semibold">Passageiro</th>
                      <th className="py-2.5 pr-4 font-semibold">Motorista</th>
                      <th className="py-2.5 pr-4 font-semibold">Destino</th>
                      <th className="py-2.5 text-right font-semibold">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--pm-border)]">
                    {rides.slice(0, 8).map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4 font-mono text-xs pm-text-muted">
                          {r.id.slice(-6)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-xs">
                          {RIDE_STATUS_LABELS[r.status]}
                        </td>
                        <td className="py-3 pr-4 pm-text-muted">{r.passengerName}</td>
                        <td className="py-3 pr-4 pm-text-muted">{r.driverName || '—'}</td>
                        <td className="py-3 pr-4 pm-text-muted max-w-xs truncate">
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

      {/* TAB: DRIVER APPROVALS */}
      {tab === 'approvals' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-[#2563EB]" />
                Aprovação de Motoristas
              </h2>
              <p className="text-xs pm-text-muted mt-0.5">
                Confira dados do motorista e veículos cadastrados antes de liberar a operação. Aprovações disparam notificação interna e push via backend.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 pm-muted-well border rounded-xl">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'pending_approval', label: 'Aguardando' },
                  { id: 'correction_requested', label: 'Correção' },
                  { id: 'approved', label: 'Aprovados' },
                  { id: 'rejected', label: 'Rejeitados' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setApprovalFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    approvalFilter === f.id ? 'pm-subcard shadow-xs' : 'pm-text-muted'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {approvalFeedback && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300"
            >
              {approvalFeedback}
            </div>
          )}

          {filteredDriversForApproval.length === 0 ? (
            <p className="text-sm pm-text-muted py-8 text-center">
              Nenhum motorista encontrado neste filtro.
            </p>
          ) : (
            <div className="space-y-4">
              {filteredDriversForApproval.map((d) => {
                const status = normalizeDriverApprovalStatus(d.approvalStatus);
                const driverUser = users.find((u) => u.uid === d.uid);
                const driverVehicles = vehicles.filter((v) => v.driverId === d.uid);
                const noteVal = approvalNotesById[d.uid] ?? d.reviewNotes ?? '';

                return (
                  <div
                    key={d.uid}
                    data-testid={`approval-card-${d.uid}`}
                    className="p-4 sm:p-5 rounded-2xl pm-subcard border space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-bold">{d.name}</h3>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                              status === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : status === 'rejected'
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                  : status === 'correction_requested'
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                    : 'bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-300'
                            }`}
                          >
                            {DRIVER_APPROVAL_STATUS_LABELS[status]}
                          </span>
                        </div>
                        <p className="text-xs pm-text-muted">
                          E-mail: {driverUser?.email || 'Não informado'} · Telefone:{' '}
                          {driverUser?.phone || 'Não informado'}
                        </p>
                        <p className="text-[11px] pm-text-muted">
                          Cadastro enviado: {formatDateTimeBR(d.submittedAt || d.updatedAt)}
                          {d.reviewedAt
                            ? ` · Última decisão em ${formatDateTimeBR(d.reviewedAt)}${
                                d.reviewedByName ? ` por ${d.reviewedByName}` : ''
                              }`
                            : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono pm-text-muted">UID: {d.uid}</span>
                    </div>

                    {/* Registered Vehicles */}
                    <div className="space-y-2">
                      <p className="text-xs font-bold pm-text-muted">Veículos vinculados:</p>
                      {driverVehicles.length === 0 ? (
                        <p className="text-xs pm-text-muted italic">
                          {d.vehicleSummary || 'Nenhum veículo detalhado cadastrado ainda.'}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {driverVehicles.map((v) => (
                            <div
                              key={v.id}
                              className="p-3 rounded-xl pm-muted-well border text-xs space-y-0.5"
                            >
                              <p className="font-bold">
                                {VEHICLE_CATEGORY_LABELS[v.vehicleType || 'car']} · {v.brand}{' '}
                                {v.model}
                              </p>
                              <p className="pm-text-muted">
                                Cor: {v.color} · Ano: {v.year} · Placa:{' '}
                                <span className="font-mono font-bold text-[var(--pm-text)]">
                                  {v.plate}
                                </span>
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`approval-note-${d.uid}`}
                        className="block text-xs font-semibold pm-text-muted mb-1"
                      >
                        Observação administrativa (obrigatória ao solicitar correção)
                      </label>
                      <input
                        id={`approval-note-${d.uid}`}
                        type="text"
                        value={noteVal}
                        onChange={(e) =>
                          setApprovalNotesById((prev) => ({ ...prev, [d.uid]: e.target.value }))
                        }
                        placeholder="Ex: Confirmada placa e modelo / Informe a cor correta da moto..."
                        className="w-full min-h-[40px] px-3 rounded-xl border pm-input text-xs"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid={`approve-driver-${d.uid}`}
                        disabled={busyDriverId === d.uid || status === 'approved'}
                        onClick={() => handleDriverDecision(d, 'approved')}
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Aprovar cadastro
                      </button>
                      <button
                        type="button"
                        data-testid={`correction-driver-${d.uid}`}
                        disabled={busyDriverId === d.uid}
                        onClick={() => handleDriverDecision(d, 'correction_requested')}
                        className="min-h-[40px] px-4 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <AlertTriangle className="w-4 h-4" />
                        Solicitar correção
                      </button>
                      <button
                        type="button"
                        data-testid={`reject-driver-${d.uid}`}
                        disabled={busyDriverId === d.uid || status === 'rejected'}
                        onClick={() => handleDriverDecision(d, 'rejected')}
                        className="min-h-[40px] px-4 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-bold hover:bg-red-500/20 disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4" />
                        Rejeitar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: FINANCE & COMMISSIONS */}
      {tab === 'finance' && (
        <div className="space-y-6" data-testid="admin-finance-panel">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="pm-card border rounded-2xl p-4 sm:p-5">
              <p className="text-xs pm-text-muted">Volume bruto movimentado</p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-blue-600 dark:text-blue-400 tabular-nums mt-1">
                {formatCurrencyBRL(financeOverview.totals.grossTotal)}
              </p>
              <p className="text-[11px] pm-text-muted mt-1">
                {financeOverview.totals.ridesCount} corrida(s) concluída(s)
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-4 sm:p-5">
              <p className="text-xs pm-text-muted">
                Comissão total ({settings.commissionPercent ?? DEFAULT_COMMISSION_PERCENT}%)
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold tabular-nums mt-1">
                {formatCurrencyBRL(financeOverview.totals.commissionTotal)}
              </p>
              <p className="text-[11px] pm-text-muted mt-1">
                Líquido motoristas: {formatCurrencyBRL(financeOverview.totals.netTotal)}
              </p>
            </div>
            <div className="pm-card border rounded-2xl p-4 sm:p-5">
              <p className="text-xs pm-text-muted">Arrecadado (Pix confirmado)</p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {formatCurrencyBRL(financeOverview.totals.paidCommission)}
              </p>
              <p className="text-[11px] pm-text-muted mt-1">Repasses já quitados</p>
            </div>
            <div className="pm-card border rounded-2xl p-4 sm:p-5">
              <p className="text-xs pm-text-muted">A receber / Em conferência</p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-orange-600 dark:text-orange-400 tabular-nums mt-1">
                {formatCurrencyBRL(
                  financeOverview.totals.pendingCommission +
                    financeOverview.totals.awaitingConfirmationCommission
                )}
              </p>
              <p className="text-[11px] pm-text-muted mt-1">
                Em conferência: {formatCurrencyBRL(financeOverview.totals.awaitingConfirmationCommission)}
              </p>
            </div>
          </div>

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  Controle de comissões por motorista
                </h2>
                <p className="text-xs pm-text-muted mt-0.5">
                  Confira comprovantes Pix informados pelos motoristas antes de confirmar a quitação.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar financeiro por competência"
                  value={financeMonthFilter}
                  onChange={(e) => setFinanceMonthFilter(e.target.value)}
                  className="min-h-[38px] px-3 rounded-xl border pm-input text-xs font-semibold"
                >
                  <option value="ALL">Todas as competências</option>
                  {financeMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatCompetenceMonthLabelBR(m, false)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="admin-export-finance-csv"
                  onClick={handleExportFinanceCsv}
                  className="min-h-[38px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar CSV
                </button>
              </div>
            </div>

            {/* Status filter chips */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'awaiting', label: 'Aguardando confirmação' },
                  { id: 'pending', label: 'Com pendência' },
                  { id: 'settled', label: 'Em dia' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFinanceDriverFilter(f.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border transition ${
                    financeDriverFilter === f.id
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'pm-subcard pm-text-muted'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {financeFeedback && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                {financeFeedback}
              </div>
            )}

            {filteredFinanceDrivers.length === 0 ? (
              <p className="text-xs pm-text-muted py-8 text-center">
                Nenhum motorista encontrado para este filtro financeiro.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredFinanceDrivers.map((d) => {
                  const hasAwaiting = d.awaitingConfirmationCommission > 0;
                  const hasPending = d.pendingCommission > 0;
                  return (
                    <div
                      key={d.driverId}
                      data-testid={`admin-finance-driver-${d.driverId}`}
                      className="pm-subcard border rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm">{d.driverName}</span>
                          <span className="text-[11px] pm-text-muted font-mono">
                            {d.completedRidesCount} corrida(s)
                          </span>
                          {hasAwaiting && (
                            <span className="px-2 py-0.5 rounded-md bg-blue-500/12 text-blue-600 dark:text-blue-400 border border-blue-500/30 text-[10px] font-semibold">
                              Pix informado · Conferir
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs pm-text-muted font-mono tabular-nums">
                          <span>Bruto: {formatCurrencyBRL(d.grossTotal)}</span>
                          <span>Comissão: {formatCurrencyBRL(d.commissionTotal)}</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Pago: {formatCurrencyBRL(d.paidCommission)}
                          </span>
                          <span className="text-blue-600 dark:text-blue-400">
                            Aguard. conf.: {formatCurrencyBRL(d.awaitingConfirmationCommission)}
                          </span>
                          <span className="text-orange-600 dark:text-orange-400 font-bold">
                            Pendente: {formatCurrencyBRL(d.pendingCommission)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {hasAwaiting && (
                          <button
                            type="button"
                            data-testid={`admin-confirm-pix-${d.driverId}`}
                            disabled={busyFinanceDriverId === d.driverId}
                            onClick={() =>
                              handleConfirmDriverPix(d.driverId, d.driverName, 'awaiting')
                            }
                            className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Check className="w-4 h-4" />
                            Confirmar Pix recebido ({formatCurrencyBRL(d.awaitingConfirmationCommission)})
                          </button>
                        )}
                        {!hasAwaiting && hasPending && (
                          <button
                            type="button"
                            data-testid={`admin-confirm-pending-pix-${d.driverId}`}
                            disabled={busyFinanceDriverId === d.driverId}
                            onClick={() =>
                              handleConfirmDriverPix(d.driverId, d.driverName, 'all_unpaid')
                            }
                            className="min-h-[40px] px-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Quitar pendente ({formatCurrencyBRL(d.pendingCommission)})
                          </button>
                        )}
                        {!hasAwaiting && !hasPending && d.commissionTotal > 0 && (
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-4 h-4" />
                            Quitado
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Commission Ledger Table for Admin */}
          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-3">
            <h3 className="font-display text-base font-bold">
              Lançamentos recentes de comissões ({commissions.length})
            </h3>
            {/* Mobile Stacked Cards */}
            <div className="sm:hidden space-y-2.5">
              {commissions.slice(0, 15).map((rec) => (
                <div key={rec.id} className="pm-subcard rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{rec.driverName}</p>
                      <p className="text-[11px] pm-text-muted">
                        {new Date(rec.rideCompletedAt).toLocaleDateString('pt-BR')} · {rec.competenceMonth}
                      </p>
                    </div>
                    <span className="font-semibold text-[11px] shrink-0">
                      {COMMISSION_STATUS_LABELS[rec.status]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t pm-divider text-[11px]">
                    <span className="pm-text-muted">
                      Bruto: <strong className="font-mono">{formatCurrencyBRL(rec.grossAmount)}</strong>
                    </span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                      Comissão: {formatCurrencyBRL(rec.commissionAmount)}
                    </span>
                  </div>
                  {rec.driverPaymentNote && (
                    <p className="text-[11px] pm-text-muted truncate">Obs.: {rec.driverPaymentNote}</p>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Ledger Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b pm-divider pm-text-muted text-[11px]">
                    <th className="py-2 pr-3 font-semibold">Data</th>
                    <th className="py-2 pr-3 font-semibold">Motorista</th>
                    <th className="py-2 pr-3 font-semibold">Competência</th>
                    <th className="py-2 pr-3 font-semibold text-right">Bruto</th>
                    <th className="py-2 pr-3 font-semibold text-right">Comissão</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Obs. motorista</th>
                  </tr>
                </thead>
                <tbody className="divide-y pm-divider">
                  {commissions.slice(0, 15).map((rec) => (
                    <tr key={rec.id}>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {new Date(rec.rideCompletedAt).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-2 pr-3 font-medium">{rec.driverName}</td>
                      <td className="py-2 pr-3 font-mono">{rec.competenceMonth}</td>
                      <td className="py-2 pr-3 text-right font-mono">
                        {formatCurrencyBRL(rec.grossAmount)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                        {formatCurrencyBRL(rec.commissionAmount)}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span className="font-semibold">
                          {COMMISSION_STATUS_LABELS[rec.status]}
                        </span>
                      </td>
                      <td className="py-2 text-[11px] pm-text-muted max-w-[180px] truncate">
                        {rec.driverPaymentNote || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: FIREBASE MONITORING */}
      {tab === 'monitoring' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6">
          <FirebaseMonitoringPanel
            mode={envMode}
            sandboxCounts={sandboxCollectionCounts}
            rides={rides}
            liveTrackings={liveTrackings}
          />
        </section>
      )}

      {/* TAB: REPORTS & MODERATION */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2">
                  <FileWarning className="w-5 h-5 text-red-500" />
                  Central de Denúncias
                </h2>
                <p className="text-xs pm-text-muted mt-0.5">
                  Nenhuma conta é bloqueada automaticamente ao receber denúncia. Analise evidências, históricos e aplique medidas auditadas.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar denúncias por categoria"
                  value={reportCategoryFilter}
                  onChange={(e) =>
                    setReportCategoryFilter(e.target.value as ReportCategory | 'all')
                  }
                  className="min-h-[38px] px-3 rounded-xl border pm-input text-xs font-semibold"
                >
                  <option value="all">Todas as categorias</option>
                  {(Object.keys(REPORT_CATEGORY_LABELS) as ReportCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {REPORT_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar denúncias por status"
                  value={reportStatusFilter}
                  onChange={(e) => setReportStatusFilter(e.target.value as ReportStatus | 'all')}
                  className="min-h-[38px] px-3 rounded-xl border pm-input text-xs font-semibold"
                >
                  <option value="all">Todos os status</option>
                  {(Object.keys(REPORT_STATUS_LABELS) as ReportStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {REPORT_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {reportFeedback && (
              <div
                role="status"
                className={`p-3.5 rounded-2xl border text-xs ${
                  reportFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
                }`}
              >
                {reportFeedback.text}
              </div>
            )}

            {filteredReports.length === 0 ? (
              <p className="text-sm pm-text-muted py-8 text-center">
                Nenhuma denúncia encontrada para os filtros selecionados.
              </p>
            ) : (
              <div className="space-y-4">
                {filteredReports.map((rep) => {
                  const relatedRide = rides.find((r) => r.id === rep.rideId);
                  const reportedProfile = users.find((u) => u.uid === rep.reportedUserId);
                  const priorCount = reports.filter(
                    (other) => other.reportedUserId === rep.reportedUserId && other.id !== rep.id
                  ).length;
                  const notesVal = reportNotesById[rep.id] ?? rep.adminNotes ?? '';

                  return (
                    <div
                      key={rep.id}
                      data-testid={`admin-report-card-${rep.id}`}
                      className="p-4 sm:p-5 rounded-2xl pm-subcard border space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-red-500/15 text-red-600 dark:text-red-300">
                              {REPORT_CATEGORY_LABELS[rep.category]}
                            </span>
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-md pm-card border">
                              {REPORT_STATUS_LABELS[rep.status]}
                            </span>
                            <span className="text-[11px] font-mono pm-text-muted">
                              #{rep.id.slice(-6)} · Corrida #{rep.rideId.slice(-6)}
                            </span>
                          </div>
                          <p className="text-xs pm-text-muted">
                            Denunciante:{' '}
                            <strong className="text-[var(--pm-text)]">{rep.reporterName}</strong> (
                            {rep.reporterRole === 'driver' ? 'Motorista' : 'Passageiro'}) →
                            Denunciado:{' '}
                            <strong className="text-[var(--pm-text)]">
                              {rep.reportedUserName}
                            </strong>{' '}
                            ({rep.reportedUserRole === 'driver' ? 'Motorista' : 'Passageiro'})
                          </p>
                          <p className="text-[11px] pm-text-muted">
                            Registrada em {formatDateTimeBR(rep.createdAt)} · Histórico de envolvidos:{' '}
                            {priorCount} denúncia(s) anterior(es) contra este usuário · Situação atual da conta:{' '}
                            <strong>
                              {USER_MODERATION_STATUS_LABELS[
                                reportedProfile?.moderationStatus || 'active'
                              ] || 'Regular'}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl pm-muted-well border text-xs space-y-2">
                        <p className="text-[var(--pm-text)] leading-relaxed">{rep.description}</p>
                        {rep.evidenceText && (
                          <p className="pm-text-muted">
                            <strong>Evidência textual:</strong> {rep.evidenceText}
                          </p>
                        )}
                        {rep.evidenceDataUrl && (
                          <div className="pt-1">
                            <p className="text-[11px] font-semibold pm-text-muted mb-1">
                              Evidência anexada:
                            </p>
                            <img
                              src={rep.evidenceDataUrl}
                              alt="Evidência anexada na denúncia"
                              className="max-h-48 rounded-xl border object-contain"
                            />
                          </div>
                        )}
                        {relatedRide && (
                          <p className="pm-text-muted pt-1 border-t pm-divider">
                            <strong>Corrida:</strong> {relatedRide.origin.address} →{' '}
                            {relatedRide.destination.address} ({RIDE_STATUS_LABELS[relatedRide.status]} ·{' '}
                            {formatBRL(relatedRide.finalPrice ?? relatedRide.estimatedPrice)})
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`rep-notes-${rep.id}`}
                          className="block text-xs font-semibold pm-text-muted mb-1"
                        >
                          Observações internas da análise
                        </label>
                        <textarea
                          id={`rep-notes-${rep.id}`}
                          rows={2}
                          value={notesVal}
                          onChange={(e) =>
                            setReportNotesById((prev) => ({ ...prev, [rep.id]: e.target.value }))
                          }
                          placeholder="Registre conclusões e contatos realizados pela moderação..."
                          className="w-full p-2.5 rounded-xl border pm-input text-xs resize-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyReportId === rep.id}
                          onClick={() => handleReportStatusChange(rep, 'in_review')}
                          className="min-h-[36px] px-3 rounded-xl pm-card border text-xs font-semibold hover:opacity-85"
                        >
                          Em análise
                        </button>
                        <button
                          type="button"
                          disabled={busyReportId === rep.id}
                          onClick={() => handleReportStatusChange(rep, 'upheld')}
                          className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                        >
                          Procedente
                        </button>
                        <button
                          type="button"
                          disabled={busyReportId === rep.id}
                          onClick={() => handleReportStatusChange(rep, 'dismissed')}
                          className="min-h-[36px] px-3 rounded-xl pm-card border text-xs font-semibold hover:opacity-85"
                        >
                          Improcedente
                        </button>
                        <button
                          type="button"
                          disabled={busyReportId === rep.id}
                          onClick={() => handleReportStatusChange(rep, 'archived')}
                          className="min-h-[36px] px-3 rounded-xl pm-card border text-xs font-semibold flex items-center gap-1 hover:opacity-85"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Arquivar
                        </button>
                        <button
                          type="button"
                          data-testid={`open-penalty-modal-${rep.id}`}
                          onClick={() =>
                            openPenaltyModal({
                              targetUserId: rep.reportedUserId,
                              targetUserName: rep.reportedUserName,
                              targetRole: rep.reportedUserRole,
                              relatedReportId: rep.id,
                            })
                          }
                          className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 ml-auto"
                        >
                          Aplicar medida administrativa
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Admin Audit Trail */}
          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#2563EB]" />
              Trilha de auditoria de decisões administrativas
            </h3>
            {auditLogs.length === 0 ? (
              <p className="text-xs pm-text-muted py-4 text-center">
                Nenhuma decisão registrada ainda nesta trilha.
              </p>
            ) : (
              <div className="divide-y divide-[var(--pm-border)]">
                {auditLogs.slice(0, 30).map((log) => (
                  <div key={log.id} className="py-3 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[var(--pm-text)]">{log.summary}</span>
                      <span className="font-mono text-[11px] pm-text-muted">
                        {formatDateTimeBR(log.createdAt)}
                      </span>
                    </div>
                    {log.details && <p className="pm-text-muted">{log.details}</p>}
                    <p className="text-[11px] pm-text-muted">
                      Responsável: {log.adminEmail} · Alvo: {log.targetUserName || log.targetUserId}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* RIDES */}
      {tab === 'rides' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">
              Monitoramento de corridas e cancelamentos
            </h2>
            <div className="flex items-center gap-1 p-1 pm-muted-well border rounded-xl overflow-x-auto">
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
                      ? 'pm-subcard shadow-xs'
                      : 'pm-text-muted hover:opacity-90'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--pm-border)]">
            {filteredRides.map((r) => (
              <div
                key={r.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <p className="text-xs pm-text-muted">
                    <strong className="text-[var(--pm-text)]">{RIDE_STATUS_LABELS[r.status]}</strong>{' '}
                    · {formatDateTimeBR(r.createdAt)} ·{' '}
                    {r.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'}
                  </p>
                  <p className="text-sm font-semibold">
                    {r.origin.address} → {r.destination.address}
                  </p>
                  <p className="text-xs pm-text-muted">
                    Passageiro: {r.passengerName} · Motorista: {r.driverName || 'Aguardando'}
                  </p>
                  {r.cancelReason && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      Cancelado por {r.cancelledBy}: {r.cancelReason}
                    </p>
                  )}
                </div>
                <span className="font-mono text-base font-bold tabular-nums">
                  {formatBRL(r.finalPrice ?? r.estimatedPrice)}
                </span>
              </div>
            ))}
            {filteredRides.length === 0 && (
              <p className="text-sm pm-text-muted py-8 text-center">
                Nenhuma corrida encontrada para este filtro.
              </p>
            )}
          </div>
        </section>
      )}

      {/* USERS & DRIVERS */}
      {tab === 'users' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Usuários e motoristas cadastrados</h2>
          <div className="divide-y divide-[var(--pm-border)]">
            {users.map((u) => (
              <div
                key={u.uid}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-bold">
                    {u.name}{' '}
                    <span className="text-xs font-normal pm-text-muted">
                      ·{' '}
                      {u.role === 'driver'
                        ? 'Motorista'
                        : u.role === 'admin'
                          ? 'Administrador'
                          : 'Passageiro'}
                    </span>
                  </p>
                  <p className="text-xs pm-text-muted">
                    {u.email} · {u.phone}
                  </p>
                  <p className="text-[11px] pm-text-muted">
                    Status:{' '}
                    {USER_MODERATION_STATUS_LABELS[u.moderationStatus || (u.active ? 'active' : 'suspended')]} ·
                    Cadastro em {formatDateTimeBR(u.createdAt)}
                  </p>
                </div>
                {u.role !== 'admin' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openPenaltyModal({
                          targetUserId: u.uid,
                          targetUserName: u.name,
                          targetRole: u.role,
                          defaultType: u.active ? 'warning' : 'reactivate',
                        })
                      }
                      className="min-h-[38px] px-3.5 rounded-xl border pm-subcard text-xs font-semibold flex items-center gap-1.5 hover:opacity-85"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Moderação
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleUserActive(u.uid, !u.active)}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        u.active
                          ? 'border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300 hover:bg-red-500/15'
                          : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                      }`}
                    >
                      {u.active ? (
                        <Ban className="w-3.5 h-3.5" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {u.active ? 'Bloquear conta' : 'Reativar conta'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* RATINGS */}
      {tab === 'ratings' && (
        <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Avaliações de corridas (bidirecionais)</h2>
          {ratings.length === 0 ? (
            <p className="text-sm pm-text-muted py-8 text-center">Nenhuma avaliação registrada.</p>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {ratings.map((r) => (
                <div key={r.id} className="py-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold flex items-center gap-1">
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                        {r.score.toFixed(1)}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md pm-subcard border">
                        {r.raterRole === 'driver'
                          ? 'Motorista → Passageiro'
                          : 'Passageiro → Motorista'}
                      </span>
                    </div>
                    <span className="text-xs pm-text-muted">{formatDateTimeBR(r.createdAt)}</span>
                  </div>
                  <p className="text-sm pm-text-muted">
                    {r.comment || 'Sem comentário adicional.'}
                  </p>
                  <p className="text-[11px] font-mono pm-text-muted">Corrida: {r.rideId}</p>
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
            className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold">Enviar Notificação Push</h2>
                <p className="text-xs pm-text-muted">
                  Disparo imediato de alertas para todos os aparelhos ativos.
                </p>
              </div>
            </div>

            {pushResult && (
              <div
                role="status"
                className={`p-3 rounded-xl text-xs border ${
                  pushResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
                }`}
              >
                {pushResult.text}
              </div>
            )}

            <div>
              <label htmlFor="push-audience" className="block text-xs font-semibold pm-text-muted mb-1">
                Público destinatário
              </label>
              <select
                id="push-audience"
                value={pushAudience}
                onChange={(e) => setPushAudience(e.target.value as PushTargetAudience)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-medium"
              >
                <option value="all">Todos os usuários inscritos (Passageiros + Motoristas)</option>
                <option value="passenger">Apenas Passageiros</option>
                <option value="driver">Todos os Motoristas</option>
                <option value="online_drivers">Apenas Motoristas Online agora</option>
              </select>
            </div>

            <div>
              <label htmlFor="push-title" className="block text-xs font-semibold pm-text-muted mb-1">
                Título da notificação
              </label>
              <input
                id="push-title"
                type="text"
                maxLength={100}
                value={pushTitle}
                onChange={(e) => setPushTitle(e.target.value)}
                placeholder="Ex.: PiraMobi ativo em Pirapemas!"
                className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="push-body" className="block text-xs font-semibold pm-text-muted mb-1">
                Mensagem
              </label>
              <textarea
                id="push-body"
                rows={3}
                maxLength={320}
                value={pushBody}
                onChange={(e) => setPushBody(e.target.value)}
                placeholder="Digite o aviso que aparecerá na tela do celular dos usuários..."
                className="w-full p-3.5 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold pm-text-muted">Modelos rápidos:</p>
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
                    className="px-2.5 py-1.5 rounded-lg border pm-subcard text-[11px] font-semibold hover:opacity-90 transition-opacity"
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

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Fluxo automático de alertas no app</h2>
            <p className="text-xs pm-text-muted leading-relaxed">
              Além dos comunicados manuais acima, o PiraMobi dispara notificações push automaticamente pelo backend via OneSignal:
            </p>
            <div className="space-y-2.5 text-xs">
              {[
                {
                  event: 'Aprovação de motorista',
                  target: 'Motorista recém-aprovado',
                  desc: 'Disparado pelo backend com chave idempotente assim que o administrador aprova o cadastro.',
                },
                {
                  event: 'Nova corrida solicitada',
                  target: 'Motoristas online da categoria',
                  desc: 'Disparado quando o passageiro confirma origem, destino e categoria (Carro ou Moto).',
                },
                {
                  event: 'Motorista muito próximo / Chegou no embarque',
                  target: 'Passageiro da corrida',
                  desc: 'Disparado automaticamente por GPS quando o motorista entra no raio configurado.',
                },
                {
                  event: 'Corrida iniciada / Finalizada',
                  target: 'Passageiro da corrida',
                  desc: 'Confirma início e conclusão com resumo temporário de pagamento na tela inicial.',
                },
              ].map((item) => (
                <div key={item.event} className="p-3 rounded-xl pm-subcard border space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{item.event}</span>
                    <span className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                      {item.target}
                    </span>
                  </div>
                  <p className="pm-text-muted">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SETTINGS & GPS TRACKING PARAMETERS */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold">
              Configuração de tarifas, expiração e GPS
            </h2>
            {savedNotice && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                {savedNotice}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="s-base" className="block text-xs font-semibold pm-text-muted mb-1">
                  Tarifa base (R$)
                </label>
                <input
                  id="s-base"
                  type="number"
                  step="0.1"
                  min="0"
                  value={baseFare}
                  onChange={(e) => setBaseFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-km" className="block text-xs font-semibold pm-text-muted mb-1">
                  Preço por km (R$)
                </label>
                <input
                  id="s-km"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricePerKm}
                  onChange={(e) => setPricePerKm(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-per-min" className="block text-xs font-semibold pm-text-muted mb-1">
                  Preço por minuto (R$)
                </label>
                <input
                  id="s-per-min"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricePerMinute}
                  onChange={(e) => setPricePerMinute(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-extra-pax"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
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
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-min" className="block text-xs font-semibold pm-text-muted mb-1">
                  Tarifa mínima (R$)
                </label>
                <input
                  id="s-min"
                  type="number"
                  step="0.5"
                  min="0"
                  value={minimumFare}
                  onChange={(e) => setMinimumFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-exp" className="block text-xs font-semibold pm-text-muted mb-1">
                  Cancelamento sem aceite (seg)
                </label>
                <input
                  id="s-exp"
                  type="number"
                  min="15"
                  max="300"
                  value={expirationSec}
                  onChange={(e) => setExpirationSec(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
                <p className="text-[11px] pm-text-muted mt-1">Padrão: 120s (2 minutos)</p>
              </div>
              <div>
                <label htmlFor="s-rad" className="block text-xs font-semibold pm-text-muted mb-1">
                  Raio de busca (km)
                </label>
                <input
                  id="s-rad"
                  type="number"
                  min="1"
                  max="100"
                  value={searchRadius}
                  onChange={(e) => setSearchRadius(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-moto-base"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Tarifa base Moto (R$)
                </label>
                <input
                  id="s-moto-base"
                  type="number"
                  step="0.1"
                  min="0"
                  value={motoBaseFare}
                  onChange={(e) => setMotoBaseFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-moto-km"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Preço/km Moto (R$)
                </label>
                <input
                  id="s-moto-km"
                  type="number"
                  step="0.01"
                  min="0"
                  value={motoPricePerKm}
                  onChange={(e) => setMotoPricePerKm(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-moto-min-time"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Preço/min Moto (R$)
                </label>
                <input
                  id="s-moto-min-time"
                  type="number"
                  step="0.01"
                  min="0"
                  value={motoPricePerMinute}
                  onChange={(e) => setMotoPricePerMinute(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-moto-min"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Tarifa mínima Moto (R$)
                </label>
                <input
                  id="s-moto-min"
                  type="number"
                  step="0.5"
                  min="0"
                  value={motoMinimumFare}
                  onChange={(e) => setMotoMinimumFare(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-prox-m"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Raio alerta &quot;muito próximo&quot; (m)
                </label>
                <input
                  id="s-prox-m"
                  type="number"
                  min="150"
                  max="3000"
                  value={proximityAlertMeters}
                  onChange={(e) => setProximityAlertMeters(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-arr-m"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Raio chegada automática (m)
                </label>
                <input
                  id="s-arr-m"
                  type="number"
                  min="20"
                  max="400"
                  value={arrivalRadiusMeters}
                  onChange={(e) => setArrivalRadiusMeters(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-acc"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Precisão máxima GPS aceita (m)
                </label>
                <input
                  id="s-gps-acc"
                  type="number"
                  min="15"
                  max="500"
                  value={maxGpsAccuracyMeters}
                  onChange={(e) => setMaxGpsAccuracyMeters(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-dist-sec"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Intervalo GPS distante (seg)
                </label>
                <input
                  id="s-gps-dist-sec"
                  type="number"
                  min="10"
                  max="30"
                  value={distantUpdateIntervalSeconds}
                  onChange={(e) => setDistantUpdateIntervalSeconds(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-near-sec"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Intervalo GPS próximo (seg)
                </label>
                <input
                  id="s-gps-near-sec"
                  type="number"
                  min="5"
                  max="12"
                  value={nearUpdateIntervalSeconds}
                  onChange={(e) => setNearUpdateIntervalSeconds(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-trip-sec"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Intervalo GPS em corrida (seg)
                </label>
                <input
                  id="s-gps-trip-sec"
                  type="number"
                  min="10"
                  max="30"
                  value={inProgressUpdateIntervalSeconds}
                  onChange={(e) => setInProgressUpdateIntervalSeconds(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-min-disp"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Deslocamento mínimo para gravar (m)
                </label>
                <input
                  id="s-gps-min-disp"
                  type="number"
                  min="5"
                  max="200"
                  value={minDisplacementMeters}
                  onChange={(e) => setMinDisplacementMeters(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-consec"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Leituras seguidas p/ chegada
                </label>
                <input
                  id="s-gps-consec"
                  type="number"
                  min="1"
                  max="5"
                  value={arrivalConsecutiveReadings}
                  onChange={(e) => setArrivalConsecutiveReadings(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-gps-stale"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Alerta sinal GPS antigo (seg)
                </label>
                <input
                  id="s-gps-stale"
                  type="number"
                  min="20"
                  max="300"
                  value={staleLocationThresholdSeconds}
                  onChange={(e) => setStaleLocationThresholdSeconds(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-commission-pct"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Comissão do PiraMobi (%)
                </label>
                <input
                  id="s-commission-pct"
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  value={commissionPercent}
                  onChange={(e) => setCommissionPercent(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="s-company-pix-receiver"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Nome do recebedor (Pix PiraMobi)
                </label>
                <input
                  id="s-company-pix-receiver"
                  type="text"
                  maxLength={100}
                  value={companyPixReceiverName}
                  onChange={(e) => setCompanyPixReceiverName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm"
                />
              </div>
              <div className="col-span-2">
                <label
                  htmlFor="s-company-pix-key"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Chave Pix oficial do PiraMobi (recebimento de comissões)
                </label>
                <input
                  id="s-company-pix-key"
                  type="text"
                  maxLength={140}
                  value={companyPixKey}
                  onChange={(e) => setCompanyPixKey(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>
              <div className="col-span-2">
                <label
                  htmlFor="s-maintenance-message"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Mensagem exibida aos usuários durante a Manutenção / Atualização
                </label>
                <textarea
                  id="s-maintenance-message"
                  rows={2}
                  maxLength={300}
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  placeholder={DEFAULT_MAINTENANCE_MESSAGE}
                  className="w-full p-3 rounded-xl border pm-input text-sm resize-none"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl pm-subcard border text-xs pm-text-muted space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[var(--pm-text)]">
                  Simulação automática com estes valores:
                </p>
                <button
                  type="button"
                  onClick={handleApplyRegionalTariffDefaults}
                  className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-[#2563EB]/10 transition-colors"
                >
                  Restaurar tabela padrão
                </button>
              </div>
              {(() => {
                const draftTariff = {
                  baseFare: Number(baseFare) || 0,
                  pricePerKm: Number(pricePerKm) || 0,
                  pricePerMinute: Number(pricePerMinute) || 0,
                  extraPassengerFeePercent: Number(extraPassengerFeePercent) || 0,
                  minimumFare: Number(minimumFare) || 0,
                  motoBaseFare: Number(motoBaseFare) || 0,
                  motoPricePerKm: Number(motoPricePerKm) || 0,
                  motoPricePerMinute: Number(motoPricePerMinute) || 0,
                  motoMinimumFare: Number(motoMinimumFare) || 0,
                };
                const sampleOtherCities = ['Codó - MA', 'Bacabal - MA', 'Chapadinha - MA']
                  .map((name) => MARANHAO_DESTINATIONS.find((c) => c.address === name))
                  .filter((c): c is NonNullable<typeof c> => Boolean(c));

                return (
                  <div className="space-y-2">
                    <p className="tabular-nums">
                      Corrida local 2 km (Carro 1 pessoa):{' '}
                      <strong className="text-[var(--pm-text)]">
                        {formatBRL(calculateEstimatedFare(2, draftTariff, 6, 1, 'car'))}
                      </strong>{' '}
                      · (Mototáxi 2 km):{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        {formatBRL(calculateEstimatedFare(2, draftTariff, 6, 1, 'moto'))}
                      </strong>
                    </p>
                    <div className="pt-1.5 border-t border-black/10 dark:border-white/10 space-y-1">
                      <p className="font-semibold text-[var(--pm-text)]">
                        Tabela Regional (saindo de Pirapemas - MA):
                      </p>
                      {REGIONAL_INTERCITY_TARIFFS.map((city) => {
                        const km = calculateHaversineKm(DEFAULT_CITY_CENTER, city);
                        const min = estimateDurationMinutesFromKm(km);
                        const ctx = { origin: DEFAULT_CITY_CENTER, destination: city };
                        const car1 = calculateEstimatedFare(km, draftTariff, min, 1, 'car', ctx);
                        const car4 = calculateEstimatedFare(km, draftTariff, min, 4, 'car', ctx);
                        const moto = calculateEstimatedFare(km, draftTariff, min, 1, 'moto', ctx);
                        return (
                          <div
                            key={city.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums"
                          >
                            <span className="font-medium text-[var(--pm-text)]">{city.label}</span>
                            <span>
                              Carro 1p <strong>{formatBRL(car1)}</strong> · 4p{' '}
                              <strong>{formatBRL(car4)}</strong> ({formatBRL(car4 / 4)}/p) · Moto{' '}
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {formatBRL(moto)}
                              </strong>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-1.5 border-t border-black/10 dark:border-white/10 space-y-1">
                      <p className="font-semibold text-[var(--pm-text)]">
                        Outras cidades distantes (cálculo por km + min):
                      </p>
                      {sampleOtherCities.map((city) => {
                        const km = calculateHaversineKm(DEFAULT_CITY_CENTER, city);
                        const min = estimateDurationMinutesFromKm(km);
                        const car1 = calculateEstimatedFare(km, draftTariff, min, 1, 'car');
                        const car4 = calculateEstimatedFare(km, draftTariff, min, 4, 'car');
                        const moto = calculateEstimatedFare(km, draftTariff, min, 1, 'moto');
                        return (
                          <div
                            key={city.address}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums"
                          >
                            <span className="font-medium text-[var(--pm-text)]">
                              {city.address} (~{km.toFixed(0)} km)
                            </span>
                            <span>
                              Carro 1p <strong>{formatBRL(car1)}</strong> · 4p{' '}
                              <strong>{formatBRL(car4)}</strong> ({formatBRL(car4 / 4)}/p) · Moto{' '}
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {formatBRL(moto)}
                              </strong>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8]"
            >
              Salvar configurações
            </button>
          </form>

          <section className="pm-card border rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#2563EB] dark:text-blue-400" />
              <h2 className="font-display text-lg font-bold">Operação e Regras do Aplicativo</h2>
            </div>
            <div className="space-y-3 text-xs pm-text-muted leading-relaxed">
              <p>
                <strong className="text-[var(--pm-text)]">Aprovação obrigatória:</strong> todo novo motorista ou mototaxista entra como pendente até aprovação expressa nesta central administrativa.
              </p>
              <p>
                <strong className="text-[var(--pm-text)]">Detecção automática por GPS:</strong> o acompanhamento de aproximação e chegada ao embarque usa coordenadas reais com filtro de precisão ({maxGpsAccuracyMeters} m) e rotas OSRM.
              </p>
              <p>
                <strong className="text-[var(--pm-text)]">Distribuição Android:</strong> aplicativo empacotado via Median.co com OneSignal nativo; hospedagem web em Cloudflare Pages + backend Firebase.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* Moderation Penalty Modal */}
      {penaltyDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Aplicar medida administrativa"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="pm-card border rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div>
              <h3 className="font-display text-lg font-bold">Medida administrativa</h3>
              <p className="text-xs pm-text-muted mt-0.5">
                Conta alvo: <strong>{penaltyDraft.targetUserName}</strong> (
                {penaltyDraft.targetRole === 'driver' ? 'Motorista' : 'Passageiro'})
              </p>
            </div>

            {penaltyError && (
              <p
                role="alert"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
              >
                {penaltyError}
              </p>
            )}

            <div>
              <label htmlFor="penalty-type" className="block text-xs font-bold mb-1">
                Tipo de medida
              </label>
              <select
                id="penalty-type"
                value={penaltyDraft.penaltyType}
                onChange={(e) => {
                  setPermanentBanConfirmOpen(false);
                  setPenaltyDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          penaltyType: e.target.value as ModerationPenaltyType | 'reactivate',
                        }
                      : null
                  );
                }}
                className="w-full min-h-[44px] px-3 rounded-2xl border pm-input text-sm"
              >
                {(Object.keys(PENALTY_TYPE_LABELS) as ModerationPenaltyType[]).map((type) => (
                  <option key={type} value={type}>
                    {PENALTY_TYPE_LABELS[type]}
                  </option>
                ))}
                <option value="reactivate">Reativar conta (remover restrição)</option>
              </select>
            </div>

            {(penaltyDraft.penaltyType === 'temporary_block' ||
              penaltyDraft.penaltyType === 'suspension') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="penalty-starts-at" className="block text-xs font-bold mb-1">
                    Início
                  </label>
                  <input
                    id="penalty-starts-at"
                    type="datetime-local"
                    value={penaltyDraft.startsAt}
                    onChange={(e) =>
                      setPenaltyDraft((prev) =>
                        prev ? { ...prev, startsAt: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border pm-input text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="penalty-ends-at" className="block text-xs font-bold mb-1">
                    Término
                  </label>
                  <input
                    id="penalty-ends-at"
                    type="datetime-local"
                    value={penaltyDraft.endsAt}
                    onChange={(e) =>
                      setPenaltyDraft((prev) =>
                        prev ? { ...prev, endsAt: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border pm-input text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="penalty-reason" className="block text-xs font-bold mb-1">
                Motivo e justificativa (registrado na auditoria)
              </label>
              <textarea
                id="penalty-reason"
                rows={3}
                value={penaltyDraft.reason}
                onChange={(e) =>
                  setPenaltyDraft((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                }
                placeholder="Descreva a decisão administrativa e a justificativa..."
                className="w-full p-3 rounded-2xl border pm-input text-sm resize-none"
              />
            </div>

            {permanentBanConfirmOpen && penaltyDraft.penaltyType === 'permanent_ban' && (
              <div
                data-testid="permanent-ban-confirm-box"
                className="p-3.5 rounded-2xl bg-red-500/15 border border-red-500/40 text-xs space-y-2"
              >
                <p className="font-bold text-red-600 dark:text-red-300">
                  Confirmação adicional obrigatória — Banimento definitivo
                </p>
                <p className="pm-text-muted">
                  Esta medida bloqueia permanentemente o acesso operacional de{' '}
                  <strong>{penaltyDraft.targetUserName}</strong>, preservando históricos e auditoria.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    data-testid="confirm-permanent-ban-btn"
                    disabled={applyingPenalty}
                    onClick={() => submitPenalty(true)}
                    className="flex-1 min-h-[40px] rounded-xl bg-red-600 text-white font-bold hover:bg-red-700"
                  >
                    Confirmar banimento definitivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPermanentBanConfirmOpen(false)}
                    className="px-3 min-h-[40px] rounded-xl pm-card border font-semibold"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            )}

            {!permanentBanConfirmOpen && (
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={applyingPenalty}
                  onClick={() => submitPenalty(false)}
                  className="flex-1 min-h-[44px] rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {applyingPenalty ? 'Aplicando...' : 'Aplicar decisão'}
                </button>
                <button
                  type="button"
                  onClick={() => setPenaltyDraft(null)}
                  className="px-4 min-h-[44px] rounded-2xl pm-subcard border text-xs font-bold"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
