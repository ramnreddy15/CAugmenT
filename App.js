import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Audio } from 'expo-av';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { addPhoto, addAudioClip } from './utils/mediaStorage';
import MediaScreen from './screens/MediaScreen';

const Stack = createStackNavigator();

function MainScreen({ navigation }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = Audio.usePermissions();
  const [photos, setPhotos] = useState([]);
  const [audioClips, setAudioClips] = useState([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isVolumeCaptureAvailable, setIsVolumeCaptureAvailable] = useState(false);
  const cameraRef = useRef(null);
  const isCapturingRef = useRef(false);
  const recordingRef = useRef(null);
  const previousVolumeRef = useRef(null);
  const lastVolumeCaptureAtRef = useRef(0);

  const handleCapture = useCallback(async () => {
    if (!cameraRef.current || isCapturingRef.current) {
      return;
    }

    try {
      isCapturingRef.current = true;
      setIsCapturing(true);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
      });

      if (photo?.uri) {
        try {
          const persisted = await addPhoto({
            uri: photo.uri,
            timestamp: new Date().toISOString(),
          });
          setPhotos((prev) => [...prev, persisted]);
        } catch (e) {
          setPhotos((prev) => [
            ...prev,
            { uri: photo.uri, timestamp: new Date().toISOString() },
          ]);
        }
      }
    } catch (error) {
      console.warn('Failed to capture photo:', error);
    } finally {
      isCapturingRef.current = false;
      setIsCapturing(false);
    }
  }, []);

  const startAudioRecording = useCallback(async () => {
    try {
      let granted = microphonePermission?.granted;
      if (!granted) {
        const permissionResult = await requestMicrophonePermission();
        granted = permissionResult.granted;
      }

      if (!granted) {
        Alert.alert('Microphone Access Needed', 'Enable microphone access to record audio notes.');
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );

      recordingRef.current = recording;
      setIsRecordingAudio(true);
    } catch (error) {
      console.warn('Failed to start audio recording:', error);
      setIsRecordingAudio(false);
    }
  }, [microphonePermission?.granted, requestMicrophonePermission]);

  const stopAudioRecording = useCallback(async () => {
    const activeRecording = recordingRef.current;
    if (!activeRecording) {
      return;
    }

    try {
      await activeRecording.stopAndUnloadAsync();
      const uri = activeRecording.getURI();

      if (uri) {
        try {
          const persisted = await addAudioClip({
            uri,
            timestamp: new Date().toISOString(),
          });
          setAudioClips((prev) => [...prev, persisted]);
        } catch (e) {
          setAudioClips((prev) => [
            ...prev,
            { uri, timestamp: new Date().toISOString() },
          ]);
        }
      }
    } catch (error) {
      console.warn('Failed to stop audio recording:', error);
    } finally {
      recordingRef.current = null;
      setIsRecordingAudio(false);
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      }).catch(() => undefined);
    }
  }, []);

  const toggleAudioRecording = useCallback(async () => {
    if (isRecordingAudio) {
      await stopAudioRecording();
      return;
    }

    await startAudioRecording();
  }, [isRecordingAudio, startAudioRecording, stopAudioRecording]);

  useEffect(() => {
    if (!permission?.granted) {
      return undefined;
    }

    if (
      Constants.executionEnvironment === 'storeClient' ||
      Constants.appOwnership === 'expo'
    ) {
      setIsVolumeCaptureAvailable(false);
      return undefined;
    }

    let volumeSubscription;
    let volumeModule;
    let isMounted = true;

    const setupVolumeCapture = async () => {
      try {
        const volumePackage = require('react-native-volume-manager');
        volumeModule = volumePackage?.VolumeManager ?? volumePackage?.default;

        if (
          !volumeModule ||
          typeof volumeModule.addVolumeListener !== 'function' ||
          typeof volumeModule.getVolume !== 'function'
        ) {
          if (isMounted) {
            setIsVolumeCaptureAvailable(false);
          }
          return;
        }

        await volumeModule.showNativeVolumeUI({ enabled: false });
        const currentVolume = await volumeModule.getVolume();
        previousVolumeRef.current =
          typeof currentVolume?.volume === 'number' ? currentVolume.volume : null;

        volumeSubscription = volumeModule.addVolumeListener(({ volume }) => {
          const previousVolume = previousVolumeRef.current;
          previousVolumeRef.current = volume;

          if (typeof previousVolume !== 'number' || typeof volume !== 'number') {
            return;
          }

          if (volume <= previousVolume) {
            return;
          }

          const now = Date.now();
          if (now - lastVolumeCaptureAtRef.current < 400) {
            return;
          }

          lastVolumeCaptureAtRef.current = now;
          handleCapture();
        });

        if (isMounted) {
          setIsVolumeCaptureAvailable(true);
        }
      } catch (_error) {
        if (isMounted) {
          setIsVolumeCaptureAvailable(false);
        }
      }
    };

    setupVolumeCapture();

    return () => {
      isMounted = false;
      volumeSubscription?.remove?.();
      previousVolumeRef.current = null;

      if (volumeModule?.showNativeVolumeUI) {
        volumeModule.showNativeVolumeUI({ enabled: true }).catch(() => undefined);
      }
    };
  }, [handleCapture, permission?.granted]);

  useEffect(() => {
    return () => {
      if (recordingRef.current) {
        recordingRef.current.stopAndUnloadAsync().catch(() => undefined);
        recordingRef.current = null;
      }
    };
  }, []);

  const renderPermissionState = () => {
    if (!permission) {
      return (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#00d4ff" />
          <Text style={styles.permissionText}>Checking camera permission...</Text>
        </View>
      );
    }

    if (!permission.granted) {
      return (
        <View style={styles.centerContent}>
          <Text style={styles.permissionTitle}>Camera Access Needed</Text>
          <Text style={styles.permissionText}>
            Enable camera access to capture inspection photos.
          </Text>
          <TouchableOpacity style={styles.permissionButton} onPress={requestPermission}>
            <Text style={styles.permissionButtonText}>Allow Camera</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.appContent}>
        <View style={styles.header}>
          <Text style={styles.title}>EagleZero</Text>
          <TouchableOpacity
            style={styles.mediaLink}
            onPress={() => navigation.navigate('Media')}
          >
            <Text style={styles.mediaLinkText}>Past photos & recordings</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.cameraContainer}>
          <CameraView ref={cameraRef} style={styles.camera} facing="back" />
        </View>

        <View style={styles.controls}>
          <Text style={styles.captureHint}>
            {isVolumeCaptureAvailable
              ? 'Press volume up to capture photos'
              : 'Volume capture needs a development build'}
          </Text>
          <View style={styles.controlRow}>
            <TouchableOpacity
              style={[styles.captureButton, isCapturing && styles.captureButtonDisabled]}
              onPress={handleCapture}
              disabled={isCapturing}
            >
              <View style={styles.captureButtonInner} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.audioButton,
                isRecordingAudio && styles.audioButtonActive,
                isCapturing && styles.controlDisabled,
              ]}
              onPress={toggleAudioRecording}
              disabled={isCapturing}
            >
              <Text style={styles.audioButtonText}>
                {isRecordingAudio ? 'Stop Audio Recording' : 'Record Audio'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.previewSection}>
          <Text style={styles.previewTitle}>
            {photos.length} photo{photos.length === 1 ? '' : 's'} - {audioClips.length} audio
            {' '}clip{audioClips.length === 1 ? '' : 's'}
          </Text>
          {photos.length === 0 ? (
            <Text style={styles.previewEmpty}>No photos yet. Use volume up to capture.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.previewList}
            >
              {photos.map((photo, index) => (
                <Image
                  key={`${photo.timestamp}-${index}`}
                  source={{ uri: photo.uri }}
                  style={styles.thumbnail}
                />
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      {renderPermissionState()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  appContent: {
    flex: 1,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 8,
  },
  centerContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    minHeight: 48,
  },
  mediaLink: {
    marginTop: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  mediaLinkText: {
    fontSize: 14,
    color: '#00d4ff',
    fontWeight: '600',
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    color: '#ffffff',
  },
  permissionTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 8,
    textAlign: 'center',
  },
  permissionText: {
    color: '#aaaaaa',
    fontSize: 15,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 22,
  },
  permissionButton: {
    marginTop: 20,
    backgroundColor: '#00d4ff',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  permissionButtonText: {
    color: '#001018',
    fontSize: 16,
    fontWeight: '700',
  },
  cameraContainer: {
    flex: 1.25,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#111111',
    backgroundColor: '#000000',
  },
  camera: {
    flex: 1,
  },
  controls: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  captureHint: {
    fontSize: 13,
    color: '#8a8a8a',
    marginBottom: 8,
  },
  captureButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: '#00d4ff',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#08222c',
  },
  captureButtonDisabled: {
    opacity: 0.55,
  },
  captureButtonInner: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#ffffff',
  },
  audioButton: {
    minWidth: 170,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#00d4ff',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00161f',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  audioButtonActive: {
    backgroundColor: '#3d0a0a',
    borderColor: '#ff4d4d',
  },
  audioButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  controlDisabled: {
    opacity: 0.55,
  },
  previewSection: {
    minHeight: 108,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#111111',
    backgroundColor: '#000000',
    padding: 10,
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#d0d0d0',
    marginBottom: 8,
  },
  previewEmpty: {
    fontSize: 13,
    color: '#7f7f7f',
  },
  previewList: {
    paddingBottom: 2,
  },
  thumbnail: {
    width: 76,
    height: 76,
    borderRadius: 10,
    marginRight: 10,
  },
});

export default function App() {
  return (
    <>
      <StatusBar style="light" />
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Main" component={MainScreen} />
          <Stack.Screen name="Media" component={MediaScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </>
  );
}
