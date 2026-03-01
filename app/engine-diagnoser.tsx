import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Audio } from 'expo-av';
import { AppHeader } from '@/components/AppHeader';
import { AppScreen } from '@/components/AppScreen';
import { Icon } from '@/components/Icon';
import { useAppTheme } from '@/hooks/useAppTheme';
import { runEngineDiagnosis } from '@/services/inspectionApi';
import { ApiEngineResponse } from '@/types/inspection';

const WAV_RECORDING_OPTIONS: Audio.RecordingOptions = {
  android: {
    extension: '.wav',
    outputFormat: Audio.AndroidOutputFormat.DEFAULT,
    audioEncoder: Audio.AndroidAudioEncoder.DEFAULT,
    sampleRate: 48000,
    numberOfChannels: 1,
    bitRate: 128000,
  },
  ios: {
    extension: '.wav',
    outputFormat: Audio.IOSOutputFormat.LINEARPCM,
    audioQuality: Audio.IOSAudioQuality.MAX,
    sampleRate: 48000,
    numberOfChannels: 1,
    bitRate: 768000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/wav',
    bitsPerSecond: 128000,
  },
  isMeteringEnabled: false,
};

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary';
  icon: 'mic' | 'stop' | 'wrench';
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

export default function EngineDiagnoser() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const recordingRef = useRef<Audio.Recording | null>(null);

  const [recording, setRecording] = useState(false);
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ApiEngineResponse | null>(null);

  useEffect(() => () => {
    recordingRef.current?.stopAndUnloadAsync().catch(() => undefined);
    Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => undefined);
  }, []);

  const startRecording = async () => {
    if (recording || loading) return;
    setError(null);
    setStatus(null);
    setResult(null);
    const permission = await Audio.requestPermissionsAsync();
    if (!permission.granted) {
      setError('Microphone permission is required to record engine audio.');
      return;
    }

    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });
      const { recording: recorder } = await Audio.Recording.createAsync(WAV_RECORDING_OPTIONS);
      recordingRef.current = recorder;
      setRecording(true);
      setStatus('Recording engine audio...');
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to start recording';
      setError(message);
      setRecording(false);
      recordingRef.current = null;
    }
  };

  const stopRecording = async () => {
    if (!recordingRef.current) return;
    try {
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      setRecording(false);
      if (uri) {
        setAudioUri(uri);
        setStatus('Clip captured.');
      } else {
        setStatus('Recording stopped, but no file URI was returned.');
      }
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to stop recording';
      setError(message);
      setRecording(false);
      recordingRef.current = null;
    }
  };

  const runDiagnosis = async () => {
    if (loading || recording) return;
    if (!audioUri) {
      setError('Record a WAV clip before running engine analysis.');
      return;
    }

    setError(null);
    setLoading(true);
    setResult(null);
    setStatus('Preparing engine diagnosis request...');
    try {
      const response = await runEngineDiagnosis({
        audioUri,
        onFeedStep: (entry) => setStatus(entry.text),
      });
      setResult(response);
      setStatus(`Engine diagnosis finished in ${response.metadata.elapsed_ms}ms.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Engine diagnosis failed';
      setError(message);
      setStatus(null);
    } finally {
      setLoading(false);
    }
  };

  const topWindows = result?.engine_inference.top_windows ?? [];
  const firstWindow = topWindows[0] ?? null;
  const firstWindowIsAboveThreshold = firstWindow?.above_threshold === true;
  const firstWindowDescription = result?.engine_inference.top_window_descriptions?.[0]?.descriptions?.[0]?.label ?? null;
  const allGood = Boolean(result && !firstWindowIsAboveThreshold);

  return (
    <AppScreen>
      <AppHeader
        title="Engine Analyzer"
        subtitle="Record and analyze a WAV engine clip."
        backLabel="Back"
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.separator }]}>
          <Text style={[styles.sectionLabel, { color: colors.textSoft }]}>AUDIO</Text>

          <View style={styles.recorderRow}>
            <ActionButton
              label={recording ? 'Stop Recording' : 'Start Recording'}
              onPress={recording ? stopRecording : startRecording}
              disabled={loading}
              variant={recording ? 'secondary' : 'primary'}
              icon={recording ? 'stop' : 'mic'}
            />
            {recording ? (
              <View style={[styles.liveBadge, { backgroundColor: colors.accentSoft }]}>
                <Text style={[styles.liveBadgeText, { color: colors.text }]}>REC</Text>
              </View>
            ) : null}
          </View>

          <Text style={[styles.audioPathText, { color: colors.textSoft }]}>
            {audioUri ? `Clip ready: ${audioUri.split('/').pop() ?? 'audio.wav'}` : 'No clip recorded yet'}
          </Text>

          <ActionButton
            label={loading ? 'Running...' : 'Analyze Engine Audio'}
            onPress={runDiagnosis}
            loading={loading}
            disabled={loading || recording || !audioUri}
            icon="wrench"
          />
        </View>

        {status ? <Text style={[styles.statusText, { color: colors.textSoft }]}>{status}</Text> : null}

        {error ? (
          <View style={[styles.errorCard, { backgroundColor: colors.card, borderColor: colors.separator }]}>
            <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          </View>
        ) : null}

        {loading ? <ActivityIndicator color={colors.textMuted} style={styles.loader} /> : null}

        {result ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.separator }]}>
            <Text style={[styles.sectionLabel, { color: colors.textSoft }]}>RESULT</Text>
            <View style={[styles.resultBanner, { backgroundColor: colors.bgRaised, borderColor: colors.separator }]}>
              {allGood ? (
                <>
                  <Text style={[styles.resultFlag, { color: colors.text }]}>ALL GOOD</Text>
                  <Text style={[styles.resultText, { color: colors.textSoft }]}>
                    Engine sound looks normal.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={[styles.resultFlag, { color: colors.text }]}>ATTENTION NEEDED</Text>
                  <Text style={[styles.resultText, { color: colors.textSoft }]}>
                    {firstWindowDescription ?? 'An anomalous first window was detected.'}
                  </Text>
                  <Text style={[styles.resultMeta, { color: colors.textMuted }]}>
                    Have maintenance check the engine soon.
                  </Text>
                </>
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingBottom: 42,
    rowGap: 14,
  },
  card: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  actionButton: {
    minHeight: 56,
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
  recorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 10,
    marginBottom: 10,
  },
  liveBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  liveBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  audioPathText: {
    fontSize: 16,
    lineHeight: 22,
    marginBottom: 10,
  },
  statusText: {
    fontSize: 16,
    fontWeight: '500',
  },
  errorCard: {
    borderWidth: 1.2,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    fontSize: 16,
    lineHeight: 22,
  },
  loader: {
    marginTop: 4,
  },
  resultBanner: {
    minHeight: 220,
    width: '100%',
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    justifyContent: 'center',
  },
  resultFlag: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  resultText: {
    marginTop: 8,
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '600',
  },
  resultMeta: {
    marginTop: 10,
    fontSize: 16,
    lineHeight: 22,
  },
});
