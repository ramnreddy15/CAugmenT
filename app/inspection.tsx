import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Audio } from 'expo-av';
import { Camera, useCameraDevice, useCameraPermission, useFrameProcessor } from 'react-native-vision-camera';
import { useTensorflowModel } from 'react-native-fast-tflite';
import { useResizePlugin } from 'vision-camera-resize-plugin';
import { Canvas, Rect } from '@shopify/react-native-skia';
import Animated, { useSharedValue, useAnimatedStyle, runOnJS } from 'react-native-reanimated';
import { useFocusEffect } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AiFeedPanel } from '@/components/AiFeedPanel';
import { AppButton } from '@/components/AppButton';
import { AppScreen } from '@/components/AppScreen';
import { Icon } from '@/components/Icon';
import { VoiceOrb } from '@/components/VoiceOrb';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAutoTorch } from '@/hooks/useAutoTorch';
import { analyzeFrame, fetchFinalChecklist } from '@/services/inspectionApi';
import { useInspectionStore } from '@/store/inspectionStore';
import { Anomaly } from '@/types/inspection';

const CAPTURE_INTERVAL_MS = 5000;
const CAMERA_WARMUP_MS = 2000;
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
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { hasPermission: permissionGranted, requestPermission } = useCameraPermission();
  const permission = { granted: permissionGranted };
  const device = useCameraDevice('back');
  const [torch, setTorch] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState('Initializing camera...');
  const [zoom, setZoom] = useState(0);
  const [focusMode, setFocusMode] = useState<'on' | 'off'>('off');
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const cam = useRef<Camera | null>(null);
  const audioRef = useRef<Audio.Recording | null>(null);

  const tfModel = useTensorflowModel(require('../assets/model.tflite'));
  const model = tfModel.state === 'loaded' ? tfModel.model : undefined;
  const { resize } = useResizePlugin();

  const boxX = useSharedValue(0);
  const boxY = useSharedValue(0);
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(0);
  const boxOpacity = useSharedValue(0);
  const isCapturing = useSharedValue(false);

  // Debug: log model loading state
  useEffect(() => {
    console.log('[TFLite] Model state:', tfModel.state);
    if (tfModel.state === 'error') {
      console.error('[TFLite] Model load error:', tfModel.error);
    }
  }, [tfModel.state]);

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [isPaused, setIsPaused] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<string | null>(null);

  const frameProcessor = useFrameProcessor((frame) => {
    'worklet';
    if (!model || !isCapturing.value) return;

    try {
      const resized = resize(frame, {
        scale: { width: 640, height: 640 },
        pixelFormat: 'rgb',
        dataType: 'uint8',
      });

      const outputs = model.runSync([resized as any]);

      if (outputs && outputs[0]) {
        const data = new Float32Array(outputs[0] as unknown as ArrayBuffer);
        const N = 8400;

        let bestScore = 0;
        let bestIdx = -1;
        for (let i = 0; i < N; i++) {
          for (let c = 0; c < 80; c++) {
            const logit = data[(4 + c) * N + i] ?? 0;
            const score = 1 / (1 + Math.exp(-logit));
            if (score > bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
        }

        const CONFIDENCE_THRESHOLD = 0.25;
        if (bestIdx >= 0 && bestScore > CONFIDENCE_THRESHOLD) {
          let cx = data[0 * N + bestIdx] ?? 0;
          let cy = data[1 * N + bestIdx] ?? 0;
          let w = data[2 * N + bestIdx] ?? 0;
          let h = data[3 * N + bestIdx] ?? 0;

          if (cx > 1.1 || w > 1.1) {
            cx /= 640; cy /= 640; w /= 640; h /= 640;
          }

          boxX.value = cx - w / 2;
          boxY.value = cy - h / 2;
          boxW.value = w;
          boxH.value = h;
          boxOpacity.value = 1;

          console.log('[TFLite] Snapshot detection score:', bestScore.toFixed(3));
        } else {
          boxOpacity.value = 0;
          console.log('[TFLite] No object detected in snapshot.');
        }
      }
      isCapturing.value = false;
      runOnJS(setIsPaused)(true);
    } catch (e: any) {
      console.error('[TFLite] Frame processor error:', String(e));
      isCapturing.value = false;
    }
  }, [model, resize]);

  const boxAnimatedStyle = useAnimatedStyle(() => ({
    position: 'absolute',
    left: boxX.value * windowWidth,
    top: boxY.value * windowHeight,
    width: boxW.value * windowWidth,
    height: boxH.value * windowHeight,
    opacity: boxOpacity.value,
    borderWidth: 3,
    borderColor: '#00ff00',
    backgroundColor: 'rgba(0, 255, 0, 0.2)',
    borderRadius: 8,
    zIndex: 20,
  }));

  const handleCapture = useCallback(async () => {
    if (isPaused) {
      // Reset to live camera
      setIsPaused(false);
      setLastPhoto(null);
      boxOpacity.value = 0;
      setStatus('Waiting for capture...');
    } else {
      // Start capture & analysis
      setStatus('Capturing & Segmenting...');
      push({
        id: `${Date.now()}-local-snap`,
        role: 'system',
        text: '📸 Snapshot captured — local TFLite analysis running...',
      });
      isCapturing.value = true;
      try {
        const photo = await cam.current?.takePhoto();
        if (photo) {
          setLastPhoto(`file://${photo.path}`);
        }
      } catch (e) {
        console.error('[TFLite] Photo capture failed:', e);
      }
    }
  }, [isPaused]);

  const manualTorch = useRef(false);
  const analyzingRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const frameCount = useRef(0);
  const mountedRef = useRef(true);
  const zoomRef = useRef(0);
  const pinchStartZoomRef = useRef(0);
  const focusResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warmupRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    }).catch(() => { });
  }, []);

  useAutoTorch({
    cameraRef: cam,
    enabled: !!permission?.granted && !manualTorch.current,
    onTorchChange: setTorch,
  });

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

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
    try { cam.current?.focus({ x, y }); } catch { }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });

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
    if (warmupRef.current) {
      clearTimeout(warmupRef.current);
      warmupRef.current = null;
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const captureAndAnalyze = useCallback(async () => {
    if (analyzingRef.current || !cam.current || !mountedRef.current || !machine) return;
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
      const photo = await cam.current.takePhoto();
      if (!photo?.path) {
        analyzingRef.current = false;
        return;
      }
      const photoUri = `file://${photo.path}`;

      const anomaly = await analyzeFrame({
        part: machine.apiPart,
        imageUri: photoUri,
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
        const wasRecording = !!audioRef.current;
        if (wasRecording) {
          try {
            await audioRef.current!.stopAndUnloadAsync();
          } catch { /* ok */ }
          audioRef.current = null;
        }
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        }).catch(() => { });
        Speech.stop();
        const restoreRecording = () => {
          if (wasRecording && mountedRef.current) {
            Audio.setAudioModeAsync({
              allowsRecordingIOS: true,
              playsInSilentModeIOS: true,
              shouldDuckAndroid: true,
              playThroughEarpieceAndroid: false,
            })
              .then(() => Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY))
              .then(({ recording: rec }) => {
                audioRef.current = rec;
              })
              .catch(() => { });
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
  }, [push, addAnomaly, machine]);

  useFocusEffect(
    useCallback(() => {
      if (!permission?.granted || !machine) return () => { };
      if (intervalRef.current || warmupRef.current) return () => stopCaptureLoop();

      mountedRef.current = true;
      warmupRef.current = setTimeout(() => {
        warmupRef.current = null;
        if (!mountedRef.current) return;
        setStatus('TFLite model active — point camera at equipment');
        push({
          id: `${Date.now()}-init`,
          role: 'system',
          text: 'Camera ready — TFLite model running locally (network calls disabled)',
        });
        // Network capture disabled for local TFLite testing
        // captureAndAnalyze();
        // intervalRef.current = setInterval(captureAndAnalyze, CAPTURE_INTERVAL_MS);
      }, CAMERA_WARMUP_MS);

      return () => stopCaptureLoop();
    }, [permission?.granted, machine, push, captureAndAnalyze, stopCaptureLoop])
  );

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.stopAndUnloadAsync().catch(() => undefined);
    };
  }, []);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      setRecording(false);
      try {
        await audioRef.current?.stopAndUnloadAsync();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      } catch { /* already stopped */ }
      audioRef.current = null;
      push({ id: `${Date.now()}-mic`, role: 'operator', text: 'Narration stopped' });
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      try {
        const { granted } = await Audio.requestPermissionsAsync();
        if (!granted) return;
        await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
        const { recording: rec } = await Audio.Recording.createAsync(
          Audio.RecordingOptionsPresets.HIGH_QUALITY
        );
        audioRef.current = rec;
        setRecording(true);
        push({ id: `${Date.now()}-mic`, role: 'operator', text: 'Narration started...' });
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch {
        push({ id: `${Date.now()}-mic`, role: 'system', text: '⚠️ Mic unavailable' });
      }
    }
  }, [recording, push]);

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
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <GestureDetector gesture={cameraGesture}>
        <View style={StyleSheet.absoluteFill}>
          {device && (
            <Camera
              ref={cam}
              style={StyleSheet.absoluteFill}
              device={device}
              isActive={true}
              photo={true}
              torch={torch ? 'on' : 'off'}
              zoom={Number(zoom) + 1}
              frameProcessor={frameProcessor}
            />
          )}
          {isPaused && lastPhoto && (
            <Image source={{ uri: lastPhoto }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          )}
          <Animated.View style={boxAnimatedStyle} pointerEvents="none" />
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

      <View style={[styles.top, { paddingTop: insets.top + 8, backgroundColor: colors.glass }]}>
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
          { right: 14, bottom: insets.bottom + 92, backgroundColor: colors.glassHeavy },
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

      <View style={[styles.bar, { paddingBottom: insets.bottom + 12, backgroundColor: colors.glassHeavy }]}>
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
          style={[styles.sideBtn, isPaused && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
          onPress={handleCapture}
        >
          <Icon name={isPaused ? "refresh-cw" : "camera"} size={22} color={isPaused ? colors.accent : "white"} />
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
