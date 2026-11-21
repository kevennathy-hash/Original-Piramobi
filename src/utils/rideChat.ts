import type { Ride, RideChatMessage, RideStatus } from '../types';

export const CHAT_ACTIVE_RIDE_STATUSES: readonly RideStatus[] = [
  'accepted',
  'driver_arriving',
  'driver_arrived',
  'in_progress',
];

export const MAX_CHAT_MESSAGE_LENGTH = 400;

export const PASSENGER_QUICK_REPLIES = [
  'Estou saindo agora',
  'Já estou no ponto de embarque',
  'Qual a previsão de chegada?',
  'Pode avisar quando chegar',
] as const;

export const DRIVER_QUICK_REPLIES = [
  'Estou a caminho!',
  'Cheguei ao local de embarque',
  'Qual ponto de referência próximo?',
  'Aguardando você no local',
] as const;

export function isRideChatAvailable(
  ride: Pick<Ride, 'status' | 'driverId'> | null | undefined
): boolean {
  if (!ride || !ride.driverId) return false;
  return CHAT_ACTIVE_RIDE_STATUSES.includes(ride.status);
}

export function sanitizeChatMessageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, MAX_CHAT_MESSAGE_LENGTH);
}

export function validateChatMessageText(raw: string): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  const sanitized = sanitizeChatMessageText(raw);
  if (sanitized.length === 0) {
    return {
      valid: false,
      sanitized: '',
      error: 'Digite uma mensagem antes de enviar.',
    };
  }
  return {
    valid: true,
    sanitized,
  };
}

export function countUnreadChatMessages(
  messages: RideChatMessage[],
  currentUserId: string,
  lastReadAtMs: number
): number {
  if (!currentUserId) return 0;
  return messages.reduce((count, msg) => {
    if (msg.senderId === currentUserId) return count;
    const msgMs = new Date(msg.createdAt).getTime();
    if (Number.isNaN(msgMs) || msgMs > lastReadAtMs) {
      return count + 1;
    }
    return count;
  }, 0);
}

export function formatChatMessageTimeBR(isoDate?: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}
