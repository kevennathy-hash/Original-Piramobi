import React, { useEffect, useState } from 'react';
import { Briefcase, Crosshair, Home, MapPin, Trash2, X } from 'lucide-react';
import { useGeolocation } from '../hooks/useGeolocation';
import { reverseGeocodeCoordinates } from '../services/routingService';
import type { FavoriteAddress, FavoriteAddressSlot } from '../types';
import {
  FAVORITE_SLOT_LABELS,
  type AddressSuggestion,
} from '../utils/addressSearch';
import { AddressAutocompleteInput } from './AddressAutocompleteInput';

interface FavoriteAddressModalProps {
  open: boolean;
  slot: FavoriteAddressSlot;
  existingFavorite?: FavoriteAddress | null;
  onClose: () => void;
  onSave: (payload: {
    slot: FavoriteAddressSlot;
    address: string;
    lat: number;
    lng: number;
    street?: string;
    number?: string;
    neighborhood?: string;
    city?: string;
  }) => Promise<void>;
  onDelete?: (slot: FavoriteAddressSlot) => Promise<void>;
}

export function FavoriteAddressModal({
  open,
  slot,
  existingFavorite = null,
  onClose,
  onSave,
  onDelete,
}: FavoriteAddressModalProps) {
  const geo = useGeolocation(false);
  const [addressText, setAddressText] = useState('');
  const [selectedPoint, setSelectedPoint] = useState<{
    address: string;
    lat: number;
    lng: number;
    street?: string;
    number?: string;
    neighborhood?: string;
    city?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setGpsNotice(null);
    if (existingFavorite) {
      setAddressText(existingFavorite.address);
      setSelectedPoint({
        address: existingFavorite.address,
        lat: existingFavorite.lat,
        lng: existingFavorite.lng,
        street: existingFavorite.street,
        number: existingFavorite.number,
        neighborhood: existingFavorite.neighborhood,
        city: existingFavorite.city,
      });
    } else {
      setAddressText('');
      setSelectedPoint(null);
    }
  }, [open, slot, existingFavorite]);

  if (!open) return null;

  const slotLabel = FAVORITE_SLOT_LABELS[slot];
  const SlotIcon = slot === 'work' ? Briefcase : Home;

  const handleUseGpsForFavorite = async () => {
    setErrorMsg(null);
    setGpsNotice(null);
    const result = await geo.requestLocation();
    if (!result.ok) {
      setErrorMsg(result.error || 'Não foi possível obter sua localização pelo GPS.');
      return;
    }
    const rev = await reverseGeocodeCoordinates(result.lat, result.lng);
    if (rev.ok && rev.address) {
      setAddressText(rev.address);
      setSelectedPoint({
        address: rev.address,
        lat: result.lat,
        lng: result.lng,
        street: rev.street,
        number: rev.number,
        neighborhood: rev.neighborhood,
        city: rev.city,
      });
    } else {
      setAddressText(rev.fallbackAddress);
      setSelectedPoint({
        address: rev.fallbackAddress,
        lat: result.lat,
        lng: result.lng,
        city: rev.city,
      });
      setGpsNotice(rev.message || null);
    }
  };

  const handleSelectSuggestion = (item: AddressSuggestion) => {
    setErrorMsg(null);
    setGpsNotice(null);
    setAddressText(item.label);
    setSelectedPoint({
      address: item.label,
      lat: item.lat,
      lng: item.lng,
      street: item.street,
      number: item.number,
      neighborhood: item.neighborhood,
      city: item.city,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = addressText.trim();
    if (trimmed.length < 3) {
      setErrorMsg('Digite o endereço completo ou ponto de referência antes de salvar.');
      return;
    }

    if (!selectedPoint || selectedPoint.address.trim() !== trimmed) {
      setErrorMsg(
        'Selecione um endereço válido na lista de sugestões ou toque em Usar GPS para confirmar a localização.'
      );
      return;
    }
    const resolved = selectedPoint;

    setSaving(true);
    try {
      await onSave({
        slot,
        address: trimmed,
        lat: resolved.lat,
        lng: resolved.lng,
        street: resolved.street,
        number: resolved.number,
        neighborhood: resolved.neighborhood,
        city: resolved.city,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar endereço favorito.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || !existingFavorite || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onDelete(slot);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover endereço favorito.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="favorite-modal-title"
      data-testid="favorite-address-modal"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#1E2E4D] bg-[var(--pm-surface)] dark:bg-[#0B1322] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#2563EB]/15 border border-[#2563EB]/30 flex items-center justify-center shrink-0">
              <SlotIcon className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
            </span>
            <div>
              <h2 id="favorite-modal-title" className="font-display text-base font-bold">
                {existingFavorite ? `Editar ${slotLabel}` : `Adicionar ${slotLabel}`}
              </h2>
              <p className="text-[11px] pm-text-muted">
                Salvo exclusivamente na sua conta para preencher corridas com 1 toque.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar janela de favorito"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center pm-text-muted hover:text-[var(--pm-text)] hover:bg-slate-500/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {gpsNotice && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300"
            >
              {gpsNotice}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-[#1B2B49] bg-white/85 dark:bg-[#080E1A]">
            <AddressAutocompleteInput
              id={`favorite-input-${slot}`}
              testId={`favorite-input-${slot}`}
              label={`Endereço de ${slotLabel}`}
              ariaLabel={`Endereço para ${slotLabel}`}
              placeholder="Ex: Rua Principal, 123, Centro, Pirapemas"
              scope="origin"
              inlineDropdown
              value={addressText}
              selectedCoords={
                selectedPoint ? { lat: selectedPoint.lat, lng: selectedPoint.lng } : null
              }
              leadingIcon={<MapPin className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />}
              headerRight={
                <button
                  type="button"
                  disabled={geo.loading}
                  onClick={handleUseGpsForFavorite}
                  className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline disabled:opacity-60 flex items-center gap-1"
                >
                  <Crosshair className={`w-3 h-3 ${geo.loading ? 'animate-spin' : ''}`} />
                  {geo.loading ? 'Localizando...' : 'Usar GPS'}
                </button>
              }
              onChangeText={(next) => {
                setAddressText(next);
                if (selectedPoint && next.trim() !== selectedPoint.address) {
                  setSelectedPoint(null);
                }
              }}
              onSelectSuggestion={handleSelectSuggestion}
              onClear={() => {
                setAddressText('');
                setSelectedPoint(null);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {existingFavorite && onDelete ? (
              <button
                type="button"
                disabled={deleting || saving}
                data-testid={`delete-favorite-${slot}`}
                onClick={handleDelete}
                className="min-h-[42px] px-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300 text-xs font-semibold hover:bg-red-500/15 flex items-center gap-1.5 disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? 'Excluindo...' : 'Excluir'}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl border pm-subcard text-xs font-semibold hover:opacity-90"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                data-testid={`save-favorite-${slot}`}
                className="min-h-[42px] px-4 rounded-xl bg-[#1D63FF] hover:bg-[#1554E0] text-white text-xs font-bold shadow-md shadow-blue-600/25 disabled:opacity-60"
              >
                {saving ? 'Salvando...' : 'Salvar endereço'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
