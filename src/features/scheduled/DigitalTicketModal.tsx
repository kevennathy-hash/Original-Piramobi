import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  ImageDown,
  MapPin,
  Share2,
  Ticket,
  UserCheck,
  X,
} from 'lucide-react';
import { BRAND_ASSETS, VEHICLE_CATEGORY_LABELS } from '../../constants';
import type { ScheduledTripTicket } from '../../types';
import {
  buildWhatsAppShareHref,
  downloadDigitalTicketPng,
  downloadDigitalTicketsPdf,
  generateTicketQrDataUrl,
  shareDigitalTicket,
} from '../../utils/digitalTicketRenderer';
import { formatBRL, formatDateTimeBR } from '../../utils/rideEngine';
import {
  BOARDING_MODALITY_LABELS,
  formatBookingRefCode,
  TICKET_STATUS_LABELS,
} from '../../utils/scheduledSeats';
import { formatScheduledDateBR } from '../../utils/scheduledTrips';
import { sanitizeSafeImageUrl } from '../../utils/securityPrivacy';

interface DigitalTicketModalProps {
  tickets: ScheduledTripTicket[];
  initialTicketId?: string | null;
  onClose: () => void;
}

export function DigitalTicketModal({
  tickets,
  initialTicketId = null,
  onClose,
}: DigitalTicketModalProps) {
  const orderedTickets = useMemo(
    () => [...tickets].sort((a, b) => a.seatNumber - b.seatNumber),
    [tickets]
  );
  const [activeId, setActiveId] = useState<string>(
    () => initialTicketId || orderedTickets[0]?.id || ''
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'pdf' | 'png' | 'share' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialTicketId && orderedTickets.some((t) => t.id === initialTicketId)) {
      setActiveId(initialTicketId);
    } else {
      setActiveId((prev) =>
        orderedTickets.some((t) => t.id === prev) ? prev : orderedTickets[0]?.id || ''
      );
    }
  }, [initialTicketId, orderedTickets]);

  const activeTicket =
    orderedTickets.find((t) => t.id === activeId) || orderedTickets[0] || null;

  useEffect(() => {
    if (!activeTicket) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    generateTicketQrDataUrl(activeTicket)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTicket?.id, activeTicket?.ticketNumber, activeTicket?.qrToken]);

  if (!activeTicket) return null;

  const driverAvatar = sanitizeSafeImageUrl(activeTicket.driverPhotoURL);
  const statusBadgeClass =
    activeTicket.status === 'validated'
      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
      : activeTicket.status === 'cancelled'
        ? 'bg-red-500/15 border-red-500/35 text-red-700 dark:text-red-300'
        : activeTicket.status === 'completed'
          ? 'bg-blue-500/15 border-blue-500/35 text-blue-700 dark:text-blue-300'
          : 'bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-300';

  const handleDownloadPdf = async () => {
    if (busyAction) return;
    setFeedback(null);
    setBusyAction('pdf');
    try {
      await downloadDigitalTicketsPdf(orderedTickets);
      setFeedback(
        orderedTickets.length > 1
          ? `PDF com ${orderedTickets.length} passagens baixado com sucesso.`
          : `Passagem ${activeTicket.ticketNumber} baixada em PDF.`
      );
    } catch {
      setFeedback('Não foi possível gerar o PDF agora. Tente novamente.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPng = async () => {
    if (busyAction) return;
    setFeedback(null);
    setBusyAction('png');
    try {
      await downloadDigitalTicketPng(activeTicket);
      setFeedback(`Imagem PNG da passagem ${activeTicket.ticketNumber} salva com sucesso.`);
    } catch {
      setFeedback('Não foi possível salvar a imagem agora. Tente novamente.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    if (busyAction) return;
    setFeedback(null);
    setBusyAction('share');
    try {
      const res = await shareDigitalTicket(activeTicket);
      setFeedback(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Passagem Digital PiraMobi"
      data-testid="digital-ticket-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="pm-card border-t sm:border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Bar */}
        <div className="px-5 py-3.5 border-b pm-divider flex items-center justify-between gap-3 shrink-0 bg-[#0B1426] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#60A5FA] uppercase tracking-wider">
                PASSAGEM DIGITAL
              </p>
              <p className="font-mono text-xs sm:text-sm font-bold truncate" data-testid="digital-ticket-number">
                {activeTicket.ticketNumber}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="digital-ticket-close-btn"
            aria-label="Fechar passagem digital"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 border border-white/15 flex items-center justify-center hover:bg-white/20 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Multi-seat selector tabs if booking has > 1 seat */}
        {orderedTickets.length > 1 && (
          <div
            role="tablist"
            aria-label="Assentos da reserva"
            className="px-5 py-2.5 border-b pm-divider pm-muted-well flex items-center gap-2 overflow-x-auto shrink-0"
          >
            {orderedTickets.map((tk) => {
              const selected = tk.id === activeTicket.id;
              return (
                <button
                  key={tk.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`digital-ticket-tab-seat-${tk.seatNumber}`}
                  onClick={() => {
                    setActiveId(tk.id);
                    setFeedback(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                    selected
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'pm-card border pm-text-muted hover:text-[var(--pm-text)]'
                  }`}
                >
                  <Ticket className="w-3.5 h-3.5" />
                  <span>Assento {tk.seatNumber}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Boarding Pass Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {feedback && (
            <div
              role="status"
              data-testid="digital-ticket-feedback"
              className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Status & Route + Highlighted Seat */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="digital-ticket-status"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-bold ${statusBadgeClass}`}
            >
              {activeTicket.status === 'validated' && <UserCheck className="w-3.5 h-3.5" />}
              <span>{TICKET_STATUS_LABELS[activeTicket.status] || activeTicket.status}</span>
            </span>
            <span className="text-[11px] font-mono pm-text-muted">
              Reserva {formatBookingRefCode(activeTicket.bookingId)}
            </span>
          </div>

          <div className="grid grid-cols-12 gap-3 items-stretch">
            <div className="col-span-8 p-4 rounded-2xl pm-subcard border flex flex-col justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase tracking-wide">
                  Rota da viagem
                </p>
                <p className="font-display text-sm sm:text-base font-bold mt-0.5 leading-snug">
                  {activeTicket.originCity} → {activeTicket.destinationCity}
                </p>
              </div>
              <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 tabular-nums">
                {formatScheduledDateBR(activeTicket.departureDate)} · Saída{' '}
                {activeTicket.departureTime}
              </p>
            </div>

            <div
              data-testid="digital-ticket-seat-highlight"
              className="col-span-4 p-3 rounded-2xl bg-[#2563EB] text-white flex flex-col items-center justify-center text-center shadow-sm"
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-100">
                Assento
              </span>
              <span className="font-mono text-3xl sm:text-4xl font-extrabold tabular-nums leading-none mt-1">
                {String(activeTicket.seatNumber).padStart(2, '0')}
              </span>
              <span className="text-[10px] text-blue-100 mt-1 tabular-nums">
                {activeTicket.totalSeatsInBooking}{' '}
                {activeTicket.totalSeatsInBooking === 1 ? 'lugar' : 'lugares'} na reserva
              </span>
            </div>
          </div>

          {/* Complete Ticket Details */}
          <div className="p-4 rounded-2xl pm-subcard border space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">Passageiro</p>
                <p className="text-sm font-bold mt-0.5">{activeTicket.passengerName}</p>
              </div>

              <div className="flex items-center gap-2.5">
                {driverAvatar ? (
                  <img
                    src={driverAvatar}
                    alt={activeTicket.driverName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-[var(--pm-border)] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 font-bold flex items-center justify-center shrink-0">
                    {activeTicket.driverName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[10px] font-bold pm-text-muted uppercase">Motorista</p>
                  <p className="text-xs sm:text-sm font-bold truncate">
                    {activeTicket.driverName}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t pm-divider grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">Veículo</p>
                <p className="font-semibold mt-0.5">
                  {VEHICLE_CATEGORY_LABELS[activeTicket.vehicleType]}
                  {activeTicket.vehicleInfo
                    ? ` · ${activeTicket.vehicleInfo.brand} ${activeTicket.vehicleInfo.model} · ${activeTicket.vehicleInfo.color} · ${activeTicket.vehicleInfo.plate}`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">
                  Modalidade de embarque
                </p>
                <p className="font-semibold mt-0.5">
                  {BOARDING_MODALITY_LABELS[activeTicket.boardingModality]}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t pm-divider grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#2563EB]" />
                  <span>Local de embarque</span>
                </p>
                <p className="font-semibold mt-0.5">
                  {activeTicket.pickupAddress || activeTicket.departureLocation}
                </p>
                {activeTicket.pickupReference && (
                  <p className="pm-text-muted mt-0.5">Ref.: {activeTicket.pickupReference}</p>
                )}
              </div>
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">
                  Local de desembarque
                </p>
                <p className="font-semibold mt-0.5">
                  {activeTicket.dropoffLocation || activeTicket.destinationCity}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t pm-divider grid grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">Valores</p>
                <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  {formatBRL(activeTicket.unitPrice)} un. · Total{' '}
                  {formatBRL(activeTicket.totalBookingValue)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold pm-text-muted uppercase">Compra / Emissão</p>
                <p className="font-semibold tabular-nums mt-0.5">
                  {formatDateTimeBR(activeTicket.purchasedAt)}
                </p>
              </div>
            </div>
          </div>

          {/* Scannable QR Code */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col items-center text-center space-y-2">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code da passagem ${activeTicket.ticketNumber}`}
                data-testid="digital-ticket-qr-img"
                className="w-44 h-44 sm:w-48 sm:h-48 object-contain"
              />
            ) : (
              <div className="w-44 h-44 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-500">
                Gerando QR Code...
              </div>
            )}
            <p className="font-mono text-sm font-bold text-slate-900">
              {activeTicket.ticketNumber}
            </p>
            <p className="text-[11px] text-slate-500 max-w-xs">
              Apresente este QR Code ao motorista na hora do embarque para validar seu assento.
            </p>
          </div>
        </div>

        {/* Footer Actions: PDF, PNG, Share + WhatsApp */}
        <div className="px-5 py-3.5 border-t pm-divider pm-subcard flex flex-wrap items-center gap-2 shrink-0 safe-pb">
          <button
            type="button"
            disabled={busyAction !== null}
            data-testid="ticket-download-pdf-btn"
            onClick={handleDownloadPdf}
            className="flex-1 min-w-[130px] min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>{busyAction === 'pdf' ? 'Gerando PDF...' : 'BAIXAR PDF'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            data-testid="ticket-download-png-btn"
            onClick={handleDownloadPng}
            className="flex-1 min-w-[130px] min-h-[44px] px-3.5 rounded-xl border pm-card text-xs font-bold hover:opacity-90 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <ImageDown className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>{busyAction === 'png' ? 'Salvando...' : 'SALVAR IMAGEM'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            data-testid="ticket-share-btn"
            onClick={handleShare}
            className="min-h-[44px] px-3.5 rounded-xl border pm-card text-xs font-bold hover:opacity-90 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Share2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>COMPARTILHAR PASSAGEM</span>
          </button>

          <a
            href={buildWhatsAppShareHref(activeTicket)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="ticket-whatsapp-link"
            aria-label="Enviar resumo da passagem no WhatsApp"
            className="min-h-[44px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
}

export function QuickDownloadTicketButton({
  ticket,
  kind,
}: {
  ticket: ScheduledTripTicket;
  kind: 'pdf' | 'png';
}) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (kind === 'pdf') {
        await downloadDigitalTicketsPdf([ticket]);
      } else {
        await downloadDigitalTicketPng(ticket);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleClick}
      className="min-h-[40px] px-3 rounded-xl border pm-card text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
    >
      <Download className="w-3.5 h-3.5 text-[#2563EB]" />
      <span>{busy ? '...' : kind === 'pdf' ? 'BAIXAR PDF' : 'SALVAR IMAGEM'}</span>
    </button>
  );
}
