import { useEffect } from 'react';

type UseAutoTorchOptions = {
  cameraRef: any;
  enabled: boolean;
  onTorchChange: (on: boolean) => void;
};

export function useAutoTorch({ enabled, onTorchChange }: UseAutoTorchOptions) {
  useEffect(() => {
    // Disabled auto-torch logic for VisionCamera migration
  }, [enabled, onTorchChange]);
}
