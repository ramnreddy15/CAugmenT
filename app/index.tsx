import React, { useMemo, useState } from 'react';
import { Image, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { AppScreen } from '@/components/AppScreen';
import { Icon } from '@/components/Icon';
import { MACHINE_FAMILIES } from '@/constants/inspection';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useFavorites } from '@/hooks/useFavorites';
import { usePressScale } from '@/hooks/usePressScale';
import { generateChecklist } from '@/services/inspectionApi';
import { useInspectionStore } from '@/store/inspectionStore';
import { MachineFamily } from '@/types/inspection';

type RowProps = {
  item: MachineFamily;
  index: number;
  isFav: boolean;
  onPress: (m: MachineFamily) => void;
  onToggleFav: (id: string) => void;
};

const MachineRow = ({ item, index, isFav, onPress, onToggleFav }: RowProps) => {
  const { colors } = useAppTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();

  return (
    <Animated.View entering={FadeIn.delay(index * 25).duration(250)}>
      <Animated.View style={animatedStyle}>
        <View style={styles.row}>
          <Pressable
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            onPress={() => onPress(item)}
            style={styles.rowMain}
          >
            <Text style={[styles.rowLabel, { color: colors.text }]}>{item.label}</Text>
            <Icon name="chevron-right" size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onToggleFav(item.id);
            }}
            hitSlop={8}
            style={styles.favBtn}
          >
            <Icon
              name={isFav ? 'star' : 'star-outline'}
              size={20}
              color={isFav ? colors.accent : colors.textMuted}
            />
          </Pressable>
        </View>
        <View style={[styles.separator, { backgroundColor: colors.separator }]} />
      </Animated.View>
    </Animated.View>
  );
};

export default function Home() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const setActiveMachine = useInspectionStore((s) => s.setActiveMachine);
  const pushFeedEntry = useInspectionStore((s) => s.pushFeedEntry);
  const { isFavorite, toggle, favorites, loaded } = useFavorites();
  const [search, setSearch] = useState('');
  const [settingUpId, setSettingUpId] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const sections = useMemo(() => {
    if (!loaded) return [];

    const q = search.toLowerCase().trim();
    const all = q
      ? MACHINE_FAMILIES.filter((m) => m.label.toLowerCase().includes(q))
      : MACHINE_FAMILIES;

    const favs = all.filter((m) => favorites.has(m.id));
    const standard = all.filter((m) => m.category === 'standard' && !favorites.has(m.id));
    const application = all.filter((m) => m.category === 'application' && !favorites.has(m.id));

    const result: { title: string; data: MachineFamily[] }[] = [];
    if (favs.length > 0) result.push({ title: 'FAVORITES', data: favs });
    if (standard.length > 0) result.push({ title: 'MACHINE FAMILIES', data: standard });
    if (application.length > 0) result.push({ title: 'APPLICATION SPECIFIC', data: application });
    return result;
  }, [search, favorites, loaded]);

  const go = async (machine: MachineFamily) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSetupError(null);
    setSettingUpId(machine.id);
    try {
      await generateChecklist({
        part: machine.apiPart,
        manualHint: machine.manualHint ?? 'GC',
        forceRegenerate: false,
        onFeedStep: pushFeedEntry,
      });
      setActiveMachine(machine);
      router.push('/inspection');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to prepare checklist';
      setSetupError(msg);
    } finally {
      setSettingUpId(null);
    }
  };

  return (
    <AppScreen>
      <View style={styles.header}>
        <Image
          source={require('../cat.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={[styles.subtitle, { color: colors.textSoft }]}>
          Select a machine to inspect
        </Text>
      </View>

      <View style={[styles.searchWrap, { backgroundColor: colors.card }]}>
        <Text style={[styles.searchIcon, { color: colors.textMuted }]}>⌕</Text>
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search machines..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
        />
      </View>

      {setupError ? (
        <Text style={[styles.errorText, { color: colors.red }]} numberOfLines={2}>
          {setupError}
        </Text>
      ) : null}

      {sections.length === 0 && loaded ? (
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {search ? `No machines match "${search}"` : 'No machines available'}
          </Text>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => (
            <MachineRow
              item={item}
              index={index}
              isFav={isFavorite(item.id)}
              onPress={settingUpId ? () => undefined : go}
              onToggleFav={toggle}
            />
          )}
          renderSectionHeader={({ section }) => (
            <Text style={[styles.sectionHeader, { color: colors.textSoft }]}>
              {section.title}
            </Text>
          )}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
        />
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: 12,
    paddingBottom: 20,
    alignItems: 'center',
  },
  logo: {
    width: 150,
    height: 42,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '400',
    textAlign: 'center',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 20,
  },
  searchIcon: {
    fontSize: 18,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '400',
    padding: 0,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 16,
    marginBottom: 8,
  },
  errorText: {
    fontSize: 12,
    marginBottom: 8,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
  },
  rowLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  favBtn: {
    paddingLeft: 12,
    paddingVertical: 12,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  list: {
    paddingBottom: 40,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
  },
});
