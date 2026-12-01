
import React, { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  Animated,
  Easing,
  ScrollView,
  Pressable,
  TextInput,
  StyleSheet,
  StatusBar,
  Alert,
  Image,
  LayoutAnimation,
  Platform,
  UIManager,
  BackHandler,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { SafeAreaView } from 'react-native-safe-area-context';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const GREEN = '#1ED760';
const BG = '#101010';
const CARD = '#202020';
const API_BASE_URL = 'https://nexora.ancon-reedfish.ts.net:8443';

const songs: VibefyTrack[] = []; // Brak sztucznych utworów demonstracyjnych — źródłem są wyniki serwera.



const categories = ['Wszystko', 'Muzyka', 'Podcasty'];

const formatTime = (seconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
};

type VibefyTrack = { id: string; title: string; artist: string; color: string; type: string; durationSeconds: number; thumb?: string };

export default function HomeScreen() {
  const audioPlayer = useAudioPlayer(null, { updateInterval: 500 });
  const audioStatus = useAudioPlayerStatus(audioPlayer);
  const [category, setCategory] = useState('Wszystko');
  const [activeTab, setActiveTab] = useState('Start');
  const [profileReturnTab, setProfileReturnTab] = useState('Start');
  const [searchQuery, setSearchQuery] = useState('');
  const [serverUrl, setServerUrl] = useState('');
const [serverStatus, setServerStatus] = useState('Sprawdzanie serwera...');
const [authReady, setAuthReady] = useState(false);
const [authToken, setAuthToken] = useState<string | null>(null);
const [authUser, setAuthUser] = useState<{ id: number; username: string } | null>(null);
const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
const [authUsername, setAuthUsername] = useState('');
const [authPassword, setAuthPassword] = useState('');
const [authBusy, setAuthBusy] = useState(false);
const [authError, setAuthError] = useState('');
  const [playlists, setPlaylists] = useState<Array<{ id: string; name: string; songIds: string[]; coverUri?: string | null }>>([]);

const [favoriteTracks, setFavoriteTracks] = useState<string[]>([]);
const [remoteSearchResults, setRemoteSearchResults] = useState<VibefyTrack[]>([]);
const [currentTrack, setCurrentTrack] = useState<VibefyTrack | null>(null);
const [playQueue, setPlayQueue] = useState<VibefyTrack[]>([]);
const [queueLoaded, setQueueLoaded] = useState(false);
const [autoplayEnabled, setAutoplayEnabled] = useState(true);
const finishHandledRef = useRef(false);
const autoplayHistoryRef = useRef<string[]>([]);
const [searchLoading, setSearchLoading] = useState(false);
const [openTrackMenu, setOpenTrackMenu] = useState<string | null>(null);
const [activeTrackMenu, setActiveTrackMenu] = useState<VibefyTrack | null>(null);
const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
const menuAnim = useRef(new Animated.Value(0)).current;
const favoriteAnim = useRef(new Animated.Value(1)).current;
const autoplayRefillBusy = useRef(false);
const [actualDurationSeconds, setActualDurationSeconds] = useState(0);
const searchRequestRef = useRef(0);

const [selectedPlaylist, setSelectedPlaylist] = useState<string | null>(null);
const [editingPlaylistName, setEditingPlaylistName] = useState('');
const [newPlaylistName, setNewPlaylistName] = useState('');
const [showCreateForm, setShowCreateForm] = useState(false);
const [playlistsLoaded, setPlaylistsLoaded] = useState(false);
const [favoritesPlaylistId, setFavoritesPlaylistId] = useState<string | null>(null);

useEffect(() => {
  let cancelled = false;
  setServerUrl(API_BASE_URL);
  fetch(`${API_BASE_URL}/api/health`)
    .then(response => {
      if (!response.ok) throw new Error('Serwer API nie odpowiada');
      return response.json();
    })
    .then(() => { if (!cancelled) setServerStatus('Serwer Vibefy połączony ✓'); })
    .catch(error => {
      console.warn('Błąd połączenia z API Vibefy:', error);
      if (!cancelled) setServerStatus('Serwer niedostępny — sprawdź połączenie');
    });
  return () => { cancelled = true; };
}, []);

const apiRequest = async (path: string, options: RequestInit = {}, tokenOverride?: string | null) => {
  const token = tokenOverride !== undefined ? tokenOverride : authToken;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `Błąd API (${response.status})`);
  return data;
};

useEffect(() => {
  let mounted = true;
  const restoreSession = async () => {
    try {
      const savedToken = await AsyncStorage.getItem('@vibefy_auth_token');
      if (savedToken) {
        const data = await apiRequest('/api/auth/me', {}, savedToken);
        if (mounted) {
          setAuthToken(savedToken);
          setAuthUser(data.user);
          setProfileName(data.user.username);
        }
      }
    } catch (error) {
      await AsyncStorage.removeItem('@vibefy_auth_token');
      if (mounted) console.warn('Nie udało się przywrócić sesji:', error);
    } finally {
      if (mounted) setAuthReady(true);
    }
  };
  restoreSession();
  return () => { mounted = false; };
}, []);

const submitAuth = async () => {
  const username = authUsername.trim();
  if (!username || !authPassword) {
    setAuthError('Wpisz nazwę użytkownika i hasło.');
    return;
  }
  setAuthBusy(true);
  setAuthError('');
  try {
    const data = await apiRequest(`/api/auth/${authMode === 'login' ? 'login' : 'register'}`, {
      method: 'POST',
      body: JSON.stringify({ username, password: authPassword }),
    }, null);
    await AsyncStorage.setItem('@vibefy_auth_token', data.token);
    setAuthToken(data.token);
    setAuthUser(data.user);
    setPlaylists([]);
    setPlaylistsLoaded(false);
    setFavoritesPlaylistId(null);
    setProfileName(data.user.username);
    setAuthPassword('');
    setServerStatus('Połączono z kontem ✓');
  } catch (error) {
    setAuthError(error instanceof Error ? error.message : 'Nie udało się zalogować.');
  } finally {
    setAuthBusy(false);
  }
};

const logout = async () => {
  await AsyncStorage.removeItem('@vibefy_auth_token');
  setAuthToken(null);
  setAuthUser(null);
  setPlaylists([]);
  setFavoriteTracks([]);
  setFavoritesPlaylistId(null);
  setPlaylistsLoaded(false);
  setSelectedPlaylist(null);
  setPlaying(null);
  setCurrentSong(null);
  setCurrentTrack(null);
  setActiveTab('Start');
  setServerStatus('Wylogowano');
};

useEffect(() => {
  let mounted = true;
  const loadRemotePlaylists = async () => {
    if (!authToken) return;
    try {
      const data = await apiRequest('/api/playlists');
      if (!mounted) return;
      let serverRows = data.playlists || [];
      let favoritesRow = serverRows.find((playlist: any) => playlist.name === 'Ulubione');
      if (!favoritesRow) {
        const created = await apiRequest('/api/playlists', {
          method: 'POST',
          body: JSON.stringify({ name: 'Ulubione', privacy: 'private', tracks: [] }),
        });
        favoritesRow = { id: created.id, name: 'Ulubione', tracks: [] };
        serverRows = [...serverRows, favoritesRow];
      }
      const remote = serverRows.map((playlist: any) => ({
        id: String(playlist.id),
        name: playlist.name,
        songIds: Array.isArray(playlist.tracks)
          ? playlist.tracks.map((track: any) => typeof track === 'string' ? track : String(track?.id ?? '')).filter(Boolean)
          : [],
        coverUri: null,
      }));
      setFavoritesPlaylistId(String(favoritesRow.id));
      // MariaDB jest źródłem prawdy dla playlisty Ulubione.
      // Przywracamy jej utwory do stanu serduszek po zalogowaniu.
      const serverFavoriteIds = Array.isArray(favoritesRow.tracks)
        ? favoritesRow.tracks
            .map((track: any) => typeof track === 'string' ? track : String(track?.id ?? ''))
            .filter(Boolean)
        : [];
      setFavoriteTracks(serverFavoriteIds);
      setPlaylists(remote);
      setPlaylistsLoaded(true);
    } catch (error) {
      if (mounted) {
        console.warn('Nie udało się pobrać playlist z serwera:', error);
        Alert.alert('Błąd playlist', error instanceof Error ? error.message : 'Nie udało się pobrać playlist.');
      }
    }
  };
  setPlaylistsLoaded(false);
  if (authToken) loadRemotePlaylists();
  return () => { mounted = false; };
}, [authToken]);

  const [playing, setPlaying] = useState<string | null>(null);
  const [currentSong, setCurrentSong] = useState<string | null>(null);
const [currentSongLoaded, setCurrentSongLoaded] = useState(false);
const [playerOpen, setPlayerOpen] = useState(false);
const [playbackPosition, setPlaybackPosition] = useState(0);
const [shuffleEnabled, setShuffleEnabled] = useState(false);
const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');
const [progressWidth, setProgressWidth] = useState(0);
const [playerSettingsLoaded, setPlayerSettingsLoaded] = useState(false);
const [equalizerOpen, setEqualizerOpen] = useState(false);
const [equalizer, setEqualizer] = useState({ bass: 50, mids: 50, treble: 50 });
const [equalizerPreset, setEqualizerPreset] = useState('Własny');
const [equalizerLoaded, setEqualizerLoaded] = useState(false);
const [profileName, setProfileName] = useState('Użytkownik Vibefy');
const [profileImageUri, setProfileImageUri] = useState<string | null>(null);
const [appTheme, setAppTheme] = useState<'dark' | 'amoled' | 'midnight' | 'light'>('dark');
const [accentColor, setAccentColor] = useState('#1ED760');
const [settingsLoaded, setSettingsLoaded] = useState(false);
const [favoritesLoaded, setFavoritesLoaded] = useState(false);
const [statsData, setStatsData] = useState<any>(null);
const [statsLoading, setStatsLoading] = useState(false);
const [statsError, setStatsError] = useState('');
const statsSessionRef = useRef('');
const statsLastReportedRef = useRef(0);
const statsQualifiedRef = useRef(false);


const accentOptions = [
  { name: 'Zielony', value: '#1ED760' },
  { name: 'Niebieski', value: '#3997FF' },
  { name: 'Fioletowy', value: '#A970FF' },
  { name: 'Różowy', value: '#FF5C9A' },
  { name: 'Pomarańczowy', value: '#FF9F43' },
  { name: 'Turkusowy', value: '#20C9C3' },
];

useEffect(() => {
  let active = true;
  if (activeTab !== 'Statystyki' || !authToken) return;
  setStatsLoading(true);
  setStatsError('');
  apiRequest('/api/stats/overview')
    .then(data => { if (active) setStatsData(data); })
    .catch(error => { if (active) setStatsError(error instanceof Error ? error.message : 'Nie udało się pobrać statystyk.'); })
    .finally(() => { if (active) setStatsLoading(false); });
  return () => { active = false; };
}, [activeTab, authToken]);

const isLightTheme = appTheme === 'light';
const backgroundColor = isLightTheme
  ? '#F4F6F8'
  : appTheme === 'amoled'
    ? '#000000'
    : appTheme === 'midnight'
      ? '#101827'
      : '#101010';

useEffect(() => {
  const loadAppearance = async () => {
    try {
      const saved = await AsyncStorage.getItem('@vibefy_appearance');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.theme === 'dark' || parsed?.theme === 'amoled' || parsed?.theme === 'midnight' || parsed?.theme === 'light') {
          setAppTheme(parsed.theme);
        }
        if (typeof parsed?.accentColor === 'string') setAccentColor(parsed.accentColor);
      }
    } catch (error) {
      console.warn('Nie udało się wczytać personalizacji:', error);
    } finally {
      setSettingsLoaded(true);
    }
  };
  loadAppearance();
}, []);

useEffect(() => {
  if (!settingsLoaded) return;
  AsyncStorage.setItem('@vibefy_appearance', JSON.stringify({ theme: appTheme, accentColor }))
    .catch(error => console.warn('Nie udało się zapisać personalizacji:', error));
}, [appTheme, accentColor, settingsLoaded]);

useEffect(() => {
  let mounted = true;
  const loadPlayerSettings = async () => {
    try {
      const saved = await AsyncStorage.getItem('@vibefy_player_settings');
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!mounted) return;
      if (typeof parsed?.shuffleEnabled === 'boolean') setShuffleEnabled(parsed.shuffleEnabled);
      if (typeof parsed?.autoplayEnabled === 'boolean') setAutoplayEnabled(parsed.autoplayEnabled);
      if (parsed?.repeatMode === 'off' || parsed?.repeatMode === 'all' || parsed?.repeatMode === 'one') {
        setRepeatMode(parsed.repeatMode);
      }
    } catch (error) {
      console.warn('Nie udało się wczytać ustawień odtwarzacza:', error);
    } finally {
      if (mounted) setPlayerSettingsLoaded(true);
    }
  };
  loadPlayerSettings();
  return () => { mounted = false; };
}, []);

useEffect(() => {
  let mounted = true;
  const loadEqualizer = async () => {
    try {
      const saved = await AsyncStorage.getItem('@vibefy_equalizer');
      if (!saved || !mounted) return;
      const parsed = JSON.parse(saved);
      if (parsed?.values && mounted) {
        setEqualizer({
          bass: Math.max(0, Math.min(100, Number(parsed.values.bass) || 50)),
          mids: Math.max(0, Math.min(100, Number(parsed.values.mids) || 50)),
          treble: Math.max(0, Math.min(100, Number(parsed.values.treble) || 50)),
        });
        if (typeof parsed.preset === 'string') setEqualizerPreset(parsed.preset);
      }
    } catch (error) {
      console.warn('Nie udało się wczytać korektora:', error);
    } finally {
      if (mounted) setEqualizerLoaded(true);
    }
  };
  loadEqualizer();
  return () => { mounted = false; };
}, []);

useEffect(() => {
  if (!equalizerLoaded) return;
  AsyncStorage.setItem('@vibefy_equalizer', JSON.stringify({ values: equalizer, preset: equalizerPreset }))
    .catch(error => console.warn('Nie udało się zapisać korektora:', error));
}, [equalizer, equalizerPreset, equalizerLoaded]);

const setEqualizerBand = (band: 'bass' | 'mids' | 'treble', value: number) => {
  setEqualizer(current => ({ ...current, [band]: Math.max(0, Math.min(100, value)) }));
  setEqualizerPreset('Własny');
};

const applyEqualizerPreset = (name: string, values: { bass: number; mids: number; treble: number }) => {
  setEqualizer(values);
  setEqualizerPreset(name);
};

useEffect(() => {
  if (!playerSettingsLoaded) return;
  AsyncStorage.setItem(
    '@vibefy_player_settings',
    JSON.stringify({ shuffleEnabled, repeatMode, autoplayEnabled })
  ).catch(error => console.warn('Nie udało się zapisać ustawień odtwarzacza:', error));
}, [shuffleEnabled, repeatMode, autoplayEnabled, playerSettingsLoaded]);

useEffect(() => {
  if (!authUser) { setFavoriteTracks([]); setFavoritesLoaded(false); return; }
  setFavoritesLoaded(false);
  const loadFavorites = async () => {
    try {
      const saved = await AsyncStorage.getItem(`@vibefy_favorites_${authUser?.id ?? 'guest'}`);

      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setFavoriteTracks(parsed.filter(id => typeof id === 'string'));
        }
      } else {
        // Migracja: jeśli aplikacja ma już playlistę Ulubione,
        // zachowujemy zapisane w niej utwory.
        const parsedPlaylists = null;
        const oldFavorites = Array.isArray(parsedPlaylists)
          ? parsedPlaylists.find(p => p.name === 'Ulubione')?.songIds
          : null;

        setFavoriteTracks(Array.isArray(oldFavorites) ? oldFavorites : []);
      }
    } catch (error) {
      console.log('Błąd wczytywania ulubionych:', error);
    } finally {
      setFavoritesLoaded(true);
    }
  };

  loadFavorites();
}, [authUser?.id]);

useEffect(() => {
  if (!favoritesLoaded || !authUser) return;

  AsyncStorage.setItem(
    `@vibefy_favorites_${authUser.id}`,
    JSON.stringify(favoriteTracks)
  ).catch(error => console.log('Błąd zapisu ulubionych:', error));
}, [favoriteTracks, favoritesLoaded, authUser?.id]);

// Kolejka jest zapisywana osobno dla każdego konta na tym urządzeniu.
useEffect(() => {
  let mounted = true;
  setQueueLoaded(false);
  const loadQueue = async () => {
    try {
      const saved = await AsyncStorage.getItem(`@vibefy_queue_${authUser?.id ?? 'guest'}`);
      const parsed = saved ? JSON.parse(saved) : [];
      if (mounted) setPlayQueue(Array.isArray(parsed) ? parsed.filter((track: any) =>
        track && typeof track.id === 'string' && typeof track.title === 'string'
      ) : []);
    } catch (error) {
      console.warn('Nie udało się wczytać kolejki:', error);
      if (mounted) setPlayQueue([]);
    } finally {
      if (mounted) setQueueLoaded(true);
    }
  };
  loadQueue();
  return () => { mounted = false; };
}, [authUser?.id]);

useEffect(() => {
  if (!queueLoaded) return;
  AsyncStorage.setItem(
    `@vibefy_queue_${authUser?.id ?? 'guest'}`,
    JSON.stringify(playQueue)
  ).catch(error => console.warn('Nie udało się zapisać kolejki:', error));
}, [playQueue, queueLoaded, authUser?.id]);

// Synchronizacja lokalnego widoku playlisty „Ulubione” ze stanem serduszek.
useEffect(() => {
  if (!authUser || !favoritesLoaded || !playlistsLoaded || !favoritesPlaylistId) return;

  setPlaylists(previous => {
    const current = previous.find(playlist => playlist.id === favoritesPlaylistId);
    if (!current) return previous;

    const currentIds = Array.isArray(current.songIds) ? current.songIds : [];
    const unchanged = currentIds.length === favoriteTracks.length &&
      currentIds.every((id, index) => id === favoriteTracks[index]);
    if (unchanged) return previous;

    return previous.map(playlist =>
      playlist.id === favoritesPlaylistId
        ? { ...playlist, songIds: [...favoriteTracks] }
        : playlist
    );
  });
}, [favoriteTracks, favoritesLoaded, playlistsLoaded, favoritesPlaylistId, authUser?.id]);

// Ulubione są przechowywane na koncie użytkownika w MariaDB.
useEffect(() => {
  if (!authToken || !authUser || !favoritesLoaded || !playlistsLoaded || !favoritesPlaylistId) return;
  apiRequest(`/api/playlists/${favoritesPlaylistId}`, {
    method: 'PUT',
    body: JSON.stringify({ tracks: favoriteTracks }),
  }).catch(error => console.warn('Nie udało się zsynchronizować ulubionych:', error));
}, [favoriteTracks, favoritesLoaded, playlistsLoaded, favoritesPlaylistId, authToken, authUser?.id]);

const [profileLoaded, setProfileLoaded] = useState(false);

useEffect(() => {
  const loadProfile = async () => {
    try {
      const [savedName, savedImage] = await Promise.all([
        AsyncStorage.getItem('@vibefy_profile_name'),
        AsyncStorage.getItem('@vibefy_profile_image'),
      ]);

      if (savedName) setProfileName(savedName);
      if (savedImage) setProfileImageUri(savedImage);
    } catch (error) {
      console.warn('Nie udało się wczytać profilu:', error);
    } finally {
      setProfileLoaded(true);
    }
  };

  loadProfile();
}, []);
useEffect(() => {
  if (!profileLoaded) return;

  AsyncStorage.setItem('@vibefy_profile_name', profileName)
    .catch((error) => {
      console.warn('Nie udało się zapisać nazwy profilu:', error);
    });
}, [profileName, profileLoaded]);

useEffect(() => {
  if (!profileLoaded) return;
  const saveProfileImage = profileImageUri
    ? AsyncStorage.setItem('@vibefy_profile_image', profileImageUri)
    : AsyncStorage.removeItem('@vibefy_profile_image');
  saveProfileImage.catch(error => console.warn('Nie udało się zapisać zdjęcia profilu:', error));
}, [profileImageUri, profileLoaded]);

// Zdjęcia kopiujemy do katalogu dokumentów aplikacji, a nie zostawiamy
// w tymczasowym cache galerii. Dzięki temu URI pozostaje dostępne po restarcie.
const chooseAndSaveImage = async (): Promise<string | null> => {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Brak dostępu', 'Zezwól Vibefy na dostęp do zdjęć, aby wybrać okładkę.');
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });

    if (result.canceled || !result.assets?.[0]?.uri) return null;

    const sourceUri = result.assets[0].uri;
    if (!FileSystem.documentDirectory) throw new Error('Brak katalogu dokumentów aplikacji');
    const extension = sourceUri.split('.').pop()?.split('?')[0] || 'jpg';
    const destinationUri = `${FileSystem.documentDirectory}vibefy_image_${Date.now()}.${extension}`;
    await FileSystem.copyAsync({ from: sourceUri, to: destinationUri });
    return destinationUri;
  } catch (error) {
    console.warn('Nie udało się wybrać zdjęcia:', error);
    Alert.alert('Błąd', 'Nie udało się zapisać zdjęcia. Spróbuj ponownie.');
    return null;
  }
};

const chooseProfileImage = async () => {
  const uri = await chooseAndSaveImage();
  if (uri) setProfileImageUri(uri);
};

const choosePlaylistCover = async (playlistId: string) => {
  const uri = await chooseAndSaveImage();
  if (uri) {
    setPlaylists(prev => prev.map(playlist =>
      playlist.id === playlistId ? { ...playlist, coverUri: uri } : playlist
    ));
  }
};

const toggleFavorite = (songId: string) => {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  setFavoriteTracks(prev =>
    prev.includes(songId)
      ? prev.filter(id => id !== songId)
      : [...prev, songId]
  );
};

useEffect(() => {
  setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix',
  }).catch(error => console.warn('Nie udało się skonfigurować audio:', error));
}, []);

useEffect(() => {
  if (audioStatus.error) {
    console.warn('Błąd odtwarzania audio:', audioStatus.error);
    setPlaying(null);
    Alert.alert('Nie udało się odtworzyć utworu', audioStatus.error);
    return;
  }

  if (!audioStatus.isLoaded) return;

  setPlaybackPosition(Math.floor(audioStatus.currentTime));
  if (audioStatus.duration > 0) {
    setActualDurationSeconds(Math.floor(audioStatus.duration));
  }
  setPlaying(audioStatus.playing ? currentSong : null);

  // Co 10 sekund zapisujemy faktyczny postęp odsłuchu na koncie użytkownika.
  if (authToken && authUser && audioStatus.playing && currentTrack && currentTrack.id === currentSong) {
    const currentSecond = Math.floor(audioStatus.currentTime);
    const previousSecond = statsLastReportedRef.current;
    const delta = currentSecond - previousSecond;
    if (delta >= 10 && statsSessionRef.current) {
      statsLastReportedRef.current = currentSecond;
      const qualified = currentSecond >= 30 && !statsQualifiedRef.current;
      if (qualified) statsQualifiedRef.current = true;
      apiRequest('/api/stats/progress', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: statsSessionRef.current,
          trackId: currentTrack.id,
          title: currentTrack.title,
          artist: currentTrack.artist,
          thumb: currentTrack.thumb || '',
          durationSeconds: currentTrack.durationSeconds || Math.floor(audioStatus.duration || 0),
          listenedSeconds: delta,
          qualified,
        }),
      }).catch(error => console.warn('Nie udało się zapisać statystyk odsłuchu:', error));
    }
  }

  if (!audioStatus.didJustFinish) finishHandledRef.current = false;
  if (audioStatus.didJustFinish && !finishHandledRef.current) {
    finishHandledRef.current = true;
    setPlaybackPosition(0);
    if (repeatMode === 'one') {
      audioPlayer.seekTo(0).then(() => audioPlayer.play()).catch(error =>
        console.warn('Nie udało się powtórzyć utworu:', error)
      );
    } else {
      advanceAfterFinish();
    }
  }
}, [
  audioStatus.currentTime,
  audioStatus.duration,
  audioStatus.didJustFinish,
  audioStatus.error,
  audioStatus.isLoaded,
  audioStatus.playing,
  currentSong,
  currentTrack,
  authToken,
  authUser?.id,
  repeatMode,
  playQueue,
  autoplayEnabled,
]);

useEffect(() => {
  const query = searchQuery.trim();
  if (!query) {
    setRemoteSearchResults([]);
    setSearchLoading(false);
    return;
  }
  if (activeTab !== 'Szukaj') return;

  const requestId = ++searchRequestRef.current;
  const timer = setTimeout(async () => {
    setSearchLoading(true);
    try {
      const results = await apiRequest(`/api/search?q=${encodeURIComponent(query)}`);
      if (requestId !== searchRequestRef.current) return;
      const mapped = (Array.isArray(results) ? results : []).filter((item: any) => {
        const title = String(item.title || '');
        const duration = Number(item.durationSeconds || item.duration || 0);
        return /^[A-Za-z0-9_-]{11}$/.test(String(item.id || '')) && !/\b(vlog|gameplay|podcast|tutorial|reaction|interview|shorts|compilation|playlist|full movie)\b/i.test(title) && (!duration || (duration >= 45 && duration <= 900));
      }).map((item: any) => ({
        id: String(item.id),
        title: item.title || 'Nieznany tytuł',
        artist: item.artist || 'Nieznany wykonawca',
        color: '#315B4A',
        type: 'Muzyka',
        durationSeconds: Number(item.durationSeconds || item.duration || 0),
        thumb: item.thumb || '',
      }));
      setRemoteSearchResults(mapped);
    } catch (error) {
      if (requestId === searchRequestRef.current) {
        setRemoteSearchResults([]);
        console.warn('Wyszukiwanie yt-dlp nie powiodło się:', error);
      }
    } finally {
      if (requestId === searchRequestRef.current) setSearchLoading(false);
    }
  }, 450);

  return () => clearTimeout(timer);
}, [searchQuery, activeTab]);

useEffect(() => {
  let mounted = true;

  const loadLastSong = async () => {
    try {
      const savedSongId = await AsyncStorage.getItem('@vibefy_last_song');
      if (mounted && savedSongId && /^[A-Za-z0-9_-]{11}$/.test(savedSongId)) {
        // Sam identyfikator nie wystarcza do odtworzenia: utwór musi pochodzić z serwera.
      }
    } catch (error) {
      console.warn('Nie udało się wczytać ostatniego utworu:', error);
    } finally {
      if (mounted) setCurrentSongLoaded(true);
    }
  };

  loadLastSong();
  return () => { mounted = false; };
}, []);

useEffect(() => {
  if (!currentSongLoaded || !currentSong) return;
  AsyncStorage.setItem('@vibefy_last_song', currentSong).catch(error =>
    console.warn('Nie udało się zapisać ostatniego utworu:', error)
  );
}, [currentSong, currentSongLoaded]);

const currentSongData = currentTrack?.id === currentSong ? currentTrack : [...remoteSearchResults, ...songs].find(song => song.id === currentSong);
const currentDurationSeconds = actualDurationSeconds || currentSongData?.durationSeconds || 0;

const findTrack = (songId: string): VibefyTrack | undefined =>
  [...remoteSearchResults, ...songs, ...playQueue, ...(currentTrack ? [currentTrack] : [])]
    .find(song => song.id === songId);

const addToQueue = (track: VibefyTrack, playNext = false) => {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  if (track.id === currentSong && playNext) {
    Alert.alert('Ten utwór już gra', 'Aktualnie odtwarzany utwór jest już na pierwszym miejscu.');
    return;
  }
  setPlayQueue(previous => {
    const withoutDuplicate = previous.filter(item => item.id !== track.id);
    return playNext ? [track, ...withoutDuplicate] : [...withoutDuplicate, track];
  });
};

const removeFromQueue = (songId: string) => {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  setPlayQueue(previous => previous.filter(track => track.id !== songId));
};

const moveQueueItem = (index: number, direction: -1 | 1) => {
  setPlayQueue(previous => {
    const target = index + direction;
    if (target < 0 || target >= previous.length) return previous;
    const updated = [...previous];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    return updated;
  });
};

const playSong = async (songId: string, trackOverride?: VibefyTrack, fromAutoplay = false) => {
  const track = trackOverride || findTrack(songId);
  if (!track || !/^[A-Za-z0-9_-]{11}$/.test(songId)) {
    Alert.alert('Wybierz utwór z wyszukiwania', 'Aby odtwarzać muzykę, wyszukaj utwór w zakładce „Szukaj” i wybierz wynik z YouTube.');
    return;
  }

  setCurrentTrack(track);
  setCurrentSong(songId);
  setPlaying(songId);
  setPlayerOpen(true);
  setPlaybackPosition(0);
  setActualDurationSeconds(track.durationSeconds || 0);
  statsSessionRef.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  statsLastReportedRef.current = 0;
  statsQualifiedRef.current = false;
  finishHandledRef.current = true;
  if (!fromAutoplay) autoplayHistoryRef.current = [songId];

  try {
    audioPlayer.setActiveForLockScreen(true, {
      title: track.title,
      artist: track.artist,
      albumTitle: 'Vibefy',
      ...(track.thumb ? { artworkUrl: track.thumb } : {}),
    });
    const streamUrl = `${API_BASE_URL}/api/stream?id=${encodeURIComponent(songId)}`;
    audioPlayer.replace({ uri: streamUrl });
    audioPlayer.play();
  } catch (error) {
    setPlaying(null);
    Alert.alert('Nie udało się odtworzyć utworu', error instanceof Error ? error.message : 'Serwer nie zwrócił strumienia audio.');
  }
};

const mapSearchTrack = (item: any): VibefyTrack => ({
  id: String(item.id), title: String(item.title || 'Nieznany tytuł'),
  artist: String(item.artist || 'Nieznany wykonawca'), color: '#315B4A', type: 'Muzyka',
  durationSeconds: Number(item.durationSeconds || item.duration || 0), thumb: item.thumb || '',
});

// Odtwarzanie playlisty: najpierw używamy metadanych już znanych aplikacji,
// a dla zapisanych ID YouTube tworzymy bezpieczny wpis zastępczy.
const getPlaylistTracks = (playlist: { songIds: string[] }): VibefyTrack[] =>
  playlist.songIds
    .filter(id => /^[A-Za-z0-9_-]{11}$/.test(id))
    .map(id => findTrack(id) || ({
      id,
      title: `Utwór YouTube (${id})`,
      artist: 'Nieznany wykonawca',
      color: '#315B4A',
      type: 'Muzyka',
      durationSeconds: 0,
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    }));

const playPlaylist = async (playlist: { songIds: string[]; name: string }) => {
  const tracks = getPlaylistTracks(playlist);
  if (!tracks.length) {
    Alert.alert('Pusta playlista', 'Dodaj do niej utwory, zanim rozpoczniesz odtwarzanie.');
    return;
  }
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  setPlayQueue(tracks.slice(1));
  autoplayHistoryRef.current = [tracks[0].id];
  await playSong(tracks[0].id, tracks[0]);
};

const enqueuePlaylist = (playlist: { songIds: string[]; name: string }) => {
  const tracks = getPlaylistTracks(playlist);
  if (!tracks.length) {
    Alert.alert('Pusta playlista', 'Nie ma utworów, które można dodać do kolejki.');
    return;
  }
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  setPlayQueue(previous => {
    const existing = new Set(previous.map(track => track.id));
    return [...previous, ...tracks.filter(track => !existing.has(track.id))];
  });
};

const refillAutoplayQueue = async (seed?: VibefyTrack | null, force = false): Promise<VibefyTrack[]> => {
  if (!autoplayEnabled || autoplayRefillBusy.current || (!force && playQueue.length > 3)) return [];
  const base = seed || currentTrack;
  if (!base) return [];
  autoplayRefillBusy.current = true;
  try {
    // Szukamy po tytule i podobnych wykonawcach, a nie samym wykonawcy.
    const queries = [
      `songs similar to ${base.title} ${base.artist}`,
      `similar artists to ${base.artist} music`,
      `${base.title} ${base.artist} similar music`,
    ];
    const batches = await Promise.all(queries.map(q =>
      apiRequest(`/api/search?q=${encodeURIComponent(q)}`).catch(() => [])
    ));
    const existingIds = new Set([
      currentSong, ...playQueue.map(t => t.id), ...autoplayHistoryRef.current,
    ].filter(Boolean));
    const candidates = batches.flat().map(mapSearchTrack).filter(track => {
      if (!/^[A-Za-z0-9_-]{11}$/.test(track.id) || existingIds.has(track.id)) return false;
      if (!track.title || /\b(lyrics|tekst|karaoke|nightcore|slowed|reverb|sped up|shorts|live|remix|cover|reaction|podcast|mix|playlist|compilation)\b/i.test(track.title)) return false;
      if (track.durationSeconds > 0 && (track.durationSeconds < 75 || track.durationSeconds > 720)) return false;
      return true;
    });
    // Najpierw inni wykonawcy; dopuszczamy maksymalnie jeden utwór danego artysty.
    const shuffled = candidates.sort(() => Math.random() - 0.5);
    const chosen: VibefyTrack[] = [];
    const artistKeys = new Set<string>();
    const normalized = (v: string) => v.toLowerCase().replace(/official|vevo|topic|music/gi, '').replace(/[^a-z0-9ąćęłńóśźż]/gi, '').trim();
    for (const track of shuffled) {
      const artist = normalized(track.artist);
      const sourceArtist = normalized(base.artist);
      if (!artist || artist === sourceArtist || artistKeys.has(artist)) continue;
      artistKeys.add(artist); chosen.push(track);
      if (chosen.length >= 6) break;
    }
    // Jeśli algorytm nie znalazł innych artystów, dobierz różne utwory jako plan B.
    if (chosen.length < 3) {
      for (const track of shuffled) {
        const artist = normalized(track.artist);
        if (!artist || artistKeys.has(artist)) continue;
        artistKeys.add(artist); chosen.push(track);
        if (chosen.length >= 6) break;
      }
    }
    if (chosen.length) {
      setPlayQueue(previous => {
        const ids = new Set(previous.map(t => t.id));
        return [...previous, ...chosen.filter(t => !ids.has(t.id))].slice(0, 12);
      });
    }
    return chosen;
  } finally {
    autoplayRefillBusy.current = false;
  }
};

useEffect(() => {
  if (autoplayEnabled && currentTrack && playQueue.length <= 2) {
    refillAutoplayQueue(currentTrack).catch(error => console.warn('Nie udało się uzupełnić kolejki:', error));
  }
}, [autoplayEnabled, currentTrack?.id, playQueue.length]);

const addTrackToPlaylist = async (track: VibefyTrack, playlistId: string) => {
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) return;
  if (playlist.songIds.includes(track.id)) {
    Alert.alert('Już dodano', 'Ten utwór znajduje się na tej playliście.');
    return;
  }
  const nextIds = [...playlist.songIds, track.id];
  try {
    await apiRequest(`/api/playlists/${playlist.id}`, { method: 'PUT', body: JSON.stringify({ tracks: nextIds }) });
    setPlaylists(previous => previous.map(item => item.id === playlist.id ? { ...item, songIds: nextIds } : item));
    setShowPlaylistPicker(false);
    setActiveTrackMenu(null);
  } catch (error) {
    Alert.alert('Błąd', error instanceof Error ? error.message : 'Nie udało się dodać utworu.');
  }
};

const openTrackActions = (track: VibefyTrack) => {
  setShowPlaylistPicker(false);
  setActiveTrackMenu(track);
};

useEffect(() => {
  if (!activeTrackMenu) {
    menuAnim.setValue(0);
    return;
  }
  Animated.timing(menuAnim, {
    toValue: 1,
    duration: 240,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: true,
  }).start();
}, [activeTrackMenu, showPlaylistPicker]);

// Androidowy przycisk Wstecz zamyka menu bez wykonywania żadnej akcji.
useEffect(() => {
  if (!activeTrackMenu) return;
  const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
    setShowPlaylistPicker(false);
    setActiveTrackMenu(null);
    return true;
  });
  return () => subscription.remove();
}, [activeTrackMenu]);

const advanceAfterFinish = async () => {
  if (playQueue.length > 0) {
    const [nextTrack, ...remaining] = playQueue;
    setPlayQueue(remaining);
    await playSong(nextTrack.id, nextTrack);
    return;
  }

  if (!autoplayEnabled) {
    setPlaying(null);
    return;
  }

  const sourceTrack = currentTrack || findTrack(currentSong || '');
  if (!sourceTrack) { setPlaying(null); return; }

  try {
    const freshRecommendations = await refillAutoplayQueue(sourceTrack, true);
    const nextTrack = playQueue[0] || freshRecommendations[0];
    if (nextTrack) {
      setPlayQueue(previous => previous.filter(track => track.id !== nextTrack.id));
      autoplayHistoryRef.current.push(nextTrack.id);
      await playSong(nextTrack.id, nextTrack, true);
      return;
    }
  } catch (error) {
    console.warn('Autoplay nie znalazł podobnych utworów:', error);
  }
  setPlaying(null);
};

const playNextSong = async () => {
  if (playQueue.length > 0) {
    const [nextTrack, ...remaining] = playQueue;
    setPlayQueue(remaining);
    await playSong(nextTrack.id, nextTrack);
    return;
  }
  const source = remoteSearchResults.filter(song => /^[A-Za-z0-9_-]{11}$/.test(song.id));
  if (!source.length) return;
  const currentIndex = source.findIndex(song => song.id === currentSong);
  let nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % source.length;
  if (shuffleEnabled && source.length > 1) {
    do { nextIndex = Math.floor(Math.random() * source.length); } while (nextIndex === currentIndex);
  }
  await playSong(source[nextIndex].id);
};

const playPreviousSong = () => {
  if (audioStatus.currentTime > 3) {
    audioPlayer.seekTo(0).catch(error => console.warn('Nie udało się wrócić na początek:', error));
    return;
  }
  const source = remoteSearchResults.filter(song => /^[A-Za-z0-9_-]{11}$/.test(song.id));
  if (!source.length) return;
  const currentIndex = source.findIndex(song => song.id === currentSong);
  const previousIndex = currentIndex <= 0 ? source.length - 1 : currentIndex - 1;
  playSong(source[previousIndex].id);
};

const togglePlayback = () => {
  if (!currentSong) return;
  if (audioStatus.playing) audioPlayer.pause();
  else audioPlayer.play();
};

const cycleRepeatMode = () => {
  setRepeatMode(prev => prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off');
};

useEffect(() => {
  setPlaybackPosition(0);
}, [currentSong]);

useEffect(() => {
  setPlaybackPosition(0);
}, [currentSong]);

const visibleItems: VibefyTrack[] = [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]}>
      <StatusBar barStyle={isLightTheme ? 'dark-content' : 'light-content'} backgroundColor={backgroundColor} />

      {!authReady ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28 }}>
          <Text style={{ color: accentColor, fontSize: 42, fontWeight: '900' }}>vibefy</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', marginTop: 12 }}>Sprawdzanie sesji...</Text>
        </View>
      ) : !authToken ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 26 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: 34 }}>
            <Text style={{ color: accentColor, fontSize: 48, fontWeight: '900', letterSpacing: -2 }}>vibefy</Text>
            <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 14, marginTop: 6 }}>Muzyka. Twoje konto. Twój klimat.</Text>
          </View>
          <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 25, fontWeight: '800', marginBottom: 8 }}>
            {authMode === 'login' ? 'Witaj ponownie' : 'Utwórz konto'}
          </Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', marginBottom: 22 }}>
            {authMode === 'login' ? 'Zaloguj się, aby korzystać ze swojej biblioteki.' : 'Zarejestruj się, aby utworzyć własną bibliotekę.'}
          </Text>
          <TextInput
            value={authUsername}
            onChangeText={setAuthUsername}
            placeholder="Nazwa użytkownika"
            placeholderTextColor={isLightTheme ? '#89939E' : '#888'}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ backgroundColor: isLightTheme ? '#FFFFFF' : '#202020', color: isLightTheme ? '#17202A' : '#FFF', borderWidth: 1, borderColor: isLightTheme ? '#DCE2E8' : '#333', borderRadius: 13, padding: 16, marginBottom: 12 }}
          />
          <TextInput
            value={authPassword}
            onChangeText={setAuthPassword}
            placeholder="Hasło (minimum 8 znaków)"
            placeholderTextColor={isLightTheme ? '#89939E' : '#888'}
            secureTextEntry
            autoCapitalize="none"
            style={{ backgroundColor: isLightTheme ? '#FFFFFF' : '#202020', color: isLightTheme ? '#17202A' : '#FFF', borderWidth: 1, borderColor: isLightTheme ? '#DCE2E8' : '#333', borderRadius: 13, padding: 16, marginBottom: 14 }}
          />
          {authError ? <Text style={{ color: '#E05252', marginBottom: 12 }}>{authError}</Text> : null}
          <Pressable onPress={submitAuth} disabled={authBusy} style={{ backgroundColor: accentColor, borderRadius: 13, padding: 16, alignItems: 'center', opacity: authBusy ? 0.6 : 1 }}>
            <Text style={{ color: '#07130B', fontWeight: '800', fontSize: 16 }}>{authBusy ? 'Chwileczkę...' : authMode === 'login' ? 'Zaloguj się' : 'Zarejestruj się'}</Text>
          </Pressable>
          <Pressable onPress={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setAuthError(''); }} style={{ padding: 16, alignItems: 'center' }}>
            <Text style={{ color: accentColor, fontWeight: '700' }}>{authMode === 'login' ? 'Nie masz konta? Zarejestruj się' : 'Masz już konto? Zaloguj się'}</Text>
          </Pressable>
          <Text style={{ color: isLightTheme ? '#68717D' : '#777', textAlign: 'center', fontSize: 11, marginTop: 8 }}>{serverStatus}</Text>
        </ScrollView>
      ) : <>
      <ScrollView showsVerticalScrollIndicator={false}>

{!playerOpen && ['Start', 'Szukaj', 'Biblioteka'].includes(activeTab) ? (
  <View style={[styles.header, isLightTheme && lightStyles.header]}>
    <View>
      <Text style={[styles.logo, { color: accentColor }]}>vibefy</Text>
      <Text style={[styles.subtitle, isLightTheme && lightStyles.subtitle]}>Twoja muzyka. Twój klimat.</Text>
    </View>
    <Pressable
      style={[styles.profile, isLightTheme && lightStyles.profile]}
      onPress={() => { setProfileReturnTab(activeTab); setActiveTab('Profil'); }}
      accessibilityRole="button"
      accessibilityLabel="Otwórz profil użytkownika"
    >
      {profileImageUri ? (
        <Image source={{ uri: profileImageUri }} style={[styles.headerProfileImage, isLightTheme && lightStyles.headerProfileImage]} />
      ) : (
        <Text style={[styles.profileText, isLightTheme && lightStyles.profileText]}>
          {profileName.trim().charAt(0).toUpperCase() || 'V'}
        </Text>
      )}
    </Pressable>
  </View>
) : null}

{playerOpen && currentSongData ? (
  <View style={[styles.playerScreen, isLightTheme && lightStyles.playerScreen]}>

    <Pressable onPress={() => setPlayerOpen(false)}>
      <Text style={[styles.playerBack, isLightTheme && lightStyles.playerBack]}>‹ Wróć</Text>
    </Pressable>

    <View
      style={[
        styles.playerCover,
        { backgroundColor: currentSongData.color, overflow: 'hidden' }
      ]}
    >
      {currentSongData.thumb ? (
        <Image source={{ uri: currentSongData.thumb }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : (
        <Text style={[styles.playerCoverIcon, isLightTheme && lightStyles.playerCoverIcon]}>♫</Text>
      )}
    </View>

    <Text style={[styles.playerTitle, isLightTheme && lightStyles.playerTitle]}>
      {currentSongData.title}
    </Text>

    <Text style={[styles.playerArtist, isLightTheme && lightStyles.playerArtist]}>
      {currentSongData.artist}
    </Text>

    <Pressable
      onPress={() => toggleFavorite(currentSongData.id)}
      style={[styles.playerFavoriteButton, isLightTheme && lightStyles.playerFavoriteButton]}
      accessibilityRole="button"
      accessibilityLabel={
        favoriteTracks.includes(currentSongData.id)
          ? 'Usuń z ulubionych'
          : 'Dodaj do ulubionych'
      }
    >
      <Text
        style={[
          styles.playerFavoriteText,
          favoriteTracks.includes(currentSongData.id) && styles.favoriteButtonActive,
        ]}
      >
        {favoriteTracks.includes(currentSongData.id) ? '♥' : '♡'}
      </Text>
    </Pressable>

    <Pressable onPress={() => currentSongData && addToQueue(currentSongData)} style={{ paddingVertical: 10, paddingHorizontal: 16, marginBottom: 8, borderRadius: 20, borderWidth: 1, borderColor: accentColor }}>
      <Text style={{ color: accentColor, fontWeight: '700' }}>＋ Dodaj do kolejki</Text>
    </Pressable>

    <Pressable
      style={[styles.playerProgressTrack, isLightTheme && lightStyles.playerProgressTrack]}
      onLayout={event => setProgressWidth(event.nativeEvent.layout.width)}
      onPress={event => {
        if (progressWidth <= 0) return;
        const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / progressWidth));
        const targetSeconds = Math.round(ratio * currentDurationSeconds);
        setPlaybackPosition(targetSeconds);
        audioPlayer.seekTo(targetSeconds).catch(error => console.warn('Nie udało się przewinąć utworu:', error));
      }}
      accessibilityRole="adjustable"
      accessibilityLabel="Pozycja utworu"
    >
      <View
        style={[
          styles.playerProgressFill,
          isLightTheme && lightStyles.playerProgressFill,
          { width: `${currentDurationSeconds > 0 ? Math.min(100, (playbackPosition / currentDurationSeconds) * 100) : 0}%` },
        ]}
      />
    </Pressable>

    <View style={[styles.playerTimeRow, isLightTheme && lightStyles.playerTimeRow]}>
      <Text style={[styles.playerTime, isLightTheme && lightStyles.playerTime]}>{formatTime(playbackPosition)}</Text>
      <Text style={[styles.playerTime, isLightTheme && lightStyles.playerTime]}>{formatTime(currentDurationSeconds)}</Text>
    </View>

    <View style={[styles.playerModesRow, isLightTheme && lightStyles.playerModesRow]}>
      <Pressable
        style={[styles.playerModeButton, shuffleEnabled && styles.playerModeButtonActive]}
        onPress={() => setShuffleEnabled(value => !value)}
        accessibilityRole="button"
        accessibilityLabel={shuffleEnabled ? 'Wyłącz losowe odtwarzanie' : 'Włącz losowe odtwarzanie'}
      >
        <Text style={[styles.playerModeText, isLightTheme && lightStyles.playerModeText, shuffleEnabled && styles.playerModeTextActive]}>⤨ Losowo</Text>
      </Pressable>
      <Pressable
        style={[styles.playerModeButton, repeatMode !== 'off' && styles.playerModeButtonActive]}
        onPress={cycleRepeatMode}
        accessibilityRole="button"
        accessibilityLabel={`Tryb powtarzania: ${repeatMode === 'off' ? 'wyłączony' : repeatMode === 'all' ? 'cała lista' : 'jeden utwór'}`}
      >
        <Text style={[styles.playerModeText, isLightTheme && lightStyles.playerModeText, repeatMode !== 'off' && styles.playerModeTextActive]}>
          {repeatMode === 'one' ? '↻¹ Jeden' : '↻ Powtarzaj'}
        </Text>
      </Pressable>
    </View>

    <View style={[styles.playerControls, isLightTheme && lightStyles.playerControls]}>
      <Pressable
        style={[styles.playerControl, isLightTheme && lightStyles.playerControl]}
        onPress={playPreviousSong}
        accessibilityLabel="Poprzedni utwór"
      >
        <Text style={[styles.playerControlText, isLightTheme && lightStyles.playerControlText]}>|◀</Text>
      </Pressable>

      <Pressable
        style={[styles.playerMainControl, isLightTheme && lightStyles.playerMainControl]}
        onPress={togglePlayback}
        accessibilityLabel={playing === currentSong ? 'Wstrzymaj' : 'Wznów'}
      >
        <Text style={[styles.playerMainControlText, isLightTheme && lightStyles.playerMainControlText]}>
          {playing === currentSong ? 'Ⅱ' : '▶'}
        </Text>
      </Pressable>

      <Pressable
        style={[styles.playerControl, isLightTheme && lightStyles.playerControl]}
        onPress={playNextSong}
        accessibilityLabel="Następny utwór"
      >
        <Text style={[styles.playerControlText, isLightTheme && lightStyles.playerControlText]}>▶|</Text>
      </Pressable>
    </View>

    <View style={{ width: '100%', marginTop: 24, padding: 16, borderRadius: 16, backgroundColor: isLightTheme ? '#FFFFFF' : '#1B1B1B' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <View>
          <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 17, fontWeight: '800' }}>Kolejka odtwarzania</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#999', fontSize: 12, marginTop: 3 }}>{playQueue.length} {playQueue.length === 1 ? 'utwór' : 'utworów'}</Text>
        </View>
        {playQueue.length > 0 ? (
          <Pressable onPress={() => setPlayQueue([])}><Text style={{ color: '#E05A5A', fontWeight: '700' }}>Wyczyść</Text></Pressable>
        ) : null}
      </View>
      <Pressable onPress={() => setAutoplayEnabled(value => !value)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, borderTopWidth: 1, borderTopColor: isLightTheme ? '#E5E8EB' : '#333' }}>
        <View>
          <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontWeight: '700' }}>Autoplay</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#999', fontSize: 11 }}>Po kolejce dobierze następny utwór</Text>
        </View>
        <Text style={{ color: autoplayEnabled ? accentColor : (isLightTheme ? '#68717D' : '#888'), fontWeight: '900' }}>{autoplayEnabled ? 'WŁ.' : 'WYŁ.'}</Text>
      </Pressable>
      {playQueue.length === 0 ? (
        <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 13, paddingVertical: 12 }}>Kolejka jest pusta. Dodaj utwory z wyszukiwarki.</Text>
      ) : playQueue.map((track, index) => (
        <View key={`${track.id}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderTopWidth: 1, borderTopColor: isLightTheme ? '#E5E8EB' : '#303030' }}>
          <Pressable onPress={() => { setPlayQueue(previous => previous.filter((_, i) => i !== index)); playSong(track.id); }} style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: isLightTheme ? '#17202A' : '#FFF', fontWeight: '700' }}>{index + 1}. {track.title}</Text>
            <Text numberOfLines={1} style={{ color: isLightTheme ? '#68717D' : '#999', fontSize: 12, marginTop: 2 }}>{track.artist}</Text>
          </Pressable>
          <Pressable onPress={() => moveQueueItem(index, -1)} style={{ padding: 7 }}><Text style={{ color: accentColor }}>↑</Text></Pressable>
          <Pressable onPress={() => moveQueueItem(index, 1)} style={{ padding: 7 }}><Text style={{ color: accentColor }}>↓</Text></Pressable>
          <Pressable onPress={() => removeFromQueue(track.id)} style={{ padding: 7 }}><Text style={{ color: '#E05A5A' }}>✕</Text></Pressable>
        </View>
      ))}
    </View>

    <View style={styles.equalizerSection}>
      <Pressable
        onPress={() => setEqualizerOpen(value => !value)}
        style={[styles.equalizerToggle, isLightTheme && lightStyles.equalizerToggle]}
        accessibilityRole="button"
        accessibilityLabel={equalizerOpen ? 'Zamknij korektor dźwięku' : 'Otwórz korektor dźwięku'}
      >
        <Text style={[styles.equalizerToggleText, isLightTheme && lightStyles.equalizerToggleText]}>♫  Korektor dźwięku</Text>
        <Text style={[styles.equalizerToggleArrow, { color: accentColor }]}>{equalizerOpen ? '⌃' : '⌄'}</Text>
      </Pressable>
      {equalizerOpen ? (
        <View style={[styles.equalizerPanel, isLightTheme && lightStyles.equalizerPanel]}>
          <Text style={[styles.equalizerPresetLabel, isLightTheme && lightStyles.equalizerPresetLabel]}>GOTOWE USTAWIENIA</Text>
          <View style={styles.equalizerPresets}>
            {[
              { name: 'Normalny', values: { bass: 50, mids: 50, treble: 50 } },
              { name: 'Bass Boost', values: { bass: 85, mids: 45, treble: 55 } },
              { name: 'Wokal', values: { bass: 40, mids: 75, treble: 65 } },
              { name: 'Treble', values: { bass: 40, mids: 50, treble: 85 } },
            ].map(preset => (
              <Pressable
                key={preset.name}
                onPress={() => applyEqualizerPreset(preset.name, preset.values)}
                style={[styles.equalizerPreset, equalizerPreset === preset.name && { backgroundColor: accentColor, borderColor: accentColor }, isLightTheme && lightStyles.equalizerPreset, equalizerPreset === preset.name && { backgroundColor: accentColor, borderColor: accentColor }]}
              >
                <Text style={[styles.equalizerPresetText, isLightTheme && lightStyles.equalizerPresetText, equalizerPreset === preset.name && styles.equalizerPresetTextActive]}>{preset.name}</Text>
              </Pressable>
            ))}
          </View>
          {([
            { key: 'bass', label: 'BASS', hint: 'Niskie tony' },
            { key: 'mids', label: 'ŚRODEK', hint: 'Średnie tony' },
            { key: 'treble', label: 'WYSOKIE', hint: 'Wysokie tony' },
          ] as const).map(band => (
            <View key={band.key} style={styles.equalizerBand}>
              <View style={styles.equalizerBandHeading}>
                <View>
                  <Text style={[styles.equalizerBandName, isLightTheme && lightStyles.equalizerBandName]}>{band.label}</Text>
                  <Text style={[styles.equalizerBandHint, isLightTheme && lightStyles.equalizerBandHint]}>{band.hint}</Text>
                </View>
                <Text style={[styles.equalizerValue, { color: accentColor }]}>{equalizer[band.key]}%</Text>
              </View>
              <View style={styles.equalizerAdjustRow}>
                <Pressable onPress={() => setEqualizerBand(band.key, equalizer[band.key] - 5)} style={[styles.equalizerStep, isLightTheme && lightStyles.equalizerStep]} accessibilityLabel={`Zmniejsz ${band.hint}`}>
                  <Text style={[styles.equalizerStepText, isLightTheme && lightStyles.equalizerStepText]}>−</Text>
                </Pressable>
                <View style={[styles.equalizerTrack, isLightTheme && lightStyles.equalizerTrack]}>
                  <View style={[styles.equalizerTrackFill, { width: `${equalizer[band.key]}%`, backgroundColor: accentColor }]} />
                  <View style={styles.equalizerCenterMark} />
                </View>
                <Pressable onPress={() => setEqualizerBand(band.key, equalizer[band.key] + 5)} style={[styles.equalizerStep, isLightTheme && lightStyles.equalizerStep]} accessibilityLabel={`Zwiększ ${band.hint}`}>
                  <Text style={[styles.equalizerStepText, isLightTheme && lightStyles.equalizerStepText]}>＋</Text>
                </Pressable>
              </View>
            </View>
          ))}
          <Pressable onPress={() => applyEqualizerPreset('Normalny', { bass: 50, mids: 50, treble: 50 })} style={styles.equalizerReset}>
            <Text style={[styles.equalizerResetText, { color: accentColor }]}>Przywróć ustawienia domyślne</Text>
          </Pressable>
        </View>
      ) : null}
    </View>

    <Text style={[styles.playerNote, isLightTheme && lightStyles.playerNote]}>
      Tryb demonstracyjny • korektor zapisuje ustawienia, ale nie przetwarza jeszcze dźwięku
    </Text>

  </View>
) : activeTab === 'Profil' ? (
  <View style={[styles.profileScreen, isLightTheme && lightStyles.profileScreen]}>

    <Pressable onPress={() => setActiveTab(profileReturnTab)} style={[styles.appearanceBack, isLightTheme && lightStyles.appearanceBack]}>
      <Text style={[styles.appearanceBackText, { color: accentColor }]}>‹ Wróć do aplikacji</Text>
    </Pressable>
    <Text style={[styles.profileHeading, isLightTheme && lightStyles.profileHeading]}>Twój profil</Text>
    <Text style={[styles.profileAboutText, isLightTheme && lightStyles.profileAboutText]}>Zalogowano jako: {authUser?.username || '—'}</Text>
    <Pressable onPress={logout} style={[styles.createButton, { backgroundColor: '#9E3030', marginTop: 12, marginBottom: 18 }]}>
      <Text style={styles.createButtonText}>Wyloguj się</Text>
    </Pressable>

    <Pressable style={[styles.profileAvatar, { backgroundColor: accentColor }]} onPress={chooseProfileImage}>
      {profileImageUri ? (
        <Image source={{ uri: profileImageUri }} style={[styles.profileAvatarImage, isLightTheme && lightStyles.profileAvatarImage]} />
      ) : (
        <Text style={[styles.profileAvatarText, isLightTheme && lightStyles.profileAvatarText]}>
          {profileName.trim().charAt(0).toUpperCase() || 'V'}
        </Text>
      )}
    </Pressable>
    <Pressable onPress={chooseProfileImage} style={[styles.imageChangeButton, isLightTheme && lightStyles.imageChangeButton]}>
      <Text style={[styles.imageChangeButtonText, isLightTheme && lightStyles.imageChangeButtonText]}>Zmień zdjęcie profilowe</Text>
    </Pressable>
    {profileImageUri ? (
      <Pressable onPress={() => setProfileImageUri(null)} style={[styles.imageRemoveButton, isLightTheme && lightStyles.imageRemoveButton]}>
        <Text style={[styles.imageRemoveButtonText, isLightTheme && lightStyles.imageRemoveButtonText]}>Usuń zdjęcie</Text>
      </Pressable>
    ) : null}

    <Text style={[styles.profileLabel, isLightTheme && lightStyles.profileLabel]}>NAZWA UŻYTKOWNIKA</Text>

    <TextInput
      style={[styles.profileNameInput, isLightTheme && lightStyles.profileNameInput]}
      value={profileName}
      onChangeText={setProfileName}
      placeholder="Wpisz swoją nazwę"
      placeholderTextColor="#888"
      maxLength={30}
    />

    <View style={[styles.profileStats, isLightTheme && lightStyles.profileStats]}>

      <View style={[styles.profileStat, isLightTheme && lightStyles.profileStat]}>
        <Text style={[styles.profileStatNumber, isLightTheme && lightStyles.profileStatNumber]}>
          {playlists.length}
        </Text>
        <Text style={[styles.profileStatLabel, isLightTheme && lightStyles.profileStatLabel]}>Playlisty</Text>
      </View>

      <View style={[styles.profileStat, isLightTheme && lightStyles.profileStat]}>
        <Text style={[styles.profileStatNumber, isLightTheme && lightStyles.profileStatNumber]}>
          {new Set(playlists.flatMap(p => p.songIds)).size}
        </Text>
        <Text style={[styles.profileStatLabel, isLightTheme && lightStyles.profileStatLabel]}>Dodane utwory</Text>
      </View>

    </View>

    <Pressable
      style={[styles.appearanceEntry, { borderColor: accentColor }]}
      onPress={() => setActiveTab('Personalizacja')}
    >
      <Text style={[styles.appearanceEntryTitle, { color: accentColor }]}>✦ Personalizacja aplikacji</Text>
      <Text style={[styles.appearanceEntrySubtitle, isLightTheme && lightStyles.appearanceEntrySubtitle]}>Motyw, kolor przewodni i wygląd Vibefy</Text>
    </Pressable>

    <View style={[styles.profileAbout, isLightTheme && lightStyles.profileAbout]}>
      <Text style={[styles.profileAboutTitle, isLightTheme && lightStyles.profileAboutTitle]}>O Vibefy</Text>
      <Text style={[styles.profileAboutText, isLightTheme && lightStyles.profileAboutText]}>
        Twoja muzyka. Twój klimat. Odkrywaj nowe brzmienia
        i twórz playlisty dopasowane do siebie.
      </Text>
      <Text style={[styles.profileVersion, isLightTheme && lightStyles.profileVersion]}>Vibefy • Wersja 1.0</Text>
    </View>

  </View>
) : activeTab === 'Personalizacja' ? (
  <View style={[styles.profileScreen, isLightTheme && lightStyles.profileScreen]}>
    <Pressable onPress={() => setActiveTab('Profil')} style={[styles.appearanceBack, isLightTheme && lightStyles.appearanceBack]}>
      <Text style={[styles.appearanceBackText, { color: accentColor }]}>‹ Wróć do profilu</Text>
    </Pressable>
    <Text style={[styles.profileHeading, isLightTheme && lightStyles.profileHeading]}>Personalizacja</Text>
    <Text style={[styles.appearanceIntro, isLightTheme && lightStyles.appearanceIntro]}>Dostosuj wygląd Vibefy do swojego klimatu. Ustawienia zapisują się automatycznie.</Text>

    <Text style={[styles.appearanceSectionTitle, isLightTheme && lightStyles.appearanceSectionTitle]}>MOTYW APLIKACJI</Text>
    {[
      { id: 'dark', title: 'Ciemny', detail: 'Klasyczny wygląd Vibefy' },
      { id: 'amoled', title: 'AMOLED', detail: 'Głębokie czarne tło' },
      { id: 'midnight', title: 'Midnight', detail: 'Ciemny granatowy odcień' },
      { id: 'light', title: 'Jasny', detail: 'Jasne tło i ciemny tekst' },
    ].map(option => (
      <Pressable
        key={option.id}
        onPress={() => setAppTheme(option.id as 'dark' | 'amoled' | 'midnight' | 'light')}
        style={[
          styles.appearanceOption,
          isLightTheme && lightStyles.appearanceOption,
          appTheme === option.id && { borderColor: accentColor, backgroundColor: isLightTheme ? `${accentColor}12` : `${accentColor}18` },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.appearanceOptionTitle, isLightTheme && lightStyles.appearanceOptionTitle]}>{option.title}</Text>
          <Text style={[styles.appearanceOptionDetail, isLightTheme && lightStyles.appearanceOptionDetail]}>{option.detail}</Text>
        </View>
        <Text style={[styles.appearanceCheck, { color: accentColor }]}>{appTheme === option.id ? '●' : '○'}</Text>
      </Pressable>
    ))}

    <Text style={[styles.appearanceSectionTitle, isLightTheme && lightStyles.appearanceSectionTitle]}>KOLOR PRZEWODNI</Text>
    <Text style={[styles.appearanceIntro, isLightTheme && lightStyles.appearanceIntro]}>Wybierz kolor przycisków, zaznaczeń i akcentów.</Text>
    <View style={[styles.accentGrid, isLightTheme && lightStyles.accentGrid]}>
      {accentOptions.map(option => (
        <Pressable
          key={option.value}
          onPress={() => setAccentColor(option.value)}
          style={[
            styles.accentOption,
            isLightTheme && lightStyles.accentOption,
            accentColor === option.value && {
              borderColor: option.value,
              borderWidth: 3,
              backgroundColor: isLightTheme ? '#F7F9FB' : CARD,
            },
          ]}
        >
          <View style={[styles.accentSwatch, { backgroundColor: option.value }]} />
          <Text style={[styles.accentLabel, isLightTheme && lightStyles.accentLabel]}>{option.name}</Text>
          {accentColor === option.value ? <Text style={[styles.accentSelected, { color: option.value }]}>✓</Text> : null}
        </Pressable>
      ))}
    </View>
    <Pressable
      onPress={() => { setAppTheme('dark'); setAccentColor('#1ED760'); }}
      style={[styles.appearanceReset, isLightTheme && lightStyles.appearanceReset]}
    >
      <Text style={[styles.appearanceResetText, isLightTheme && lightStyles.appearanceResetText]}>Przywróć domyślny wygląd</Text>
    </Pressable>
  </View>
) : activeTab === 'Statystyki' ? (
  <View style={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 28 }}>
    <Text style={{ color: accentColor, fontSize: 12, fontWeight: '900', letterSpacing: 2 }}>VIBEFY WRAPPED</Text>
    <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 30, fontWeight: '900', marginTop: 6 }}>Twoje statystyki</Text>
    <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', marginTop: 6, marginBottom: 22 }}>Twoja muzyczna historia, zapisana na koncie.</Text>
    {statsLoading ? <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>Ładowanie statystyk…</Text> : statsError ? (
      <View style={{ backgroundColor: isLightTheme ? '#FFF' : '#202020', padding: 18, borderRadius: 16 }}>
        <Text style={{ color: '#E05252', fontWeight: '700' }}>{statsError}</Text>
        <Pressable onPress={() => setActiveTab('Start')} style={{ marginTop: 12 }}><Text style={{ color: accentColor }}>Wróć</Text></Pressable>
      </View>
    ) : statsData ? <>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <View style={{ flex: 1, backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 16 }}>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12 }}>Czas słuchania</Text>
          <Text style={{ color: accentColor, fontSize: 25, fontWeight: '900', marginTop: 5 }}>{Math.floor((statsData.totals?.listenedSeconds || 0) / 3600)} h</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 11 }}>{Math.floor(((statsData.totals?.listenedSeconds || 0) % 3600) / 60)} min łącznie</Text>
        </View>
        <View style={{ flex: 1, backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 16 }}>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12 }}>Odtworzenia</Text>
          <Text style={{ color: accentColor, fontSize: 25, fontWeight: '900', marginTop: 5 }}>{statsData.totals?.qualifiedPlays || 0}</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 11 }}>utworów przesłuchanych 30+ s</Text>
        </View>
      </View>
      <View style={{ backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 18, marginBottom: 12 }}>
        <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 18, fontWeight: '900', marginBottom: 4 }}>Twój muzyczny rytm</Text>
        <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12, marginBottom: 16 }}>Aktywność w {new Date().getFullYear()} roku</Text>
        {(() => {
          const months = statsData.monthlyActivity || [];
          const maxSeconds = Math.max(1, ...months.map((m: any) => Number(m.listenedSeconds || 0)));
          const monthNames = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'];
          return <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 118, justifyContent: 'space-between' }}>
            {monthNames.map((name, index) => {
              const month = months.find((item: any) => Number(item.month) === index + 1);
              const seconds = Number(month?.listenedSeconds || 0);
              const height = seconds > 0 ? Math.max(7, Math.round((seconds / maxSeconds) * 82)) : 3;
              return <View key={name} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                <View style={{ width: 12, height, borderRadius: 6, backgroundColor: seconds ? accentColor : (isLightTheme ? '#E6E9ED' : '#383838') }} />
                <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 9, marginTop: 7 }}>{name}</Text>
              </View>;
            })}
          </View>;
        })()}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <View style={{ flex: 1, backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 15 }}>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 11 }}>Najmocniejszy dzień</Text>
          <Text style={{ color: accentColor, fontSize: 17, fontWeight: '900', marginTop: 7 }}>{statsData.mostActiveDay?.day ? new Date(statsData.mostActiveDay.day).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : '—'}</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 10, marginTop: 3 }}>{Math.round((statsData.mostActiveDay?.listenedSeconds || 0) / 60)} min słuchania</Text>
        </View>
        <View style={{ flex: 1, backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 15 }}>
          <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 11 }}>Ulubiona pora</Text>
          <Text style={{ color: accentColor, fontSize: 17, fontWeight: '900', marginTop: 7 }}>{statsData.mostActiveHour ? `${String(statsData.mostActiveHour.hour).padStart(2, '0')}:00` : '—'}</Text>
          <Text style={{ color: isLightTheme ? '#68717D' : '#888', fontSize: 10, marginTop: 3 }}>najwięcej słuchania</Text>
        </View>
      </View>
      <View style={{ backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 18, marginBottom: 12 }}>
        <Text style={{ color: accentColor, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 }}>TWOJE ROCZNE PODSUMOWANIA</Text>
        <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 18, fontWeight: '800', marginTop: 5, marginBottom: 10 }}>Vibefy Wrapped</Text>
        {(statsData.years || []).length ? statsData.years.map((item: any) => (
          <View key={String(item.year)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9, borderTopWidth: 1, borderTopColor: isLightTheme ? '#EDF0F3' : '#333' }}>
            <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 17, fontWeight: '900' }}>{item.year}</Text>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ color: accentColor, fontWeight: '800' }}>{Math.floor(item.listenedSeconds / 3600)} h {Math.floor((item.listenedSeconds % 3600) / 60)} min</Text>
              <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 11 }}>{item.qualifiedPlays} odtworzeń</Text>
            </View>
          </View>
        )) : <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>Roczne podsumowanie pojawi się po zebraniu pierwszych odsłuchów.</Text>}
      </View>
      <View style={{ backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 18, marginBottom: 12 }}>
        <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 18, fontWeight: '800', marginBottom: 14 }}>Najczęściej słuchani wykonawcy</Text>
        {(statsData.topArtists || []).length ? statsData.topArtists.map((item: any, index: number) => (
          <View key={`${item.artist}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9 }}>
            <Text style={{ color: accentColor, width: 28, fontSize: 17, fontWeight: '900' }}>{index + 1}.</Text>
            <Text numberOfLines={1} style={{ color: isLightTheme ? '#17202A' : '#FFF', flex: 1, fontWeight: '700' }}>{item.artist}</Text>
            <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12 }}>{item.plays} odsł.</Text>
          </View>
        )) : <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>Jeszcze brak danych. Posłuchaj kilku utworów!</Text>}
      </View>
      <View style={{ backgroundColor: isLightTheme ? '#FFF' : '#202020', borderRadius: 16, padding: 18, marginBottom: 12 }}>
        <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 18, fontWeight: '800', marginBottom: 14 }}>Twoje TOP utwory</Text>
        {(statsData.topTracks || []).length ? statsData.topTracks.map((item: any, index: number) => (
          <View key={`${item.trackId}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9 }}>
            <Text style={{ color: accentColor, width: 28, fontSize: 17, fontWeight: '900' }}>{index + 1}.</Text>
            {item.thumb ? <Image source={{ uri: item.thumb }} style={{ width: 42, height: 42, borderRadius: 7, marginRight: 10 }} /> : null}
            <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: isLightTheme ? '#17202A' : '#FFF', fontWeight: '700' }}>{item.title}</Text><Text numberOfLines={1} style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12, marginTop: 3 }}>{item.artist}</Text></View>
            <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', fontSize: 12 }}>{item.plays}×</Text>
          </View>
        )) : <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>Twoje najczęściej słuchane utwory pojawią się tutaj.</Text>}
      </View>
      <Pressable onPress={() => { setStatsLoading(true); apiRequest('/api/stats/overview').then(setStatsData).catch(error => setStatsError(error.message || 'Błąd')).finally(() => setStatsLoading(false)); }} style={{ backgroundColor: accentColor, padding: 15, borderRadius: 13, alignItems: 'center' }}>
        <Text style={{ color: '#07130B', fontWeight: '900' }}>Odśwież statystyki</Text>
      </Pressable>
    </> : <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>Twoje statystyki pojawią się po rozpoczęciu słuchania.</Text>}
  </View>
) : activeTab === 'Szukaj' ? (
  <View style={[styles.searchScreen, isLightTheme && lightStyles.searchScreen]}>
    <Text style={[styles.searchHeading, isLightTheme && lightStyles.searchHeading]}>Szukaj</Text>
    <Text style={[styles.searchDescription, isLightTheme && lightStyles.searchDescription]}>
      Znajdź utwory, wykonawców i podcasty w Vibefy.
    </Text>

    <View style={[styles.searchBox, styles.advancedSearchBox, isLightTheme && lightStyles.searchBox]}>
      <Text style={[styles.searchIcon, isLightTheme && lightStyles.searchIcon]}>⌕</Text>
      <TextInput
        style={[styles.searchInput, isLightTheme && lightStyles.searchInput]}
        placeholder="Czego chcesz posłuchać?"
        placeholderTextColor="#888"
        value={searchQuery}
        onChangeText={setSearchQuery}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel="Wyszukaj utwory i wykonawców"
      />
      {searchQuery.length > 0 ? (
        <Pressable onPress={() => setSearchQuery('')} accessibilityRole="button" accessibilityLabel="Wyczyść wyszukiwanie">
          <Text style={[styles.searchClear, isLightTheme && lightStyles.searchClear]}>×</Text>
        </Pressable>
      ) : null}
    </View>

    <Text style={[styles.searchFilterLabel, isLightTheme && lightStyles.searchFilterLabel]}>KATEGORIE</Text>
    <View style={[styles.categories, styles.searchCategories, isLightTheme && lightStyles.categories]}>
      {categories.map((item) => (
        <Pressable
          key={item}
          onPress={() => setCategory(item)}
          style={[
            styles.category,
            category === item && styles.categoryActive,
            category === item && { backgroundColor: accentColor },
            isLightTheme && category !== item && lightStyles.category,
          ]}
        >
          <Text style={[styles.categoryText, category === item && styles.categoryTextActive, isLightTheme && category !== item && lightStyles.categoryText]}>
            {item}
          </Text>
        </Pressable>
      ))}
    </View>

    <View style={styles.searchResultsHeader}>
      <View>
        <Text style={[styles.searchResultsTitle, isLightTheme && lightStyles.searchResultsTitle]}>
          {searchQuery.trim() ? 'Wyniki wyszukiwania' : 'Cała muzyka'}
        </Text>
        <Text style={[styles.searchResultsCount, isLightTheme && lightStyles.searchResultsCount]}>
          {searchQuery.trim() ? remoteSearchResults.length : visibleItems.length} {(searchQuery.trim() ? remoteSearchResults.length : visibleItems.length) === 1 ? 'wynik' : (searchQuery.trim() ? remoteSearchResults.length : visibleItems.length) >= 2 && (searchQuery.trim() ? remoteSearchResults.length : visibleItems.length) <= 4 ? 'wyniki' : 'wyników'}
        </Text>
      </View>
      {searchQuery.trim() || category !== 'Wszystko' ? (
        <Pressable onPress={() => { setSearchQuery(''); setCategory('Wszystko'); }}>
          <Text style={[styles.searchReset, { color: accentColor }]}>Wyczyść filtry</Text>
        </Pressable>
      ) : null}
    </View>

    {searchLoading ? (
      <Text style={[styles.searchEmptyText, isLightTheme && lightStyles.searchEmptyText]}>Wyszukiwanie w YouTube…</Text>
    ) : (searchQuery.trim() ? remoteSearchResults : visibleItems).length > 0 ? (searchQuery.trim() ? remoteSearchResults : visibleItems).map((song) => (
      <View key={song.id} style={[styles.song, isLightTheme && lightStyles.song]}>
        <View style={[styles.cover, { backgroundColor: song.color, overflow: 'hidden' }]}>
          {song.thumb ? (
            <Image source={{ uri: song.thumb }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          ) : (
            <Text style={styles.coverIcon}>♫</Text>
          )}
        </View>
        <View style={[styles.songInfo, isLightTheme && lightStyles.songInfo]}>
          <Text style={[styles.songTitle, isLightTheme && lightStyles.songTitle]}>{song.title}</Text>
          <Text style={[styles.songArtist, isLightTheme && lightStyles.songArtist]}>{song.artist}</Text>
          <Text style={[styles.searchResultMeta, isLightTheme && lightStyles.searchResultMeta]}>
            {song.type} · {song.durationSeconds > 0 ? formatTime(song.durationSeconds) : 'YouTube'}
          </Text>
        </View>
        <Pressable onPress={() => openTrackActions(song)} style={{ paddingHorizontal: 10, paddingVertical: 9, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Więcej opcji: ${song.title}`}>
          <Text style={{ color: isLightTheme ? '#68717D' : '#BBB', fontSize: 23, fontWeight: '800' }}>⋮</Text>
        </Pressable>
        <Pressable onPress={() => playSong(song.id)} style={[styles.playButton, isLightTheme && lightStyles.playButton]}>
          <Text style={[styles.playButtonText, isLightTheme && lightStyles.playButtonText]}>{playing === song.id ? 'Ⅱ' : '▶'}</Text>
        </Pressable>
      </View>
    )) : (
      <View style={[styles.searchEmptyState, isLightTheme && lightStyles.searchEmptyState]}>
        <Text style={[styles.searchEmptyIcon, isLightTheme && lightStyles.searchEmptyIcon]}>⌕</Text>
        <Text style={[styles.searchEmptyTitle, isLightTheme && lightStyles.searchEmptyTitle]}>Nic nie znaleziono</Text>
        <Text style={[styles.searchEmptyText, isLightTheme && lightStyles.searchEmptyText]}>
          Wyszukaj utwór w YouTube, aby dodać prawdziwe nagrania do biblioteki i kolejki.
        </Text>
        <Pressable onPress={() => { setSearchQuery(''); setCategory('Wszystko'); }} style={[styles.searchEmptyButton, { backgroundColor: accentColor }]}>
          <Text style={styles.searchEmptyButtonText}>Pokaż wszystkie utwory</Text>
        </Pressable>
      </View>
    )}
  </View>
) : activeTab === 'Biblioteka' ? (
  <View style={[styles.libraryContainer, isLightTheme && lightStyles.libraryContainer]}>

    {selectedPlaylist === null ? (
      <>
        <Text style={[styles.libraryTitle, isLightTheme && lightStyles.libraryTitle]}>Twoja biblioteka</Text>
        <Text style={[styles.librarySubtitle, isLightTheme && lightStyles.librarySubtitle]}>
          Twoja muzyka w jednym miejscu.
        </Text>

        <Pressable
          style={[styles.libraryAction, isLightTheme && lightStyles.libraryAction]}
          onPress={() => setShowCreateForm(!showCreateForm)}
        >
          <Text style={[styles.libraryActionText, isLightTheme && lightStyles.libraryActionText]}>
            ＋ Nowa playlista
          </Text>
        </Pressable>

        {showCreateForm && (
          <View style={[styles.createForm, isLightTheme && lightStyles.createForm]}>
            <TextInput
              style={[styles.playlistInput, isLightTheme && lightStyles.playlistInput]}
              placeholder="Nazwa playlisty..."
              placeholderTextColor="#888"
              value={newPlaylistName}
              onChangeText={setNewPlaylistName}
            />

            <Pressable
              style={[styles.createButton, isLightTheme && lightStyles.createButton]}
              onPress={() => {
                const name = newPlaylistName.trim();

                if (!name) return;

                (async () => {
                  try {
                    const created = await apiRequest('/api/playlists', {
                      method: 'POST',
                      body: JSON.stringify({ name, privacy: 'private', tracks: [] }),
                    });
                    setPlaylists(prev => [...prev, { id: String(created.id), name, songIds: [], coverUri: null }]);
                    setNewPlaylistName('');
                    setShowCreateForm(false);
                  } catch (error) {
                    Alert.alert('Nie udało się utworzyć playlisty', error instanceof Error ? error.message : 'Błąd serwera.');
                  }
                })();
              }}
            >
              <Text style={[styles.createButtonText, isLightTheme && lightStyles.createButtonText]}>Utwórz</Text>
            </Pressable>
          </View>
        )}

        <Text style={[styles.libraryHeading, isLightTheme && lightStyles.libraryHeading]}>Twoje playlisty</Text>

        {playlists.map((playlist, index) => (
          <Pressable
            key={playlist.id}
            style={[styles.playlist, isLightTheme && lightStyles.playlist]}
            onPress={() => {
			  setEditingPlaylistName(playlist.name);
			  setSelectedPlaylist(playlist.id);
			}}
          >
            <View
              style={[
                styles.playlistCover,
                {
                  backgroundColor: [
                    '#315B4A',
                    '#4A416B',
                    '#82603D',
                    '#435B72',
                  ][index % 4],
                },
              ]}
            >
              {playlist.coverUri ? (
                <Image source={{ uri: playlist.coverUri }} style={[styles.playlistCoverImage, isLightTheme && lightStyles.playlistCoverImage]} />
              ) : (
                <Text style={[styles.playlistIcon, isLightTheme && lightStyles.playlistIcon]}>♫</Text>
              )}
            </View>

            <View style={[styles.playlistInfo, isLightTheme && lightStyles.playlistInfo]}>
              <Text style={[styles.playlistName, isLightTheme && lightStyles.playlistName]}>{playlist.name}</Text>
              <Text style={[styles.playlistDescription, isLightTheme && lightStyles.playlistDescription]}>
                {playlist.songIds.length} utworów
              </Text>
            </View>

            <Text style={[styles.playlistArrow, isLightTheme && lightStyles.playlistArrow]}>›</Text>
          </Pressable>
        ))}
      </>
    ) : (
      <>
        <Pressable onPress={() => setSelectedPlaylist(null)}>
          <Text style={[styles.backButton, isLightTheme && lightStyles.backButton]}>‹ Wróć do biblioteki</Text>
        </Pressable>

        <Text style={[styles.libraryTitle, isLightTheme && lightStyles.libraryTitle]}>
          {playlists.find(p => p.id === selectedPlaylist)?.name}
        </Text>

        <Text style={[styles.librarySubtitle, isLightTheme && lightStyles.librarySubtitle]}>
          Utwory w Twojej playliście
        </Text>

        {(() => {
          const activePlaylist = playlists.find(p => p.id === selectedPlaylist);
          return activePlaylist ? (
            <View style={[styles.playlistCoverEditor, isLightTheme && lightStyles.playlistCoverEditor]}>
              {activePlaylist.coverUri ? (
                <Image source={{ uri: activePlaylist.coverUri }} style={[styles.playlistCoverPreview, isLightTheme && lightStyles.playlistCoverPreview]} />
              ) : (
                <View style={[styles.playlistCoverPreviewPlaceholder, isLightTheme && lightStyles.playlistCoverPreviewPlaceholder]}>
                  <Text style={[styles.playlistIcon, isLightTheme && lightStyles.playlistIcon]}>♫</Text>
                </View>
              )}
              <View style={[styles.playlistCoverEditorActions, isLightTheme && lightStyles.playlistCoverEditorActions]}>
                <Pressable style={[styles.createButton, isLightTheme && lightStyles.createButton]} onPress={() => choosePlaylistCover(activePlaylist.id)}>
                  <Text style={[styles.createButtonText, isLightTheme && lightStyles.createButtonText]}>Wybierz okładkę</Text>
                </Pressable>
                {activePlaylist.coverUri ? (
                  <Pressable
                    style={[styles.createButton, styles.removeCoverButton]}
                    onPress={() => setPlaylists(prev => prev.map(p => p.id === activePlaylist.id ? { ...p, coverUri: null } : p))}
                  >
                    <Text style={[styles.createButtonText, isLightTheme && lightStyles.createButtonText]}>Usuń okładkę</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null;
        })()}

        {selectedPlaylist !== favoritesPlaylistId ? (
<>
<TextInput
  style={[styles.playlistInput, isLightTheme && lightStyles.playlistInput]}
  value={editingPlaylistName}
  onChangeText={setEditingPlaylistName}
  placeholder="Nowa nazwa playlisty"
  placeholderTextColor="#888"
/>

<Pressable
  style={[styles.createButton, isLightTheme && lightStyles.createButton]}
  onPress={() => {
    const name = editingPlaylistName.trim();

    if (!name) return;

    (async () => {
      try {
        await apiRequest(`/api/playlists/${selectedPlaylist}`, {
          method: 'PUT', body: JSON.stringify({ name }),
        });
        setPlaylists(prev => prev.map(p => p.id === selectedPlaylist ? { ...p, name } : p));
      } catch (error) {
        Alert.alert('Nie udało się zapisać nazwy', error instanceof Error ? error.message : 'Błąd serwera.');
      }
    })();
  }}
>
  <Text style={[styles.createButtonText, isLightTheme && lightStyles.createButtonText]}>Zapisz nazwę</Text>
</Pressable>

<Pressable
  style={[styles.createButton, { backgroundColor: '#B83232', marginTop: 10 }]}
  onPress={() => {
    Alert.alert(
      'Usunąć playlistę?',
      'Czy na pewno chcesz usunąć tę playlistę?',
      [
        {
          text: 'Anuluj',
          style: 'cancel',
        },
        {
          text: 'Usuń',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest(`/api/playlists/${selectedPlaylist}`, { method: 'DELETE' });
              setPlaylists(prev => prev.filter(p => p.id !== selectedPlaylist));
              setSelectedPlaylist(null);
              setEditingPlaylistName('');
            } catch (error) {
              Alert.alert('Nie udało się usunąć playlisty', error instanceof Error ? error.message : 'Błąd serwera.');
            }
          },
        },
      ]
    );
  }}
>
  <Text style={[styles.createButtonText, isLightTheme && lightStyles.createButtonText]}>Usuń playlistę</Text>
</Pressable>
</>
) : (
  <Text style={[styles.librarySubtitle, isLightTheme && lightStyles.librarySubtitle]}>Ulubione są zarządzane przyciskiem serca przy utworach.</Text>
)}

        {(() => {
          const activePlaylist = playlists.find(p => p.id === selectedPlaylist);
          if (!activePlaylist) return null;
          const playlistTracks = getPlaylistTracks(activePlaylist);
          return (
            <>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16, marginBottom: 14 }}>
                <Pressable
                  onPress={() => playPlaylist(activePlaylist)}
                  style={[styles.createButton, { flex: 1, backgroundColor: accentColor }]}
                >
                  <Text style={[styles.createButtonText, { color: '#101010' }]}>▶  Odtwórz playlistę</Text>
                </Pressable>
                <Pressable
                  onPress={() => enqueuePlaylist(activePlaylist)}
                  style={[styles.createButton, { flex: 1, backgroundColor: '#303030' }]}
                >
                  <Text style={styles.createButtonText}>＋  Dodaj do kolejki</Text>
                </Pressable>
              </View>
              {playlistTracks.map((song, index) => (
                <View key={`${song.id}-${index}`} style={[styles.song, isLightTheme && lightStyles.song]}>
                  <Pressable onPress={() => {
                    const remaining = playlistTracks.slice(index + 1);
                    setPlayQueue(remaining);
                    autoplayHistoryRef.current = [song.id];
                    playSong(song.id, song);
                  }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                    {song.thumb ? (
                      <Image source={{ uri: song.thumb }} style={{ width: 44, height: 44, borderRadius: 7, marginRight: 12, backgroundColor: '#303030' }} />
                    ) : null}
                    <View style={[styles.songInfo, isLightTheme && lightStyles.songInfo]}>
                      <Text style={[styles.songTitle, isLightTheme && lightStyles.songTitle]} numberOfLines={1}>{song.title}</Text>
                      <Text style={[styles.songArtist, isLightTheme && lightStyles.songArtist]} numberOfLines={1}>{song.artist}</Text>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => addToQueue(song)} style={{ padding: 10 }}>
                    <Text style={[styles.playlistArrow, isLightTheme && lightStyles.playlistArrow]}>＋</Text>
                  </Pressable>
                </View>
              ))}
              {playlistTracks.length === 0 ? (
                <Text style={[styles.librarySubtitle, isLightTheme && lightStyles.librarySubtitle]}>Ta playlista nie zawiera prawidłowych identyfikatorów utworów.</Text>
              ) : null}
            </>
          );
        })()}

        {selectedPlaylist !== favoritesPlaylistId ? (
<>
<Text style={[styles.libraryHeading, isLightTheme && lightStyles.libraryHeading]}>Dodaj utwory</Text>

        {songs.map(song => {
          const playlist = playlists.find(
            p => p.id === selectedPlaylist
          )!;

          const alreadyAdded = playlist.songIds.includes(song.id);

          return (
            <View key={song.id} style={[styles.song, isLightTheme && lightStyles.song]}>
              <View style={[styles.songInfo, isLightTheme && lightStyles.songInfo]}>
                <Text style={[styles.songTitle, isLightTheme && lightStyles.songTitle]}>{song.title}</Text>
                <Text style={[styles.songArtist, isLightTheme && lightStyles.songArtist]}>{song.artist}</Text>
              </View>

              <Pressable
                onPress={async () => {
                  const nextSongIds = alreadyAdded
                    ? playlist.songIds.filter(id => id !== song.id)
                    : [...playlist.songIds, song.id];
                  try {
                    await apiRequest(`/api/playlists/${selectedPlaylist}`, {
                      method: 'PUT', body: JSON.stringify({ tracks: nextSongIds }),
                    });
                    setPlaylists(prev => prev.map(p => p.id === selectedPlaylist ? { ...p, songIds: nextSongIds } : p));
                  } catch (error) {
                    Alert.alert('Nie udało się zmienić playlisty', error instanceof Error ? error.message : 'Błąd serwera.');
                  }
                }}
              >
                <Text style={[styles.playlistArrow, isLightTheme && lightStyles.playlistArrow]}>
                  {alreadyAdded ? '✓' : '＋'}
                </Text>
              </Pressable>
            </View>
          );
        })}
</>
) : null}
      </>
    )}
  </View>
) : (

    <>
        <View style={[styles.categories, isLightTheme && lightStyles.categories]}>
          {categories.map((item) => (
            <Pressable
              key={item}
              onPress={() => setCategory(item)}
              style={[
                styles.category,
                category === item && styles.categoryActive,
                category === item && { backgroundColor: accentColor },
              ]}
            >
              <Text
                style={[
                  styles.categoryText,
                  category === item && styles.categoryTextActive,
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ))}
        </View>
		<View style={[styles.searchBox, isLightTheme && lightStyles.searchBox]}>
		  <Text style={[styles.searchIcon, isLightTheme && lightStyles.searchIcon]}>⌕</Text>
		  <TextInput
			style={[styles.searchInput, isLightTheme && lightStyles.searchInput]}
			placeholder="Szukaj utworów i wykonawców..."
			placeholderTextColor="#888"
			value={searchQuery}
			onChangeText={setSearchQuery}
		  />
		</View>
		<Text style={[styles.serverStatus, isLightTheme && lightStyles.serverStatus]}>
  {serverStatus}
</Text>
        <Text style={[styles.sectionTitle, isLightTheme && lightStyles.sectionTitle]}>Dzień dobry!</Text>
        <Text style={[styles.description, isLightTheme && lightStyles.description]}>
          Odkryj muzykę dopasowaną do Twojego nastroju.
        </Text>

        <View style={[styles.featured, isLightTheme && lightStyles.featured]}>
          <View>
            <Text style={[styles.featuredLabel, isLightTheme && lightStyles.featuredLabel]}>POLECANE DLA CIEBIE</Text>
            <Text style={[styles.featuredTitle, isLightTheme && lightStyles.featuredTitle]}>Twój nowy{'\n'}ulubiony vibe.</Text>
            <Text style={[styles.featuredDescription, isLightTheme && lightStyles.featuredDescription]}>
              Znajdź swój rytm.
            </Text>
          </View>
          <Text style={[styles.featuredIcon, isLightTheme && lightStyles.featuredIcon]}>♫</Text>
        </View>

        <View style={[styles.sectionHeader, isLightTheme && lightStyles.sectionHeader]}>
          <Text style={[styles.sectionTitle, isLightTheme && lightStyles.sectionTitle]}>Ostatnio popularne</Text>
          <Text style={[styles.seeAll, isLightTheme && lightStyles.seeAll]}>Zobacz wszystko</Text>
        </View>

        {visibleItems.map((song) => (
          <View key={song.id} style={[styles.song, isLightTheme && lightStyles.song]}>
            <View style={[styles.cover, { backgroundColor: song.color }]}>
              <Text style={[styles.coverIcon, isLightTheme && lightStyles.coverIcon]}>♫</Text>
            </View>

            <View style={[styles.songInfo, isLightTheme && lightStyles.songInfo]}>
              <Text style={[styles.songTitle, isLightTheme && lightStyles.songTitle]}>{song.title}</Text>
              <Text style={[styles.songArtist, isLightTheme && lightStyles.songArtist]}>{song.artist}</Text>
            </View>

            <Pressable
              onPress={() => toggleFavorite(song.id)}
              style={[styles.favoriteButton, isLightTheme && lightStyles.favoriteButton]}
              accessibilityRole="button"
              accessibilityLabel={
                favoriteTracks.includes(song.id)
                  ? `Usuń ${song.title} z ulubionych`
                  : `Dodaj ${song.title} do ulubionych`
              }
            >
              <Text
                style={[
                  styles.favoriteButtonText,
                  favoriteTracks.includes(song.id) && styles.favoriteButtonActive,
                ]}
              >
                {favoriteTracks.includes(song.id) ? '♥' : '♡'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => playSong(song.id)}
              style={[styles.playButton, isLightTheme && lightStyles.playButton]}
            >
              <Text style={[styles.playButtonText, isLightTheme && lightStyles.playButtonText]}>
                {playing === song.id ? 'Ⅱ' : '▶'}
              </Text>
            </Pressable>
          </View>
        ))}

        <View style={[styles.footer, isLightTheme && lightStyles.footer]}>
          <Text style={[styles.footerText, isLightTheme && lightStyles.footerText]}>
            VIBEFY • ODKRYWAJ MUZYKĘ NA NOWO
          </Text>
        </View>
               </>
  )}
</ScrollView>

      {currentSongData && (
        <View style={[styles.miniPlayer, isLightTheme && lightStyles.miniPlayer]}>
          <Pressable
            style={[styles.miniPlayerSong, isLightTheme && lightStyles.miniPlayerSong]}
            onPress={() => setPlayerOpen(true)}
          >
            <View style={[styles.miniPlayerCover, { backgroundColor: currentSongData.color, overflow: 'hidden' }]}>
              {currentSongData.thumb ? (
                <Image source={{ uri: currentSongData.thumb }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              ) : (
                <Text style={[styles.miniPlayerCoverIcon, isLightTheme && lightStyles.miniPlayerCoverIcon]}>♫</Text>
              )}
            </View>
            <View style={[styles.miniPlayerInfo, isLightTheme && lightStyles.miniPlayerInfo]}>
              <Text style={[styles.miniPlayerTitle, isLightTheme && lightStyles.miniPlayerTitle]} numberOfLines={1}>
                {currentSongData.title}
              </Text>
              <Text style={[styles.miniPlayerArtist, isLightTheme && lightStyles.miniPlayerArtist]} numberOfLines={1}>
                {currentSongData.artist}
              </Text>
            </View>
          </Pressable>

          <Pressable
            style={[styles.miniPlayerControl, isLightTheme && lightStyles.miniPlayerControl]}
            onPress={playPreviousSong}
            accessibilityLabel="Poprzedni utwór"
          >
            <Text style={[styles.miniPlayerControlText, isLightTheme && lightStyles.miniPlayerControlText]}>|◀</Text>
          </Pressable>
          <Pressable
            style={[styles.miniPlayerControl, isLightTheme && lightStyles.miniPlayerControl]}
            onPress={togglePlayback}
            accessibilityLabel={playing === currentSong ? 'Wstrzymaj' : 'Wznów'}
          >
            <Text style={[styles.miniPlayerControlText, isLightTheme && lightStyles.miniPlayerControlText]}>
              {playing === currentSong ? 'Ⅱ' : '▶'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.miniPlayerControl, isLightTheme && lightStyles.miniPlayerControl]}
            onPress={playNextSong}
            accessibilityLabel="Następny utwór"
          >
            <Text style={[styles.miniPlayerControlText, isLightTheme && lightStyles.miniPlayerControlText]}>▶|</Text>
          </Pressable>
          <View style={[styles.miniPlayerProgressTrack, isLightTheme && lightStyles.miniPlayerProgressTrack]}>
            <View
              style={[
                styles.miniPlayerProgressFill,
                { width: `${currentDurationSeconds > 0 ? Math.min(100, (playbackPosition / currentDurationSeconds) * 100) : 0}%`, backgroundColor: accentColor },
              ]}
            />
          </View>
        </View>
      )}

      <View style={[styles.bottomNav, isLightTheme && lightStyles.bottomNav]}>
        {[
          { name: 'Start', icon: '⌂' },
          { name: 'Szukaj', icon: '⌕' },
          { name: 'Biblioteka', icon: '▤' },
          { name: 'Statystyki', icon: '▥' },
        ].map((tab) => (
          <Pressable
            key={tab.name}
            style={[styles.navItem, isLightTheme && lightStyles.navItem]}
            onPress={() => setActiveTab(tab.name)}
          >
            <Text
              style={[
                styles.navIcon,
                activeTab === tab.name && styles.navActive,
                activeTab === tab.name && { color: accentColor },
              ]}
            >
              {tab.icon}
            </Text>
            <Text
              style={[
                styles.navText,
                activeTab === tab.name && styles.navActive,
                activeTab === tab.name && { color: accentColor },
              ]}
            >
              {tab.name}
            </Text>
          </Pressable>
        ))}
      </View>

      {activeTrackMenu ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, justifyContent: 'flex-end' }}>
          <Pressable onPress={() => { setActiveTrackMenu(null); setShowPlaylistPicker(false); }} style={{ ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' }} />
          <Animated.View style={{
            backgroundColor: isLightTheme ? '#FFFFFF' : '#202124',
            borderTopLeftRadius: 26, borderTopRightRadius: 26,
            paddingHorizontal: 20, paddingTop: 12, paddingBottom: 30,
            transform: [{ translateY: menuAnim.interpolate({ inputRange: [0, 1], outputRange: [360, 0] }) }],
            opacity: menuAnim,
          }}>
            <View style={{ width: 42, height: 4, borderRadius: 4, backgroundColor: isLightTheme ? '#D8DDE3' : '#555', alignSelf: 'center', marginBottom: 18 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 18 }}>
              {activeTrackMenu.thumb ? <Image source={{ uri: activeTrackMenu.thumb }} style={{ width: 54, height: 54, borderRadius: 9, marginRight: 13 }} /> : <View style={{ width: 54, height: 54, borderRadius: 9, backgroundColor: activeTrackMenu.color, alignItems: 'center', justifyContent: 'center', marginRight: 13 }}><Text style={{ color: '#FFF', fontSize: 24 }}>♫</Text></View>}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 16, fontWeight: '800' }}>{activeTrackMenu.title}</Text>
                <Text numberOfLines={1} style={{ color: isLightTheme ? '#68717D' : '#AAA', marginTop: 4 }}>{activeTrackMenu.artist}</Text>
              </View>
              <Pressable onPress={() => { setActiveTrackMenu(null); setShowPlaylistPicker(false); }} hitSlop={12}><Text style={{ color: isLightTheme ? '#68717D' : '#BBB', fontSize: 25 }}>×</Text></Pressable>
            </View>
            {showPlaylistPicker ? (
              <>
                <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 17, fontWeight: '800', marginBottom: 10 }}>Dodaj do playlisty</Text>
                {playlists.filter(p => p.name !== 'Ulubione').length === 0 ? <Text style={{ color: isLightTheme ? '#68717D' : '#AAA', paddingVertical: 16 }}>Nie masz jeszcze żadnej playlisty. Utwórz ją w Bibliotece.</Text> : playlists.filter(p => p.name !== 'Ulubione').map(playlist => (
                  <Pressable key={playlist.id} onPress={() => addTrackToPlaylist(activeTrackMenu, playlist.id)} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderTopWidth: 1, borderTopColor: isLightTheme ? '#EDF0F3' : '#383838' }}>
                    <Text style={{ color: accentColor, fontSize: 20, marginRight: 12 }}>♫</Text>
                    <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontWeight: '700', flex: 1 }}>{playlist.name}</Text>
                    <Text style={{ color: isLightTheme ? '#68717D' : '#AAA' }}>＋</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setShowPlaylistPicker(false)} style={{ paddingVertical: 12, alignItems: 'center' }}><Text style={{ color: accentColor, fontWeight: '700' }}>Wróć</Text></Pressable>
              </>
            ) : (
              <>
                <Pressable onPress={() => { Animated.sequence([Animated.spring(favoriteAnim, { toValue: 1.35, useNativeDriver: true, speed: 30, bounciness: 12 }), Animated.spring(favoriteAnim, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 8 })]).start(); toggleFavorite(activeTrackMenu.id); }} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }}>
                  <Animated.Text style={{ width: 38, fontSize: 22, color: favoriteTracks.includes(activeTrackMenu.id) ? '#F05A75' : (isLightTheme ? '#27313B' : '#FFF'), transform: [{ scale: favoriteAnim }] }}>{favoriteTracks.includes(activeTrackMenu.id) ? '♥' : '♡'}</Animated.Text>
                  <Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 15, fontWeight: '600' }}>{favoriteTracks.includes(activeTrackMenu.id) ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}</Text>
                </Pressable>
                <Pressable onPress={() => { addToQueue(activeTrackMenu); setActiveTrackMenu(null); }} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }}>
                  <Text style={{ width: 38, fontSize: 22, color: accentColor }}>＋</Text><Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 15, fontWeight: '600' }}>Dodaj do kolejki</Text>
                </Pressable>
                <Pressable onPress={() => { addToQueue(activeTrackMenu, true); setActiveTrackMenu(null); }} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }}>
                  <Text style={{ width: 38, fontSize: 22, color: accentColor }}>⇥</Text><Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 15, fontWeight: '600' }}>Odtwórz jako następny</Text>
                </Pressable>
                <Pressable onPress={() => { if (!playlists.length) { Alert.alert('Brak playlist', 'Najpierw utwórz playlistę w Bibliotece.'); return; } setShowPlaylistPicker(true); }} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }}>
                  <Text style={{ width: 38, fontSize: 21, color: accentColor }}>▤</Text><Text style={{ color: isLightTheme ? '#17202A' : '#FFF', fontSize: 15, fontWeight: '600' }}>Dodaj do playlisty</Text>
                </Pressable>
              </>
            )}
          </Animated.View>
        </View>
      ) : null}
      </>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: 15,
    paddingBottom: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logo: {
    color: GREEN,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1.5,
  },
  subtitle: {
    color: '#999',
    fontSize: 12,
    marginTop: 2,
  },
  profile: {
    width: 43,
    height: 43,
    borderRadius: 22,
    backgroundColor: GREEN,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerProfileImage: {
    width: 43,
    height: 43,
    borderRadius: 22,
  },
  profileText: {
    color: '#101010',
    fontWeight: '900',
    fontSize: 19,
  },
  categories: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 9,
    marginBottom: 25,
  },
  category: {
    backgroundColor: CARD,
    paddingHorizontal: 17,
    paddingVertical: 10,
    borderRadius: 22,
  },
  categoryActive: {
    backgroundColor: GREEN,
  },
  categoryText: {
    color: '#ddd',
    fontWeight: '600',
    fontSize: 13,
  },
  categoryTextActive: {
    color: '#101010',
  },
  sectionTitle: {
    color: '#fff',
    fontSize: 23,
    fontWeight: '800',
    marginHorizontal: 22,
  },
  description: {
    color: '#999',
    fontSize: 14,
    marginHorizontal: 22,
    marginTop: 7,
    marginBottom: 20,
  },
  featured: {
    backgroundColor: '#183D2A',
    marginHorizontal: 20,
    borderRadius: 18,
    padding: 20,
    minHeight: 175,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'hidden',
  },
  featuredLabel: {
    color: GREEN,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 12,
  },
  featuredTitle: {
    color: '#fff',
    fontSize: 27,
    fontWeight: '900',
    lineHeight: 32,
  },
  featuredDescription: {
    color: '#C5D9CB',
    fontSize: 13,
    marginTop: 10,
  },
  featuredIcon: {
    color: GREEN,
    fontSize: 100,
    fontWeight: '900',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 30,
    marginBottom: 17,
    marginRight: 22,
  },
  seeAll: {
    color: GREEN,
    fontSize: 12,
    fontWeight: '600',
  },
  song: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginBottom: 13,
    backgroundColor: CARD,
    borderRadius: 13,
    padding: 10,
  },
  cover: {
    width: 53,
    height: 53,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  coverIcon: {
    color: '#fff',
    fontSize: 29,
    fontWeight: '800',
  },
  songInfo: {
    flex: 1,
    marginLeft: 13,
  },
  songTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  songArtist: {
    color: '#999',
    fontSize: 12,
    marginTop: 5,
  },
  favoriteButton: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 5,
  },
  favoriteButtonText: {
    color: '#aaa',
    fontSize: 27,
    lineHeight: 32,
  },
  favoriteButtonActive: {
    color: '#FF4D6D',
  },
  playButton: {
    width: 38,
    height: 38,
    borderRadius: 20,
    backgroundColor: GREEN,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playButtonText: {
    color: '#101010',
    fontSize: 16,
    fontWeight: '900',
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 30,
  },
  footerText: {
    color: '#666',
    fontSize: 9,
    letterSpacing: 1.5,
  },
  miniPlayer: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#282828',
    marginHorizontal: 8,
    marginBottom: 0,
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 12,
    borderBottomWidth: 2,
    borderBottomColor: GREEN,
  },
  miniPlayerSong: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniPlayerCover: {
    width: 42,
    height: 42,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniPlayerCoverIcon: {
    color: '#fff',
    fontSize: 23,
    fontWeight: '800',
  },
  miniPlayerInfo: {
    flex: 1,
    minWidth: 0,
    marginLeft: 10,
  },
  miniPlayerTitle: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  miniPlayerArtist: {
    color: '#aaa',
    fontSize: 10,
    marginTop: 4,
  },
  miniPlayerControl: {
    width: 35,
    height: 42,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniPlayerControlText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '800',
  },
  miniPlayerProgressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    backgroundColor: '#444444',
    overflow: 'hidden',
  },
  miniPlayerProgressFill: {
    height: 2,
    backgroundColor: GREEN,
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#181818',
    borderTopWidth: 1,
    borderTopColor: '#303030',
    paddingTop: 10,
    paddingBottom: 8,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  navIcon: {
    color: '#888',
    fontSize: 24,
  },
  navText: {
    color: '#888',
    fontSize: 10,
  },
  navActive: {
    color: '#1ED760',
    fontWeight: '800',
  },
  searchScreen: {
    flex: 1,
    paddingTop: 28,
    paddingBottom: 24,
  },
  searchHeading: {
    color: '#fff',
    fontSize: 30,
    fontWeight: '900',
    marginHorizontal: 22,
  },
  searchDescription: {
    color: '#999',
    fontSize: 13,
    marginHorizontal: 22,
    marginTop: 6,
    marginBottom: 22,
  },
  advancedSearchBox: {
    marginBottom: 22,
  },
  searchClear: {
    color: '#aaa',
    fontSize: 27,
    paddingHorizontal: 4,
  },
  searchFilterLabel: {
    color: '#888',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginHorizontal: 22,
    marginBottom: 10,
  },
  searchCategories: {
    marginBottom: 24,
  },
  searchResultsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: 22,
    marginBottom: 15,
  },
  searchResultsTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '800',
  },
  searchResultsCount: {
    color: '#888',
    fontSize: 11,
    marginTop: 4,
  },
  searchReset: {
    fontSize: 11,
    fontWeight: '700',
  },
  searchResultMeta: {
    color: '#888',
    fontSize: 10,
    marginTop: 4,
  },
  searchEmptyState: {
    alignItems: 'center',
    marginHorizontal: 20,
    marginTop: 28,
    padding: 24,
    borderRadius: 16,
    backgroundColor: '#202020',
  },
  searchEmptyIcon: {
    color: '#777',
    fontSize: 44,
    marginBottom: 8,
  },
  searchEmptyTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '800',
  },
  searchEmptyText: {
    color: '#999',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 8,
  },
  searchEmptyButton: {
    borderRadius: 20,
    paddingHorizontal: 17,
    paddingVertical: 10,
    marginTop: 17,
  },
  searchEmptyButtonText: {
    color: '#101010',
    fontSize: 12,
    fontWeight: '800',
  },
    searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#202020',
    marginHorizontal: 20,
    marginBottom: 23,
    paddingHorizontal: 14,
    borderRadius: 12,
    height: 50,
  },
  searchIcon: {
    color: '#1ED760',
    fontSize: 25,
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
  },
    libraryContainer: {
    padding: 22,
    paddingTop: 30,
  },
  libraryTitle: {
    color: '#fff',
    fontSize: 27,
    fontWeight: '900',
  },
  librarySubtitle: {
    color: '#999',
    fontSize: 13,
    marginTop: 8,
    marginBottom: 25,
  },
  libraryActions: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 30,
  },
  libraryAction: {
    color: '#101010',
    backgroundColor: '#1ED760',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    fontSize: 12,
    fontWeight: '800',
    overflow: 'hidden',
  },
  libraryHeading: {
    color: '#fff',
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 17,
  },
  playlist: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#202020',
    borderRadius: 13,
    padding: 11,
    marginBottom: 12,
  },
  playlistCover: {
    width: 58,
    height: 58,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playlistIcon: {
    color: '#fff',
    fontSize: 28,
  },
  playlistCoverImage: {
    width: '100%',
    height: '100%',
    borderRadius: 9,
  },
  playlistCoverEditor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 18,
  },
  playlistCoverPreview: {
    width: 92,
    height: 92,
    borderRadius: 12,
  },
  playlistCoverPreviewPlaceholder: {
    width: 92,
    height: 92,
    borderRadius: 12,
    backgroundColor: '#315B4A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playlistCoverEditorActions: {
    flex: 1,
    gap: 8,
  },
  removeCoverButton: {
    backgroundColor: '#555',
  },
  playlistInfo: {
    flex: 1,
    marginLeft: 13,
  },
  playlistName: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  playlistDescription: {
    color: '#999',
    fontSize: 11,
    marginTop: 5,
  },
  playlistArrow: {
    color: '#1ED760',
    fontSize: 27,
    paddingHorizontal: 8,
  },
  
  libraryActionText: {
    color: '#101010',
    fontSize: 13,
    fontWeight: '800',
  },
  createForm: {
    backgroundColor: '#202020',
    padding: 12,
    borderRadius: 12,
    marginBottom: 20,
    gap: 10,
  },
  playlistInput: {
    backgroundColor: '#303030',
    color: '#fff',
    padding: 13,
    borderRadius: 9,
    fontSize: 14,
  },
  createButton: {
    backgroundColor: '#1ED760',
    padding: 12,
    borderRadius: 9,
    alignItems: 'center',
  },
  createButtonText: {
    color: '#101010',
    fontWeight: '800',
  },
  backButton: {
    color: '#1ED760',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 25,
  },
  playerScreen: {
  flex: 1,
  padding: 22,
  paddingTop: 20,
  alignItems: 'center',
},

playerBack: {
  color: GREEN,
  fontSize: 17,
  fontWeight: '700',
  alignSelf: 'flex-start',
  marginBottom: 35,
},

playerCover: {
  width: '100%',
  aspectRatio: 1,
  borderRadius: 20,
  justifyContent: 'center',
  alignItems: 'center',
  marginBottom: 30,
},

playerCoverIcon: {
  color: '#fff',
  fontSize: 130,
  fontWeight: '900',
},

playerTitle: {
  color: '#fff',
  fontSize: 25,
  fontWeight: '900',
  textAlign: 'center',
},

playerArtist: {
  color: '#999',
  fontSize: 16,
  marginTop: 8,
},

playerFavoriteButton: {
  marginTop: 15,
  padding: 5,
},
playerFavoriteText: {
  color: '#aaa',
  fontSize: 32,
},
playerProgressTrack: {
  width: '100%',
  height: 5,
  backgroundColor: '#444',
  borderRadius: 5,
  marginTop: 35,
},

playerProgressFill: {
  width: '35%',
  height: 5,
  backgroundColor: GREEN,
  borderRadius: 5,
},

playerTimeRow: {
  width: '100%',
  flexDirection: 'row',
  justifyContent: 'space-between',
  marginTop: 9,
},

playerTime: {
  color: '#888',
  fontSize: 11,
},

playerModesRow: {
  width: '100%',
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginTop: 20,
},

playerModeButton: {
  paddingHorizontal: 13,
  paddingVertical: 9,
  borderRadius: 18,
  backgroundColor: '#292929',
},

playerModeButtonActive: {
  backgroundColor: '#1ED76022',
  borderWidth: 1,
  borderColor: GREEN,
},

playerModeText: {
  color: '#AAAAAA',
  fontSize: 12,
  fontWeight: '700',
},

playerModeTextActive: {
  color: GREEN,
},

playerControls: {
  width: '100%',
  flexDirection: 'row',
  justifyContent: 'space-around',
  alignItems: 'center',
  marginTop: 35,
},

playerControl: {
  padding: 15,
},

playerControlText: {
  color: '#fff',
  fontSize: 25,
},

playerMainControl: {
  width: 70,
  height: 70,
  borderRadius: 40,
  backgroundColor: GREEN,
  justifyContent: 'center',
  alignItems: 'center',
},

playerMainControlText: {
  color: '#101010',
  fontSize: 27,
  fontWeight: '900',
},

equalizerSection: {
  width: '100%',
  marginTop: 24,
},
equalizerToggle: {
  width: '100%',
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  paddingHorizontal: 16,
  paddingVertical: 14,
  borderRadius: 12,
  backgroundColor: '#242424',
},
equalizerToggleText: { color: '#fff', fontSize: 14, fontWeight: '800' },
equalizerToggleArrow: { fontSize: 20, fontWeight: '900' },
equalizerPanel: {
  marginTop: 10,
  padding: 15,
  borderRadius: 14,
  backgroundColor: '#1C1C1C',
},
equalizerPresetLabel: { color: '#888', fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 10 },
equalizerPresets: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 18 },
equalizerPreset: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 16, backgroundColor: '#303030', borderWidth: 1, borderColor: '#444' },
equalizerPresetText: { color: '#ccc', fontSize: 11, fontWeight: '700' },
equalizerPresetTextActive: { color: '#101010' },
equalizerBand: { marginBottom: 16 },
equalizerBandHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
equalizerBandName: { color: '#fff', fontSize: 12, fontWeight: '900', letterSpacing: 0.8 },
equalizerBandHint: { color: '#888', fontSize: 10, marginTop: 2 },
equalizerValue: { fontSize: 12, fontWeight: '900' },
equalizerAdjustRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
equalizerStep: { width: 30, height: 30, borderRadius: 9, backgroundColor: '#333', alignItems: 'center', justifyContent: 'center' },
equalizerStepText: { color: '#fff', fontSize: 18, fontWeight: '800' },
equalizerTrack: { flex: 1, height: 7, borderRadius: 5, backgroundColor: '#444', overflow: 'hidden', justifyContent: 'center' },
equalizerTrackFill: { height: 7, borderRadius: 5 },
equalizerCenterMark: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: '#FFFFFF88' },
equalizerReset: { alignItems: 'center', paddingTop: 2, paddingBottom: 3 },
equalizerResetText: { fontSize: 11, fontWeight: '800' },

playerNote: {
  color: '#666',
  fontSize: 11,
  marginTop: 35,
},
profileScreen: {
  flex: 1,
  padding: 22,
  paddingTop: 30,
},

profileHeading: {
  color: '#fff',
  fontSize: 27,
  fontWeight: '900',
  marginBottom: 30,
},

profileAvatar: {
  width: 110,
  height: 110,
  borderRadius: 60,
  backgroundColor: GREEN,
  alignSelf: 'center',
  justifyContent: 'center',
  alignItems: 'center',
  marginBottom: 20,
},

profileAvatarImage: {
  width: 110,
  height: 110,
  borderRadius: 60,
},

imageChangeButton: {
  alignSelf: 'center',
  marginTop: -8,
  marginBottom: 10,
  paddingHorizontal: 16,
  paddingVertical: 9,
  backgroundColor: '#202020',
  borderRadius: 18,
},

imageChangeButtonText: {
  color: GREEN,
  fontSize: 12,
  fontWeight: '700',
},

imageRemoveButton: {
  alignSelf: 'center',
  marginBottom: 18,
},

imageRemoveButtonText: {
  color: '#999',
  fontSize: 11,
},

profileAvatarText: {
  color: '#101010',
  fontSize: 48,
  fontWeight: '900',
},

profileLabel: {
  color: '#999',
  fontSize: 10,
  fontWeight: '800',
  letterSpacing: 1,
  marginBottom: 8,
},

profileNameInput: {
  backgroundColor: CARD,
  color: '#fff',
  padding: 15,
  borderRadius: 12,
  fontSize: 16,
  marginBottom: 25,
},

appearanceEntry: {
  borderWidth: 1,
  borderRadius: 14,
  padding: 16,
  marginBottom: 18,
  backgroundColor: CARD,
},
appearanceEntryTitle: {
  fontSize: 16,
  fontWeight: '800',
},
appearanceEntrySubtitle: {
  color: '#aaa',
  fontSize: 12,
  marginTop: 5,
},
appearanceBack: {
  alignSelf: 'flex-start',
  marginBottom: 18,
},
appearanceBackText: {
  fontSize: 15,
  fontWeight: '700',
},
appearanceIntro: {
  color: '#aaa',
  fontSize: 13,
  lineHeight: 19,
  marginBottom: 20,
},
appearanceSectionTitle: {
  color: '#888',
  fontSize: 11,
  fontWeight: '800',
  letterSpacing: 1.2,
  marginTop: 10,
  marginBottom: 10,
},
appearanceOption: {
  flexDirection: 'row',
  alignItems: 'center',
  padding: 15,
  borderRadius: 13,
  borderWidth: 1,
  borderColor: '#333',
  backgroundColor: CARD,
  marginBottom: 9,
},
appearanceOptionTitle: {
  color: '#fff',
  fontSize: 15,
  fontWeight: '700',
},
appearanceOptionDetail: {
  color: '#999',
  fontSize: 12,
  marginTop: 4,
},
appearanceCheck: {
  fontSize: 20,
  marginLeft: 12,
},
accentGrid: {
  flexDirection: 'row',
  flexWrap: 'wrap',
  gap: 10,
  marginTop: 5,
},
accentOption: {
  width: '30%',
  minHeight: 88,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  borderWidth: 1,
  borderColor: '#333',
  backgroundColor: CARD,
  padding: 8,
},
accentSwatch: {
  width: 25,
  height: 25,
  borderRadius: 14,
  marginBottom: 6,
},
accentLabel: {
  color: '#ddd',
  fontSize: 11,
  fontWeight: '600',
},
accentSelected: {
  fontSize: 12,
  fontWeight: '900',
  position: 'absolute',
  top: 5,
  right: 8,
},
appearanceReset: {
  marginTop: 22,
  borderRadius: 12,
  backgroundColor: CARD,
  padding: 15,
  alignItems: 'center',
},
appearanceResetText: {
  color: '#ddd',
  fontWeight: '700',
},
profileStats: {
  flexDirection: 'row',
  gap: 12,
  marginBottom: 25,
},

profileStat: {
  flex: 1,
  backgroundColor: CARD,
  padding: 20,
  borderRadius: 14,
  alignItems: 'center',
},

profileStatNumber: {
  color: GREEN,
  fontSize: 25,
  fontWeight: '900',
},

profileStatLabel: {
  color: '#aaa',
  fontSize: 12,
  marginTop: 6,
},

profileAbout: {
  backgroundColor: CARD,
  padding: 18,
  borderRadius: 14,
},

profileAboutTitle: {
  color: '#fff',
  fontSize: 17,
  fontWeight: '800',
  marginBottom: 10,
},

profileAboutText: {
  color: '#aaa',
  fontSize: 13,
  lineHeight: 21,
},

profileVersion: {
  color: '#666',
  fontSize: 11,
  marginTop: 18,
},
serverStatus: {
  color: '#999',
  fontSize: 11,
  marginHorizontal: 22,
  marginTop: -15,
  marginBottom: 15,
},
});


const lightStyles = StyleSheet.create({
  header: { backgroundColor: '#F4F6F8' },
  logo: { color: '#168A43' },
  subtitle: { color: '#68717D' },
  profile: { backgroundColor: '#1ED760' },
  profileText: { color: '#102016' },
  category: { backgroundColor: '#E5E9EE' },
  categoryActive: { backgroundColor: '#1ED760' },
  categoryText: { color: '#35404B' },
  sectionTitle: { color: '#17202A' },
  description: { color: '#68717D' },
  featured: { backgroundColor: '#DDF5E6' },
  featuredLabel: { color: '#168A43' },
  profileScreen: { backgroundColor: '#F4F6F8' },
  profileHeading: { color: '#17202A' },
  profileLabel: { color: '#68717D' },
  profileNameInput: { backgroundColor: '#FFFFFF', color: '#17202A', borderWidth: 1, borderColor: '#DCE2E8' },
  profileStats: { backgroundColor: 'transparent' },
  profileStat: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E6EC' },
  profileStatNumber: { color: '#168A43' },
  profileStatLabel: { color: '#68717D' },
  profileAbout: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E6EC' },
  profileAboutTitle: { color: '#17202A' },
  profileAboutText: { color: '#586574' },
  profileVersion: { color: '#7B8794' },
  appearanceEntry: { backgroundColor: '#FFFFFF' },
  appearanceEntrySubtitle: { color: '#68717D' },
  appearanceIntro: { color: '#586574' },
  appearanceSectionTitle: { color: '#68717D' },
  appearanceOption: { backgroundColor: '#FFFFFF', borderColor: '#DCE2E8' },
  appearanceOptionTitle: { color: '#17202A' },
  appearanceOptionDetail: { color: '#68717D' },
  accentOption: { backgroundColor: '#FFFFFF', borderColor: '#DCE2E8' },
  accentLabel: { color: '#35404B' },
  appearanceReset: { backgroundColor: '#E5E9EE' },
  appearanceResetText: { color: '#26313D' },
  imageChangeButton: { backgroundColor: '#E5E9EE' },
  imageChangeButtonText: { color: '#168A43' },
  imageRemoveButtonText: { color: '#68717D' },
  libraryContainer: { backgroundColor: '#F4F6F8' },
  libraryTitle: { color: '#17202A' },
  librarySubtitle: { color: '#68717D' },
  libraryHeading: { color: '#17202A' },
  playlist: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E6EC' },
  playlistName: { color: '#17202A' },
  playlistDescription: { color: '#68717D' },
  createForm: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E6EC' },
  playlistInput: { backgroundColor: '#F0F2F5', color: '#17202A' },
  searchBox: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCE2E8' },
  searchInput: { color: '#17202A' },
  searchScreen: { backgroundColor: '#FFFFFF' },
  searchHeading: { color: '#17202A' },
  searchDescription: { color: '#68717D' },
  searchClear: { color: '#586574' },
  searchFilterLabel: { color: '#68717D' },
  searchResultsTitle: { color: '#17202A' },
  searchResultsCount: { color: '#68717D' },
  searchResultMeta: { color: '#68717D' },
  searchEmptyState: { backgroundColor: '#F0F2F5' },
  searchEmptyIcon: { color: '#87919D' },
  searchEmptyTitle: { color: '#17202A' },
  searchEmptyText: { color: '#68717D' },
  miniPlayer: { backgroundColor: '#FFFFFF', borderTopWidth: 1, borderColor: '#E1E6EC' },
  miniPlayerTitle: { color: '#17202A' },
  miniPlayerArtist: { color: '#68717D' },
  miniPlayerControlText: { color: '#17202A' },
  miniPlayerProgressTrack: { backgroundColor: '#E5E9EE' },
  bottomNav: { backgroundColor: '#FFFFFF', borderTopColor: '#DCE2E8' },
  navIcon: { color: '#68717D' },
  navText: { color: '#68717D' },
  navActive: { color: '#168A43' },
  equalizerToggle: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCE2E8' },
  equalizerToggleText: { color: '#17202A' },
  equalizerPanel: { backgroundColor: '#F0F2F5', borderWidth: 1, borderColor: '#DCE2E8' },
  equalizerPresetLabel: { color: '#68717D' },
  equalizerPreset: { backgroundColor: '#FFFFFF', borderColor: '#DCE2E8' },
  equalizerPresetText: { color: '#35404B' },
  equalizerBandName: { color: '#17202A' },
  equalizerBandHint: { color: '#68717D' },
  equalizerStep: { backgroundColor: '#E1E6EC' },
  equalizerStepText: { color: '#17202A' },
  equalizerTrack: { backgroundColor: '#D5DBE2' },
  playerBack: { color: '#168A43' },
  playerTitle: { color: '#17202A' },
  playerArtist: { color: '#68717D' },
  playerControlText: { color: '#17202A' },
  playerNote: { color: '#68717D' },
  footerText: { color: '#7B8794' },
  container: { backgroundColor: '#FFFFFF' },
  featuredTitle: { color: '#17202A' },
  featuredIcon: { color: '#168A43' },
  seeAll: { color: '#168A43' },
  coverIcon: { color: '#17202A' },
  songTitle: { color: '#17202A' },
  songArtist: { color: '#68717D' },
  favoriteButtonText: { color: '#68717D' },
  miniPlayerCoverIcon: { color: '#17202A' },
  searchIcon: { color: '#168A43' },
  playlistIcon: { color: '#17202A' },
  playlistCoverPreviewPlaceholder: { backgroundColor: '#E4F3E9' },
  playlistArrow: { color: '#168A43' },
  backButton: { color: '#168A43' },
  playerCoverIcon: { color: '#17202A' },
  playerFavoriteText: { color: '#68717D' },
  playerProgressTrack: { backgroundColor: '#FFFFFF' },
  playerTime: { color: '#68717D' },
  playerModesRow: { },
  playerModeButton: { backgroundColor: '#E8EDF2' },
  playerModeText: { color: '#586574' },
  serverStatus: { color: '#68717D' },
});
