import * as FileSystem from 'expo-file-system/legacy';

const MEDIA_FILE = `${FileSystem.documentDirectory}eaglezero_media.json`;
const PHOTOS_DIR = `${FileSystem.documentDirectory}eaglezero_photos/`;
const RECORDINGS_DIR = `${FileSystem.documentDirectory}eaglezero_recordings/`;

const ensureDirs = async () => {
  const dirs = [PHOTOS_DIR, RECORDINGS_DIR];
  for (const dir of dirs) {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  }
};

export async function getMedia() {
  try {
    await ensureDirs();
    const content = await FileSystem.readAsStringAsync(MEDIA_FILE).catch(() => '{}');
    const data = JSON.parse(content);
    return {
      photos: Array.isArray(data.photos) ? data.photos : [],
      audioClips: Array.isArray(data.audioClips) ? data.audioClips : [],
    };
  } catch {
    return { photos: [], audioClips: [] };
  }
}

async function saveMedia(photos, audioClips) {
  await FileSystem.writeAsStringAsync(
    MEDIA_FILE,
    JSON.stringify({ photos, audioClips })
  );
}

export async function addPhoto(photo) {
  const { uri, timestamp } = photo;
  await ensureDirs();
  const ext = (uri && uri.split('.').pop()) || 'jpg';
  const safeName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  const destUri = `${PHOTOS_DIR}${safeName}`;
  await FileSystem.copyAsync({ from: uri, to: destUri });
  const { photos, audioClips } = await getMedia();
  const newPhotos = [...photos, { uri: destUri, timestamp: timestamp || new Date().toISOString() }];
  await saveMedia(newPhotos, audioClips);
  return { uri: destUri, timestamp: timestamp || new Date().toISOString() };
}

export async function addAudioClip(clip) {
  const { uri, timestamp } = clip;
  await ensureDirs();
  const ext = (uri && uri.split('.').pop()) || 'm4a';
  const safeName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
  const destUri = `${RECORDINGS_DIR}${safeName}`;
  await FileSystem.copyAsync({ from: uri, to: destUri });
  const { photos, audioClips } = await getMedia();
  const newClips = [...audioClips, { uri: destUri, timestamp: timestamp || new Date().toISOString() }];
  await saveMedia(photos, newClips);
  return { uri: destUri, timestamp: timestamp || new Date().toISOString() };
}

export async function removePhoto(uri) {
  const { photos, audioClips } = await getMedia();
  const next = photos.filter((p) => p.uri !== uri);
  await FileSystem.deleteAsync(uri, { idempotent: true });
  await saveMedia(next, audioClips);
}

export async function removeAudioClip(uri) {
  const { photos, audioClips } = await getMedia();
  const next = audioClips.filter((c) => c.uri !== uri);
  await FileSystem.deleteAsync(uri, { idempotent: true });
  await saveMedia(photos, next);
}
