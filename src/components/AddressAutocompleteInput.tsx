import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Briefcase, Building2, Home, Loader2, MapPin, Navigation, X } from 'lucide-react';
import { searchMaranhaoAddressSuggestions } from '../services/routingService';
import type { FavoriteAddress } from '../types';
import {
  getLocalCatalogSuggestions,
  type AddressSuggestion,
} from '../utils/addressSearch';

const EMPTY_FAVORITES: FavoriteAddress[] = [];

interface AddressAutocompleteInputProps {
  id: string;
  label: string;
  ariaLabel: string;
  placeholder: string;
  scope: 'origin' | 'destination';
  value: string;
  selectedCoords: { lat: number; lng: number } | null;
  favorites?: FavoriteAddress[];
  leadingIcon: React.ReactNode;
  trailingAction?: React.ReactNode;
  headerRight?: React.ReactNode;
  inlineDropdown?: boolean;
  testId?: string;
  notFoundMapAction?: {
    label?: string;
    onPickOnMap: () => void;
  };
  onFocusField?: () => void;
  onChangeText: (nextText: string) => void;
  onSelectSuggestion: (suggestion: AddressSuggestion) => void;
  onClear?: () => void;
}

export function AddressAutocompleteInput({
  id,
  label,
  ariaLabel,
  placeholder,
  scope,
  value,
  selectedCoords,
  favorites = EMPTY_FAVORITES,
  leadingIcon,
  trailingAction,
  headerRight,
  inlineDropdown = false,
  testId,
  notFoundMapAction,
  onFocusField,
  onChangeText,
  onSelectSuggestion,
  onClear,
}: AddressAutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [remoteResult, setRemoteResult] = useState<{
    queryKey: string;
    items: AddressSuggestion[];
  } | null>(null);

  const trimmedQuery = value.trim();
  const activeQueryKey = `${scope}:${trimmedQuery}`;

  const instantSuggestions = useMemo(
    () => getLocalCatalogSuggestions(value, { scope, favorites, limit: 7 }),
    [value, scope, favorites]
  );

  const suggestions =
    open &&
    trimmedQuery.length >= 3 &&
    remoteResult &&
    remoteResult.queryKey === activeQueryKey
      ? remoteResult.items
      : instantSuggestions;

  // Debounced free Nominatim lookup when dropdown is open and user typed >= 3 chars
  useEffect(() => {
    if (!open || trimmedQuery.length < 3) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const merged = await searchMaranhaoAddressSuggestions(trimmedQuery, controller.signal, {
          scope,
          favorites,
          limit: 7,
        });
        if (!controller.signal.aborted) {
          setRemoteResult({ queryKey: activeQueryKey, items: merged });
          setLoading(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setRemoteResult({ queryKey: activeQueryKey, items: instantSuggestions });
          setLoading(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setLoading(false);
    };
  }, [trimmedQuery, activeQueryKey, scope, favorites, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => {
      document.removeEventListener('click', handleOutsideClick);
    };
  }, [open]);

  const handlePick = (item: AddressSuggestion) => {
    onSelectSuggestion(item);
    setOpen(false);
    setActiveIndex(-1);
  };

  const renderSuggestionIcon = (item: AddressSuggestion) => {
    if (item.source === 'favorite') {
      return item.favoriteSlot === 'work' ? (
        <Briefcase className="w-4 h-4 text-amber-500 shrink-0" />
      ) : (
        <Home className="w-4 h-4 text-emerald-500 shrink-0" />
      );
    }
    if (item.source === 'maranhao_city') {
      return <Building2 className="w-4 h-4 text-[#60A5FA] shrink-0" />;
    }
    if (item.source === 'local_poi') {
      return <Navigation className="w-4 h-4 text-[#3B82F6] shrink-0" />;
    }
    return <MapPin className="w-4 h-4 text-slate-400 shrink-0" />;
  };

  return (
    <div ref={containerRef} className="relative p-3 sm:p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap"
        >
          {label}
        </label>
        <div className="flex items-center gap-2 shrink-0">
          {loading && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] dark:text-blue-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              Buscando...
            </span>
          )}
          {headerRight}
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="w-8 h-8 rounded-full bg-[#2563EB]/12 flex items-center justify-center shrink-0"
        >
          {leadingIcon}
        </span>

        <div className="relative flex-1 min-w-0">
          <input
            id={id}
            data-testid={testId}
            aria-label={ariaLabel}
            aria-autocomplete="list"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={listboxId}
            role="combobox"
            autoComplete="off"
            type="text"
            value={value}
            onFocus={() => {
              onFocusField?.();
              setOpen(true);
            }}
            onChange={(e) => {
              onChangeText(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(true);
                setActiveIndex((prev) =>
                  suggestions.length === 0 ? -1 : (prev + 1) % suggestions.length
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setOpen(true);
                setActiveIndex((prev) =>
                  suggestions.length === 0
                    ? -1
                    : prev <= 0
                      ? suggestions.length - 1
                      : prev - 1
                );
              } else if (e.key === 'Enter' && open && !loading && suggestions.length > 0) {
                e.preventDefault();
                const target =
                  activeIndex >= 0 && activeIndex < suggestions.length
                    ? suggestions[activeIndex]
                    : suggestions[0];
                handlePick(target);
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            placeholder={placeholder}
            className="w-full min-h-[44px] pl-3 pr-9 rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-slate-50 dark:bg-[#0D1729] text-sm text-[var(--pm-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]"
          />

          {value.length > 0 && (
            <button
              type="button"
              aria-label={`Limpar ${label}`}
              onClick={() => {
                onClear?.();
                onChangeText('');
                setOpen(true);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-700/40 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {trailingAction}
      </div>

      {value.trim().length >= 3 && !selectedCoords && !open && (
        <div className="sm:pl-10.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-amber-500 dark:text-amber-300">
            {notFoundMapAction
              ? 'Selecione um endereço da lista ou marque o ponto no mapa para traçar a rota.'
              : 'Selecione um endereço da lista ou toque em Usar GPS para confirmar.'}
          </p>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
            >
              Ver sugestões
            </button>
            {notFoundMapAction && (
              <button
                type="button"
                data-testid={`${id}-pick-on-map-inline`}
                onClick={() => {
                  setOpen(false);
                  notFoundMapAction.onPickOnMap();
                }}
                className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                {notFoundMapAction.label || 'Marcar no mapa'}
              </button>
            )}
          </div>
        </div>
      )}

      {open &&
        trimmedQuery.length >= 3 &&
        !loading &&
        !selectedCoords &&
        remoteResult?.queryKey === activeQueryKey &&
        suggestions.length === 0 && (
          <div
            data-testid={`${id}-not-found`}
            role="status"
            className={
              inlineDropdown
                ? 'mt-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2'
                : 'absolute left-3 right-3 top-full mt-1 z-40 rounded-xl border border-amber-500/35 bg-white dark:bg-[#0D1729] p-3.5 shadow-2xl space-y-2.5'
            }
          >
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              Endereço não localizado.
            </p>
            <p className="text-[11px] pm-text-muted leading-snug">
              Confira o nome da rua, informe o bairro e a cidade (ex.: Pirapemas - MA) ou marque o ponto diretamente no mapa.
            </p>
            {notFoundMapAction && (
              <button
                type="button"
                data-testid={`${id}-pick-on-map`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  notFoundMapAction.onPickOnMap();
                }}
                onClick={() => {
                  setOpen(false);
                  notFoundMapAction.onPickOnMap();
                }}
                className="min-h-[38px] px-3 rounded-lg bg-[#1D63FF] hover:bg-[#1554E0] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5" />
                {notFoundMapAction.label || 'Selecionar no mapa'}
              </button>
            )}
          </div>
        )}

      {open && suggestions.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`Sugestões para ${label}`}
          data-testid={`${id}-suggestions`}
          className={
            inlineDropdown
              ? 'mt-2 max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-[#233659] bg-white dark:bg-[#0D1729] shadow-lg divide-y divide-slate-100 dark:divide-[#17243D]'
              : 'absolute left-3 right-3 top-full mt-1 z-40 max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-[#233659] bg-white dark:bg-[#0D1729] shadow-2xl divide-y divide-slate-100 dark:divide-[#17243D]'
          }
        >
          {suggestions.map((item, idx) => {
            const isHighlighted = idx === activeIndex;
            const isApproximateNumber = item.numberConfirmed === false;
            return (
              <li key={item.id} role="option" aria-selected={isHighlighted}>
                <button
                  type="button"
                  data-testid={`${id}-suggestion-${idx}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handlePick(item);
                  }}
                  onClick={() => handlePick(item)}
                  className={`w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 transition-colors ${
                    isHighlighted
                      ? 'bg-[#2563EB]/15'
                      : 'hover:bg-slate-100 dark:hover:bg-[#13213B]'
                  }`}
                >
                  <span className="mt-0.5">{renderSuggestionIcon(item)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--pm-text)] truncate">
                        {item.primaryText}
                      </p>
                      {item.category && (
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                            isApproximateNumber
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                              : 'bg-slate-200/70 dark:bg-[#192844] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.category}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] pm-text-muted truncate">{item.secondaryText}</p>
                    {isApproximateNumber && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-300 truncate mt-0.5">
                        Número {item.numberRequested} aproximado na via · ajustável no mapa
                      </p>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
