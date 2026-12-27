import 'expo-sqlite/localStorage/install';
import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import {
  Geist_400Regular,
  Geist_600SemiBold,
  useFonts,
} from '@expo-google-fonts/geist';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ButterthumbProvider } from '@/core';
import { SessionProvider } from '@/core/session';
import { ThemeProvider, useDinnerTheme } from '@/ui';

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { isDark, reduceMotion } = useDinnerTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? 'fade' : 'default',
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="add-dish" options={{ presentation: 'modal' }} />
        <Stack.Screen name="design-system" options={{ presentation: 'modal' }} />
        <Stack.Screen name="onboarding" options={{ presentation: 'modal' }} />
        <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="table" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_600SemiBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SessionProvider>
          <ButterthumbProvider>
            <RootNavigator />
          </ButterthumbProvider>
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
