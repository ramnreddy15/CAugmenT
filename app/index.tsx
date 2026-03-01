import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { AppScreen } from '@/components/AppScreen';
import { Icon } from '@/components/Icon';
import { useAppTheme } from '@/hooks/useAppTheme';

type ModeCardProps = {
  title: string;
  subtitle: string;
  icon: 'check' | 'camera' | 'mic';
  onPress: () => void;
};

const ModeCard = ({ title, subtitle, icon, onPress }: ModeCardProps) => {
  const { colors } = useAppTheme();

  return (
    <Pressable
      onPress={async () => {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={[
        styles.modeCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.separator,
          shadowColor: 'rgba(0,0,0,0.18)',
        },
      ]}
    >
      <View style={[styles.modeIconWrap, { backgroundColor: colors.accent }]}>
        <Icon name={icon} size={26} color="#000000" />
      </View>
      <View style={styles.modeCopy}>
        <Text style={[styles.modeTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.modeSubtitle, { color: colors.textSoft }]}>{subtitle}</Text>
      </View>
      <Text style={[styles.modeChevron, { color: colors.accent }]}>›</Text>
    </Pressable>
  );
};

export default function Home() {
  const router = useRouter();
  const { colors } = useAppTheme();

  return (
    <AppScreen>
      <Image
        source={require('../american_worker.png')}
        style={styles.bgImage}
        resizeMode="cover"
      />
      <View style={[styles.bgOverlay, { backgroundColor: colors.bg }]} />

      <View style={styles.header}>
        <Text style={[styles.brandTitle, { color: colors.text }]}>CAugmenT</Text>
        <Image
          source={require('../cat.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={[styles.subtitle, { color: colors.textSoft }]}>
          Choose a workflow
        </Text>
      </View>

      <View style={styles.buttonStack}>
        <ModeCard
          title="Inspection"
          subtitle="Select machine and run visual checklist"
          icon="check"
          onPress={() => router.push('/inspection-setup')}
        />
        <ModeCard
          title="Part Picker"
          subtitle="Capture part photo and identify top matches"
          icon="camera"
          onPress={() => router.push('/parts-picker')}
        />
        <ModeCard
          title="Engine Analyzer"
          subtitle="Record engine clip and check for anomalies"
          icon="mic"
          onPress={() => router.push('/engine-diagnoser')}
        />
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  bgImage: {
    ...StyleSheet.absoluteFillObject,
  },
  bgOverlay: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.8,
  },
  header: {
    paddingTop: 18,
    paddingBottom: 22,
    alignItems: 'center',
  },
  brandTitle: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  logo: {
    width: 196,
    height: 54,
  },
  subtitle: {
    marginTop: 8,
    fontSize: 18,
    fontWeight: '400',
    textAlign: 'center',
  },
  buttonStack: {
    flex: 1,
    justifyContent: 'center',
    rowGap: 16,
  },
  modeCard: {
    minHeight: 128,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  modeCopy: {
    flex: 1,
    paddingRight: 12,
    paddingLeft: 14,
  },
  modeIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  modeSubtitle: {
    marginTop: 6,
    fontSize: 17,
    lineHeight: 24,
  },
  modeChevron: {
    fontSize: 34,
    lineHeight: 34,
    fontWeight: '500',
  },
});
