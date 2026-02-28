import React, { useRef, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { AiFeedEntry } from '@/types/inspection';
import { useAppTheme } from '@/hooks/useAppTheme';

type Props = {
  entries: AiFeedEntry[];
  status: string;
};

export const AiFeedPanel = ({ entries, status }: Props) => {
  const { colors } = useAppTheme();
  const scrollRef = useRef<ScrollView>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [entries.length, open]);

  const toggle = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setOpen((p) => !p);
  };

  const count = entries.length;

  return (
    <View style={styles.container}>
      {/* Circle button */}
      <Pressable onPress={toggle} style={[styles.circle, { backgroundColor: colors.glassHeavy }]}>
        <View style={[styles.dot, { backgroundColor: count > 0 ? colors.accent : colors.textMuted }]} />
        {count > 0 && (
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <Text style={styles.badgeText}>{count}</Text>
          </View>
        )}
      </Pressable>

      {/* Expanded log */}
      {open && (
        <Animated.View
          entering={FadeIn.duration(200)}
          exiting={FadeOut.duration(150)}
          style={[styles.panel, { backgroundColor: colors.glassHeavy }]}
        >
          <View style={styles.panelHeader}>
            <Text style={[styles.panelTitle, { color: colors.accent }]}>Activity Log</Text>
            <Pressable onPress={toggle} hitSlop={12}>
              <Text style={[styles.closeBtn, { color: colors.textMuted }]}>Close</Text>
            </Pressable>
          </View>
          <ScrollView
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            style={styles.scroll}
          >
            {count === 0 ? (
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No activity yet
              </Text>
            ) : (
              entries.map((e) => (
                <Text
                  key={e.id}
                  style={[
                    styles.line,
                    e.role === 'operator'
                      ? { color: 'rgba(255,255,255,0.7)', fontStyle: 'italic' }
                      : { color: 'rgba(255,255,255,0.85)' },
                  ]}
                >
                  {e.text}
                </Text>
              ))
            )}
          </ScrollView>
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-end',
  },
  circle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: '#000000',
    fontSize: 10,
    fontWeight: '700',
  },
  panel: {
    marginTop: 8,
    borderRadius: 14,
    padding: 14,
    width: 280,
    maxHeight: 220,
  },
  panelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  panelTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  closeBtn: {
    fontSize: 13,
    fontWeight: '500',
  },
  scroll: {
    flexGrow: 0,
  },
  line: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 5,
  },
  emptyText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
});
