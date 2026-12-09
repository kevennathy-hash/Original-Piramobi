import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  KeyRound,
  QrCode,
  Upload,
  X,
} from 'lucide-react';
import type { ScheduledTrip, ScheduledTripTicket } from '../../types';
import {
  formatScheduledActionErrorBR,
  formatScheduledDateBR,
} from '../../utils/scheduledTrips';
import { validateScannedTicketForTrip } from '../../utils/scheduledSeats';

interface QrScannerModalProps {
  trip: ScheduledTrip;
  driverUid: string;
  tickets: ScheduledTripTicket[];
  onValidateTicket: (params: {
    trip: ScheduledTrip;
    ticketId: string;
  }) => Promise<{ ticket: ScheduledTripTicket; trip: ScheduledTrip }>;
  onClose: () => void;
}

export function QrScannerModal({
  trip,
  driverUid,
  tickets,
  onValidateTicket,
  onClose,
}: QrScannerModalProps) {
  const [mode, setMode] = useState<'camera' | 'manual'>('camera');
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [validatedTicket, setValidatedTicket] = useState<ScheduledTripTicket | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{ value: string; at: number } | null>(null);
  const processingRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const processQrInput = useCallback(
    async (rawInput: string) => {
      if (processingRef.current) return;
      processingRef.current = true;
      setScanError(null);
      setValidatedTicket(null);
      setBusy(true);
      try {
        const check = validateScannedTicketForTrip({
          rawInput,
          tripId: trip.id,
          driverId: driverUid,
          tickets,
        });
        if (!check.valid || !check.ticket) {
          setScanError(check.error || 'Passagem inválida para esta viagem.');
          return;
        }
        const result = await onValidateTicket({
          trip,
          ticketId: check.ticket.id,
        });
        setValidatedTicket(result.ticket);
        setManualCode('');
      } catch (err) {
        setScanError(formatScheduledActionErrorBR(err, 'validate_ticket'));
      } finally {
        setBusy(false);
        processingRef.current = false;
      }
    },
    [trip, driverUid, tickets, onValidateTicket]
  );

  useEffect(() => {
    if (mode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError(null);

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Câmera indisponível neste navegador. Use "Digitar código" ou envie a imagem da passagem.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);

        const scanFrame = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (
            video &&
            canvas &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            !processingRef.current
          ) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                const now = Date.now();
                const prev = lastDecodedRef.current;
                if (!prev || prev.value !== decoded.data || now - prev.at > 2500) {
                  lastDecodedRef.current = { value: decoded.data, at: now };
                  processQrInput(decoded.data);
                }
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Não foi possível acessar a câmera. Libere a permissão da câmera ou utilize o código da passagem / envio de imagem.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [mode, stopCamera, processQrInput]);

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError(null);
    setValidatedTicket(null);

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Falha ao ler imagem'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setScanError('Não foi possível processar esta imagem.');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height);
      if (!decoded?.data) {
        setScanError('Nenhum QR Code válido foi encontrado nesta imagem.');
        return;
      }
      await processQrInput(decoded.data);
    } catch {
      setScanError('Não foi possível ler o arquivo de imagem selecionado.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Validar passagem por QR Code"
      data-testid="driver-qr-scanner-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="pm-card border-t sm:border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b pm-divider flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-[#2563EB] dark:text-blue-400 uppercase tracking-wide flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              <span>Validação de Embarque</span>
            </p>
            <h2 className="font-display text-base font-bold truncate">
              {trip.originCity} → {trip.destinationCity} ·{' '}
              {formatScheduledDateBR(trip.departureDate)}
            </h2>
          </div>
          <button
            type="button"
            data-testid="qr-scanner-close-btn"
            aria-label="Fechar leitor de QR Code"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[40px] min-w-[40px] rounded-xl pm-subcard border flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4 shrink-0">
          <div
            role="tablist"
            aria-label="Método de validação da passagem"
            className="grid grid-cols-2 gap-1.5 p-1 pm-muted-well border rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'camera'}
              data-testid="qr-tab-camera"
              onClick={() => {
                setScanError(null);
                setMode('camera');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'camera'
                  ? 'bg-[#2563EB] text-white'
                  : 'pm-text-muted hover:text-[var(--pm-text)]'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>Câmera QR Code</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              data-testid="qr-tab-manual"
              onClick={() => {
                setScanError(null);
                setMode('manual');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'manual'
                  ? 'bg-[#2563EB] text-white'
                  : 'pm-text-muted hover:text-[var(--pm-text)]'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>Digitar código</span>
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {validatedTicket && (
            <div
              role="status"
              data-testid="qr-scan-success"
              className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-800 dark:text-emerald-200 space-y-1.5"
            >
              <p className="font-bold text-sm flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Embarque validado com sucesso!</span>
              </p>
              <p>
                Passageiro: <strong>{validatedTicket.passengerName}</strong> · Assento{' '}
                <strong className="font-mono">{validatedTicket.seatNumber}</strong>
              </p>
              <p className="font-mono text-[11px] opacity-90">
                Passagem: {validatedTicket.ticketNumber}
              </p>
            </div>
          )}

          {scanError && (
            <div
              role="alert"
              data-testid="qr-scan-error"
              className="p-4 rounded-2xl bg-red-500/12 border border-red-500/35 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{scanError}</span>
            </div>
          )}

          {mode === 'camera' && (
            <div className="space-y-3">
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
                {cameraActive && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-44 h-44 rounded-2xl border-2 border-[#60A5FA] shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                  </div>
                )}
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-slate-300 text-xs">
                    <QrCode className="w-9 h-9 text-[#60A5FA] mb-2 opacity-85" />
                    <p>{cameraError || 'Iniciando câmera para leitura do QR Code...'}</p>
                  </div>
                )}
              </div>

              <label className="w-full min-h-[44px] px-4 rounded-xl border pm-subcard text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90">
                <Upload className="w-4 h-4 text-[#2563EB]" />
                <span>Ou enviar imagem da passagem (PNG/JPG)</span>
                <input
                  type="file"
                  accept="image/*"
                  data-testid="qr-upload-image-input"
                  onChange={handleImageFileUpload}
                  className="sr-only"
                />
              </label>
            </div>
          )}

          {mode === 'manual' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                processQrInput(manualCode);
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="qr-manual-code-input"
                  className="block text-xs font-semibold pm-text-muted mb-1"
                >
                  Código da passagem ou conteúdo do QR Code
                </label>
                <input
                  id="qr-manual-code-input"
                  data-testid="qr-manual-input"
                  type="text"
                  required
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Ex: PMB-2026-A7K9X2"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border pm-input text-sm font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                data-testid="qr-manual-submit-btn"
                className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
              >
                {busy ? 'Validando passagem...' : 'Validar passagem'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
