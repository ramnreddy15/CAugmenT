import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { AppHeader } from '@/components/AppHeader';
import { Icon } from '@/components/Icon';
import { AppScreen } from '@/components/AppScreen';
import { useAppTheme } from '@/hooks/useAppTheme';
import { pickPartFromImage } from '@/services/inspectionApi';
import { ApiPartPickResponse } from '@/types/inspection';

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary';
  icon: 'camera' | 'wrench' | 'chevron-right';
};

const ActionButton = ({
  label,
  onPress,
  disabled = false,
  loading = false,
  variant = 'primary',
  icon,
}: ActionButtonProps) => {
  const { colors } = useAppTheme();
  const off = disabled || loading;
  const primary = variant === 'primary';
  const bg = primary ? colors.accent : colors.bgRaised;
  const borderColor = primary ? colors.accent : colors.separator;
  const fg = '#000000';

  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={[
        styles.actionButton,
        {
          backgroundColor: bg,
          borderColor,
          opacity: off ? 0.45 : 1,
        },
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : (
        <View style={styles.actionButtonRow}>
          <Icon name={icon} size={20} color={fg} />
          <Text style={[styles.actionButtonText, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
};

export default function PartsPicker() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiPartPickResponse | null>(null);

  const captureImage = async () => {
    setError(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError('Camera permission is required to capture part images.');
      return;
    }

    const capture = await ImagePicker.launchCameraAsync({
      quality: 1,
      allowsEditing: false,
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
    });

    if (capture.canceled || !capture.assets[0]?.uri) {
      return;
    }

    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setImageUri(capture.assets[0].uri);
    setResult(null);
    setStatus('Image captured. Ready for part analysis.');
  };

  const runAnalysis = async () => {
    if (!imageUri || loading) return;
    setError(null);
    setLoading(true);
    setStatus('Preparing request...');
    setResult(null);
    try {
      const response = await pickPartFromImage({
        imageUri,
        catalogTopK: 3,
        onFeedStep: (entry) => setStatus(entry.text),
      });
      setResult(response);
      setStatus(`Match complete (${response.matches.length} candidate${response.matches.length === 1 ? '' : 's'})`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Part analysis failed';
      setError(message);
      setStatus(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppScreen>
      <AppHeader
        title="Part Picker"
        subtitle="Capture a part image and find closest matches."
        backLabel="Back"
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.separator }]}>
          <Text style={[styles.sectionLabel, { color: colors.textSoft }]}>CAPTURE</Text>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.preview} />
          ) : (
            <View style={[styles.emptyPreview, { borderColor: colors.separator, backgroundColor: colors.bgRaised }]}>
              <Text style={[styles.emptyPreviewText, { color: colors.textMuted }]}>
                Capture an image to start.
              </Text>
            </View>
          )}

          <View style={styles.buttonRow}>
            <ActionButton
              label={imageUri ? 'Retake Image' : 'Capture Image'}
              onPress={captureImage}
              variant="secondary"
              icon="camera"
            />
          </View>

          <ActionButton
            label={loading ? 'Analyzing...' : 'Run Part Picker (Top 3)'}
            onPress={runAnalysis}
            loading={loading}
            disabled={!imageUri || loading}
            icon="wrench"
          />
        </View>

        {status ? (
          <Text style={[styles.statusText, { color: colors.textSoft }]}>{status}</Text>
        ) : null}

        {error ? (
          <View style={[styles.errorCard, { borderColor: colors.separator, backgroundColor: colors.card }]}>
            <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator color={colors.textMuted} style={styles.loader} />
        ) : null}

        {result ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.separator }]}>
            <Text style={[styles.sectionLabel, { color: colors.textSoft }]}>BEST MATCH</Text>
            <Text style={[styles.partName, { color: colors.text }]}>
              {result.closest_part.part_number} - {result.closest_part.part_name}
            </Text>
            <Text style={[styles.partMeta, { color: colors.textMuted }]}>
              {result.closest_part.category} - {result.closest_part.short_desc}
            </Text>
            {result.closest_part.characteristics ? (
              <Text style={[styles.partMeta, { color: colors.textSoft }]}>
                {result.closest_part.characteristics}
              </Text>
            ) : null}

            {result.closest_part.url ? (
              <View style={styles.openLinkBtn}>
                <ActionButton
                  label="Open Part Link"
                  variant="secondary"
                  icon="chevron-right"
                  onPress={() => {
                    Linking.openURL(result.closest_part.url).catch(() => undefined);
                  }}
                />
              </View>
            ) : null}

            <Text style={[styles.matchesTitle, { color: colors.textSoft }]}>OTHER CANDIDATES</Text>
            <View style={styles.matchesList}>
              {result.matches.map((match, index) => (
                <View
                  key={`${match.part_number}-${index}`}
                  style={[styles.matchCard, { borderColor: colors.separator, backgroundColor: colors.bgRaised }]}
                >
                  <View style={styles.matchHeader}>
                    <Text style={[styles.matchNumber, { color: colors.text }]}>
                      {index + 1}. {match.part_number}
                    </Text>
                    <Text style={[styles.matchSimilarity, { color: colors.accent }]}>
                      {(match.similarity * 100).toFixed(1)}%
                    </Text>
                  </View>
                  <Text style={[styles.matchName, { color: colors.textSoft }]}>{match.part_name}</Text>
                  <Text style={[styles.matchMeta, { color: colors.textMuted }]}>
                    {match.category} - {match.short_desc}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 42,
    rowGap: 12,
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  actionButton: {
    minHeight: 54,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  actionButtonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 8,
  },
  preview: {
    width: '100%',
    height: 220,
    borderRadius: 14,
    marginBottom: 10,
  },
  emptyPreview: {
    borderWidth: 1,
    borderRadius: 14,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  emptyPreviewText: {
    fontSize: 13,
    textAlign: 'center',
  },
  buttonRow: {
    marginBottom: 10,
  },
  statusText: {
    fontSize: 16,
    fontWeight: '500',
  },
  errorCard: {
    borderWidth: 1.2,
    borderRadius: 14,
    padding: 10,
  },
  errorText: {
    fontSize: 16,
    lineHeight: 22,
  },
  loader: {
    marginTop: 4,
  },
  partName: {
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 28,
  },
  partMeta: {
    marginTop: 4,
    fontSize: 16,
    lineHeight: 22,
  },
  openLinkBtn: {
    marginTop: 10,
    marginBottom: 6,
  },
  matchesTitle: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  matchesList: {
    marginTop: 8,
    rowGap: 8,
  },
  matchCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  matchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  matchNumber: {
    fontSize: 16,
    fontWeight: '700',
  },
  matchSimilarity: {
    fontSize: 15,
    fontWeight: '700',
  },
  matchName: {
    marginTop: 3,
    fontSize: 16,
    fontWeight: '500',
  },
  matchMeta: {
    marginTop: 4,
    fontSize: 14,
    lineHeight: 20,
  },
});
