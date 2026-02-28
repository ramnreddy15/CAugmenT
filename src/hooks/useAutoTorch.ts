import { useCallback, useEffect, useRef } from 'react';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import type { CameraView } from 'expo-camera';

const SAMPLE_INTERVAL_MS = 3000;
const LUMINANCE_THRESHOLD = 60;

function base64ToLuminance(b64: string): number {
  const raw = atob(b64);
  const len = raw.length;
  if (len < 3) return 255;

  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let pixels = 0;

  for (let i = 0; i < len - 2; i += 3) {
    totalR += raw.charCodeAt(i);
    totalG += raw.charCodeAt(i + 1);
    totalB += raw.charCodeAt(i + 2);
    pixels++;
  }

  if (pixels === 0) return 255;

  const avgR = totalR / pixels;
  const avgG = totalG / pixels;
  const avgB = totalB / pixels;

  return 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
}

function tryDelete(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // best-effort cleanup
  }
}

type UseAutoTorchOptions = {
  cameraRef: React.RefObject<CameraView | null>;
  enabled: boolean;
  onTorchChange: (on: boolean) => void;
};

export function useAutoTorch({ cameraRef, enabled, onTorchChange }: UseAutoTorchOptions) {
  const torchOnRef = useRef(false);

  const sample = useCallback(async () => {
    if (!cameraRef.current) return;

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.1,
        skipProcessing: true,
      });
      if (!photo?.uri) return;

      const manipulated = await manipulateAsync(
        photo.uri,
        [{ resize: { width: 4, height: 4 } }],
        { format: SaveFormat.JPEG, compress: 0.1, base64: true }
      );

      tryDelete(photo.uri);

      if (!manipulated.base64) return;

      const luminance = base64ToLuminance(manipulated.base64);
      const shouldTorch = luminance < LUMINANCE_THRESHOLD;

      if (shouldTorch !== torchOnRef.current) {
        torchOnRef.current = shouldTorch;
        onTorchChange(shouldTorch);
      }

      if (manipulated.uri) tryDelete(manipulated.uri);
    } catch {
      // Camera might not be ready yet
    }
  }, [cameraRef, onTorchChange]);

  useEffect(() => {
    if (!enabled) return;

    const initialTimeout = setTimeout(sample, 1500);
    const interval = setInterval(sample, SAMPLE_INTERVAL_MS);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [enabled, sample]);
}
