import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Image,
  Dimensions,
  Alert,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import { Audio } from 'expo-av';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { getMedia, removePhoto, removeAudioClip } from '../utils/mediaStorage';
import { inspectStructuredMedia, queryAudioWithMoondream } from '../services/api';

const { width } = Dimensions.get('window');
const COLS = 3;
const GAP = 8;
const PHOTO_SIZE = (width - 40 - (COLS - 1) * GAP) / COLS;

export default function MediaScreen({ navigation }) {
  const [photos, setPhotos] = useState([]);
  const [audioClips, setAudioClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [playingUri, setPlayingUri] = useState(null);
  const [sound, setSound] = useState(null);
  const [queryingUri, setQueryingUri] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [selectedAudio, setSelectedAudio] = useState(null);
  const [modalResult, setModalResult] = useState(null);
  const [modalTextResult, setModalTextResult] = useState(null);
  const [modalError, setModalError] = useState(null);
  const imageScale = useSharedValue(1);
  const savedImageScale = useSharedValue(1);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const { photos: p, audioClips: a } = await getMedia();
      setPhotos(p);
      setAudioClips(a);
    } catch (e) {
      console.warn('Failed to load media:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMedia();
  }, [loadMedia]);

  useEffect(() => {
    return () => {
      sound?.unloadAsync?.().catch(() => undefined);
    };
  }, [sound]);

  const handlePlayAudio = async (clip) => {
    if (playingUri === clip.uri) {
      try {
        await sound?.stopAsync?.();
        await sound?.unloadAsync?.();
        setSound(null);
        setPlayingUri(null);
      } catch (_) {}
      return;
    }
    try {
      if (sound) {
        await sound.unloadAsync();
        setSound(null);
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
      });
      const { sound: s } = await Audio.Sound.createAsync(
        { uri: clip.uri },
        { shouldPlay: true }
      );
      setSound(s);
      setPlayingUri(clip.uri);
      s.setOnPlaybackStatusUpdate((status) => {
        if (status.didJustFinish && !status.isLooping) {
          setPlayingUri(null);
          setSound(null);
          s.unloadAsync().catch(() => undefined);
        }
      });
    } catch (e) {
      console.warn('Playback failed:', e);
      Alert.alert('Playback Error', 'Could not play this recording.');
    }
  };

  const handlePhotoPress = useCallback(async (item) => {
    setSelectedPhoto(item);
    setSelectedAudio(null);
    setModalVisible(true);
    setModalResult(null);
    setModalTextResult(null);
    setModalError(null);
    imageScale.value = 1;
    savedImageScale.value = 1;
  }, []);

  const handleAskAiForSelection = useCallback(async () => {
    const targetUri = selectedPhoto?.uri || selectedAudio?.uri;
    if (!targetUri || queryingUri) {
      return;
    }

    setQueryingUri(targetUri);
    setModalResult(null);
    setModalTextResult(null);
    setModalError(null);

    try {
      if (selectedPhoto?.uri) {
        const inspectResponse = await inspectStructuredMedia({
          imageUri: selectedPhoto.uri,
        });

        if (inspectResponse.error) {
          setModalError(inspectResponse.error);
        } else {
          setModalResult(inspectResponse.data ?? null);
        }
      } else {
        const audioResponse = await queryAudioWithMoondream(selectedAudio.uri);
        if (audioResponse.error) {
          setModalError(audioResponse.error);
        } else {
          setModalTextResult(audioResponse.answer ?? 'No answer returned.');
        }
      }
    } catch (e) {
      setModalError(e.message || 'Request failed');
    } finally {
      setQueryingUri(null);
    }
  }, [queryingUri, selectedAudio, selectedPhoto]);

  const handleAudioAskAi = useCallback((clip) => {
    setSelectedPhoto(null);
    setSelectedAudio(clip);
    setModalVisible(true);
    setModalResult(null);
    setModalTextResult(null);
    setModalError(null);
  }, []);

  const pinchGesture = Gesture.Pinch()
    .onUpdate((event) => {
      const nextScale = savedImageScale.value * event.scale;
      imageScale.value = Math.max(1, Math.min(nextScale, 4));
    })
    .onEnd(() => {
      savedImageScale.value = imageScale.value;
    });

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      imageScale.value = withTiming(1, { duration: 150 });
      savedImageScale.value = 1;
    });

  const previewImageAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: imageScale.value }],
  }));

  const handleRemovePhoto = (item) => {
    Alert.alert(
      'Remove photo',
      'Delete this photo from your saved media?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await removePhoto(item.uri);
            loadMedia();
          },
        },
      ]
    );
  };

  const handleRemoveAudio = (item) => {
    Alert.alert(
      'Remove recording',
      'Delete this recording?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (playingUri === item.uri && sound) {
              await sound.unloadAsync().catch(() => undefined);
              setSound(null);
              setPlayingUri(null);
            }
            await removeAudioClip(item.uri);
            loadMedia();
          },
        },
      ]
    );
  };

  const formatDate = (timestamp) => {
    try {
      const d = new Date(timestamp);
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const formatConfidence = (confidence) => {
    if (typeof confidence !== 'number' || Number.isNaN(confidence)) {
      return 'N/A';
    }
    return `${Math.round(confidence * 100)}%`;
  };

  const renderStructuredResult = () => {
    if (!modalResult || typeof modalResult !== 'object') {
      return null;
    }

    const metadata = modalResult.metadata || {};
    const metadataPairs = Object.entries(metadata);

    const statusValue = String(modalResult.status || 'UNKNOWN').toUpperCase();
    const statusStyle =
      statusValue === 'PASS'
        ? styles.statusPillPass
        : statusValue === 'FAIL'
          ? styles.statusPillFail
          : statusValue === 'WARN'
            ? styles.statusPillWarn
            : styles.statusPillNeutral;
    const statusTextStyle =
      statusValue === 'PASS'
        ? styles.statusPillTextPass
        : statusValue === 'FAIL'
          ? styles.statusPillTextFail
          : statusValue === 'WARN'
            ? styles.statusPillTextWarn
            : styles.statusPillTextNeutral;

    return (
      <View style={styles.resultCard}>
        <View style={styles.resultTopRow}>
          <View style={[styles.statusPill, statusStyle]}>
            <Text style={[styles.statusPillText, statusTextStyle]}>{statusValue}</Text>
          </View>
          <Text style={styles.confidenceText}>
            Confidence {formatConfidence(modalResult.confidence)}
          </Text>
        </View>

        <Text style={styles.resultChecklistCode}>{modalResult.checklist_code || 'N/A'}</Text>
        <Text style={styles.resultChecklistItem}>{modalResult.checklist_item || 'Checklist item'}</Text>
        <Text style={styles.resultChecklistDefinition}>
          {modalResult.checklist_definition || 'No checklist definition provided.'}
        </Text>

        <Text style={styles.resultSectionTitle}>Reason</Text>
        <Text style={styles.resultBodyText}>
          {modalResult.reason || 'No reason provided.'}
        </Text>

        {modalResult.audio_transcript ? (
          <>
            <Text style={styles.resultSectionTitle}>Audio transcript</Text>
            <Text style={styles.resultBodyText}>{modalResult.audio_transcript}</Text>
          </>
        ) : null}

        {modalResult.moondream_description ? (
          <>
            <Text style={styles.resultSectionTitle}>Image description</Text>
            <Text style={styles.resultBodyText}>{modalResult.moondream_description}</Text>
          </>
        ) : null}

        {metadataPairs.length > 0 ? (
          <>
            <Text style={styles.resultSectionTitle}>Metadata</Text>
            <View style={styles.metadataWrap}>
              {metadataPairs.map(([key, value]) => (
                <View key={key} style={styles.metadataRow}>
                  <Text style={styles.metadataKey}>{key}</Text>
                  <Text style={styles.metadataValue}>{String(value)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#ffffff" />
          <Text style={styles.loadingText}>Loading media...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const hasAny = photos.length > 0 || audioClips.length > 0;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backButtonText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Media</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.countRow}>
          <View style={styles.countChip}>
            <Text style={styles.countChipText}>{photos.length} photos</Text>
          </View>
          <View style={styles.countChip}>
            <Text style={styles.countChipText}>{audioClips.length} audio</Text>
          </View>
        </View>
        <Text style={styles.gestureHint}>Long-press a photo to delete it.</Text>

        {!hasAny ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No media yet</Text>
            <Text style={styles.emptyDescription}>
              Captured photos and recordings will appear here.
            </Text>
          </View>
        ) : (
          <>
            {photos.length > 0 && (
              <View style={styles.photoGrid}>
                {photos.map((item, index) => (
                  <TouchableOpacity
                    key={`${item.uri}-${index}`}
                    style={styles.photoCell}
                    onPress={() => handlePhotoPress(item)}
                    onLongPress={() => handleRemovePhoto(item)}
                    activeOpacity={0.9}
                    disabled={queryingUri === item.uri}
                  >
                    {queryingUri === item.uri ? (
                      <View style={[styles.photoThumb, styles.photoThumbLoading]}>
                        <ActivityIndicator size="small" color="#ffffff" />
                      </View>
                    ) : (
                      <Image source={{ uri: item.uri }} style={styles.photoThumb} />
                    )}
                    <Text style={styles.photoDate} numberOfLines={1}>
                      {queryingUri === item.uri ? 'Asking AI...' : formatDate(item.timestamp)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {audioClips.length > 0 && (
              <View style={styles.audioList}>
                {audioClips.map((clip, index) => (
                  <View key={`${clip.uri}-${index}`} style={styles.audioRow}>
                    <TouchableOpacity
                      style={[
                        styles.playButton,
                        playingUri === clip.uri && styles.playButtonActive,
                      ]}
                      onPress={() => handlePlayAudio(clip)}
                    >
                      <Text style={styles.playIcon}>
                        {playingUri === clip.uri ? 'Stop' : 'Play'}
                      </Text>
                    </TouchableOpacity>
                    <View style={styles.audioInfo}>
                      <Text style={styles.audioDate}>
                        {formatDate(clip.timestamp)}
                      </Text>
                      <Text style={styles.audioLabel}>
                        Voice note {index + 1}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.audioAskButton}
                      onPress={() => handleAudioAskAi(clip)}
                    >
                      <Text style={styles.audioAskButtonText}>Ask AI</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => handleRemoveAudio(clip)}
                    >
                      <Text style={styles.deleteButtonText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setModalVisible(false);
          setSelectedPhoto(null);
          setSelectedAudio(null);
          setModalTextResult(null);
          imageScale.value = 1;
          savedImageScale.value = 1;
        }}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => {
            setModalVisible(false);
            setSelectedPhoto(null);
            setSelectedAudio(null);
            setModalTextResult(null);
            imageScale.value = 1;
            savedImageScale.value = 1;
          }}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalQuestion}>
              {selectedPhoto
                ? 'Pinch to zoom, then run structured inspect.'
                : 'Send this recording to AI.'}
            </Text>

            {selectedPhoto ? (
              <View style={styles.previewScroll}>
                <GestureDetector gesture={Gesture.Simultaneous(pinchGesture, doubleTapGesture)}>
                  <View style={styles.previewScrollContent}>
                    <Animated.Image
                      source={{ uri: selectedPhoto.uri }}
                      style={[styles.modalPreviewImage, previewImageAnimatedStyle]}
                    />
                  </View>
                </GestureDetector>
              </View>
            ) : (
              <View style={styles.audioModalCard}>
                <Text style={styles.audioModalLabel}>Voice note</Text>
                <Text style={styles.audioModalMeta}>
                  {selectedAudio?.timestamp ? formatDate(selectedAudio.timestamp) : 'Selected clip'}
                </Text>
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalAskButton, queryingUri && styles.modalAskButtonDisabled]}
                onPress={handleAskAiForSelection}
                disabled={Boolean(queryingUri)}
              >
                <Text style={styles.modalAskButtonText}>
                  {queryingUri
                    ? (selectedPhoto ? 'Inspecting...' : 'Asking AI...')
                    : (selectedPhoto ? 'Run Inspect' : 'Ask AI')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={() => {
                  setModalVisible(false);
                  setSelectedPhoto(null);
                  setSelectedAudio(null);
                  setModalTextResult(null);
                  imageScale.value = 1;
                  savedImageScale.value = 1;
                }}
              >
                <Text style={styles.modalCloseText}>Close</Text>
              </TouchableOpacity>
            </View>

            {queryingUri ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator size="small" color="#ffffff" />
                <Text style={styles.modalLoadingText}>Generating structured output...</Text>
              </View>
            ) : modalError ? (
              <Text style={styles.modalError}>{modalError}</Text>
            ) : modalResult ? (
              <ScrollView style={styles.modalAnswerScroll} nestedScrollEnabled>
                {renderStructuredResult()}
              </ScrollView>
            ) : modalTextResult ? (
              <ScrollView style={styles.modalAnswerScroll} nestedScrollEnabled>
                <View style={styles.textResultCard}>
                  <Text style={styles.textResultTitle}>AI result</Text>
                  <Text style={styles.textResultBody}>{modalTextResult}</Text>
                </View>
              </ScrollView>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2a2a2a',
    backgroundColor: '#0c0c0c',
  },
  backButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
  },
  placeholder: {
    width: 58,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 40,
  },
  countRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  countChip: {
    borderWidth: 1,
    borderColor: '#2a2a2a',
    backgroundColor: '#0c0c0c',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  countChipText: {
    color: '#e4e4e4',
    fontSize: 12,
    fontWeight: '600',
  },
  gestureHint: {
    color: '#9d9d9d',
    fontSize: 12,
    marginBottom: 14,
    marginLeft: 2,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: '#c4c4c4',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 96,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 8,
  },
  emptyDescription: {
    fontSize: 14,
    color: '#a8a8a8',
    textAlign: 'center',
    maxWidth: 260,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -GAP / 2,
    marginBottom: 18,
  },
  photoCell: {
    width: PHOTO_SIZE,
    marginBottom: GAP,
    marginHorizontal: GAP / 2,
  },
  photoThumb: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: 12,
    backgroundColor: '#151515',
    borderWidth: 1,
    borderColor: '#212121',
  },
  photoThumbLoading: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoDate: {
    fontSize: 10,
    color: '#969696',
    marginTop: 5,
    marginLeft: 2,
  },
  audioList: {
    marginTop: 2,
  },
  audioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d0d0d',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#202020',
  },
  playButton: {
    minWidth: 60,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2a2a2a',
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
    paddingHorizontal: 10,
  },
  playButtonActive: {
    borderColor: '#f4d03f',
    backgroundColor: 'rgba(244, 208, 63, 0.14)',
  },
  playIcon: {
    fontSize: 12,
    color: '#ffffff',
    fontWeight: '700',
  },
  audioInfo: {
    flex: 1,
  },
  audioDate: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  audioLabel: {
    fontSize: 12,
    color: '#9d9d9d',
    marginTop: 2,
  },
  audioAskButton: {
    marginRight: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2b2b2b',
    backgroundColor: '#161616',
  },
  audioAskButtonText: {
    fontSize: 12,
    color: '#ffffff',
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#3a3a3a',
    backgroundColor: '#121212',
  },
  deleteButtonText: {
    fontSize: 12,
    color: '#f4d03f',
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#0e0e0e',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#2a2a2a',
  },
  modalQuestion: {
    fontSize: 14,
    color: '#f4d03f',
    marginBottom: 16,
    fontStyle: 'italic',
  },
  previewScroll: {
    width: '100%',
    maxHeight: 340,
    borderRadius: 14,
    backgroundColor: '#050505',
    borderWidth: 1,
    borderColor: '#242424',
  },
  previewScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalPreviewImage: {
    width: 300,
    height: 300,
    borderRadius: 10,
    resizeMode: 'contain',
  },
  modalPreviewPlaceholder: {
    width: 300,
    height: 300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPreviewPlaceholderText: {
    color: '#9a9a9a',
    fontSize: 12,
  },
  audioModalCard: {
    width: '100%',
    borderRadius: 14,
    backgroundColor: '#050505',
    borderWidth: 1,
    borderColor: '#242424',
    paddingVertical: 22,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  audioModalLabel: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  audioModalMeta: {
    marginTop: 4,
    color: '#a8a8a8',
    fontSize: 12,
  },
  modalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 14,
    marginBottom: 6,
  },
  modalAskButton: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: '#ffffff',
    borderRadius: 12,
  },
  modalAskButtonDisabled: {
    opacity: 0.6,
  },
  modalAskButtonText: {
    fontSize: 14,
    color: '#000000',
    fontWeight: '700',
  },
  modalLoading: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  modalLoadingText: {
    marginTop: 8,
    fontSize: 14,
    color: '#b0b0b0',
  },
  modalError: {
    fontSize: 15,
    color: '#f4d03f',
    marginBottom: 16,
  },
  modalAnswerScroll: {
    maxHeight: 220,
    marginBottom: 16,
  },
  resultCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#222222',
    backgroundColor: '#090909',
    padding: 12,
    marginBottom: 4,
  },
  resultTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  statusPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  statusPillPass: {
    borderColor: '#6ee7a0',
    backgroundColor: 'rgba(110, 231, 160, 0.14)',
  },
  statusPillWarn: {
    borderColor: '#f4d03f',
    backgroundColor: 'rgba(244, 208, 63, 0.14)',
  },
  statusPillFail: {
    borderColor: '#ff8a8a',
    backgroundColor: 'rgba(255, 138, 138, 0.14)',
  },
  statusPillNeutral: {
    borderColor: '#8a8a8a',
    backgroundColor: 'rgba(138, 138, 138, 0.14)',
  },
  statusPillTextPass: {
    color: '#6ee7a0',
  },
  statusPillTextWarn: {
    color: '#f4d03f',
  },
  statusPillTextFail: {
    color: '#ff8a8a',
  },
  statusPillTextNeutral: {
    color: '#c8c8c8',
  },
  confidenceText: {
    color: '#cfcfcf',
    fontSize: 12,
    fontWeight: '600',
  },
  resultChecklistCode: {
    color: '#f4d03f',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  resultChecklistItem: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  resultChecklistDefinition: {
    color: '#b8b8b8',
    fontSize: 12,
    marginBottom: 10,
  },
  resultSectionTitle: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 4,
  },
  resultBodyText: {
    color: '#d3d3d3',
    fontSize: 13,
    lineHeight: 20,
  },
  metadataWrap: {
    marginTop: 4,
    gap: 6,
  },
  metadataRow: {
    borderWidth: 1,
    borderColor: '#1f1f1f',
    backgroundColor: '#0f0f0f',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  metadataKey: {
    color: '#9f9f9f',
    fontSize: 11,
    marginBottom: 2,
  },
  metadataValue: {
    color: '#ffffff',
    fontSize: 12,
  },
  textResultCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#222222',
    backgroundColor: '#090909',
    padding: 12,
    marginBottom: 4,
  },
  textResultTitle: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  textResultBody: {
    color: '#d3d3d3',
    fontSize: 13,
    lineHeight: 20,
  },
  modalCloseButton: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: '#f4d03f',
    borderRadius: 12,
  },
  modalCloseText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
  },
});
