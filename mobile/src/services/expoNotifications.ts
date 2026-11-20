import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { registerDevicePushToken } from './firestoreService';

export const ANDROID_PUSH_CHANNEL_ID = 'piramobi-corridas';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function registerAndroidExpoPush(
  userId: string
): Promise<{ token: string | null; message: string }> {
  if (!Device.isDevice) {
    return {
      token: null,
      message: 'Notificações Push nativas requerem um aparelho Android físico.',
    };
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_PUSH_CHANNEL_ID, {
      name: 'Corridas PiraMobi Beta',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
      sound: 'default',
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;
  if (finalStatus !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }

  if (finalStatus !== 'granted') {
    return {
      token: null,
      message: 'Permissão de notificações negada nas configurações do Android.',
    };
  }

  const projectId =
    Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;

  const tokenResult = await Notifications.getExpoPushTokenAsync(
    projectId && projectId !== 'CONFIGURE_SEU_EAS_PROJECT_ID'
      ? { projectId }
      : undefined
  );

  const expoToken = tokenResult.data;
  await registerDevicePushToken(
    userId,
    expoToken,
    Platform.OS === 'ios' ? 'ios' : 'android'
  );

  return {
    token: expoToken,
    message: 'Dispositivo registrado para receber notificações Push de corridas.',
  };
}
