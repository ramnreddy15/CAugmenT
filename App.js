import 'react-native-gesture-handler';
import React, { useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import HomeScreen from './screens/HomeScreen';
import CameraScreen from './screens/CameraScreen';
import ReportScreen from './screens/ReportScreen';
import HistoryScreen from './screens/HistoryScreen';
import { getFonts } from './utils/fonts';

const Stack = createStackNavigator();

SplashScreen.preventAutoHideAsync();

export default function App() {
  // Load fonts - if files don't exist, getFonts() may throw
  // In that case, we'll use an empty object and system fonts will be used
  let fontsToLoad = {};
  try {
    fontsToLoad = getFonts();
  } catch (error) {
    // Fonts not found - will use system fonts
    console.warn('Custom fonts not available, using system fonts');
  }
  
  // Always call useFonts hook (React rules)
  const [fontsLoaded, fontError] = useFonts(fontsToLoad);

  const hasFontsToLoad = Object.keys(fontsToLoad).length > 0;
  const readyToShow = !hasFontsToLoad || fontsLoaded || fontError;

  useEffect(() => {
    if (!readyToShow) return;
    SplashScreen.hideAsync();
  }, [readyToShow]);

  // When no fonts to load, hide splash as soon as we're mounted
  useEffect(() => {
    if (!hasFontsToLoad) SplashScreen.hideAsync();
  }, [hasFontsToLoad]);

  // Fallback: ensure splash never stays forever
  useEffect(() => {
    const t = setTimeout(() => SplashScreen.hideAsync(), 1500);
    return () => clearTimeout(t);
  }, []);

  // Show app (fonts are optional, will use system fonts if custom fonts unavailable)
  if (hasFontsToLoad && !fontsLoaded && !fontError) {
    return null; // Still loading fonts
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NavigationContainer>
        <StatusBar style="light" />
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            cardStyleInterpolator: ({ current, layouts }) => {
              return {
                cardStyle: {
                  transform: [
                    {
                      translateX: current.progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [layouts.screen.width, 0],
                      }),
                    },
                  ],
                },
              };
            },
          }}
        >
          <Stack.Screen name="Home" component={HomeScreen} />
          <Stack.Screen name="Camera" component={CameraScreen} />
          <Stack.Screen name="Report" component={ReportScreen} />
          <Stack.Screen name="History" component={HistoryScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </GestureHandlerRootView>
  );
}
