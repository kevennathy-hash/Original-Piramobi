import React from 'react';
import type { SeatStatus, VehicleCategory } from '../types';
import {
  getVehicleSeatMapSpec,
  type SeatVisualState,
} from '../utils/scheduledSeats';

interface VehicleSeatMapProps {
  vehicleType?: VehicleCategory | string | null;
  totalSeats: number;
  seatStatuses: Record<string, SeatStatus>;
  selectedSeats?: number[];
  activeSeatNumber?: number | null;
  mode: 'passenger' | 'driver' | 'driver_config';
  onToggleSeat?: (seatNumber: number) => void;
  onInspectSeat?: (seatNumber: number) => void;
  onToggleDriverSeatBlock?: (seatNumber: number) => void;
  disableSeatBlocking?: boolean;
  blockingSeatNumber?: number | null;
  disabled?: boolean;
}

const SEAT_VISUAL_CLASSES: Record<
  SeatVisualState,
  {
    container: string;
    bar: string;
    sublabel: string;
    labelText: string;
  }
> = {
  available: {
    container:
      'bg-[#DCFCE7] border-[#16A34A] text-[#14532D] hover:bg-[#BBF7D0] shadow-xs',
    bar: 'bg-[#16A34A]/45',
    sublabel: 'Disponível',
    labelText: 'Disponível',
  },
  selected: {
    container:
      'bg-[#2563EB] border-[#1D4ED8] text-white ring-2 ring-[#60A5FA]/70 shadow-md',
    bar: 'bg-white/55',
    sublabel: 'Selecionado',
    labelText: 'Selecionado',
  },
  reserved: {
    container:
      'bg-[#FEF08A] border-[#CA8A04] text-[#713F12] shadow-xs',
    bar: 'bg-[#CA8A04]/45',
    sublabel: 'Reservado',
    labelText: 'Reservado (aguardando embarque)',
  },
  validated: {
    container:
      'bg-[#EF4444] border-[#B91C1C] text-white shadow-xs',
    bar: 'bg-white/50',
    sublabel: 'Validado',
    labelText: 'Validado pelo motorista',
  },
  blocked: {
    container:
      'bg-slate-200 border-slate-400 text-slate-600 hover:bg-slate-300 shadow-xs',
    bar: 'bg-slate-400/70',
    sublabel: 'Bloqueado',
    labelText: 'Bloqueado / indisponível',
  },
};

export function VehicleSeatMap({
  vehicleType,
  totalSeats,
  seatStatuses,
  selectedSeats = [],
  activeSeatNumber = null,
  mode,
  onToggleSeat,
  onInspectSeat,
  onToggleDriverSeatBlock,
  disableSeatBlocking = false,
  blockingSeatNumber = null,
  disabled = false,
}: VehicleSeatMapProps) {
  const spec = getVehicleSeatMapSpec(vehicleType, totalSeats);
  const safeTotal = Math.max(1, Math.min(spec.maxPassengerSeats, totalSeats));

  let availableCount = 0;
  let reservedCount = 0;
  let validatedCount = 0;
  let blockedCount = 0;
  for (let s = 1; s <= safeTotal; s += 1) {
    const st = seatStatuses[String(s)] || 'available';
    if (st === 'validated') validatedCount += 1;
    else if (st === 'reserved') reservedCount += 1;
    else if (st === 'blocked') blockedCount += 1;
    else availableCount += 1;
  }

  const isVan = spec.vehicleType === 'van';
  const isMoto = spec.vehicleType === 'moto';
  const seatWidthPct = isMoto ? 16 : isVan ? 8.4 : 11.8;
  const seatHeightPct = isMoto ? 26 : isVan ? 16 : 19;

  return (
    <div
      data-testid={`vehicle-seat-map-${spec.vehicleType}`}
      className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white text-slate-900 p-4 sm:p-5 space-y-4 shadow-xs"
    >
      {/* Blueprint Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
            {spec.title}
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
            {spec.subtitle}
          </p>
        </div>

        <div className="text-right">
          <span className="inline-block px-2.5 py-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-[10px] sm:text-[11px] font-bold tracking-wide">
            {spec.badgeLabel}
          </span>
          <p
            data-testid="seat-map-availability-counter"
            className="text-[11px] text-slate-600 font-semibold tabular-nums mt-1"
          >
            {mode === 'passenger'
              ? `${availableCount} ${availableCount === 1 ? 'vaga disponível' : 'vagas disponíveis'} para reserva`
              : mode === 'driver_config'
                ? `${availableCount} ${availableCount === 1 ? 'vaga disponível' : 'vagas disponíveis'} para reserva${blockedCount > 0 ? ` · ${blockedCount} bloqueada(s)` : ''}`
                : `${availableCount} livres · ${blockedCount} bloq. · ${reservedCount} aguard. · ${validatedCount} valid.`}
          </p>
        </div>
      </div>

      {/* Horizontal Right-Facing Top-Down Blueprint */}
      <div className="pb-1">
        <div
          className="relative mx-auto select-none w-full"
          style={{
            aspectRatio: `${spec.viewBoxWidth} / ${spec.viewBoxHeight}`,
          }}
        >
          {/* Vehicle Body & Structural Blueprint SVG */}
          <svg
            viewBox={`0 0 ${spec.viewBoxWidth} ${spec.viewBoxHeight}`}
            className="w-full h-full block"
            aria-hidden="true"
          >
            {isVan ? (
              <>
                {/* Van Outer Shell (Exact Blueprint Match) */}
                <path
                  d="M 52 22 L 784 22 C 866 22 920 52 934 120 L 940 200 L 934 280 C 920 348 866 378 784 378 L 52 378 C 24 378 16 340 16 200 C 16 60 24 22 52 22 Z"
                  fill="#FFFFFF"
                  stroke="#64748B"
                  strokeWidth="4"
                />

                {/* Rear Wall Interior Trim */}
                <line
                  x1="50"
                  y1="46"
                  x2="50"
                  y2="354"
                  stroke="#CBD5E1"
                  strokeWidth="3"
                  strokeLinecap="round"
                />

                {/* Vertical Partition Separating Front Cabin (MOTORISTA / 1 / 2) */}
                <line
                  x1="608"
                  y1="30"
                  x2="608"
                  y2="370"
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {/* Front Cabin Console Bracket (wraps behind MOTORISTA / 1 / 2 clear of steering wheel) */}
                <path
                  d="M 702 42 L 738 42 L 738 358 L 702 358"
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Front Windshield & Wipers */}
                <path
                  d="M 832 34 L 872 38 C 904 44 918 96 920 200 C 918 304 904 356 872 362 L 832 366 C 820 264 820 136 832 34 Z"
                  fill="#F1F5F9"
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                />
                <line x1="864" y1="108" x2="906" y2="128" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="864" y1="292" x2="906" y2="272" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />

                {/* Steering Wheel ahead of Driver */}
                <circle
                  cx={spec.steeringWheel.cx}
                  cy={spec.steeringWheel.cy}
                  r="20"
                  fill="none"
                  stroke="#475569"
                  strokeWidth="4"
                />
                <circle
                  cx={spec.steeringWheel.cx}
                  cy={spec.steeringWheel.cy}
                  r="6"
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                />
                <line
                  x1={spec.steeringWheel.cx + 18}
                  y1={spec.steeringWheel.cy}
                  x2={spec.steeringWheel.cx + 30}
                  y2={spec.steeringWheel.cy}
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </>
            ) : isMoto ? (
              <>
                {/* Moto Frame */}
                <rect x="64" y="96" width="66" height="28" rx="14" fill="#334155" />
                <rect x="374" y="96" width="76" height="28" rx="14" fill="#334155" />
                <rect
                  x="96"
                  y="66"
                  width="310"
                  height="88"
                  rx="42"
                  fill="#FFFFFF"
                  stroke="#64748B"
                  strokeWidth="4"
                />
                {/* Handlebars */}
                <line x1="358" y1="38" x2="358" y2="182" stroke="#475569" strokeWidth="6" strokeLinecap="round" />
                <circle cx={spec.steeringWheel.cx} cy={spec.steeringWheel.cy} r="10" fill="#64748B" />
              </>
            ) : (
              <>
                {/* Car Blueprint (Matches Attached Reference Image) */}
                {/* 4 Tires */}
                <rect x="148" y="8" width="96" height="20" rx="10" fill="#334155" />
                <rect x="166" y="13" width="60" height="10" rx="5" fill="#E2E8F0" />
                <rect x="536" y="8" width="96" height="20" rx="10" fill="#334155" />
                <rect x="554" y="13" width="60" height="10" rx="5" fill="#E2E8F0" />

                <rect x="148" y="332" width="96" height="20" rx="10" fill="#334155" />
                <rect x="166" y="337" width="60" height="10" rx="5" fill="#E2E8F0" />
                <rect x="536" y="332" width="96" height="20" rx="10" fill="#334155" />
                <rect x="554" y="337" width="60" height="10" rx="5" fill="#E2E8F0" />

                {/* Car Body Outline */}
                <path
                  d="M 68 24 L 610 24 C 712 24 756 64 762 180 C 756 296 712 336 610 336 L 68 336 C 24 336 16 288 16 180 C 16 72 24 24 68 24 Z"
                  fill="#FFFFFF"
                  stroke="#64748B"
                  strokeWidth="4"
                />

                {/* Front Windshield & Wipers */}
                <path
                  d="M 594 34 L 656 38 C 712 44 736 102 738 180 C 736 258 712 316 656 322 L 594 326 C 580 232 580 128 594 34 Z"
                  fill="#F1F5F9"
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                />
                <line x1="658" y1="98" x2="714" y2="118" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="658" y1="262" x2="714" y2="242" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="642" y1="54" x2="664" y2="54" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="642" y1="306" x2="664" y2="306" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />

                {/* Dashboard Frame */}
                <path
                  d="M 534 52 L 592 52 M 534 308 L 592 308 M 588 52 C 574 136 574 224 588 308"
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth="3"
                  strokeLinecap="round"
                />

                {/* Steering Wheel */}
                <circle
                  cx={spec.steeringWheel.cx}
                  cy={spec.steeringWheel.cy}
                  r="22"
                  fill="none"
                  stroke="#475569"
                  strokeWidth="4.5"
                />
                <circle
                  cx={spec.steeringWheel.cx}
                  cy={spec.steeringWheel.cy}
                  r="7"
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="2.5"
                />

                {/* Center Console */}
                <rect
                  x="534"
                  y="165"
                  width="42"
                  height="26"
                  rx="7"
                  fill="#F8FAFC"
                  stroke="#CBD5E1"
                  strokeWidth="2"
                />
                <circle cx="555" cy="178" r="4" fill="#94A3B8" />
              </>
            )}
          </svg>

          {/* Driver Fixed Non-Selectable Seat ("MOTORISTA") */}
          <div
            data-testid="seat-driver-fixed"
            aria-label="Assento do motorista (exclusivo e não selecionável)"
            style={{
              left: `${(spec.driverSeat.x / spec.viewBoxWidth) * 100}%`,
              top: `${(spec.driverSeat.y / spec.viewBoxHeight) * 100}%`,
              width: `${seatWidthPct}%`,
              height: `${seatHeightPct}%`,
            }}
            className="absolute rounded-lg sm:rounded-xl border sm:border-2 border-slate-500 bg-slate-100 text-slate-700 flex items-center justify-center px-0.5 sm:px-1 pointer-events-none select-none shadow-xs"
          >
            <svg
              viewBox="0 0 110 44"
              className="w-full h-full overflow-visible"
              aria-hidden="true"
            >
              <text
                x="55"
                y="26"
                textAnchor="middle"
                fill="#334155"
                fontSize="16"
                fontWeight="800"
                letterSpacing="0.4"
              >
                MOTORISTA
              </text>
            </svg>
          </div>

          {/* Interactive Passenger Seats (1..4, 1..15, or 1) */}
          {spec.passengerSeats.map((seat) => {
            const withinTripCapacity = seat.number <= safeTotal;
            const rawStatus: SeatStatus = seatStatuses[String(seat.number)] || 'available';
            const isSelected = mode === 'passenger' && selectedSeats.includes(seat.number);
            const visualState: SeatVisualState =
              rawStatus === 'available' && isSelected ? 'selected' : rawStatus;
            const palette = SEAT_VISUAL_CLASSES[visualState];
            const isActiveInspect = mode === 'driver' && activeSeatNumber === seat.number;
            const isBusyBlocking = blockingSeatNumber === seat.number;

            const passengerClickable =
              mode === 'passenger' && withinTripCapacity && rawStatus === 'available' && !disabled;
            const driverConfigClickable =
              mode === 'driver_config' &&
              withinTripCapacity &&
              (rawStatus === 'available' || rawStatus === 'blocked') &&
              !disabled;
            const driverInspectClickable =
              mode === 'driver' &&
              withinTripCapacity &&
              (rawStatus === 'reserved' || rawStatus === 'validated') &&
              !disabled;
            const driverBlockClickable =
              mode === 'driver' &&
              withinTripCapacity &&
              (rawStatus === 'available' || rawStatus === 'blocked') &&
              !disabled &&
              !disableSeatBlocking &&
              !isBusyBlocking &&
              Boolean(onToggleDriverSeatBlock);

            const canClick =
              passengerClickable ||
              driverConfigClickable ||
              driverInspectClickable ||
              driverBlockClickable;

            return (
              <button
                key={seat.number}
                type="button"
                data-testid={`seat-btn-${seat.number}`}
                data-seat-number={seat.number}
                data-seat-status={visualState}
                disabled={!canClick}
                aria-pressed={
                  mode === 'passenger'
                    ? isSelected
                    : mode === 'driver_config'
                      ? rawStatus === 'blocked'
                      : isActiveInspect
                }
                aria-label={
                  withinTripCapacity
                    ? `Assento ${seat.number} (${seat.rowLabel}) - ${palette.labelText}`
                    : `Assento ${seat.number} - Não ofertado nesta viagem`
                }
                title={
                  withinTripCapacity
                    ? `Assento ${seat.number} · ${palette.labelText}`
                    : `Assento ${seat.number} indisponível`
                }
                onClick={() => {
                  if (mode === 'passenger' && passengerClickable) {
                    onToggleSeat?.(seat.number);
                  } else if (mode === 'driver_config' && driverConfigClickable) {
                    onToggleSeat?.(seat.number);
                  } else if (mode === 'driver') {
                    if (driverInspectClickable) {
                      onInspectSeat?.(seat.number);
                    } else if (driverBlockClickable) {
                      onToggleDriverSeatBlock?.(seat.number);
                    }
                  }
                }}
                style={{
                  left: `${(seat.x / spec.viewBoxWidth) * 100}%`,
                  top: `${(seat.y / spec.viewBoxHeight) * 100}%`,
                  width: `${seatWidthPct}%`,
                  height: `${seatHeightPct}%`,
                }}
                className={`absolute rounded-lg sm:rounded-xl border sm:border-2 flex flex-col items-center justify-between py-0.5 sm:py-1 px-0.5 sm:px-1 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  !withinTripCapacity
                    ? 'bg-slate-100 border-dashed border-slate-300 text-slate-400 opacity-45 cursor-not-allowed'
                    : canClick
                      ? `${palette.container} cursor-pointer active:scale-95`
                      : `${palette.container} cursor-not-allowed opacity-90`
                } ${isActiveInspect ? 'ring-3 ring-[#2563EB] ring-offset-1' : ''} ${
                  isBusyBlocking ? 'animate-pulse' : ''
                }`}
              >
                <span className={`w-2/3 h-[2px] sm:h-[2.5px] rounded-full ${withinTripCapacity ? palette.bar : 'bg-slate-300'}`} />
                <span className="font-mono text-[10px] sm:text-sm font-extrabold leading-none tabular-nums">
                  {withinTripCapacity ? seat.number : '—'}
                </span>
                <span className={`w-2/3 h-[2px] sm:h-[2.5px] rounded-full ${withinTripCapacity ? palette.bar : 'bg-slate-300'}`} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Standardized 5-State Color Legend (Not Color-Only: paired with explicit text labels) */}
      <div
        data-testid="seat-map-legend"
        className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2 border-t border-slate-200 text-[11px] sm:text-xs font-medium text-slate-700"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-[#DCFCE7] border-2 border-[#16A34A] inline-block" aria-hidden="true" />
          <span>Disponível</span>
        </span>
        {mode === 'passenger' && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-md bg-[#2563EB] border-2 border-[#1D4ED8] inline-block" aria-hidden="true" />
            <span>Selecionado</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-[#FEF08A] border-2 border-[#CA8A04] inline-block" aria-hidden="true" />
          <span>Reservado (aguardando embarque)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-[#EF4444] border-2 border-[#B91C1C] inline-block" aria-hidden="true" />
          <span>Validado pelo motorista</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-md bg-slate-200 border-2 border-slate-400 inline-block" aria-hidden="true" />
          <span>Bloqueado / indisponível</span>
        </span>
      </div>

      <p className="text-[11px] text-center text-slate-500">
        {mode === 'passenger'
          ? 'O banco do motorista aparece sem número e não é selecionável. Toque nos assentos verdes para escolher seu lugar.'
          : mode === 'driver_config'
            ? 'Toque nos assentos para alternar entre Disponível (verde) e Bloqueado / indisponível (cinza). O banco do motorista é fixo.'
            : 'Toque em assentos verdes/cinzas para bloquear ou liberar vagas; toque em assentos amarelos ou vermelhos para ver os dados do passageiro.'}
      </p>
    </div>
  );
}
