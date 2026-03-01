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
import { useSharedValue as useWorkletSharedValue } from 'react-native-worklets-core';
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
const MODEL_INPUT_SIZE = 640;
const DEFAULT_NUM_CANDIDATES = 8400;
const CONFIDENCE_THRESHOLD = 0.3;
const IOU_THRESHOLD = 0.45;
const MAX_DETECTIONS = 20;
const CAPTURE_WATCHDOG_MS = 5000;
const MASK_RENDER_GRID = 32;
const HAZARD_CLASS_NAMES = [
  'Hardhat',
  'Face Mask',
  'NO-Hardhat',
  'No Face Mask',
  'NO-Safety Vest',
  'Person',
  'Safety Cone',
  'Safety Vest',
  'Machinery',
  'Utility Pole',
  'Vehicle',
] as const;
const COCO_CLASS_NAMES = [
  'person',
  'bicycle',
  'car',
  'motorcycle',
  'airplane',
  'bus',
  'train',
  'truck',
  'boat',
  'traffic light',
  'fire hydrant',
  'stop sign',
  'parking meter',
  'bench',
  'bird',
  'cat',
  'dog',
  'horse',
  'sheep',
  'cow',
  'elephant',
  'bear',
  'zebra',
  'giraffe',
  'backpack',
  'umbrella',
  'handbag',
  'tie',
  'suitcase',
  'frisbee',
  'skis',
  'snowboard',
  'sports ball',
  'kite',
  'baseball bat',
  'baseball glove',
  'skateboard',
  'surfboard',
  'tennis racket',
  'bottle',
  'wine glass',
  'cup',
  'fork',
  'knife',
  'spoon',
  'bowl',
  'banana',
  'apple',
  'sandwich',
  'orange',
  'broccoli',
  'carrot',
  'hot dog',
  'pizza',
  'donut',
  'cake',
  'chair',
  'couch',
  'potted plant',
  'bed',
  'dining table',
  'toilet',
  'tv',
  'laptop',
  'mouse',
  'remote',
  'keyboard',
  'cell phone',
  'microwave',
  'oven',
  'toaster',
  'sink',
  'refrigerator',
  'book',
  'clock',
  'vase',
  'scissors',
  'teddy bear',
  'hair drier',
  'toothbrush',
] as const;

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

  const boxX = useWorkletSharedValue(0);
  const boxY = useWorkletSharedValue(0);
  const boxW = useWorkletSharedValue(0);
  const boxH = useWorkletSharedValue(0);
  const boxOpacity = useWorkletSharedValue(0);
  const boxClassId = useWorkletSharedValue(-1);
  const boxClassCount = useWorkletSharedValue(0);
  const boxScore = useWorkletSharedValue(0);
  const sourceFrameW = useWorkletSharedValue(MODEL_INPUT_SIZE);
  const sourceFrameH = useWorkletSharedValue(MODEL_INPUT_SIZE);
  const cropNormX = useWorkletSharedValue(0);
  const cropNormY = useWorkletSharedValue(0);
  const cropNormW = useWorkletSharedValue(1);
  const cropNormH = useWorkletSharedValue(1);
  const processedCaptureRequestId = useWorkletSharedValue(0);
  const workletFrameCount = useWorkletSharedValue(0);
  const maskGridBits = useWorkletSharedValue('');
  const captureRequestRef = useRef(0);
  const [captureRequestId, setCaptureRequestId] = useState(0);
  const lastCaptureStartMs = useRef<number | null>(null);
  const captureWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debug: log model loading state
  useEffect(() => {
    console.log('[TFLite] Model state:', tfModel.state);
    if (tfModel.state === 'error') {
      console.error('[TFLite] Model load error:', tfModel.error);
    }
  }, [tfModel.state]);

  useEffect(() => {
    if (!model) return;
    try {
      console.log(
        '[TFLite] Model tensors:',
        JSON.stringify({
          inputs: model.inputs,
          outputs: model.outputs,
        })
      );
    } catch {
      // Ignore metadata serialization issues.
    }
  }, [model]);

  useEffect(() => {
    return () => {
      if (captureWatchdogRef.current) {
        clearTimeout(captureWatchdogRef.current);
        captureWatchdogRef.current = null;
      }
    };
  }, []);

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [isPaused, setIsPaused] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<string | null>(null);
  const [photoSize, setPhotoSize] = useState({ width: 1, height: 1 });
  const [sourceSizeRender, setSourceSizeRender] = useState({ width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE });
  const [boxRender, setBoxRender] = useState({ x: 0, y: 0, w: 0, h: 0, opacity: 0 });
  const [labelRender, setLabelRender] = useState('');
  const [cropRender, setCropRender] = useState({ x: 0, y: 0, w: 1, h: 1 });
  const [maskBitsRender, setMaskBitsRender] = useState('');
  const lastProcessedSeqRef = useRef(0);
  const maskActiveIndices = React.useMemo(() => {
    if (!maskBitsRender) return [];
    const active: number[] = [];
    for (let i = 0; i < maskBitsRender.length; i++) {
      if (maskBitsRender[i] === '1') active.push(i);
    }
    return active;
  }, [maskBitsRender]);
  const coverLayout = React.useMemo(() => {
    let srcW = Math.max(1, sourceSizeRender.width || photoSize.width || 1);
    let srcH = Math.max(1, sourceSizeRender.height || photoSize.height || 1);
    const windowPortrait = windowHeight >= windowWidth;
    const sourcePortrait = srcH >= srcW;
    // Camera/photo orientation metadata may rotate source dimensions.
    if (windowPortrait !== sourcePortrait) {
      const tmp = srcW;
      srcW = srcH;
      srcH = tmp;
    }
    const srcAspect = srcW / srcH;
    const dstAspect = windowWidth / windowHeight;
    if (srcAspect > dstAspect) {
      const drawH = windowHeight;
      const drawW = drawH * srcAspect;
      return {
        drawW,
        drawH,
        offsetX: (drawW - windowWidth) / 2,
        offsetY: 0,
      };
    }
    const drawW = windowWidth;
    const drawH = drawW / srcAspect;
    return {
      drawW,
      drawH,
      offsetX: 0,
      offsetY: (drawH - windowHeight) / 2,
    };
  }, [photoSize.height, photoSize.width, sourceSizeRender.height, sourceSizeRender.width, windowHeight, windowWidth]);
  const maskCellW = (coverLayout.drawW * cropRender.w) / MASK_RENDER_GRID;
  const maskCellH = (coverLayout.drawH * cropRender.h) / MASK_RENDER_GRID;

  useEffect(() => {
    const poll = setInterval(() => {
      const next = {
        x: boxX.value,
        y: boxY.value,
        w: boxW.value,
        h: boxH.value,
        opacity: boxOpacity.value,
      };
      setBoxRender((prev) => {
        const changed =
          prev.x !== next.x ||
          prev.y !== next.y ||
          prev.w !== next.w ||
          prev.h !== next.h ||
          prev.opacity !== next.opacity;
        if (!changed) return prev;
        if (next.opacity > 0) {
          console.log(
            '[TFLite][JS] Box render update',
            'x=',
            next.x,
            'y=',
            next.y,
            'w=',
            next.w,
            'h=',
            next.h,
            'opacity=',
            next.opacity
          );
        }
        return next;
      });

      const nextCrop = {
        x: cropNormX.value,
        y: cropNormY.value,
        w: cropNormW.value,
        h: cropNormH.value,
      };
      setCropRender((prev) => {
        const changed =
          prev.x !== nextCrop.x ||
          prev.y !== nextCrop.y ||
          prev.w !== nextCrop.w ||
          prev.h !== nextCrop.h;
        if (!changed) return prev;
        console.log(
          '[TFLite][JS] Crop render update',
          'x=',
          nextCrop.x,
          'y=',
          nextCrop.y,
          'w=',
          nextCrop.w,
          'h=',
          nextCrop.h
        );
        return nextCrop;
      });

      const nextSource = {
        width: Math.max(1, Math.round(sourceFrameW.value)),
        height: Math.max(1, Math.round(sourceFrameH.value)),
      };
      setSourceSizeRender((prev) =>
        prev.width === nextSource.width && prev.height === nextSource.height
          ? prev
          : nextSource
      );

      const classId = Math.round(boxClassId.value);
      const classCount = Math.round(boxClassCount.value);
      const score = boxScore.value;
      let className = '';
      if (classId >= 0) {
        if (classCount === HAZARD_CLASS_NAMES.length && classId < HAZARD_CLASS_NAMES.length) {
          className = HAZARD_CLASS_NAMES[classId] ?? '';
        } else if (classCount === COCO_CLASS_NAMES.length && classId < COCO_CLASS_NAMES.length) {
          className = COCO_CLASS_NAMES[classId] ?? '';
        } else if (classId < HAZARD_CLASS_NAMES.length) {
          className = HAZARD_CLASS_NAMES[classId] ?? '';
        } else if (classId < COCO_CLASS_NAMES.length) {
          className = COCO_CLASS_NAMES[classId] ?? '';
        } else {
          className = `class-${classId}`;
        }
      }
      const nextLabel = classId >= 0 ? `${className} ${(score * 100).toFixed(0)}%` : '';
      setLabelRender((prev) => (prev === nextLabel ? prev : nextLabel));

      const bits = maskGridBits.value ?? '';
      setMaskBitsRender((prev) => {
        if (prev === bits) return prev;
        let active = 0;
        for (let i = 0; i < bits.length; i++) {
          if (bits[i] === '1') active += 1;
        }
        console.log('[TFLite][JS] Mask bits update', active, '/', bits.length);
        return bits;
      });

      const processedSeq = processedCaptureRequestId.value;
      if (processedSeq > lastProcessedSeqRef.current) {
        lastProcessedSeqRef.current = processedSeq;
        if (captureWatchdogRef.current && processedSeq >= captureRequestRef.current) {
          clearTimeout(captureWatchdogRef.current);
          captureWatchdogRef.current = null;
        }
        const startedAt = lastCaptureStartMs.current;
        const elapsed = startedAt ? Date.now() - startedAt : null;
        console.log(
          '[TFLite][JS] Processed capture observed',
          'seq=',
          processedSeq,
          'elapsedMs=',
          elapsed
        );
      }
    }, 80);

    return () => {
      if (poll) {
        clearInterval(poll);
      }
      if (captureWatchdogRef.current) {
        clearTimeout(captureWatchdogRef.current);
        captureWatchdogRef.current = null;
      }
    };
  }, [
    boxClassId,
    boxClassCount,
    boxH,
    boxOpacity,
    boxScore,
    boxW,
    boxX,
    boxY,
    sourceFrameH,
    sourceFrameW,
    cropNormH,
    cropNormW,
    cropNormX,
    cropNormY,
    maskGridBits,
    processedCaptureRequestId,
  ]);

  const frameProcessor = useFrameProcessor((frame: any) => {
    'worklet';
    workletFrameCount.value += 1;
    const frameIndex = workletFrameCount.value;
    const shouldCapture = captureRequestId > processedCaptureRequestId.value;

    if (frameIndex % 30 === 0) {
      console.log(
        '[TFLite][worklet] heartbeat frame=',
        frameIndex,
        'capturing=',
        shouldCapture,
        'requestedSeq=',
        captureRequestId,
        'processedSeq=',
        processedCaptureRequestId.value
      );
    }

    if (!model) {
      if (frameIndex % 60 === 0) {
        console.log('[TFLite][worklet] skipping frame because model is missing');
      }
      return;
    }
    if (!shouldCapture) return;

    try {
      const seq = captureRequestId;
      const t0 = Date.now();
      console.log('[TFLite][worklet] capture seq', seq, 'started on frame', frameIndex);
      const frameWidth = Math.max(1, Number(frame.width ?? MODEL_INPUT_SIZE));
      const frameHeight = Math.max(1, Number(frame.height ?? MODEL_INPUT_SIZE));
      sourceFrameW.value = frameWidth;
      sourceFrameH.value = frameHeight;
      const squareCropSize = Math.min(frameWidth, frameHeight);
      const cropXpx = (frameWidth - squareCropSize) / 2;
      const cropYpx = (frameHeight - squareCropSize) / 2;
      const cropWNormLocal = squareCropSize / frameWidth;
      const cropHNormLocal = squareCropSize / frameHeight;
      const cropXNormLocal = cropXpx / frameWidth;
      const cropYNormLocal = cropYpx / frameHeight;
      cropNormX.value = cropXNormLocal;
      cropNormY.value = cropYNormLocal;
      cropNormW.value = cropWNormLocal;
      cropNormH.value = cropHNormLocal;
      console.log(
        '[TFLite][worklet] frame/crop',
        'frameW=',
        frameWidth,
        'frameH=',
        frameHeight,
        'cropX=',
        cropXNormLocal,
        'cropY=',
        cropYNormLocal,
        'cropW=',
        cropWNormLocal,
        'cropH=',
        cropHNormLocal
      );

      const inputTensorType = model.inputs?.[0]?.dataType ?? 'float32';
      const resizeDataType =
        inputTensorType === 'uint8' || inputTensorType === 'int8' ? 'uint8' : 'float32';
      const resized = resize(frame, {
        scale: { width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE },
        pixelFormat: 'rgb',
        dataType: resizeDataType,
      });
      const t1 = Date.now();
      console.log('[TFLite][worklet] resize done seq', seq, 'ms', t1 - t0);

      let modelInput: Float32Array | Uint8Array | Int8Array;
      let sampledInputMax = Number.NEGATIVE_INFINITY;
      let shouldNormalizeToUnit = false;
      if (resizeDataType === 'float32') {
        const input = resized as Float32Array;
        console.log('[TFLite][worklet] input length seq', seq, input.length);
        for (let i = 0; i < input.length; i += 4096) {
          const v = input[i] ?? 0;
          if (v > sampledInputMax) sampledInputMax = v;
        }
        shouldNormalizeToUnit = sampledInputMax > 1.5;
        modelInput = input;
        if (shouldNormalizeToUnit) {
          const normalized = new Float32Array(input.length);
          for (let i = 0; i < input.length; i++) {
            normalized[i] = (input[i] ?? 0) / 255;
          }
          modelInput = normalized;
        }
      } else {
        const input = resized as Uint8Array;
        console.log('[TFLite][worklet] input length seq', seq, input.length);
        for (let i = 0; i < input.length; i += 4096) {
          const v = input[i] ?? 0;
          if (v > sampledInputMax) sampledInputMax = v;
        }
        if (inputTensorType === 'int8') {
          const signed = new Int8Array(input.length);
          for (let i = 0; i < input.length; i++) {
            signed[i] = (input[i] ?? 0) - 128;
          }
          modelInput = signed;
        } else {
          modelInput = input;
        }
      }
      const t2 = Date.now();
      console.log(
        '[TFLite][worklet] input stats seq',
        seq,
        'inputType=',
        inputTensorType,
        'resizeType=',
        resizeDataType,
        'sampleMax=',
        sampledInputMax,
        'normalize255=',
        shouldNormalizeToUnit,
        'prepMs=',
        t2 - t1
      );

      const outputs = model.runSync([modelInput as any]);
      const t3 = Date.now();
      console.log('[TFLite][worklet] runSync done seq', seq, 'ms', t3 - t2);

      if (outputs && outputs[0]) {
        const out0 = outputs[0] as any;
        const data =
          out0 instanceof Float32Array
            ? out0
            : out0 instanceof ArrayBuffer
              ? new Float32Array(out0)
              : new Float32Array(out0 as ArrayLike<number>);
        const out0Shape = model.outputs?.[0]?.shape ?? [];
        const out0Type = model.outputs?.[0]?.dataType ?? 'unknown';
        const out0Dims: number[] = [];
        for (let i = 0; i < out0Shape.length; i++) {
          const d = Math.round(Number(out0Shape[i] ?? 0));
          if (d > 0) out0Dims.push(d);
        }
        let candidateCount = DEFAULT_NUM_CANDIDATES;
        let channelCount = Math.floor(data.length / candidateCount);
        let candidatesFirstLayout = false; // [N, candidates, channels]
        if (out0Dims.length >= 2) {
          const a = out0Dims[out0Dims.length - 2] ?? 0;
          const b = out0Dims[out0Dims.length - 1] ?? 0;
          if (a === DEFAULT_NUM_CANDIDATES || b === DEFAULT_NUM_CANDIDATES) {
            if (a === DEFAULT_NUM_CANDIDATES) {
              candidateCount = a;
              channelCount = b;
              candidatesFirstLayout = true;
            } else {
              candidateCount = b;
              channelCount = a;
              candidatesFirstLayout = false;
            }
          } else if (a > b) {
            candidateCount = a;
            channelCount = b;
            candidatesFirstLayout = true;
          } else {
            candidateCount = b;
            channelCount = a;
            candidatesFirstLayout = false;
          }
        }
        if (
          candidateCount <= 0 ||
          channelCount <= 0 ||
          candidateCount * channelCount > data.length
        ) {
          candidateCount = DEFAULT_NUM_CANDIDATES;
          channelCount = Math.floor(data.length / candidateCount);
          candidatesFirstLayout = false;
        }
        const getOut0 = (channel: number, candidate: number) => {
          if (candidatesFirstLayout) {
            return data[candidate * channelCount + channel] ?? 0;
          }
          return data[channel * candidateCount + candidate] ?? 0;
        };
        console.log(
          '[TFLite][worklet] output[0] len seq',
          seq,
          data.length,
          'shape=',
          JSON.stringify(out0Shape),
          'dtype=',
          out0Type,
          'channels=',
          channelCount,
          'candidates=',
          candidateCount,
          'layout=',
          candidatesFirstLayout ? 'N,CAND,CH' : 'N,CH,CAND'
        );

        if (candidateCount <= 0 || channelCount <= 4) {
          boxClassId.value = -1;
          boxClassCount.value = 0;
          boxScore.value = 0;
          boxOpacity.value = 0;
          maskGridBits.value = '';
          console.warn('[TFLite] Unexpected output tensor layout:', data.length, out0Shape);
        } else {
          if (out0Type !== 'float32' && out0Type !== 'float16') {
            console.warn(
              '[TFLite][worklet] Quantized output tensor detected (no scale metadata exposed).',
              'dtype=',
              out0Type,
              'Decoding may be approximate.'
            );
          }
          const out1 = outputs[1] as any;
          const out1Shape = model.outputs?.[1]?.shape ?? [];
          const out1Dims: number[] = [];
          for (let i = 0; i < out1Shape.length; i++) {
            const d = Math.round(Number(out1Shape[i] ?? 0));
            if (d > 0) out1Dims.push(d);
          }
          const proto =
            out1 instanceof Float32Array
              ? out1
              : out1 instanceof ArrayBuffer
                ? new Float32Array(out1)
                : out1
                  ? new Float32Array(out1 as ArrayLike<number>)
                  : null;
          let protoWidth = 0;
          let protoHeight = 0;
          let maskCoeffs = 0;
          let protoChannelFirst = false;
          if (proto && out1Dims.length === 4) {
            const d1 = out1Dims[1] ?? 0;
            const d2 = out1Dims[2] ?? 0;
            const d3 = out1Dims[3] ?? 0;
            const minExpectedLen = Math.max(1, d1) * Math.max(1, d2) * Math.max(1, d3);
            if (proto.length >= minExpectedLen) {
              // [1, H, W, C] prototypes
              if (d3 > 0 && d3 <= 64 && d1 > 1 && d2 > 1 && channelCount - 4 - d3 >= 1) {
                maskCoeffs = d3;
                protoHeight = d1;
                protoWidth = d2;
                protoChannelFirst = false;
              }
              // [1, C, H, W] prototypes
              else if (d1 > 0 && d1 <= 64 && d2 > 1 && d3 > 1 && channelCount - 4 - d1 >= 1) {
                maskCoeffs = d1;
                protoHeight = d2;
                protoWidth = d3;
                protoChannelFirst = true;
              }
            }
          }
          const hasSegmentation = !!proto && maskCoeffs > 0 && protoWidth > 1 && protoHeight > 1;
          const classChannels = channelCount - 4 - maskCoeffs;
          boxClassCount.value = classChannels > 0 ? classChannels : 0;
          if (classChannels <= 0) {
            boxClassId.value = -1;
            boxScore.value = 0;
            boxOpacity.value = 0;
            maskGridBits.value = '';
            console.warn(
              '[TFLite] Invalid channel layout for detection decode:',
              'channelCount=',
              channelCount,
              'maskCoeffs=',
              maskCoeffs
            );
            processedCaptureRequestId.value = seq;
            return;
          }
          let sampledClassMin = Number.POSITIVE_INFINITY;
          let sampledClassMax = Number.NEGATIVE_INFINITY;
          const sampleCount = Math.min(256, candidateCount);
          for (let i = 0; i < sampleCount; i++) {
            for (let c = 0; c < classChannels; c++) {
              const raw = getOut0(4 + c, i);
              if (raw < sampledClassMin) sampledClassMin = raw;
              if (raw > sampledClassMax) sampledClassMax = raw;
            }
          }
          const classChannelsLookLikeLogits = sampledClassMin < 0 || sampledClassMax > 1;
          let maxClassScoreSeen = 0;
          let minClassRawSeen = Number.POSITIVE_INFINITY;
          let maxClassRawSeen = Number.NEGATIVE_INFINITY;
          let maxClassCandidateIdx = -1;
          let maxClassIdSeen = -1;
          const detections: {
            idx: number;
            x1: number;
            y1: number;
            x2: number;
            y2: number;
            score: number;
            classId: number;
          }[] = [];

          for (let i = 0; i < candidateCount; i++) {
            let bestClassScore = 0;
            let bestClassId = -1;

            for (let c = 0; c < classChannels; c++) {
              const raw = getOut0(4 + c, i);
              const clsScore = classChannelsLookLikeLogits ? 1 / (1 + Math.exp(-raw)) : raw;
              if (raw < minClassRawSeen) {
                minClassRawSeen = raw;
              }
              if (raw > maxClassRawSeen) {
                maxClassRawSeen = raw;
              }
              if (clsScore > bestClassScore) {
                bestClassScore = clsScore;
                bestClassId = c;
              }
            }
            if (bestClassScore > maxClassScoreSeen) {
              maxClassScoreSeen = bestClassScore;
              maxClassCandidateIdx = i;
              maxClassIdSeen = bestClassId;
            }

            if (bestClassScore < CONFIDENCE_THRESHOLD || bestClassId < 0) continue;

            let cx = getOut0(0, i);
            let cy = getOut0(1, i);
            let w = getOut0(2, i);
            let h = getOut0(3, i);

            const needsNormalization = Math.max(Math.abs(cx), Math.abs(cy), Math.abs(w), Math.abs(h)) > 2;
            if (needsNormalization) {
              cx /= MODEL_INPUT_SIZE;
              cy /= MODEL_INPUT_SIZE;
              w /= MODEL_INPUT_SIZE;
              h /= MODEL_INPUT_SIZE;
            }

            let x1 = cx - w / 2;
            let y1 = cy - h / 2;
            let x2 = cx + w / 2;
            let y2 = cy + h / 2;

            x1 = Math.max(0, Math.min(1, x1));
            y1 = Math.max(0, Math.min(1, y1));
            x2 = Math.max(0, Math.min(1, x2));
            y2 = Math.max(0, Math.min(1, y2));

            if (x2 <= x1 || y2 <= y1) continue;

            detections.push({
              idx: i,
              x1,
              y1,
              x2,
              y2,
              score: bestClassScore,
              classId: bestClassId,
            });
          }
          console.log(
            '[TFLite][worklet] score stats seq',
            seq,
            'maxClassScore=',
            maxClassScoreSeen,
            'minRaw=',
            minClassRawSeen,
            'maxRaw=',
            maxClassRawSeen,
            'maxClassId=',
            maxClassIdSeen,
            'maxCandidateIdx=',
            maxClassCandidateIdx,
            'classChannels=',
            classChannels,
            'channelCount=',
            channelCount,
            'candidateCount=',
            candidateCount,
            'maskCoeffs=',
            maskCoeffs,
            'hasSeg=',
            hasSegmentation,
            'rawSampleMin=',
            sampledClassMin,
            'rawSampleMax=',
            sampledClassMax,
            'logits=',
            classChannelsLookLikeLogits,
            'threshold=',
            CONFIDENCE_THRESHOLD
          );
          console.log('[TFLite][worklet] decoded detections seq', seq, detections.length);

          detections.sort((a, b) => b.score - a.score);

          const selected: typeof detections = [];
          for (let i = 0; i < detections.length; i++) {
            const candidate = detections[i];
            if (!candidate) continue;
            let keep = true;

            for (let j = 0; j < selected.length; j++) {
              const picked = selected[j];
              if (!picked) continue;
              if (candidate.classId !== picked.classId) continue;

              const ix1 = Math.max(candidate.x1, picked.x1);
              const iy1 = Math.max(candidate.y1, picked.y1);
              const ix2 = Math.min(candidate.x2, picked.x2);
              const iy2 = Math.min(candidate.y2, picked.y2);
              const iw = Math.max(0, ix2 - ix1);
              const ih = Math.max(0, iy2 - iy1);
              const inter = iw * ih;
              const areaA = (candidate.x2 - candidate.x1) * (candidate.y2 - candidate.y1);
              const areaB = (picked.x2 - picked.x1) * (picked.y2 - picked.y1);
              const union = areaA + areaB - inter;
              const iou = union > 0 ? inter / union : 0;

              if (iou > IOU_THRESHOLD) {
                keep = false;
                break;
              }
            }

            if (keep) {
              selected.push(candidate);
              if (selected.length >= MAX_DETECTIONS) break;
            }
          }
          console.log('[TFLite][worklet] nms selected seq', seq, selected.length);

          const best = selected[0];
          if (best) {
            const bestW = best.x2 - best.x1;
            const bestH = best.y2 - best.y1;
            const mappedX1 = cropXNormLocal + best.x1 * cropWNormLocal;
            const mappedY1 = cropYNormLocal + best.y1 * cropHNormLocal;
            const mappedX2 = cropXNormLocal + best.x2 * cropWNormLocal;
            const mappedY2 = cropYNormLocal + best.y2 * cropHNormLocal;
            boxX.value = Math.max(0, Math.min(1, mappedX1));
            boxY.value = Math.max(0, Math.min(1, mappedY1));
            boxW.value = Math.max(0, Math.min(1, mappedX2 - mappedX1));
            boxH.value = Math.max(0, Math.min(1, mappedY2 - mappedY1));
            boxOpacity.value = 1;
            boxClassId.value = best.classId;
            boxScore.value = best.score;
            console.log(
              '[TFLite][worklet] best box',
              'x1=',
              boxX.value,
              'y1=',
              boxY.value,
              'w=',
              boxW.value,
              'h=',
              boxH.value,
              'classId=',
              best.classId,
              'className=',
              classChannels === HAZARD_CLASS_NAMES.length && best.classId < HAZARD_CLASS_NAMES.length
                ? HAZARD_CLASS_NAMES[best.classId]
                : best.classId >= 0 && best.classId < COCO_CLASS_NAMES.length
                  ? COCO_CLASS_NAMES[best.classId]
                  : 'unknown'
            );
            console.log('[TFLite] Snapshot detection score:', best.score.toFixed(3));

            const expectedProtoLen = protoWidth * protoHeight * maskCoeffs;
            if (!hasSegmentation || !proto || proto.length < expectedProtoLen) {
              maskGridBits.value = '';
              if (outputs.length > 1 && hasSegmentation) {
                console.warn(
                  '[TFLite][worklet] Missing/invalid prototype output for segmentation.',
                  'protoLen=',
                  proto ? proto.length : -1,
                  'expected=',
                  expectedProtoLen,
                  'shape=',
                  JSON.stringify(out1Shape)
                );
              } else {
                console.log('[TFLite][worklet] Detection-only model (no mask output).');
              }
            } else {
              const coeffStart = 4 + classChannels;
              const x1p = Math.max(0, Math.min(protoWidth - 1, Math.floor(best.x1 * protoWidth)));
              const y1p = Math.max(0, Math.min(protoHeight - 1, Math.floor(best.y1 * protoHeight)));
              const x2p = Math.max(0, Math.min(protoWidth - 1, Math.ceil(best.x2 * protoWidth)));
              const y2p = Math.max(0, Math.min(protoHeight - 1, Math.ceil(best.y2 * protoHeight)));

              let bits = '';
              let activeCount = 0;
              for (let gy = 0; gy < MASK_RENDER_GRID; gy++) {
                const py = Math.max(
                  0,
                  Math.min(
                    protoHeight - 1,
                    Math.floor(((gy + 0.5) * protoHeight) / MASK_RENDER_GRID)
                  )
                );
                for (let gx = 0; gx < MASK_RENDER_GRID; gx++) {
                  const px = Math.max(
                    0,
                    Math.min(
                      protoWidth - 1,
                      Math.floor(((gx + 0.5) * protoWidth) / MASK_RENDER_GRID)
                    )
                  );

                  if (px < x1p || px > x2p || py < y1p || py > y2p) {
                    bits += '0';
                    continue;
                  }

                  let logit = 0;
                  for (let k = 0; k < maskCoeffs; k++) {
                    const coeff = getOut0(coeffStart + k, best.idx);
                    const protoVal = protoChannelFirst
                      ? (proto[k * protoWidth * protoHeight + py * protoWidth + px] ?? 0)
                      : (proto[(py * protoWidth + px) * maskCoeffs + k] ?? 0);
                    logit += coeff * protoVal;
                  }
                  const prob = 1 / (1 + Math.exp(-logit));
                  if (prob > 0.5) {
                    bits += '1';
                    activeCount += 1;
                  } else {
                    bits += '0';
                  }
                }
              }
              maskGridBits.value = bits;
              console.log(
                '[TFLite][worklet] mask cells active',
                activeCount,
                '/',
                MASK_RENDER_GRID * MASK_RENDER_GRID
              );
            }
          } else {
            boxClassId.value = -1;
            boxClassCount.value = 0;
            boxScore.value = 0;
            boxOpacity.value = 0;
            maskGridBits.value = '';
            console.log('[TFLite] No object detected in snapshot.');
          }
        }
      } else {
        boxClassId.value = -1;
        boxClassCount.value = 0;
        boxScore.value = 0;
        boxOpacity.value = 0;
        maskGridBits.value = '';
        console.warn('[TFLite][worklet] outputs missing or empty');
      }
      const t4 = Date.now();
      console.log('[TFLite][worklet] capture seq', seq, 'total ms', t4 - t0);
      processedCaptureRequestId.value = seq;
    } catch (e: any) {
      console.error('[TFLite] Frame processor error:', String(e));
      processedCaptureRequestId.value = captureRequestId;
    }
  }, [captureRequestId, model, resize]);

  const handleCapture = useCallback(async () => {
    if (isPaused) {
      // Reset to live camera
      setIsPaused(false);
      setLastPhoto(null);
      maskGridBits.value = '';
      boxX.value = 0;
      boxY.value = 0;
      boxW.value = 0;
      boxH.value = 0;
      boxOpacity.value = 0;
      boxClassId.value = -1;
      boxClassCount.value = 0;
      boxScore.value = 0;
      setStatus('Waiting for capture...');
      console.log('[TFLite][JS] Reset paused state, returning to live camera');
    } else {
      // Start capture & analysis
      setStatus('Capturing & Segmenting...');
      push({
        id: `${Date.now()}-local-snap`,
        role: 'system',
        text: '📸 Snapshot captured — local TFLite analysis running...',
      });
      const seq = captureRequestRef.current + 1;
      captureRequestRef.current = seq;
      setCaptureRequestId(seq);
      lastCaptureStartMs.current = Date.now();
      console.log('[TFLite][JS] Capture requested seq', seq);

      if (captureWatchdogRef.current) {
        clearTimeout(captureWatchdogRef.current);
        captureWatchdogRef.current = null;
      }
      captureWatchdogRef.current = setTimeout(() => {
        const startedAt = lastCaptureStartMs.current;
        const elapsed = startedAt ? Date.now() - startedAt : null;
        console.warn(
          '[TFLite][JS] Capture watchdog timeout.',
          'seq=',
          seq,
          'elapsedMs=',
          elapsed,
          '(worklet->JS completion callbacks are disabled in this runtime)'
        );
      }, CAPTURE_WATCHDOG_MS);

      try {
        const photoStart = Date.now();
        console.log('[TFLite][JS] takePhoto start seq', seq);
        const photo = await cam.current?.takePhoto();
        const photoEnd = Date.now();
        console.log('[TFLite][JS] takePhoto end seq', seq, 'ms', photoEnd - photoStart, 'ok=', !!photo);
        if (captureWatchdogRef.current) {
          clearTimeout(captureWatchdogRef.current);
          captureWatchdogRef.current = null;
        }
        if (photo) {
          setLastPhoto(`file://${photo.path}`);
          if (typeof photo.width === 'number' && typeof photo.height === 'number') {
            setPhotoSize({
              width: Math.max(1, photo.width),
              height: Math.max(1, photo.height),
            });
          }
          setIsPaused(true);
          console.log('[TFLite][JS] lastPhoto set seq', seq, photo.path);
        }
      } catch (e) {
        console.error('[TFLite] Photo capture failed:', e);
      }
    }
  }, [boxClassCount, boxClassId, boxH, boxOpacity, boxScore, boxW, boxX, boxY, isPaused, maskGridBits]);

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

  const maskOverlayLeft = cropRender.x * coverLayout.drawW - coverLayout.offsetX;
  const maskOverlayTop = cropRender.y * coverLayout.drawH - coverLayout.offsetY;
  const maskOverlayWidth = cropRender.w * coverLayout.drawW;
  const maskOverlayHeight = cropRender.h * coverLayout.drawH;
  const boxLeft = boxRender.x * coverLayout.drawW - coverLayout.offsetX;
  const boxTop = boxRender.y * coverLayout.drawH - coverLayout.offsetY;
  const boxWidth = boxRender.w * coverLayout.drawW;
  const boxHeight = boxRender.h * coverLayout.drawH;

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
          {isPaused && maskActiveIndices.length > 0 ? (
            <View
              pointerEvents="none"
              style={[
                styles.maskOverlay,
                {
                  left: maskOverlayLeft,
                  top: maskOverlayTop,
                  width: maskOverlayWidth,
                  height: maskOverlayHeight,
                },
              ]}
            >
              {maskActiveIndices.map((idx) => {
                const gx = idx % MASK_RENDER_GRID;
                const gy = Math.floor(idx / MASK_RENDER_GRID);
                return (
                  <View
                    key={`mask-${idx}`}
                    style={[
                      styles.maskCell,
                      {
                        left: gx * maskCellW,
                        top: gy * maskCellH,
                        width: maskCellW + 0.5,
                        height: maskCellH + 0.5,
                      },
                    ]}
                  />
                );
              })}
            </View>
          ) : null}
          <View
            pointerEvents="none"
            style={[
              styles.detectBox,
              {
                left: boxLeft,
                top: boxTop,
                width: boxWidth,
                height: boxHeight,
                opacity: boxRender.opacity,
              },
            ]}
          />
          {boxRender.opacity > 0 && labelRender ? (
            <View
              pointerEvents="none"
              style={[
                styles.detectLabel,
                {
                  left: Math.max(0, boxLeft),
                  top: Math.max(0, boxTop - 28),
                  opacity: boxRender.opacity,
                },
              ]}
            >
              <Text style={styles.detectLabelText}>{labelRender}</Text>
            </View>
          ) : null}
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
  maskOverlay: {
    position: 'absolute',
    zIndex: 18,
  },
  maskCell: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 255, 120, 0.28)',
    opacity: 1,
  },
  detectBox: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: '#00ff00',
    backgroundColor: 'rgba(0, 255, 0, 0.18)',
    borderRadius: 8,
    zIndex: 20,
  },
  detectLabel: {
    position: 'absolute',
    zIndex: 21,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: '80%',
  },
  detectLabelText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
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
