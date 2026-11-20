import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PiraMobiProvider } from '../context/PiraMobiContext';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PiraMobiProvider>
        <StatusBar style="dark" backgroundColor="#F8FAFC" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: '#F8FAFC' },
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="passenger" />
          <Stack.Screen name="driver" />
          <Stack.Screen name="admin" />
        </Stack>
      </PiraMobiProvider>
    </SafeAreaProvider>
  );
}
