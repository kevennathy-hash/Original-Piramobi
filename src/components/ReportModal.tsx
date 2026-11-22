import React, { useState } from 'react';
import { AlertTriangle, FileImage, ShieldAlert, X } from 'lucide-react';
import type { ReportCategory, Ride } from '../types';
import { REPORT_CATEGORY_LABELS, sanitizeEvidenceText } from '../utils/moderation';

interface ReportModalProps {
  ride: Ride;
  reporterId: string;
  reporterName: string;
  reporterRole: 'passenger' | 'driver';
  reportedUserId: string;
  reportedUserName: string;
  reportedUserRole: 'passenger' | 'driver';
  onSubmit: (payload: {
    rideId: string;
    reporterId: string;
    reporterName: string;
    reporterRole: 'passenger' | 'driver';
    reportedUserId: string;
    reportedUserName: string;
    reportedUserRole: 'passenger' | 'driver';
    category: ReportCategory;
    description: string;
    evidenceText?: string;
    evidenceDataUrl?: string;
  }) => Promise<void>;
  onClose: () => void;
}

const CATEGORIES = Object.keys(REPORT_CATEGORY_LABELS) as ReportCategory[];

async function compressImageEvidence(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Falha ao processar imagem de evidência.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        if (dataUrl.length > 190000) {
          reject(new Error('Imagem muito grande mesmo após compressão. Envie uma captura menor.'));
          return;
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

export function ReportModal({
  ride,
  reporterId,
  reporterName,
  reporterRole,
  reportedUserId,
  reportedUserName,
  reportedUserRole,
  onSubmit,
  onClose,
}: ReportModalProps) {
  const [category, setCategory] = useState<ReportCategory>('inappropriate_behavior');
  const [description, setDescription] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [evidenceDataUrl, setEvidenceDataUrl] = useState<string | undefined>(undefined);
  const [evidenceFileName, setEvidenceFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Anexe apenas imagens (PNG, JPG ou WebP) como evidência.');
      return;
    }
    try {
      const compressed = await compressImageEvidence(file);
      setEvidenceDataUrl(compressed);
      setEvidenceFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao preparar evidência.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!reporterId || !reportedUserId) {
      setError('Não é possível enviar denúncia anônima ou sem identificação dos participantes.');
      return;
    }
    if (description.trim().length < 5) {
      setError('Descreva o ocorrido com pelo menos 5 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        rideId: ride.id,
        reporterId,
        reporterName,
        reporterRole,
        reportedUserId,
        reportedUserName,
        reportedUserRole,
        category,
        description: description.trim(),
        evidenceText: evidenceText.trim() ? sanitizeEvidenceText(evidenceText) : undefined,
        evidenceDataUrl,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar a denúncia.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="max-w-lg w-full pm-card border rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-red-500" />
            </div>
            <div>
              <h2 id="report-modal-title" className="font-display text-base font-bold">
                Denunciar {reportedUserRole === 'driver' ? 'motorista' : 'passageiro'}
              </h2>
              <p className="text-xs pm-text-muted">
                Corrida #{ride.id.slice(-6)} · {ride.origin.address.split(',')[0]} →{' '}
                {ride.destination.address.split(',')[0]}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de denúncia"
            className="p-2 rounded-xl pm-subcard border hover:opacity-80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-2xl pm-muted-well border text-xs space-y-1">
          <p>
            <span className="font-bold">Denunciante:</span> {reporterName} (
            {reporterRole === 'passenger' ? 'Passageiro' : 'Motorista'})
          </p>
          <p>
            <span className="font-bold">Denunciado:</span> {reportedUserName}
          </p>
          <p className="pm-text-muted flex items-center gap-1 pt-0.5">
            <ShieldAlert className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
            Identificação obrigatória para investigação administrativa. Não gera bloqueio automático.
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <div>
          <label htmlFor="report-category" className="block text-xs font-bold mb-1">
            Categoria da denúncia
          </label>
          <select
            id="report-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ReportCategory)}
            className="w-full min-h-[44px] px-3 rounded-2xl border pm-input text-sm"
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {REPORT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="report-description" className="block text-xs font-bold mb-1">
            Descrição detalhada do ocorrido
          </label>
          <textarea
            id="report-description"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Explique o que aconteceu, horários aproximados e detalhes relevantes..."
            className="w-full p-3 rounded-2xl border pm-input text-sm resize-none"
          />
        </div>

        <div>
          <label htmlFor="report-evidence-text" className="block text-xs font-bold mb-1">
            Detalhes ou referência de evidência (opcional)
          </label>
          <input
            id="report-evidence-text"
            type="text"
            value={evidenceText}
            onChange={(e) => setEvidenceText(e.target.value)}
            placeholder="Ex: horário da conversa, placa confirmada, testemunha..."
            className="w-full min-h-[42px] px-3 rounded-2xl border pm-input text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="report-evidence-file"
            className="flex items-center justify-between gap-2 p-3 rounded-2xl pm-subcard border cursor-pointer text-xs"
          >
            <span className="flex items-center gap-2 font-semibold">
              <FileImage className="w-4 h-4 text-[#2563EB]" />
              {evidenceFileName ? `Anexo: ${evidenceFileName}` : 'Anexar imagem de evidência (opcional)'}
            </span>
            <span className="text-[#2563EB] dark:text-blue-400 font-bold">Selecionar</span>
            <input
              id="report-evidence-file"
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 min-h-[46px] rounded-2xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-60"
          >
            {submitting ? 'Enviando denúncia...' : 'Registrar denúncia'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 min-h-[46px] rounded-2xl pm-subcard border text-xs font-bold"
          >
            Cancelar
          </button>
        </div>
      </form>
    </div>
  );
}
