export const EXPO_PUSH_API_URL = 'https://exp.host/--/api/v2/push/send';
export const ANDROID_PUSH_CHANNEL_ID = 'piramobi-corridas';

export interface ExpoPushPayload {
  title: string;
  body: string;
  data?: Record<string, string | number | boolean | undefined>;
  channelId?: string;
}

export interface ExpoPushMessage {
  to: string;
  sound: 'default';
  title: string;
  body: string;
  priority: 'high';
  channelId: string;
  data?: Record<string, string | number | boolean>;
}

export interface ExpoPushTicketSummary {
  sent: number;
  failed: number;
  invalidTokens: string[];
  details: Array<{
    token: string;
    status: 'ok' | 'error';
    id?: string;
    message?: string;
  }>;
}

const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9\-_:.+=]{6,220}\]$/;

/**
 * Validates whether a token string matches the official Expo Push Token format.
 */
export function isValidExpoPushToken(token: string): boolean {
  return EXPO_TOKEN_REGEX.test(token.trim());
}

/**
 * Builds Expo Push API v2 messages for valid Android/iOS Expo tokens,
 * configuring high priority and the Android notification channel.
 */
export function buildExpoPushMessages(
  tokens: string[],
  payload: ExpoPushPayload
): ExpoPushMessage[] {
  const uniqueValidTokens = Array.from(
    new Set(tokens.map((t) => t.trim()).filter((t) => isValidExpoPushToken(t)))
  );

  const cleanData: Record<string, string | number | boolean> | undefined = payload.data
    ? Object.fromEntries(
        Object.entries(payload.data).filter(
          (entry): entry is [string, string | number | boolean] =>
            entry[1] !== undefined
        )
      )
    : undefined;

  return uniqueValidTokens.map((to) => ({
    to,
    sound: 'default',
    title: payload.title.trim().slice(0, 120),
    body: payload.body.trim().slice(0, 400),
    priority: 'high',
    channelId: payload.channelId || ANDROID_PUSH_CHANNEL_ID,
    ...(cleanData && Object.keys(cleanData).length > 0 ? { data: cleanData } : {}),
  }));
}

/**
 * Parses the ticket array returned by https://exp.host/--/api/v2/push/send.
 */
export function parseExpoPushTickets(
  tokens: string[],
  rawPayload: unknown
): ExpoPushTicketSummary {
  const summary: ExpoPushTicketSummary = {
    sent: 0,
    failed: 0,
    invalidTokens: [],
    details: [],
  };

  if (!rawPayload || typeof rawPayload !== 'object') {
    return summary;
  }

  const data = (rawPayload as { data?: unknown }).data;
  if (!Array.isArray(data)) {
    return summary;
  }

  data.forEach((item, index) => {
    const token = tokens[index] || 'unknown';
    if (item && typeof item === 'object') {
      const rec = item as {
        status?: string;
        id?: string;
        message?: string;
        details?: { error?: string };
      };
      if (rec.status === 'ok') {
        summary.sent += 1;
        summary.details.push({ token, status: 'ok', id: rec.id });
      } else {
        summary.failed += 1;
        const errCode = rec.details?.error;
        if (errCode === 'DeviceNotRegistered') {
          summary.invalidTokens.push(token);
        }
        summary.details.push({
          token,
          status: 'error',
          message: rec.message || errCode || 'Falha no envio Expo Push',
        });
      }
    }
  });

  return summary;
}

/**
 * Dispatches push notifications to the backend proxy (/api/push/send),
 * which forwards them to the official free Expo Push Service (exp.host).
 */
export async function dispatchExpoPush(params: {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string | number | boolean | undefined>;
}): Promise<{ ok: boolean; summary?: ExpoPushTicketSummary; error?: string }> {
  const validTokens = params.tokens.filter((t) => isValidExpoPushToken(t));
  if (validTokens.length === 0) {
    return { ok: false, error: 'Nenhum ExpoPushToken válido registrado.' };
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (typeof window !== 'undefined') {
      try {
        const { auth } = await import('../firebase/config');
        const idToken = await auth.currentUser?.getIdToken();
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      } catch {
        // Ignore when offline or unauthenticated
      }
    }
    const res = await fetch('/api/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        tokens: validTokens,
        title: params.title,
        body: params.body,
        data: params.data,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      summary?: ExpoPushTicketSummary;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: json.error || 'Erro ao enviar push via Expo.' };
    }
    return { ok: Boolean(json.ok), summary: json.summary };
  } catch {
    return { ok: false, error: 'Servidor de envio Push indisponível no momento.' };
  }
}

/**
 * Triggers a native browser Notification when permission has been granted.
 */
export function showBrowserPushNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      tag: 'piramobi-beta-push',
    });
    return true;
  } catch {
    return false;
  }
}
