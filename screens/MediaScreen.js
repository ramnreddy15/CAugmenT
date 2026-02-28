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
import { LinearGradient } from 'expo-linear-gradient';
import { Audio } from 'expo-av';
import { StatusBar } from 'expo-status-bar';
import { getMedia, removePhoto, removeAudioClip } from '../utils/mediaStorage';
import { queryImageWithMoondream } from '../services/api';

const { width } = Dimensions.get('window');
const COLS = 3;
const GAP = 8;
const PHOTO_SIZE = (width - 40 - (COLS - 1) * GAP) / COLS;

const DEFAULT_PROMPT = 'What do you see in this image?';

export default function MediaScreen({ navigation }) {
  const [photos, setPhotos] = useState([]);
  const [audioClips, setAudioClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [playingUri, setPlayingUri] = useState(null);
  const [sound, setSound] = useState(null);
  const [queryingUri, setQueryingUri] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [modalAnswer, setModalAnswer] = useState(null);
  const [modalError, setModalError] = useState(null);
  const [modalQuestion, setModalQuestion] = useState(DEFAULT_PROMPT);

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
    setQueryingUri(item.uri);
    setModalVisible(true);
    setModalAnswer(null);
    setModalError(null);
    setModalQuestion(DEFAULT_PROMPT);
    try {
      const result = await queryImageWithMoondream(item.uri, DEFAULT_PROMPT);
      if (result.error) {
        setModalError(result.error);
      } else {
        setModalAnswer(result.answer ?? 'No answer returned.');
      }
    } catch (e) {
      setModalError(e.message || 'Request failed');
    } finally {
      setQueryingUri(null);
    }
  }, []);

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

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <LinearGradient colors={['#1a1a2e', '#16213e']} style={styles.gradient}>
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color="#00d4ff" />
            <Text style={styles.loadingText}>Loading media…</Text>
          </View>
        </LinearGradient>
      </SafeAreaView>
    );
  }

  const hasAny = photos.length > 0 || audioClips.length > 0;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <LinearGradient colors={['#1a1a2e', '#16213e']} style={styles.gradient}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Photos & Recordings</Text>
          <View style={styles.placeholder} />
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {!hasAny ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>📷</Text>
              <Text style={styles.emptyTitle}>No Photos or Recordings</Text>
              <Text style={styles.emptyDescription}>
                Photos and audio you capture will appear here
              </Text>
            </View>
          ) : (
            <>
              {photos.length > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>
                    Photos ({photos.length})
                  </Text>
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
                            <ActivityIndicator size="small" color="#00d4ff" />
                          </View>
                        ) : (
                          <Image source={{ uri: item.uri }} style={styles.photoThumb} />
                        )}
                        <Text style={styles.photoDate} numberOfLines={1}>
                          {queryingUri === item.uri ? 'Asking AI…' : formatDate(item.timestamp)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {audioClips.length > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>
                    Audio recordings ({audioClips.length})
                  </Text>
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
                          {playingUri === clip.uri ? '⏹' : '▶'}
                        </Text>
                      </TouchableOpacity>
                      <View style={styles.audioInfo}>
                        <Text style={styles.audioDate}>
                          {formatDate(clip.timestamp)}
                        </Text>
                        <Text style={styles.audioLabel}>
                          Recording {index + 1}
                        </Text>
                      </View>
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
          onRequestClose={() => setModalVisible(false)}
        >
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setModalVisible(false)}
          >
            <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
              <Text style={styles.modalTitle}>Ask about this image</Text>
              <Text style={styles.modalQuestion}>{modalQuestion}</Text>
              {queryingUri ? (
                <View style={styles.modalLoading}>
                  <ActivityIndicator size="large" color="#00d4ff" />
                  <Text style={styles.modalLoadingText}>Sending to AI…</Text>
                </View>
              ) : modalError ? (
                <Text style={styles.modalError}>{modalError}</Text>
              ) : modalAnswer != null ? (
                <ScrollView style={styles.modalAnswerScroll} nestedScrollEnabled>
                  <Text style={styles.modalAnswer}>{modalAnswer}</Text>
                </ScrollView>
              ) : null}
              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.modalCloseText}>Close</Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </Modal>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 10,
  },
  backButton: {
    padding: 8,
  },
  backButtonText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#ffffff',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
  },
  placeholder: {
    width: 60,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#b0b0b0',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 80,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 12,
  },
  emptyDescription: {
    fontSize: 16,
    color: '#b0b0b0',
    textAlign: 'center',
    paddingHorizontal: 40,
  },
  section: {
    marginBottom: 28,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 14,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -GAP / 2,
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
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  photoThumbLoading: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoDate: {
    fontSize: 10,
    color: '#b0b0b0',
    marginTop: 4,
  },
  audioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  playButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#00d4ff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  playButtonActive: {
    backgroundColor: '#ff6b6b',
  },
  playIcon: {
    fontSize: 20,
    color: '#fff',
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
    color: '#b0b0b0',
    marginTop: 2,
  },
  deleteButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deleteButtonText: {
    fontSize: 14,
    color: '#ff6b6b',
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#1a1a2e',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 8,
  },
  modalQuestion: {
    fontSize: 14,
    color: '#00d4ff',
    marginBottom: 16,
    fontStyle: 'italic',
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
    color: '#ff6b6b',
    marginBottom: 16,
  },
  modalAnswerScroll: {
    maxHeight: 220,
    marginBottom: 16,
  },
  modalAnswer: {
    fontSize: 15,
    color: '#e0e0e0',
    lineHeight: 22,
  },
  modalCloseButton: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    backgroundColor: '#00d4ff',
    borderRadius: 12,
  },
  modalCloseText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#001018',
  },
});
