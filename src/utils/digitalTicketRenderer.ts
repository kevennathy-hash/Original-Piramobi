import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { BRAND_ASSETS, VEHICLE_CATEGORY_LABELS } from '../constants';
import type { ScheduledTripTicket } from '../types';
import { formatBRL, formatDateTimeBR } from './rideEngine';
import {
  BOARDING_MODALITY_LABELS,
  buildScheduledTicketQrPayload,
  formatBookingRefCode,
  TICKET_STATUS_LABELS,
} from './scheduledSeats';
import { formatScheduledDateBR } from './scheduledTrips';
import { sanitizeSafeImageUrl } from './securityPrivacy';

async function loadOptionalImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function generateTicketQrDataUrl(
  ticket: ScheduledTripTicket
): Promise<string> {
  const payload = buildScheduledTicketQrPayload(ticket);
  return QRCode.toDataURL(payload, {
    width: 440,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0B1120',
      light: '#FFFFFF',
    },
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = (text || '').trim().split(/\s+/);
  if (words.length === 0 || !words[0]) return ['—'];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines.slice(0, 2);
}

export async function renderDigitalTicketCanvas(
  ticket: ScheduledTripTicket
): Promise<HTMLCanvasElement> {
  const width = 1080;
  const height = 1600;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível para gerar a passagem.');
  }

  const [logoImg, driverImg, qrDataUrl] = await Promise.all([
    loadOptionalImage(BRAND_ASSETS.appIcon),
    loadOptionalImage(sanitizeSafeImageUrl(ticket.driverPhotoURL)),
    generateTicketQrDataUrl(ticket),
  ]);
  const qrImg = await loadOptionalImage(qrDataUrl);

  // Outer Backdrop
  ctx.fillStyle = '#070D19';
  ctx.fillRect(0, 0, width, height);

  // Main Ticket Card
  const cardX = 48;
  const cardY = 48;
  const cardW = width - 96;
  const cardH = height - 96;
  ctx.fillStyle = '#0F172A';
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fill();
  ctx.strokeStyle = '#1E3A8A';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Header Electric Blue Band
  const headerGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + 210);
  headerGrad.addColorStop(0, '#0F296B');
  headerGrad.addColorStop(1, '#1D4ED8');
  ctx.save();
  roundRectPath(ctx, cardX, cardY, cardW, 200, 36);
  ctx.clip();
  ctx.fillStyle = headerGrad;
  ctx.fillRect(cardX, cardY, cardW, 200);
  ctx.restore();

  // Logo + Brand
  if (logoImg) {
    ctx.save();
    roundRectPath(ctx, cardX + 44, cardY + 38, 76, 76, 18);
    ctx.clip();
    ctx.drawImage(logoImg, cardX + 44, cardY + 38, 76, 76);
    ctx.restore();
  } else {
    ctx.fillStyle = '#2563EB';
    roundRectPath(ctx, cardX + 44, cardY + 38, 76, 76, 18);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('P', cardX + 68, cardY + 90);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('PiraMobi', cardX + 138, cardY + 72);
  ctx.fillStyle = '#BFDBFE';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('PASSAGEM DIGITAL', cardX + 138, cardY + 104);

  // Ticket Number & Booking ID top right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#DBEAFE';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('CÓDIGO DA PASSAGEM', cardX + cardW - 44, cardY + 62);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(ticket.ticketNumber, cardX + cardW - 44, cardY + 98);
  ctx.fillStyle = '#93C5FD';
  ctx.font = '17px monospace';
  ctx.fillText(`Reserva ${formatBookingRefCode(ticket.bookingId)}`, cardX + cardW - 44, cardY + 128);
  ctx.textAlign = 'left';

  // Status Pill Bar
  const statusLabel = TICKET_STATUS_LABELS[ticket.status] || ticket.status;
  const statusColors =
    ticket.status === 'validated'
      ? { bg: '#064E3B', border: '#10B981', text: '#A7F3D0' }
      : ticket.status === 'cancelled'
        ? { bg: '#7F1D1D', border: '#EF4444', text: '#FECACA' }
        : ticket.status === 'completed'
          ? { bg: '#1E3A8A', border: '#60A5FA', text: '#DBEAFE' }
          : { bg: '#78350F', border: '#F59E0B', text: '#FDE68A' };

  ctx.fillStyle = statusColors.bg;
  roundRectPath(ctx, cardX + 44, cardY + 224, cardW - 88, 56, 16);
  ctx.fill();
  ctx.strokeStyle = statusColors.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = statusColors.text;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`Status: ${statusLabel}`, cardX + 68, cardY + 260);

  // Route & Highlighted Seat Block
  const routeY = cardY + 306;
  ctx.fillStyle = '#162238';
  roundRectPath(ctx, cardX + 44, routeY, cardW - 290, 164, 24);
  ctx.fill();

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('ORIGEM → DESTINO', cardX + 70, routeY + 36);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 30px sans-serif';
  const routeLines = wrapTextLines(ctx, `${ticket.originCity} → ${ticket.destinationCity}`, cardW - 350);
  routeLines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 70, routeY + 78 + idx * 36);
  });
  ctx.fillStyle = '#93C5FD';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(
    `${formatScheduledDateBR(ticket.departureDate)} · Saída ${ticket.departureTime}`,
    cardX + 70,
    routeY + 144
  );

  // Highlighted Seat Box
  const seatBoxX = cardX + cardW - 226;
  ctx.fillStyle = '#2563EB';
  roundRectPath(ctx, seatBoxX, routeY, 182, 164, 24);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#DBEAFE';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('ASSENTO', seatBoxX + 91, routeY + 40);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 68px monospace';
  ctx.fillText(String(ticket.seatNumber).padStart(2, '0'), seatBoxX + 91, routeY + 114);
  ctx.fillStyle = '#DBEAFE';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(
    `${ticket.totalSeatsInBooking} ${ticket.totalSeatsInBooking === 1 ? 'assento' : 'assentos'}`,
    seatBoxX + 91,
    routeY + 146
  );
  ctx.textAlign = 'left';

  // Details Grid
  const infoY = routeY + 188;
  ctx.fillStyle = '#111C31';
  roundRectPath(ctx, cardX + 44, infoY, cardW - 88, 456, 24);
  ctx.fill();
  ctx.strokeStyle = '#233454';
  ctx.lineWidth = 2;
  ctx.stroke();

  const leftColX = cardX + 72;
  const rightColX = cardX + cardW / 2 + 16;

  // Passenger
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PASSAGEIRO', leftColX, infoY + 42);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 24px sans-serif';
  wrapTextLines(ctx, ticket.passengerName, 400).forEach((ln, idx) => {
    ctx.fillText(ln, leftColX, infoY + 74 + idx * 28);
  });

  // Driver + photo
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('MOTORISTA / RESPONSÁVEL', rightColX, infoY + 42);
  if (driverImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(rightColX + 22, infoY + 72, 22, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(driverImg, rightColX, infoY + 50, 44, 44);
    ctx.restore();
  } else {
    ctx.fillStyle = '#1D4ED8';
    ctx.beginPath();
    ctx.arc(rightColX + 22, infoY + 72, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ticket.driverName.slice(0, 2).toUpperCase(), rightColX + 22, infoY + 78);
    ctx.textAlign = 'left';
  }
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 23px sans-serif';
  ctx.fillText(ticket.driverName.slice(0, 26), rightColX + 56, infoY + 80);

  // Vehicle & Boarding Modality
  const row2Y = infoY + 148;
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('VEÍCULO', leftColX, row2Y);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 21px sans-serif';
  const vehicleStr = ticket.vehicleInfo
    ? `${VEHICLE_CATEGORY_LABELS[ticket.vehicleType]} · ${ticket.vehicleInfo.brand} ${ticket.vehicleInfo.model} · ${ticket.vehicleInfo.color} · ${ticket.vehicleInfo.plate}`
    : VEHICLE_CATEGORY_LABELS[ticket.vehicleType];
  wrapTextLines(ctx, vehicleStr, 410).forEach((ln, idx) => {
    ctx.fillText(ln, leftColX, row2Y + 30 + idx * 26);
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('MODALIDADE DE EMBARQUE', rightColX, row2Y);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 21px sans-serif';
  wrapTextLines(ctx, BOARDING_MODALITY_LABELS[ticket.boardingModality], 400).forEach((ln, idx) => {
    ctx.fillText(ln, rightColX, row2Y + 30 + idx * 26);
  });

  // Pickup & Dropoff
  const row3Y = infoY + 252;
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PONTO / ENDEREÇO DE EMBARQUE', leftColX, row3Y);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 21px sans-serif';
  wrapTextLines(ctx, ticket.pickupAddress || ticket.departureLocation, 410).forEach((ln, idx) => {
    ctx.fillText(ln, leftColX, row3Y + 30 + idx * 26);
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('LOCAL DE DESEMBARQUE', rightColX, row3Y);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 21px sans-serif';
  wrapTextLines(ctx, ticket.dropoffLocation || ticket.destinationCity, 400).forEach((ln, idx) => {
    ctx.fillText(ln, rightColX, row3Y + 30 + idx * 26);
  });

  // Pricing & Timestamp
  const row4Y = infoY + 358;
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('VALOR INDIVIDUAL / TOTAL DA RESERVA', leftColX, row4Y);
  ctx.fillStyle = '#34D399';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(
    `${formatBRL(ticket.unitPrice)} / Total ${formatBRL(ticket.totalBookingValue)}`,
    leftColX,
    row4Y + 34
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('DATA DA COMPRA / EMISSÃO', rightColX, row4Y);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(formatDateTimeBR(ticket.purchasedAt), rightColX, row4Y + 34);

  // Tear Line
  const tearY = infoY + 486;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.moveTo(cardX + 36, tearY);
  ctx.lineTo(cardX + cardW - 36, tearY);
  ctx.stroke();
  ctx.setLineDash([]);

  // QR Box
  const qrSize = 320;
  const qrBoxX = width / 2 - (qrSize + 36) / 2;
  const qrBoxY = tearY + 32;
  ctx.fillStyle = '#FFFFFF';
  roundRectPath(ctx, qrBoxX, qrBoxY, qrSize + 36, qrSize + 36, 24);
  ctx.fill();

  if (qrImg) {
    ctx.drawImage(qrImg, qrBoxX + 18, qrBoxY + 18, qrSize, qrSize);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(ticket.ticketNumber, width / 2, qrBoxY + qrSize + 76);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '18px sans-serif';
  ctx.fillText(
    'Apresente este QR Code ao motorista no momento do embarque',
    width / 2,
    qrBoxY + qrSize + 108
  );
  ctx.textAlign = 'left';

  return canvas;
}

function triggerFileDownload(href: string, filename: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadDigitalTicketPng(
  ticket: ScheduledTripTicket
): Promise<void> {
  const canvas = await renderDigitalTicketCanvas(ticket);
  const dataUrl = canvas.toDataURL('image/png');
  triggerFileDownload(dataUrl, `passagem-piramobi-${ticket.ticketNumber}.png`);
}

export async function downloadDigitalTicketsPdf(
  tickets: ScheduledTripTicket[],
  filenameBase?: string
): Promise<void> {
  if (tickets.length === 0) return;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'px',
    format: [540, 800],
  });

  for (let i = 0; i < tickets.length; i += 1) {
    if (i > 0) pdf.addPage([540, 800], 'portrait');
    const canvas = await renderDigitalTicketCanvas(tickets[i]);
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 540, 800);
  }

  const safeName =
    filenameBase ||
    (tickets.length === 1
      ? `passagem-piramobi-${tickets[0].ticketNumber}`
      : `passagens-piramobi-${tickets[0].bookingId.slice(-8)}`);
  pdf.save(`${safeName}.pdf`);
}

export function buildDigitalTicketShareText(ticket: ScheduledTripTicket): string {
  return [
    `PASSAGEM DIGITAL PIRAMOBI · ${ticket.ticketNumber}`,
    `Rota: ${ticket.originCity} → ${ticket.destinationCity}`,
    `Data/Saída: ${formatScheduledDateBR(ticket.departureDate)} às ${ticket.departureTime}`,
    `Assento: ${String(ticket.seatNumber).padStart(2, '0')}`,
    `Passageiro: ${ticket.passengerName}`,
    `Motorista: ${ticket.driverName}`,
    `Embarque (${BOARDING_MODALITY_LABELS[ticket.boardingModality]}): ${ticket.pickupAddress}`,
    `Valor unitário: ${formatBRL(ticket.unitPrice)} · Total reserva: ${formatBRL(ticket.totalBookingValue)}`,
    `Status: ${TICKET_STATUS_LABELS[ticket.status] || ticket.status}`,
  ].join('\n');
}

export function buildWhatsAppShareHref(ticket: ScheduledTripTicket): string {
  return `https://wa.me/?text=${encodeURIComponent(buildDigitalTicketShareText(ticket))}`;
}

export async function shareDigitalTicket(ticket: ScheduledTripTicket): Promise<{
  shared: boolean;
  method: 'web_share' | 'clipboard' | 'manual';
  message: string;
}> {
  const text = buildDigitalTicketShareText(ticket);
  const title = `Passagem PiraMobi ${ticket.ticketNumber}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const canvas = await renderDigitalTicketCanvas(ticket);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof File !== 'undefined') {
        const file = new File([blob], `passagem-piramobi-${ticket.ticketNumber}.png`, {
          type: 'image/png',
        });
        const navShare = navigator as Navigator & {
          canShare?: (data: ShareData) => boolean;
        };
        if (!navShare.canShare || navShare.canShare({ files: [file] })) {
          await navigator.share({ title, text, files: [file] });
          return {
            shared: true,
            method: 'web_share',
            message: 'Passagem compartilhada!',
          };
        }
      }
      await navigator.share({ title, text });
      return {
        shared: true,
        method: 'web_share',
        message: 'Dados da passagem compartilhados!',
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { shared: false, method: 'manual', message: 'Compartilhamento cancelado.' };
      }
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return {
        shared: true,
        method: 'clipboard',
        message: 'Resumo da passagem copiado para a área de transferência! Use o botão WhatsApp ou cole onde preferir.',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    shared: false,
    method: 'manual',
    message: 'Use o link WhatsApp abaixo ou salve o PDF/Imagem para enviar sua passagem.',
  };
}
