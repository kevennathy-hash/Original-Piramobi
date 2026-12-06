import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, MessageCircle, Send, ShieldCheck, X } from 'lucide-react';
import { RIDE_STATUS_LABELS } from '../constants';
import type { Ride, RideChatMessage } from '../types';
import {
  countUnreadChatMessages,
  DRIVER_QUICK_REPLIES,
  formatChatMessageTimeBR,
  isRideChatAvailable,
  MAX_CHAT_MESSAGE_LENGTH,
  PASSENGER_QUICK_REPLIES,
  validateChatMessageText,
} from '../utils/rideChat';

interface RideChatPanelProps {
  ride: Ride;
  currentUserId: string;
  currentUserRole: 'passenger' | 'driver';
  messages: RideChatMessage[];
  onSendMessage: (ride: Ride, text: string) => Promise<void>;
  openSignal?: { rideId: string; seq: number } | null;
  onConsumeOpenSignal?: () => void;
}

export function RideChatPanel({
  ride,
  currentUserId,
  currentUserRole,
  messages,
  onSendMessage,
  openSignal = null,
  onConsumeOpenSignal,
}: RideChatPanelProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastReadAtMs, setLastReadAtMs] = useState<number>(() => Date.now() - 86_400_000);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const chatAvailable = isRideChatAvailable(ride);

  const counterpartName =
    currentUserRole === 'passenger'
      ? ride.driverName || 'Motorista'
      : ride.passengerName || 'Passageiro';

  const counterpartRoleLabel =
    currentUserRole === 'passenger' ? 'Motorista' : 'Passageiro';

  const quickReplies =
    currentUserRole === 'passenger' ? PASSENGER_QUICK_REPLIES : DRIVER_QUICK_REPLIES;

  const rideMessages = useMemo(
    () => messages.filter((m) => m.rideId === ride.id),
    [messages, ride.id]
  );

  const unreadCount = useMemo(() => {
    if (open) return 0;
    return countUnreadChatMessages(rideMessages, currentUserId, lastReadAtMs);
  }, [open, rideMessages, currentUserId, lastReadAtMs]);

  const lastMessage = rideMessages[rideMessages.length - 1] || null;

  useEffect(() => {
    if (!openSignal) return;
    if (openSignal.rideId === ride.id && chatAvailable) {
      setOpen(true);
    }
    onConsumeOpenSignal?.();
  }, [openSignal?.seq, openSignal?.rideId, ride.id, chatAvailable]);

  // Mark messages as read whenever modal is open or new messages arrive while open
  useEffect(() => {
    if (open) {
      setLastReadAtMs(Date.now());
    }
  }, [open, rideMessages.length]);

  // Auto-close modal cleanly if ride is no longer accepted / in_progress
  useEffect(() => {
    if (!chatAvailable && open) {
      setOpen(false);
    }
  }, [chatAvailable, open]);

  // Smooth scroll to latest message
  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, rideMessages.length]);

  if (!chatAvailable) {
    return null;
  }

  const submitText = async (rawText: string) => {
    setErrorMsg(null);
    const check = validateChatMessageText(rawText);
    if (!check.valid) {
      setErrorMsg(check.error || 'Digite uma mensagem.');
      return;
    }
    setSending(true);
    try {
      await onSendMessage(ride, check.sanitized);
      setDraft('');
      setLastReadAtMs(Date.now());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitText(draft);
  };

  return (
    <>
      {/* Trigger Card Inside Active Ride */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="open-ride-chat-btn"
        className="w-full p-3.5 rounded-xl border border-[#2563EB]/35 bg-[#2563EB]/10 hover:bg-[#2563EB]/15 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold truncate">
                Chat com {counterpartName.split(' ')[0]}
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/25 shrink-0">
                Temporário
              </span>
            </div>
            <p className="text-xs pm-text-muted truncate mt-0.5">
              {lastMessage
                ? `${lastMessage.senderId === currentUserId ? 'Você' : lastMessage.senderName.split(' ')[0]}: ${lastMessage.text}`
                : `Combine o embarque com ${counterpartRoleLabel.toLowerCase()} · apaga ao concluir`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {unreadCount > 0 && (
            <span
              data-testid="ride-chat-unread-badge"
              className="min-w-[24px] h-6 px-1.5 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center tabular-nums shadow-xs"
            >
              {unreadCount}
            </span>
          )}
          <span className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
            Abrir
          </span>
        </div>
      </button>

      {/* Real-time Temporary Chat Modal / Sheet */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chat temporário com ${counterpartName}`}
          data-testid="ride-chat-modal"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="pm-card border-t sm:border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg h-[82dvh] sm:h-[600px] max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="px-4 py-3.5 bg-[#0F172A] dark:bg-[#0B111C] text-white border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#2563EB] text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
                  {counterpartName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-bold truncate">
                      {counterpartName}
                    </h3>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/10 text-slate-200 shrink-0">
                      {counterpartRoleLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 truncate">
                    Corrida #{ride.id.slice(-6)} · {RIDE_STATUS_LABELS[ride.status]}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Fechar chat"
                onClick={() => setOpen(false)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Ephemeral Notice Strip */}
            <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-2 shrink-0">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Chat temporário: as mensagens ficam disponíveis somente enquanto a corrida está aceita ou em andamento.
              </span>
            </div>

            {/* Messages Thread */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 pm-canvas">
              {rideMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 space-y-2">
                  <div className="w-12 h-12 rounded-2xl pm-subcard border flex items-center justify-center text-[#2563EB] dark:text-blue-400">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold">
                    Canal direto com {counterpartName.split(' ')[0]}
                  </p>
                  <p className="text-xs pm-text-muted max-w-xs leading-relaxed">
                    Use este chat rápido para combinar o ponto exato de embarque. Ao finalizar ou cancelar a viagem, a conversa é encerrada automaticamente.
                  </p>
                </div>
              ) : (
                rideMessages.map((msg) => {
                  const isMine = msg.senderId === currentUserId;
                  return (
                    <div
                      key={msg.id}
                      data-testid={isMine ? 'chat-msg-mine' : 'chat-msg-theirs'}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words shadow-xs ${
                          isMine
                            ? 'bg-[#2563EB] text-white rounded-br-sm'
                            : 'pm-card border rounded-bl-sm'
                        }`}
                      >
                        {!isMine && (
                          <p className="text-[11px] font-bold text-[#2563EB] dark:text-blue-400 mb-0.5">
                            {msg.senderName.split(' ')[0]}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap select-text">{msg.text}</p>
                        <p
                          className={`text-[10px] mt-1 text-right tabular-nums ${
                            isMine ? 'text-blue-100/90' : 'pm-text-muted'
                          }`}
                        >
                          {formatChatMessageTimeBR(msg.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={listEndRef} />
            </div>

            {/* Quick Replies Strip */}
            <div className="px-3 py-2 border-t pm-divider pm-card flex items-center gap-1.5 overflow-x-auto shrink-0">
              {quickReplies.map((quick) => (
                <button
                  key={quick}
                  type="button"
                  disabled={sending}
                  onClick={() => submitText(quick)}
                  className="px-2.5 py-1.5 rounded-lg border pm-subcard text-[11px] font-semibold hover:border-[#2563EB] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {quick}
                </button>
              ))}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSubmit}
              className="p-3 border-t pm-divider pm-card space-y-2 safe-pb shrink-0"
            >
              {errorMsg && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-300 px-1">
                  {errorMsg}
                </p>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  maxLength={MAX_CHAT_MESSAGE_LENGTH}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Mensagem para ${counterpartName.split(' ')[0]}...`}
                  aria-label="Escrever mensagem no chat da corrida"
                  data-testid="ride-chat-input"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Enviar mensagem"
                  data-testid="ride-chat-send-btn"
                  className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Enviar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
