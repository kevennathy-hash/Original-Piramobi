import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Lock, MessageCircle, Send, ShieldCheck, X } from 'lucide-react';
import type {
  ScheduledTrip,
  ScheduledTripBooking,
  ScheduledTripChat,
  ScheduledTripMessage,
} from '../../types';
import {
  formatChatMessageTimeBR,
  MAX_CHAT_MESSAGE_LENGTH,
  validateChatMessageText,
} from '../../utils/rideChat';
import {
  formatScheduledDateBR,
  isScheduledChatOpenForSending,
} from '../../utils/scheduledTrips';

const SCHEDULED_PASSENGER_QUICK_REPLIES = [
  'Já estou pronto para embarcar.',
  'Qual a previsão de chegada?',
  'Levo uma mala média.',
];

const SCHEDULED_DRIVER_QUICK_REPLIES = [
  'Saída confirmada no horário.',
  'Estou a caminho do embarque.',
  'Chegando em alguns minutos!',
];

interface ScheduledTripChatPanelProps {
  chat: ScheduledTripChat;
  trip?: ScheduledTrip | null;
  booking?: ScheduledTripBooking | null;
  currentUserId: string;
  currentUserRole: 'passenger' | 'driver';
  messages: ScheduledTripMessage[];
  onSendMessage: (chat: ScheduledTripChat, text: string) => Promise<void>;
  onMarkRead?: (chatId: string) => Promise<void>;
  onClose: () => void;
}

export function ScheduledTripChatPanel({
  chat,
  trip,
  booking,
  currentUserId,
  currentUserRole,
  messages,
  onSendMessage,
  onMarkRead,
  onClose,
}: ScheduledTripChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const chatMessages = useMemo(
    () => messages.filter((m) => m.chatId === chat.id),
    [messages, chat.id]
  );

  const canSend = isScheduledChatOpenForSending(chat, trip, booking);
  const counterpartName =
    currentUserRole === 'passenger' ? chat.driverName : chat.passengerName;
  const counterpartRoleLabel =
    currentUserRole === 'passenger' ? 'Motorista' : 'Passageiro';
  const quickReplies =
    currentUserRole === 'passenger'
      ? SCHEDULED_PASSENGER_QUICK_REPLIES
      : SCHEDULED_DRIVER_QUICK_REPLIES;

  const unreadForMe =
    currentUserRole === 'driver' ? chat.unreadByDriver : chat.unreadByPassenger;

  useEffect(() => {
    if (unreadForMe > 0 && onMarkRead) {
      onMarkRead(chat.id).catch(() => {});
    }
  }, [chat.id, unreadForMe, onMarkRead]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length]);

  const submitText = async (rawText: string) => {
    if (!canSend || sending) return;
    setErrorMsg(null);
    const check = validateChatMessageText(rawText);
    if (!check.valid) {
      setErrorMsg(check.error || 'Digite uma mensagem.');
      return;
    }
    setSending(true);
    try {
      await onSendMessage(chat, check.sanitized);
      setDraft('');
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
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chat privado da viagem com ${counterpartName}`}
      data-testid="scheduled-chat-modal"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="pm-card border-t sm:border rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg h-[84dvh] sm:h-[620px] max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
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
                {chat.tripOriginCity} → {chat.tripDestinationCity} ·{' '}
                {formatScheduledDateBR(chat.tripDepartureDate)} às {chat.tripDepartureTime}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar chat privado"
            data-testid="scheduled-chat-close-btn"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status / Privacy Banner */}
        <div
          className={`px-4 py-2 border-b text-[11px] flex items-center gap-2 shrink-0 ${
            canSend
              ? 'bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300'
              : 'bg-slate-500/10 border-slate-500/20 pm-text-muted'
          }`}
        >
          {canSend ? (
            <>
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Chat temporário privado (1 para 1). Fica ativo somente até a conclusão ou cancelamento desta viagem.
              </span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span data-testid="scheduled-chat-closed-notice">
                Conversa encerrada porque a viagem ou reserva foi concluída/cancelada.
              </span>
            </>
          )}
        </div>

        {/* Messages Thread */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 pm-canvas">
          {chatMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 space-y-2">
              <div className="w-12 h-12 rounded-2xl pm-subcard border flex items-center justify-center text-[#2563EB] dark:text-blue-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-[#2563EB]" />
                <span>Chat privado com {counterpartName.split(' ')[0]}</span>
              </p>
              <p className="text-xs pm-text-muted max-w-xs leading-relaxed">
                Outros passageiros não têm acesso a esta conversa. Combine detalhes do embarque e horário com segurança.
              </p>
            </div>
          ) : (
            chatMessages.map((msg) => {
              const isMine = msg.senderId === currentUserId;
              return (
                <div
                  key={msg.id}
                  data-testid={isMine ? 'scheduled-chat-msg-mine' : 'scheduled-chat-msg-theirs'}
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

        {/* Quick Replies */}
        {canSend && (
          <div className="px-3 py-2 border-t pm-divider pm-card flex flex-wrap items-center gap-1.5 shrink-0">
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
        )}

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
              disabled={!canSend || sending}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                canSend
                  ? `Mensagem para ${counterpartName.split(' ')[0]}...`
                  : 'Chat encerrado'
              }
              aria-label="Escrever mensagem no chat privado"
              data-testid="scheduled-chat-input"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border pm-input text-sm focus:outline-none focus:border-[#2563EB] disabled:opacity-55"
            />
            <button
              type="submit"
              disabled={!canSend || sending || !draft.trim()}
              aria-label="Enviar mensagem"
              data-testid="scheduled-chat-send-btn"
              className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Enviar</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
