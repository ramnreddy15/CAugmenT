import 'react-native-gesture-handler';
import React from 'react';
import { useColorScheme } from 'react-native';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  const scheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'fade',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="inspection-setup" />
          <Stack.Screen name="inspection" />
          <Stack.Screen name="report" />
          <Stack.Screen name="parts-picker" />
          <Stack.Screen name="engine-diagnoser" />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
