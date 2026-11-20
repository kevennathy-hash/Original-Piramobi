// Ambient declarations used only when mobile/node_modules is not yet installed locally.
// Once `npm install` runs inside `mobile/`, official React Native & Expo types take precedence.
declare module 'react-native' {
  import type * as React from 'react';
  export interface ViewStyle { [key: string]: unknown }
  export interface TextStyle { [key: string]: unknown }
  export type StyleProp<T> = T | false | null | undefined | ReadonlyArray<StyleProp<T>>;
  export const StyleSheet: {
    create<T extends Record<string, ViewStyle | TextStyle>>(styles: T): T;
  };
  export const Platform: { OS: 'android' | 'ios' | 'web'; select<T>(obj: Partial<Record<'android' | 'ios' | 'web' | 'default', T>>): T };
  export const Alert: { alert(title: string, message?: string, buttons?: Array<{ text: string; onPress?: () => void; style?: string }>): void };
  export const Linking: { openURL(url: string): Promise<boolean>; canOpenURL(url: string): Promise<boolean> };
  export const View: React.ComponentType<{ style?: StyleProp<ViewStyle>; children?: React.ReactNode }>;
  export const Text: React.ComponentType<{ style?: StyleProp<TextStyle>; numberOfLines?: number; children?: React.ReactNode }>;
  export const ScrollView: React.ComponentType<{ style?: StyleProp<ViewStyle>; contentContainerStyle?: StyleProp<ViewStyle>; keyboardShouldPersistTaps?: string; horizontal?: boolean; children?: React.ReactNode }>;
  export const TouchableOpacity: React.ComponentType<{ style?: StyleProp<ViewStyle>; onPress?: () => void; disabled?: boolean; activeOpacity?: number; accessibilityLabel?: string; children?: React.ReactNode }>;
  export const TextInput: React.ComponentType<{ style?: StyleProp<TextStyle>; value?: string; onChangeText?: (text: string) => void; placeholder?: string; placeholderTextColor?: string; secureTextEntry?: boolean; keyboardType?: string; autoCapitalize?: string; editable?: boolean; multiline?: boolean }>;
  export const ActivityIndicator: React.ComponentType<{ size?: 'small' | 'large' | number; color?: string }>;
  export const KeyboardAvoidingView: React.ComponentType<{ style?: StyleProp<ViewStyle>; behavior?: 'height' | 'position' | 'padding'; children?: React.ReactNode }>;
  export const Modal: React.ComponentType<{ visible?: boolean; transparent?: boolean; animationType?: string; onRequestClose?: () => void; children?: React.ReactNode }>;
  export const Switch: React.ComponentType<{ value?: boolean; onValueChange?: (val: boolean) => void; disabled?: boolean; trackColor?: { false?: string; true?: string }; thumbColor?: string }>;
  export type AppStateStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';
  export const AppState: {
    currentState: AppStateStatus;
    addEventListener(type: 'change', listener: (state: AppStateStatus) => void): { remove(): void };
  };
}

declare module '@react-native-async-storage/async-storage' {
  const AsyncStorage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
    getAllKeys(): Promise<readonly string[]>;
    multiRemove(keys: readonly string[]): Promise<void>;
  };
  export default AsyncStorage;
}

declare module 'react-native-safe-area-context' {
  import type * as React from 'react';
  export const SafeAreaProvider: React.ComponentType<{ children?: React.ReactNode }>;
  export const SafeAreaView: React.ComponentType<{ style?: unknown; edges?: string[]; children?: React.ReactNode }>;
}

declare module 'expo-router' {
  import type * as React from 'react';
  export const Stack: React.ComponentType<{ screenOptions?: Record<string, unknown>; children?: React.ReactNode }> & {
    Screen: React.ComponentType<{ name: string; options?: Record<string, unknown> }>;
  };
  export function useRouter(): {
    push(href: string): void;
    replace(href: string): void;
    back(): void;
  };
}

declare module 'expo-status-bar' {
  import type * as React from 'react';
  export const StatusBar: React.ComponentType<{ style?: 'auto' | 'inverted' | 'light' | 'dark'; backgroundColor?: string }>;
}

declare module 'expo-location' {
  export const Accuracy: { Balanced: number; High: number };
  export function requestForegroundPermissionsAsync(): Promise<{ status: string }>;
  export function getCurrentPositionAsync(options?: Record<string, unknown>): Promise<{ coords: { latitude: number; longitude: number } }>;
  export function watchPositionAsync(
    options: { accuracy?: number; timeInterval?: number; distanceInterval?: number },
    callback: (loc: { coords: { latitude: number; longitude: number } }) => void
  ): Promise<{ remove(): void }>;
}

declare module 'expo-notifications' {
  export const AndroidImportance: { MAX: number; HIGH: number; DEFAULT: number };
  export function setNotificationHandler(handler: Record<string, unknown>): void;
  export function setNotificationChannelAsync(id: string, config: Record<string, unknown>): Promise<void>;
  export function getPermissionsAsync(): Promise<{ status: string }>;
  export function requestPermissionsAsync(): Promise<{ status: string }>;
  export function getExpoPushTokenAsync(options?: { projectId?: string }): Promise<{ data: string }>;
}

declare module 'expo-device' {
  export const isDevice: boolean;
}

declare module 'expo-constants' {
  const Constants: {
    expoConfig?: { extra?: { eas?: { projectId?: string } } };
    easConfig?: { projectId?: string };
  };
  export default Constants;
}

declare module '@expo/vector-icons' {
  import type * as React from 'react';
  export const Ionicons: React.ComponentType<{ name: string; size?: number; color?: string; style?: unknown }>;
}
