import { jsPDF } from 'jspdf';
import { BRAND_ASSETS } from '../constants';
import type {
  ScheduledBoardingPassengerEntry,
  ScheduledBoardingReport,
  ScheduledBoardingStopGroup,
} from './scheduledBoardingReport';
import { formatScheduledBoardingReportWhatsAppText } from './scheduledBoardingReport';

async function loadOptionalImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    let settled = false;
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve(null);
            }
          }, 1800)
        : null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function imageToPngDataUrl(img: HTMLImageElement | null): Promise<string | null> {
  if (!img || typeof document === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 128, 128);
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

function safeReportFilenameBase(report: ScheduledBoardingReport): string {
  const cleanDate = (report.departureDate || 'viagem').replace(/[^0-9-]/g, '');
  const shortId = (report.tripId || 'trip').replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
  return `lista-embarques-piramobi-${cleanDate}-${shortId || 'lista'}`;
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

interface MeasuredPassengerPdfLayout {
  entry: ScheduledBoardingPassengerEntry;
  bodyLines: string[];
  heightMm: number;
}

function buildPassengerDetailLines(
  pax: ScheduledBoardingPassengerEntry
): string[] {
  const lines: string[] = [
    `Telefone: ${pax.passengerPhone} · Reserva: ${pax.bookingStatusLabel}`,
    `Embarque: ${pax.pickupAddress}${pax.neighborhood ? ` · Bairro: ${pax.neighborhood}` : ''}`,
  ];
  if (pax.pickupReference) {
    lines.push(`Referência: ${pax.pickupReference}`);
  }
  if (pax.dropoffLocation) {
    lines.push(`Desembarque: ${pax.dropoffLocation}`);
  }
  if (pax.pickupNotes) {
    lines.push(`Obs.: ${pax.pickupNotes}`);
  }
  if (pax.ticketNumbers.length > 0) {
    lines.push(`Passagens: ${pax.ticketNumbers.join(', ')}`);
  }
  return lines;
}

function measurePassengerPdfCard(
  doc: jsPDF,
  pax: ScheduledBoardingPassengerEntry,
  contentWidthMm: number
): MeasuredPassengerPdfLayout {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const rawLines = buildPassengerDetailLines(pax);
  const bodyLines: string[] = [];
  for (const rawLine of rawLines) {
    const wrapped = doc.splitTextToSize(rawLine, contentWidthMm - 8) as string[];
    bodyLines.push(...wrapped);
  }
  // Top header row (8mm) + wrapped body lines * 4.1mm + bottom padding (4.5mm)
  const heightMm = 11.5 + bodyLines.length * 4.1 + 3.5;
  return {
    entry: pax,
    bodyLines,
    heightMm,
  };
}

function measureStopHeaderPdfHeight(
  doc: jsPDF,
  stop: ScheduledBoardingStopGroup,
  contentWidthMm: number
): { addressLines: string[]; heightMm: number } {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const addrLines = doc.splitTextToSize(stop.pickupAddress, contentWidthMm - 8) as string[];
  const extraNeighborhood = stop.neighborhood ? 4.2 : 0;
  return {
    addressLines: addrLines,
    heightMm: 10 + addrLines.length * 4.3 + extraNeighborhood + 3,
  };
}

export async function downloadScheduledBoardingReportPdf(
  report: ScheduledBoardingReport
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm
  const bottomLimitY = pageHeight - 16;

  const logoImg = await loadOptionalImage(BRAND_ASSETS.appIcon);
  const logoDataUrl = await imageToPngDataUrl(logoImg);

  let cursorY = 12;

  const drawContinuationHeader = () => {
    doc.setFillColor(15, 41, 107);
    doc.rect(0, 0, pageWidth, 16, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      `PiraMobi · ${report.reportTitle} (${report.originCity} -> ${report.destinationCity})`,
      marginX,
      10
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`${report.departureDateBR} às ${report.departureTime}`, pageWidth - marginX, 10, {
      align: 'right',
    });
    cursorY = 22;
  };

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > bottomLimitY) {
      doc.addPage('a4', 'portrait');
      drawContinuationHeader();
    }
  };

  // --- PAGE 1 TOP HEADER BAND ---
  doc.setFillColor(11, 23, 54);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 32.5, pageWidth, 1.5, 'F');

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 6, 18, 18);
  } else {
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(marginX, 6, 18, 18, 3, 3, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('P', marginX + 9, 17, { align: 'center' });
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PiraMobi', marginX + 22, 13);

  doc.setFontSize(11);
  doc.setTextColor(191, 219, 254);
  doc.text(report.reportTitle, marginX + 22, 20);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Viagem: ${report.tripId}`, pageWidth - marginX, 12, { align: 'right' });
  doc.text(`Gerado em: ${report.generatedAtBR}`, pageWidth - marginX, 17.5, { align: 'right' });
  doc.text(`Fuso: ${report.timezoneLabel}`, pageWidth - marginX, 23, { align: 'right' });

  cursorY = 40;

  // --- TRIP METADATA CARD ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  const routeText = `${report.originCity} -> ${report.destinationCity}`;
  const depPointWrapped = doc.splitTextToSize(
    `Encontro: ${report.departureLocation}`,
    contentWidth - 8
  ) as string[];
  const metaHeight = 25 + depPointWrapped.length * 4.2;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, cursorY, contentWidth, metaHeight, 2.5, 2.5, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(routeText, marginX + 4, cursorY + 6.5);

  doc.setFillColor(219, 234, 254);
  doc.setDrawColor(147, 197, 253);
  const statusTextWidth = Math.max(28, doc.getTextWidth(report.tripStatusLabel) + 8);
  doc.roundedRect(pageWidth - marginX - statusTextWidth - 4, cursorY + 2.5, statusTextWidth, 6, 1.5, 1.5, 'FD');
  doc.setTextColor(29, 78, 216);
  doc.setFontSize(7.5);
  doc.text(
    report.tripStatusLabel,
    pageWidth - marginX - 4 - statusTextWidth / 2,
    cursorY + 6.6,
    { align: 'center' }
  );

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Saída programada: ${report.departureDateBR} às ${report.departureTime} (${report.timezoneLabel})`,
    marginX + 4,
    cursorY + 13
  );
  doc.text(
    `Motorista: ${report.driverName}   ·   Veículo: ${report.vehicleTypeLabel} (${report.vehicleModel})   ·   Placa: ${report.vehiclePlate}`,
    marginX + 4,
    cursorY + 18.2
  );
  depPointWrapped.forEach((line, idx) => {
    doc.text(line, marginX + 4, cursorY + 23.4 + idx * 4.2);
  });

  cursorY += metaHeight + 6;

  // --- STOPS & PASSENGERS ---
  if (report.stops.length === 0) {
    ensureSpace(22);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(marginX, cursorY, contentWidth, 18, 2.5, 2.5, 'FD');
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      'Nenhum passageiro confirmado nesta viagem até o momento.',
      marginX + contentWidth / 2,
      cursorY + 10.5,
      { align: 'center' }
    );
    cursorY += 23;
  } else {
    for (const stop of report.stops) {
      const stopMeta = measureStopHeaderPdfHeight(doc, stop, contentWidth);
      const measuredRows = stop.passengers.map((pax) =>
        measurePassengerPdfCard(doc, pax, contentWidth)
      );
      const firstRowHeight = measuredRows[0]?.heightMm ?? 0;

      // Ensure stop header stays glued to at least its first passenger card
      ensureSpace(stopMeta.heightMm + (firstRowHeight > 0 ? firstRowHeight + 3 : 0));

      // Draw Stop Group Header
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(147, 197, 253);
      doc.roundedRect(marginX, cursorY, contentWidth, stopMeta.heightMm, 2, 2, 'FD');

      doc.setTextColor(29, 78, 216);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(stop.stopCode, marginX + 4, cursorY + 5.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(
        `${stop.passengerCount} ${stop.passengerCount === 1 ? 'passageiro' : 'passageiros'} · ${stop.seatCount} ${stop.seatCount === 1 ? 'assento' : 'assentos'}`,
        pageWidth - marginX - 4,
        cursorY + 5.2,
        { align: 'right' }
      );

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      stopMeta.addressLines.forEach((line, idx) => {
        doc.text(line, marginX + 4, cursorY + 10.2 + idx * 4.3);
      });

      if (stop.neighborhood) {
        doc.setTextColor(37, 99, 235);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(
          `Bairro identificado: ${stop.neighborhood}`,
          marginX + 4,
          cursorY + 10.2 + stopMeta.addressLines.length * 4.3
        );
      }

      cursorY += stopMeta.heightMm + 2.5;

      for (const row of measuredRows) {
        ensureSpace(row.heightMm + 2.5);
        const pax = row.entry;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(marginX, cursorY, contentWidth, row.heightMm, 2, 2, 'FD');

        // Left status accent stripe
        if (pax.boardingState === 'boarded') {
          doc.setFillColor(16, 185, 129);
        } else if (pax.boardingState === 'partial') {
          doc.setFillColor(245, 158, 11);
        } else {
          doc.setFillColor(37, 99, 235);
        }
        doc.rect(marginX, cursorY, 1.8, row.heightMm, 'F');

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text(`${pax.sequenceNumber}. ${pax.passengerName}`, marginX + 4.5, cursorY + 6);

        const rightLabel = `Assento(s): ${pax.seatNumbersLabel} (${pax.ticketCount} pass.) · ${pax.boardingStatusLabel}`;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        if (pax.boardingState === 'boarded') {
          doc.setTextColor(5, 150, 105);
        } else if (pax.boardingState === 'partial') {
          doc.setTextColor(180, 83, 9);
        } else {
          doc.setTextColor(29, 78, 216);
        }
        doc.text(rightLabel, pageWidth - marginX - 3.5, cursorY + 6, { align: 'right' });

        doc.setTextColor(51, 65, 85);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        row.bodyLines.forEach((line, idx) => {
          doc.text(line, marginX + 4.5, cursorY + 11 + idx * 4.1);
        });

        cursorY += row.heightMm + 2.5;
      }

      cursorY += 2.5;
    }
  }

  // --- SUMMARY FOOTER BOX ---
  const summaryBoxHeight = 40;
  ensureSpace(summaryBoxHeight + 4);
  cursorY += 2;

  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(30, 58, 138);
  doc.roundedRect(marginX, cursorY, contentWidth, summaryBoxHeight, 2.5, 2.5, 'FD');

  doc.setTextColor(147, 197, 253);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('RESUMO FINAL DO EMBARQUE', marginX + 5, cursorY + 7);

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const col1X = marginX + 5;
  const col2X = marginX + contentWidth / 2 + 3;
  doc.text(
    `Passageiros confirmados: ${report.summary.totalConfirmedPassengers}`,
    col1X,
    cursorY + 14.5
  );
  doc.text(
    `Assentos reservados: ${report.summary.totalReservedSeats}`,
    col2X,
    cursorY + 14.5
  );
  doc.text(
    `Embarcados (QR validado): ${report.summary.boardedPassengersCount} (${report.summary.boardedSeatsCount} assento(s))`,
    col1X,
    cursorY + 21
  );
  doc.text(
    `Aguardando embarque: ${report.summary.awaitingBoardingPassengersCount} (${report.summary.awaitingBoardingSeatsCount} assento(s))`,
    col2X,
    cursorY + 21
  );
  doc.text(
    `Pontos de embarque distintos: ${report.summary.distinctPickupStopsCount}`,
    col1X,
    cursorY + 27.5
  );
  doc.text(
    `Reservas canceladas (excluídas): ${report.summary.cancelledBookingsCount}`,
    col2X,
    cursorY + 27.5
  );
  doc.text(
    `Assentos bloqueados pelo motorista: ${report.summary.blockedSeatsCount}`,
    col1X,
    cursorY + 34
  );
  doc.text(
    `Vagas ainda disponíveis no app: ${report.summary.availableRemainingSeats}`,
    col2X,
    cursorY + 34
  );

  // --- PAGE NUMBERS FOOTER ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `PiraMobi · Documento exclusivo do motorista (${report.tripId})`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  doc.save(`${safeReportFilenameBase(report)}.pdf`);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];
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
  return lines;
}

export async function renderScheduledBoardingReportCanvas(
  report: ScheduledBoardingReport
): Promise<HTMLCanvasElement> {
  const width = 1080;
  const padX = 48;
  const cardW = width - padX * 2; // 984px

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 400;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Canvas 2D indisponível para gerar a imagem da lista.');
  }

  mCtx.font = 'bold 26px sans-serif';
  const depPointLines = wrapCanvasText(
    mCtx,
    `Local de partida: ${report.departureLocation}`,
    cardW - 56
  );

  interface CanvasStopBlock {
    stop: ScheduledBoardingStopGroup;
    addrLines: string[];
    headerHeight: number;
    rows: {
      entry: ScheduledBoardingPassengerEntry;
      wrappedLines: string[];
      height: number;
    }[];
  }

  const measuredStops: CanvasStopBlock[] = report.stops.map((stop) => {
    mCtx.font = 'bold 26px sans-serif';
    const addrLines = wrapCanvasText(mCtx, stop.pickupAddress, cardW - 56);
    const headerHeight = 68 + addrLines.length * 34 + (stop.neighborhood ? 32 : 0) + 18;

    const rows = stop.passengers.map((pax) => {
      mCtx.font = '23px sans-serif';
      const detailRaw = buildPassengerDetailLines(pax);
      const wrappedLines: string[] = [];
      for (const line of detailRaw) {
        wrappedLines.push(...wrapCanvasText(mCtx, line, cardW - 76));
      }
      const height = 76 + wrappedLines.length * 32 + 24;
      return { entry: pax, wrappedLines, height };
    });

    return { stop, addrLines, headerHeight, rows };
  });

  const headerH = 220;
  const metaCardH = 190 + depPointLines.length * 32;
  const emptyBoxH = 130;
  const stopsTotalH =
    measuredStops.length === 0
      ? emptyBoxH
      : measuredStops.reduce(
          (acc, s) =>
            acc +
            s.headerHeight +
            16 +
            s.rows.reduce((rAcc, r) => rAcc + r.height + 16, 0) +
            20,
          0
        );
  const summaryH = 290;
  const totalHeight = Math.max(
    960,
    headerH + 28 + metaCardH + 28 + stopsTotalH + 24 + summaryH + 64
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível para gerar a imagem.');
  }

  const logoImg = await loadOptionalImage(BRAND_ASSETS.appIcon);

  // Outer light-slate background for maximum WhatsApp readability
  ctx.fillStyle = '#070D19';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header gradient
  const grad = ctx.createLinearGradient(0, 0, width, headerH);
  grad.addColorStop(0, '#0B1736');
  grad.addColorStop(1, '#1D4ED8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, headerH);

  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(padX, 42, 84, 84, 18);
    ctx.clip();
    ctx.drawImage(logoImg, padX, 42, 84, 84);
    ctx.restore();
  } else {
    ctx.fillStyle = '#2563EB';
    ctx.beginPath();
    ctx.roundRect(padX, 42, 84, 84, 18);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('P', padX + 42, 100);
    ctx.textAlign = 'left';
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('PiraMobi', padX + 106, 78);
  ctx.fillStyle = '#BFDBFE';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(report.reportTitle, padX + 106, 114);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '20px sans-serif';
  ctx.fillText(`Gerado em ${report.generatedAtBR} · ${report.timezoneLabel}`, padX, 174);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#DBEAFE';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(`VIAGEM ${report.tripId}`, width - padX, 76);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(report.tripStatusLabel, width - padX, 114);
  ctx.textAlign = 'left';

  let y = headerH + 28;

  // Metadata card
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = '#1E3A8A';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(padX, y, cardW, metaCardH, 24);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(`${report.originCity} → ${report.destinationCity}`, padX + 28, y + 52);

  ctx.fillStyle = '#93C5FD';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(
    `Saída: ${report.departureDateBR} às ${report.departureTime}`,
    padX + 28,
    y + 96
  );
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '22px sans-serif';
  ctx.fillText(
    `Motorista: ${report.driverName} · ${report.vehicleTypeLabel} (${report.vehicleModel}) · Placa ${report.vehiclePlate}`,
    padX + 28,
    y + 136
  );
  ctx.fillStyle = '#CBD5E1';
  depPointLines.forEach((ln, idx) => {
    ctx.fillText(ln, padX + 28, y + 174 + idx * 32);
  });

  y += metaCardH + 28;

  // Stops & Passengers
  if (measuredStops.length === 0) {
    ctx.fillStyle = '#111C31';
    ctx.strokeStyle = '#233454';
    ctx.beginPath();
    ctx.roundRect(padX, y, cardW, emptyBoxH, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Nenhum passageiro confirmado nesta viagem até o momento.', width / 2, y + 74);
    ctx.textAlign = 'left';
    y += emptyBoxH + 24;
  } else {
    for (const block of measuredStops) {
      // Stop Header
      ctx.fillStyle = '#14264B';
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(padX, y, cardW, block.headerHeight, 20);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#93C5FD';
      ctx.font = 'bold 21px sans-serif';
      ctx.fillText(block.stop.stopCode, padX + 26, y + 38);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#DBEAFE';
      ctx.fillText(
        `${block.stop.passengerCount} ${block.stop.passengerCount === 1 ? 'passageiro' : 'passageiros'} · ${block.stop.seatCount} ${block.stop.seatCount === 1 ? 'assento' : 'assentos'}`,
        width - padX - 26,
        y + 38
      );
      ctx.textAlign = 'left';

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 26px sans-serif';
      block.addrLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX + 26, y + 76 + idx * 34);
      });
      if (block.stop.neighborhood) {
        ctx.fillStyle = '#60A5FA';
        ctx.font = 'bold 21px sans-serif';
        ctx.fillText(
          `Bairro identificado: ${block.stop.neighborhood}`,
          padX + 26,
          y + 76 + block.addrLines.length * 34
        );
      }

      y += block.headerHeight + 16;

      for (const row of block.rows) {
        const pax = row.entry;
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(padX, y, cardW, row.height, 18);
        ctx.fill();
        ctx.stroke();

        // Status indicator bar
        ctx.fillStyle =
          pax.boardingState === 'boarded'
            ? '#10B981'
            : pax.boardingState === 'partial'
              ? '#F59E0B'
              : '#3B82F6';
        ctx.fillRect(padX + 2, y + 12, 8, row.height - 24);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText(`${pax.sequenceNumber}. ${pax.passengerName}`, padX + 28, y + 46);

        ctx.textAlign = 'right';
        ctx.fillStyle =
          pax.boardingState === 'boarded'
            ? '#34D399'
            : pax.boardingState === 'partial'
              ? '#FBBF24'
              : '#60A5FA';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText(
          `Assentos: ${pax.seatNumbersLabel} · ${pax.boardingStatusLabel}`,
          width - padX - 24,
          y + 46
        );
        ctx.textAlign = 'left';

        ctx.fillStyle = '#CBD5E1';
        ctx.font = '23px sans-serif';
        row.wrappedLines.forEach((ln, idx) => {
          ctx.fillText(ln, padX + 28, y + 84 + idx * 32);
        });

        y += row.height + 16;
      }

      y += 20;
    }
  }

  // Summary Footer Box
  ctx.fillStyle = '#0B1736';
  ctx.strokeStyle = '#2563EB';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(padX, y, cardW, summaryH, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#93C5FD';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('RESUMO FINAL DO EMBARQUE', padX + 28, y + 48);

  const leftX = padX + 28;
  const rightX = padX + cardW / 2 + 12;
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '23px sans-serif';
  ctx.fillText(
    `• Passageiros confirmados: ${report.summary.totalConfirmedPassengers}`,
    leftX,
    y + 98
  );
  ctx.fillText(
    `• Assentos reservados: ${report.summary.totalReservedSeats}`,
    rightX,
    y + 98
  );
  ctx.fillText(
    `• Embarcados (QR): ${report.summary.boardedPassengersCount} (${report.summary.boardedSeatsCount} ass.)`,
    leftX,
    y + 142
  );
  ctx.fillText(
    `• Aguardando embarque: ${report.summary.awaitingBoardingPassengersCount}`,
    rightX,
    y + 142
  );
  ctx.fillText(
    `• Pontos de embarque: ${report.summary.distinctPickupStopsCount}`,
    leftX,
    y + 186
  );
  ctx.fillText(
    `• Canceladas (excluídas): ${report.summary.cancelledBookingsCount}`,
    rightX,
    y + 186
  );
  ctx.fillText(
    `• Assentos bloqueados: ${report.summary.blockedSeatsCount}`,
    leftX,
    y + 230
  );
  ctx.fillText(
    `• Vagas disponíveis no app: ${report.summary.availableRemainingSeats}`,
    rightX,
    y + 230
  );

  return canvas;
}

export async function downloadScheduledBoardingReportImage(
  report: ScheduledBoardingReport
): Promise<void> {
  const canvas = await renderScheduledBoardingReportCanvas(report);
  const dataUrl = canvas.toDataURL('image/png');
  triggerFileDownload(dataUrl, `${safeReportFilenameBase(report)}.png`);
}

export async function shareScheduledBoardingReport(
  report: ScheduledBoardingReport
): Promise<{
  shared: boolean;
  method: 'native' | 'clipboard' | 'manual';
  message: string;
}> {
  const text = formatScheduledBoardingReportWhatsAppText(report);
  const title = `PiraMobi · ${report.reportTitle} (${report.originCity} → ${report.destinationCity})`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const canvas = await renderScheduledBoardingReportCanvas(report);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof File !== 'undefined') {
        const file = new File([blob], `${safeReportFilenameBase(report)}.png`, {
          type: 'image/png',
        });
        const navShare = navigator as Navigator & {
          canShare?: (data: ShareData) => boolean;
        };
        if (!navShare.canShare || navShare.canShare({ files: [file] })) {
          await navigator.share({ title, text, files: [file] });
          return {
            shared: true,
            method: 'native',
            message: 'Lista de passageiros e embarques compartilhada!',
          };
        }
      }
      await navigator.share({ title, text });
      return {
        shared: true,
        method: 'native',
        message: 'Lista de passageiros compartilhada!',
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          shared: false,
          method: 'manual',
          message: 'Compartilhamento cancelado.',
        };
      }
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return {
        shared: true,
        method: 'clipboard',
        message: 'Lista de passageiros copiada para a área de transferência! Cole no WhatsApp ou onde preferir.',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    shared: false,
    method: 'manual',
    message: 'Use BAIXAR PDF ou SALVAR IMAGEM para enviar a lista ao motorista ou equipe.',
  };
}
