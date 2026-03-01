import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Audio } from 'expo-av';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AiFeedPanel } from '@/components/AiFeedPanel';
import { AppButton } from '@/components/AppButton';
import { AppScreen } from '@/components/AppScreen';
import { Icon } from '@/components/Icon';
import { VoiceOrb } from '@/components/VoiceOrb';
import { useAppTheme } from '@/hooks/useAppTheme';
import { analyzeFrame, fetchFinalChecklist } from '@/services/inspectionApi';
import { useInspectionStore } from '@/store/inspectionStore';
import { Anomaly } from '@/types/inspection';

const MIN_ZOOM = 0;
const MAX_ZOOM = 1;

const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));

function computeReportFromAnomalies(anomalies: Anomaly[]): { overallStatus: 'Passed' | 'Failed'; overallScore: number } {
  if (anomalies.length === 0) return { overallStatus: 'Passed', overallScore: 100 };
  const scored = anomalies.filter((item) => typeof item.score === 'number');
  const avgScore =
    scored.length > 0
      ? scored.reduce((sum, item) => sum + (item.score ?? 0), 0) / scored.length
      : 100;
  const hasCritical = anomalies.some((item) => item.severity === 'Critical');
  return {
    overallStatus: hasCritical || (scored.length > 0 && avgScore < 60) ? 'Failed' : 'Passed',
    overallScore: Math.round(avgScore),
  };
}

export default function Inspection() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState('Initializing camera...');
  const [zoom, setZoom] = useState(0);
  const [focusMode, setFocusMode] = useState<'on' | 'off'>('off');
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const cam = useRef<CameraView | null>(null);
  const audioRef = useRef<Audio.Recording | null>(null);
  const manualTorch = useRef(false);
  const analyzingRef = useRef(false);
  const frameCount = useRef(0);
  const mountedRef = useRef(true);
  const recordingRef = useRef(false);
  const zoomRef = useRef(0);
  const pinchStartZoomRef = useRef(0);
  const focusResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const machine = useInspectionStore((s) => s.activeMachine);
  const feed = useInspectionStore((s) => s.feed);
  const push = useInspectionStore((s) => s.pushFeedEntry);
  const addAnomaly = useInspectionStore((s) => s.addAnomaly);
  const latestReport = useInspectionStore((s) => s.latestReport);
  const setReport = useInspectionStore((s) => s.setReport);

  useEffect(() => {
    Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);

  useEffect(() => {
    return () => {
      if (focusResetTimerRef.current) {
        clearTimeout(focusResetTimerRef.current);
        focusResetTimerRef.current = null;
      }
    };
  }, []);

  const triggerTapFocus = useCallback((x: number, y: number) => {
    setFocusPoint({ x, y });
    setFocusMode('on');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    if (focusResetTimerRef.current) {
      clearTimeout(focusResetTimerRef.current);
    }
    focusResetTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setFocusMode('off');
      setFocusPoint(null);
    }, 850);
  }, []);

  const pinchGesture = Gesture.Pinch()
    .runOnJS(true)
    .onBegin(() => {
      pinchStartZoomRef.current = zoomRef.current;
    })
    .onUpdate((event) => {
      const nextZoom = clampZoom(pinchStartZoomRef.current + (event.scale - 1) * 0.35);
      setZoom(nextZoom);
    });

  const tapGesture = Gesture.Tap()
    .runOnJS(true)
    .onEnd((event, success) => {
      if (!success) return;
      triggerTapFocus(event.x, event.y);
    });

  const cameraGesture = Gesture.Simultaneous(pinchGesture, tapGesture);

  const stopCaptureLoop = useCallback(() => {
    mountedRef.current = false;
  }, []);

  const startNarrationRecording = useCallback(async () => {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
    const { recording: rec } = await Audio.Recording.createAsync(
      Audio.RecordingOptionsPresets.HIGH_QUALITY
    );
    audioRef.current = rec;
    setRecording(true);
    return rec;
  }, []);

  const spliceNarrationSegment = useCallback(async (): Promise<string | null> => {
    if (!recordingRef.current || !audioRef.current) return null;
    const current = audioRef.current;
    let segmentUri: string | null = null;
    try {
      await current.stopAndUnloadAsync();
      segmentUri = current.getURI() ?? null;
    } catch {
      segmentUri = null;
    } finally {
      audioRef.current = null;
    }

    try {
      await startNarrationRecording();
    } catch {
      // Keep inspection running even if we fail to resume narration capture.
      setRecording(false);
    }
    return segmentUri;
  }, [startNarrationRecording]);

  const captureAndAnalyze = useCallback(async () => {
    if (analyzingRef.current || !cam.current || !mountedRef.current || !machine || !isFocused) return;
    analyzingRef.current = true;
    frameCount.current += 1;
    const frame = frameCount.current;

    push({
      id: `${Date.now()}-snap`,
      role: 'system',
      text: `📸 Frame ${frame} captured — sending to AI...`,
    });
    setStatus(`Analyzing frame ${frame}...`);

    try {
      const photo = await cam.current.takePictureAsync({
        quality: 1,
        skipProcessing: false,
      });
      if (!photo?.uri) {
        analyzingRef.current = false;
        return;
      }

      const splicedAudioUri = await spliceNarrationSegment();
      if (splicedAudioUri) {
        push({
          id: `${Date.now()}-audio-segment`,
          role: 'system',
          text: '🎙️ Narration segment captured for this frame',
        });
      }

      const anomaly = await analyzeFrame({
        part: machine.apiPart,
        imageUri: photo.uri,
        audioUri: splicedAudioUri ?? undefined,
        onFeedStep: (entry) => {
          if (mountedRef.current) push(entry);
        },
      });

      if (!mountedRef.current) return;

      if (!anomaly) {
        setStatus('Scanning...');
        return;
      }

      addAnomaly(anomaly);

      const directionsText =
        (typeof anomaly.inspectorDirections === 'string'
          ? anomaly.inspectorDirections
          : // Defensive fallback for mixed API payload shapes.
            (anomaly as unknown as { inspector_directions?: string | null }).inspector_directions) ??
        null;

      if (directionsText?.trim()) {
        const wasRecording = recordingRef.current;
        if (wasRecording) {
          try {
            await audioRef.current?.stopAndUnloadAsync();
          } catch { /* ok */ }
          audioRef.current = null;
        }
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        }).catch(() => {});
        Speech.stop();
        const restoreRecording = () => {
          if (wasRecording && mountedRef.current) {
            startNarrationRecording()
              .catch(() => {});
          }
        };

        Speech.speak(directionsText.trim(), {
          language: 'en-US',
          rate: 1.0,
          pitch: 1.0,
          onDone: restoreRecording,
          onStopped: restoreRecording,
        });
      }

      if (anomaly.severity === 'Critical') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      setStatus(`${anomaly.component}: ${anomaly.severity}`);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unknown error';
      push({
        id: `${Date.now()}-err`,
        role: 'system',
        text: `⚠️ Frame ${frame} failed: ${msg}`,
      });
      setStatus('Scanning...');
    } finally {
      analyzingRef.current = false;
    }
  }, [push, addAnomaly, machine, spliceNarrationSegment, startNarrationRecording, isFocused]);

  useEffect(() => {
    if (isFocused) return;
    stopCaptureLoop();
    Speech.stop();
    if (audioRef.current) {
      audioRef.current.stopAndUnloadAsync().catch(() => undefined);
      audioRef.current = null;
    }
    setRecording(false);
    Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
  }, [isFocused, stopCaptureLoop]);

  useFocusEffect(
    useCallback(() => {
      if (!permission?.granted || !machine) return () => {};

      mountedRef.current = true;
      setStatus('Ready to capture');
      push({
        id: `${Date.now()}-init`,
        role: 'system',
        text: 'Manual capture ready — tap CAPTURE to analyze a frame',
      });

      return () => stopCaptureLoop();
    }, [permission?.granted, machine, push, stopCaptureLoop])
  );

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.stopAndUnloadAsync().catch(() => undefined);
    };
  }, []);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      try {
        await audioRef.current?.stopAndUnloadAsync();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      } catch { /* already stopped */ }
      audioRef.current = null;
      setRecording(false);
      push({ id: `${Date.now()}-mic`, role: 'operator', text: 'Narration stopped' });
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      try {
        const { granted } = await Audio.requestPermissionsAsync();
        if (!granted) return;
        await startNarrationRecording();
        push({ id: `${Date.now()}-mic`, role: 'operator', text: 'Narration started...' });
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch {
        setRecording(false);
        push({ id: `${Date.now()}-mic`, role: 'system', text: '⚠️ Mic unavailable' });
      }
    }
  }, [recording, push, startNarrationRecording]);

  const finishInspection = useCallback(async () => {
    Speech.stop();
    stopCaptureLoop();

    if (audioRef.current) {
      try {
        await audioRef.current.stopAndUnloadAsync();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      } catch { /* already stopped */ }
      audioRef.current = null;
      setRecording(false);
    }

    if (machine) {
      try {
        setStatus('Building final checklist...');
        const finalResult = await fetchFinalChecklist({
          part: machine.apiPart,
          onFeedStep: (entry) => {
            if (mountedRef.current) push(entry);
          },
        });
        const baseReport = useInspectionStore.getState().latestReport;
        if (baseReport) {
          const priorItemFrameByChecklist = new Map(
            baseReport.anomalies.map((item) => [item.checklistItem.toLowerCase(), item.imageUri ?? null])
          );
          const mergedFinalItems = finalResult.anomalies.map((item) => ({
            ...item,
            imageUri:
              item.imageUri ??
              priorItemFrameByChecklist.get(item.checklistItem.toLowerCase()) ??
              null,
          }));
          const finalItems =
            mergedFinalItems.length > 0 ? mergedFinalItems : baseReport.anomalies;
          const computed = computeReportFromAnomalies(finalItems);
          setReport({
            ...baseReport,
            anomalies: finalItems,
            overallStatus: finalResult.overallStatus ?? computed.overallStatus,
            overallScore: finalResult.overallScore ?? computed.overallScore,
            inspectedAt: new Date().toISOString(),
            finalChecklist: finalResult.finalChecklist,
          });
          if (finalResult.anomalies.length === 0) {
            push({
              id: `${Date.now()}-final-checklist-empty`,
              role: 'system',
              text: 'Final checklist returned no items; showing collected inspection results.',
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        push({
          id: `${Date.now()}-final-checklist-err`,
          role: 'system',
          text: `⚠️ Final checklist unavailable: ${msg}`,
        });
        return;
      }
    }

    router.push('/report');
  }, [machine, push, router, setReport, stopCaptureLoop]);

  if (!machine) {
    return (
      <AppScreen>
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.textSoft }]}>No machine selected.</Text>
          <AppButton label="Go back" variant="secondary" onPress={() => router.replace('/')} />
        </View>
      </AppScreen>
    );
  }

  if (!permission) {
    return (
      <AppScreen>
        <View style={styles.empty}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      </AppScreen>
    );
  }

  if (!permission.granted) {
    return (
      <AppScreen>
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.textSoft }]}>
            Camera access is needed to inspect equipment.
          </Text>
          <AppButton label="Allow Camera" onPress={requestPermission} />
        </View>
      </AppScreen>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: '#000000' }]}>
      <GestureDetector gesture={cameraGesture}>
        <View style={StyleSheet.absoluteFill}>
          <CameraView
            ref={cam}
            style={StyleSheet.absoluteFill}
            facing="back"
            active={isFocused}
            enableTorch={torch}
            zoom={zoom}
            autofocus={focusMode}
          />
          {focusPoint ? (
            <View
              pointerEvents="none"
              style={[
                styles.focusRing,
                {
                  borderColor: colors.accent,
                  left: focusPoint.x - 26,
                  top: focusPoint.y - 26,
                },
              ]}
            />
          ) : null}
        </View>
      </GestureDetector>

      <View style={[styles.top, { paddingTop: insets.top + 8, backgroundColor: 'rgba(0,0,0,0.58)' }]}>
        <Pressable onPress={() => router.back()} hitSlop={16}>
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={[styles.machineTag, { color: 'rgba(255,255,255,0.55)' }]}>
          {machine.label}
        </Text>
        <View style={{ width: 50 }} />
      </View>

      <View style={[styles.feedAnchor, { top: insets.top + 4 }]}>
        <AiFeedPanel entries={feed} status={status} />
      </View>

      <View
        style={[
          styles.zoomWrap,
          { right: 14, bottom: insets.bottom + 92, backgroundColor: 'rgba(0,0,0,0.72)' },
        ]}
      >
        <Pressable
          style={styles.zoomBtn}
          onPress={() => setZoom((prev) => clampZoom(Number((prev - 0.1).toFixed(2))))}
          hitSlop={10}
        >
          <Text style={styles.zoomBtnText}>-</Text>
        </Pressable>
        <Text style={styles.zoomText}>{Math.round(zoom * 100)}%</Text>
        <Pressable
          style={styles.zoomBtn}
          onPress={() => setZoom((prev) => clampZoom(Number((prev + 0.1).toFixed(2))))}
          hitSlop={10}
        >
          <Text style={styles.zoomBtnText}>+</Text>
        </Pressable>
      </View>

      <View style={[styles.bar, { paddingBottom: insets.bottom + 12, backgroundColor: 'rgba(0,0,0,0.82)' }]}>
        <Pressable
          style={[styles.sideBtn, torch && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
          onPress={() => {
            manualTorch.current = true;
            setTorch((p) => !p);
          }}
        >
          <Icon name="bolt" size={20} color={torch ? colors.accent : 'rgba(255,255,255,0.7)'} />
        </Pressable>

        <Pressable onPress={toggleRecording}>
          <VoiceOrb active={recording} />
        </Pressable>

        <Pressable
          style={[styles.captureBtn, { borderColor: colors.accent, backgroundColor: colors.accent }]}
          onPress={captureAndAnalyze}
        >
          <Text style={[styles.captureBtnText, { color: '#000000' }]}>CAPTURE</Text>
        </Pressable>

        <Pressable style={styles.sideBtn} onPress={finishInspection}>
          <Icon name="check" size={22} color={colors.accent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  cancel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '500',
  },
  machineTag: {
    fontSize: 13,
    fontWeight: '500',
  },
  feedAnchor: {
    position: 'absolute',
    right: 14,
    zIndex: 10,
    alignItems: 'flex-end',
  },
  zoomWrap: {
    position: 'absolute',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    rowGap: 4,
    zIndex: 10,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  zoomBtnText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 22,
  },
  zoomText: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  focusRing: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  sideBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureBtn: {
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureBtnText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    rowGap: 16,
  },
  emptyText: {
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 23,
  },
});
