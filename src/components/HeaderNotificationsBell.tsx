import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, ChevronRight, Clock, Sparkles } from 'lucide-react';
import type { AppNotification } from '../types';
import { formatDateTimeBR } from '../utils/rideEngine';
import { formatRemainingNotificationTtlBR } from '../utils/rideHistoryRetention';
import {
  formatBellBadgeCount,
  getBellSummaryNotifications,
  getUnreadNotificationCount,
  isImportantNotification,
} from '../utils/notifications';

interface HeaderNotificationsBellProps {
  notifications: AppNotification[];
  onMarkNotificationRead: (id: string) => Promise<void> | void;
  onMarkAllRead?: (ids: string[]) => Promise<void> | void;
  onOpenAllNotifications: () => void;
  onOpenNotificationItem?: (notification: AppNotification) => void;
}

export function HeaderNotificationsBell({
  notifications,
  onMarkNotificationRead,
  onMarkAllRead,
  onOpenAllNotifications,
  onOpenNotificationItem,
}: HeaderNotificationsBellProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = useMemo(
    () => getUnreadNotificationCount(notifications),
    [notifications]
  );
  const badgeText = formatBellBadgeCount(unreadCount);
  const summaryItems = useMemo(
    () => getBellSummaryNotifications(notifications, 6),
    [notifications]
  );
  const unreadIds = useMemo(
    () => notifications.filter((n) => !n.read).map((n) => n.id),
    [notifications]
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleMarkAll = async () => {
    if (unreadIds.length === 0) return;
    if (onMarkAllRead) {
      await onMarkAllRead(unreadIds);
      return;
    }
    await Promise.all(unreadIds.map((id) => onMarkNotificationRead(id)));
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="header-notifications-bell-btn"
        aria-label={
          unreadCount > 0
            ? `Notificações (${unreadCount} ${unreadCount === 1 ? 'não lida' : 'não lidas'})`
            : 'Notificações'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={`relative min-h-[38px] min-w-[38px] px-2.5 rounded-xl border transition-colors flex items-center justify-center ${
          open
            ? 'bg-[#2563EB] border-[#2563EB] text-white'
            : 'border-white/15 bg-white/10 text-white hover:bg-white/15'
        }`}
      >
        <Bell className="w-4 h-4" />
        {badgeText && (
          <span
            data-testid="header-bell-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0F172A] tabular-nums"
          >
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notificações importantes"
          data-testid="header-bell-popover"
          className="fixed sm:absolute right-3 sm:right-0 top-[62px] sm:top-[calc(100%+8px)] w-[calc(100vw-1.5rem)] sm:w-96 max-w-md pm-card border rounded-2xl shadow-2xl z-50 overflow-hidden text-[var(--pm-text)]"
        >
          <div className="px-4 py-3 border-b pm-divider flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
              <span className="font-display text-sm font-bold truncate">
                Notificações importantes
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-red-500/15 text-red-600 dark:text-red-300 text-[11px] font-bold tabular-nums shrink-0">
                  {unreadCount}
                </span>
              )}
            </div>
            {unreadIds.length > 0 && (
              <button
                type="button"
                data-testid="header-bell-mark-all-btn"
                onClick={handleMarkAll}
                className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 hover:underline flex items-center gap-1 shrink-0"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Ler todas</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[var(--pm-border)]">
            {summaryItems.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs pm-text-muted">
                Nenhuma notificação importante no momento.
              </div>
            ) : (
              summaryItems.map((notif) => {
                const important = isImportantNotification(notif);
                const ttlLabel = formatRemainingNotificationTtlBR(notif);
                return (
                  <button
                    key={notif.id}
                    type="button"
                    data-testid={`header-bell-item-${notif.id}`}
                    onClick={async () => {
                      if (!notif.read) await onMarkNotificationRead(notif.id);
                      setOpen(false);
                      if (onOpenNotificationItem) {
                        onOpenNotificationItem(notif);
                      } else {
                        onOpenAllNotifications();
                      }
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors flex items-start justify-between gap-3 ${
                      notif.read
                        ? 'hover:bg-black/5 dark:hover:bg-white/5'
                        : 'bg-[#2563EB]/10 hover:bg-[#2563EB]/15'
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {important && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-bold">
                            <Sparkles className="w-2.5 h-2.5" />
                            Importante
                          </span>
                        )}
                        <p className="text-xs font-bold leading-snug">{notif.title}</p>
                      </div>
                      <p className="text-xs pm-text-muted leading-relaxed line-clamp-2">
                        {notif.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] pm-text-muted">
                        <span>{formatDateTimeBR(notif.createdAt)}</span>
                        {ttlLabel && (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <Clock className="w-2.5 h-2.5" />
                            {ttlLabel}
                          </span>
                        )}
                      </div>
                    </div>
                    {!notif.read && (
                      <span className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0 mt-1.5" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            data-testid="header-bell-view-all-btn"
            onClick={() => {
              setOpen(false);
              onOpenAllNotifications();
            }}
            className="w-full px-4 py-3 border-t pm-divider pm-subcard text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:opacity-90 flex items-center justify-center gap-1.5"
          >
            <span>Ver todas as notificações</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
