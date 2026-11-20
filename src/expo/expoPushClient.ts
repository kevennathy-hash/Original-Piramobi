/**
 * Módulo pronto para o build Android APK via Expo (EAS Build).
 *
 * No projeto Expo React Native, instale:
 *   npx expo install expo-notifications expo-device expo-constants
 *
 * Este módulo:
 * 1. Cria o canal de notificação Android de alta prioridade ("piramobi-corridas")
 *    com som e vibração para Android 8+ / Android 13+.
 * 2. Solicita permissão POST_NOTIFICATIONS ao usuário.
 * 3. Obtém o ExponentPushToken[...] real vinculado ao projectId do EAS.
 * 4. Salva o token na coleção Firestore `pushTokens` com `platform: "android"`.
 */

import { ANDROID_PUSH_CHANNEL_ID } from '../services/expoPush';
import { registerDevicePushToken } from '../services/firestoreService';

export interface ExpoPushRegistrationResult {
  token: string | null;
  status: 'registered' | 'permission_denied' | 'physical_device_required' | 'unavailable';
  message: string;
}

/**
 * Registra o dispositivo Android (Expo APK) para receber notificações Push reais
 * via Expo Push Service + Firebase Cloud Messaging (FCM v1).
 */
export async function registerAndroidExpoPushForUser(
  userId: string,
  easProjectId: string
): Promise<ExpoPushRegistrationResult> {
  try {
    // Dynamic imports keep this module safe to bundle in the web preview
    // while executing natively inside Expo / EAS Build Android APKs.
    const Notifications = await (Function('return import("expo-notifications")')() as Promise<any>);
    const Device = await (Function('return import("expo-device")')() as Promise<any>);

    if (!Device?.isDevice) {
      return {
        token: null,
        status: 'physical_device_required',
        message: 'Notificações Push do Expo exigem um aparelho Android físico.',
      };
    }

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });

    // Android 8+ high-importance notification channel for ride alerts
    await Notifications.setNotificationChannelAsync(ANDROID_PUSH_CHANNEL_ID, {
      name: 'Corridas PiraMobi Beta',
      importance: Notifications.AndroidImportance?.MAX ?? 5,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
      sound: 'default',
    });

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      return {
        token: null,
        status: 'permission_denied',
        message: 'Permissão de notificações negada no Android.',
      };
    }

    const tokenResp = await Notifications.getExpoPushTokenAsync({
      projectId: easProjectId,
    });
    const expoToken = String(tokenResp?.data || '');
    if (!expoToken) {
      return {
        token: null,
        status: 'unavailable',
        message: 'Não foi possível obter o ExponentPushToken do Expo.',
      };
    }

    await registerDevicePushToken(userId, expoToken, 'android');

    return {
      token: expoToken,
      status: 'registered',
      message: 'Dispositivo Android registrado com sucesso para receber Push.',
    };
  } catch {
    return {
      token: null,
      status: 'unavailable',
      message: 'Módulo nativo expo-notifications disponível apenas no APK Android gerado pelo Expo.',
    };
  }
}
