import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  Dimensions,
} from 'react-native';
import { TouchableOpacity } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withTiming,
  interpolate,
} from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';

const { width } = Dimensions.get('window');

export default function HomeScreen({ navigation }) {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  React.useEffect(() => {
    scale.value = withRepeat(
      withSpring(1.05, { damping: 2 }),
      -1,
      true
    );
  }, []);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: scale.value }],
      opacity: opacity.value,
    };
  });

  const handleNewInspection = () => {
    opacity.value = withTiming(0.7, { duration: 100 });
    setTimeout(() => {
      navigation.navigate('Camera');
      opacity.value = withTiming(1, { duration: 300 });
    }, 100);
  };

  const handleViewHistory = () => {
    navigation.navigate('History');
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <LinearGradient
        colors={['#1a1a2e', '#16213e', '#0f3460']}
        style={styles.gradient}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>EagleZero</Text>
            <Text style={styles.subtitle}>AI-Powered Inspection</Text>
          </View>

          {/* Main Action Card */}
          <Animated.View style={[styles.mainCard, animatedStyle]} pointerEvents="box-none">
            <TouchableOpacity
              style={styles.mainButton}
              onPress={handleNewInspection}
              activeOpacity={0.9}
            >
              <LinearGradient
                colors={['#00d4ff', '#0099cc']}
                style={styles.mainButtonGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
              >
                <Text style={styles.mainButtonIcon}>📸</Text>
                <Text style={styles.mainButtonText}>New Inspection</Text>
                <Text style={styles.mainButtonSubtext}>
                  Capture photos and generate AI report
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>

          {/* Feature Cards */}
          <View style={styles.featuresContainer}>
            <TouchableOpacity
              style={styles.featureCard}
              onPress={handleViewHistory}
              activeOpacity={0.8}
            >
              <Text style={styles.featureIcon}>📋</Text>
              <Text style={styles.featureTitle}>Inspection History</Text>
              <Text style={styles.featureDescription}>
                View past reports and insights
              </Text>
            </TouchableOpacity>

            <View style={styles.featureCard}>
              <Text style={styles.featureIcon}>🔍</Text>
              <Text style={styles.featureTitle}>Parts Identification</Text>
              <Text style={styles.featureDescription}>
                AI-powered visual parts matching
              </Text>
            </View>
          </View>

          {/* Stats Section */}
          <View style={styles.statsContainer}>
            <View style={styles.statCard}>
              <Text style={styles.statNumber}>0</Text>
              <Text style={styles.statLabel}>Inspections</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statNumber}>0</Text>
              <Text style={styles.statLabel}>Issues Found</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statNumber}>100%</Text>
              <Text style={styles.statLabel}>AI Accuracy</Text>
            </View>
          </View>
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingTop: 40,
  },
  header: {
    marginBottom: 40,
    alignItems: 'center',
  },
  title: {
    fontSize: 48,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 8,
    letterSpacing: 2,
  },
  subtitle: {
    fontSize: 18,
    fontFamily: 'Inter-Medium',
    color: '#00d4ff',
    letterSpacing: 1,
  },
  mainCard: {
    marginBottom: 30,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#00d4ff',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  mainButton: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  mainButtonGradient: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainButtonIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  mainButtonText: {
    fontSize: 28,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 8,
  },
  mainButtonSubtext: {
    fontSize: 16,
    fontFamily: 'Inter-Regular',
    color: '#e0f7ff',
    textAlign: 'center',
  },
  featuresContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 30,
  },
  featureCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  featureIcon: {
    fontSize: 32,
    marginBottom: 12,
  },
  featureTitle: {
    fontSize: 16,
    fontFamily: 'Inter-SemiBold',
    color: '#ffffff',
    marginBottom: 6,
    textAlign: 'center',
  },
  featureDescription: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
    textAlign: 'center',
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
  },
  statCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  statNumber: {
    fontSize: 24,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
  },
});
