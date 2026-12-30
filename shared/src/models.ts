export type MediaType = 'MOVIE' | 'TV' | 'ANIME' | 'movie' | 'tv' | 'anime';
export type CategoryType = 'MOVIES' | 'SHOWS' | 'ANIME';
export type SortOption = 'POPULAR' | 'TOP_RATED' | 'LATEST';

export interface MediaItem {
  id: number;
  tmdbId: number;
  aniListId?: number;
  malId?: number;
  imdbId?: string;
  title: string;
  overview: string;
  posterUrl: string;
  backdropUrl: string;
  logoUrl?: string;
  releaseDate: string;
  voteAverage: number;
  voteCount: number;
  rating?: number;
  mediaType: MediaType;
  genres: string[];
  popularity: number;
  originalLanguage?: string;
  originCountry?: string[];
  isOngoing?: boolean;
  nextEpisodeAirDate?: string;
  latestEpisodeAirDate?: string;
  status?: string;
  certification?: string;
  quality?: string;
  isOtt?: boolean;
  isCachedOtt?: boolean;
  ottProviders?: string[];
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profileUrl: string;
}

export interface EpisodeItem {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  overview: string;
  stillUrl: string;
  airDate: string;
  runtime: number;
  isUpcoming?: boolean;
}

export interface SeasonInfo {
  id: number;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string;
  posterUrl: string;
  episodes?: EpisodeItem[];
  pillLabel?: string;
  shortLabel?: string;
  entryTitle?: string;
  entryFormat?: string;
  aniListId?: number;
  malId?: number;
  tvSeasonNumber?: number;
  tmdbSeasonNumber?: number;
  tmdbEpisodeStart?: number;
  overview?: string;
  backdropUrl?: string;
  durationMinutes?: number;
  isUpcoming?: boolean;
  isAiring?: boolean;
}

export interface MediaDetails extends MediaItem {
  runtime: number;
  tagline?: string;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  seasons: SeasonInfo[];
  cast: CastMember[];
  recommendations: MediaItem[];
  similar: MediaItem[];
  trailerUrl?: string;
}

export interface StreamingPlatformSpec {
  id: string;
  displayName: string;
  tmdbProviderId: number;
  accentColor: string;
}

export interface ContentLanguageSpec {
  id: string;
  displayName: string;
  isoCode: string;
}

export interface ContentCountrySpec {
  id: string;
  displayName: string;
  code: string;
}

export interface GenreSpec {
  id: number;
  name: string;
}

export interface UnifiedGenreSpec {
  id: string;
  name: string;
  movieGenreId: number | null;
  tvGenreId: number | null;
  isAnimeGenre?: boolean;
  animeGenreName?: string;
}

export interface StreamServerSpec {
  name: string;
  primaryDomain: string;
  fallbackDomains: string[];
  supportsAnime: boolean;
  requiresInWebViewPlayback: boolean;
  manualOnly?: boolean;
  isDub?: boolean;
  isSub?: boolean;
  template: string;
}

export interface VivariumSourceNode {
  name: string;
  displayName: string;
  speedHint: string;
  qualityHint: string;
}

export interface SubtitleStylePreset {
  id: string;
  label: string;
  cssColor: string;
  cssBg: string;
}

export type VideoEnhancePresetId = 'OFF' | 'CRISP_HD' | 'FOUR_K_GLOW' | 'ANIME_ULTRA';
export type AudioEnhancePresetId = 'OFF' | 'LOUDNESS_BOOST' | 'VOCAL_CLARITY' | 'BASS_CINEMA';

export interface VideoEnhancePreset {
  id: VideoEnhancePresetId;
  title: string;
  description: string;
  badge: string;
  defaultSharpnessPercent: number;
  defaultGlowPercent: number;
  defaultContrastPercent: number;
  cssFilter: string;
}

export interface AudioEnhancePreset {
  id: AudioEnhancePresetId;
  title: string;
  description: string;
  badge: string;
  gainVal: number;
  eqFreqHz: number;
  eqGainDb: number;
  eqType: 'peaking' | 'lowshelf';
  isOff: boolean;
}

export type TorrentHealth = 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR';
export type TorrentCategory = 'ALL' | 'MOVIE' | 'TV' | 'ANIME';

export interface TorrentItem {
  id: string;
  title: string;
  magnetUri: string;
  infoHash: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  provider: string;
  category: TorrentCategory;
  uploadDate?: string;
  qualityTag?: string;
}

export type CalendarCategoryFilter = 'ALL' | 'TV' | 'ANIME' | 'MOVIES';

export interface CalendarEntry {
  id: string;
  title: string;
  mediaItem: MediaItem;
  airDate: string; // YYYY-MM-DD
  timeLabel: string;
  episodeLabel: string;
  category: CalendarCategoryFilter;
  seasonNumber: number;
  episodeNumber: number;
}

export type CalendarRow =
  | { kind: 'header'; stableKey: string; date: string; title: string; count: number }
  | { kind: 'entry'; stableKey: string; item: CalendarEntry };

export type SkipType = 'op' | 'ed' | 'recap' | 'mixed-op' | 'mixed-ed';

export interface SkipInterval {
  type: SkipType;
  startTimeSec: number;
  endTimeSec: number;
}

export interface SubtitleTrack {
  url: string;
  vttProxyUrl?: string;
  language: string;
  label: string;
  mimeType?: string;
}

export interface StreamQualityVariant {
  label: string;
  height: number;
  width?: number;
  bandwidth?: number;
  url: string;
}

export interface ResolvedStream {
  streamUrl: string;
  proxiedUrl?: string;
  mimeType: 'hls' | 'mp4';
  serverName: string;
  qualityLabel: string;
  subtitles: SubtitleTrack[];
  skipIntervals: SkipInterval[];
  variants: StreamQualityVariant[];
  referer?: string;
  origin?: string;
}

export interface StreamResolutionResponse {
  mode: 'direct' | 'embed';
  direct?: ResolvedStream;
  embedUrl?: string;
  serverName: string;
  malId?: number;
  aniListId?: number;
  availableServers: Array<{
    name: string;
    primaryDomain: string;
    embedUrl: string;
    requiresInWebViewPlayback: boolean;
    manualOnly?: boolean;
    isDub?: boolean;
  }>;
  diagnostics?: string[];
}

export interface WatchHistoryEntry {
  mediaId: number;
  mediaType: MediaType;
  title: string;
  posterUrl: string;
  backdropUrl: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeBadge?: string;
  episodeTitle?: string;
  positionMs: number;
  durationMs: number;
  updatedAt: number;
  serverName?: string;
  tmdbId: number;
  aniListId?: number;
  malId?: number;
}

export interface EpisodeReminder {
  id: string;
  tmdbId: number;
  aniListId?: number;
  showTitle: string;
  airDate: string;
  season: number;
  episode: number;
  episodeName: string;
  posterUrl: string;
  createdAt: number;
}

export interface CustomPlaylist {
  id: string;
  name: string;
  items: MediaItem[];
  createdAt: number;
}

export type OfflineDownloadStatus = 'QUEUED' | 'DOWNLOADING' | 'COMPLETED' | 'FAILED' | 'PAUSED';

export interface OfflineDownloadRecord {
  id: string;
  mediaId: number;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  episodeTitle?: string;
  seasonNumber: number;
  episodeNumber: number;
  posterUrl: string;
  mimeType: 'hls' | 'mp4';
  qualityLabel: string;
  sourceUrl: string;
  storageMode: 'cache-hls' | 'opfs-mp4' | 'idb-mp4';
  bytesDownloaded: number;
  totalBytes: number;
  segmentsDone: number;
  segmentsTotal: number;
  status: OfflineDownloadStatus;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserPreferencesState {
  userId: string;
  region: string;
  contentLanguage: string;
  playbackMode: 'auto' | 'direct' | 'embed';
  preferredServer: string;
  preferredAnimeServer: string;
  videoEnhanceMode: VideoEnhancePresetId;
  sharpnessPercent: number;
  glowPercent: number;
  contrastPercent: number;
  autoCrispOnLowQuality: boolean;
  audioEnhanceMode: AudioEnhancePresetId;
  subtitlePresetId: string;
  subtitleSizeScale: number;
  subtitleOffsetMs: number;
  subtitleTextColor?: 'DEFAULT' | 'WHITE' | 'YELLOW' | 'CYAN' | 'GREEN';
  subtitleBgOpacity?: 'DEFAULT' | 'NONE' | 'SEMI' | 'SOLID';
  subtitlePosition?: 'LOW' | 'NORMAL' | 'HIGH';
  subtitleEdgeStyle?: 'DEFAULT' | 'OUTLINE' | 'SHADOW' | 'BOLD' | 'NONE';
  profileAvatarId?: string;
  autoSkipIntro: boolean;
  autoPlay?: boolean;
  autoPlayNext: boolean;
  adultFilter: boolean;
}

export type ProfileAvatarCategory = 'ANIME' | 'MOVIE' | 'TV';

export interface ProfileAvatarPreset {
  id: string;
  label: string;
  category: ProfileAvatarCategory;
  mark: string;
  colorStart: string;
  colorEnd: string;
  imageUrl: string;
}

export const RECOMMENDED_PROFILE_NAMES: string[] = [
  'MetaStream Viewer',
  'Cinema Fan',
  'Anime Scout',
  'Series Binger',
  'Night Watcher'
];

export const PROFILE_AVATARS: ProfileAvatarPreset[] = [
  { id: 'anime_kitsune', label: 'Kitsune', category: 'ANIME', mark: 'KT', colorStart: '#E11D48', colorEnd: '#F97316', imageUrl: '/avatars/anime_kitsune.jpg' },
  { id: 'anime_ronin', label: 'Ronin', category: 'ANIME', mark: 'RN', colorStart: '#06B6D4', colorEnd: '#0284C7', imageUrl: '/avatars/anime_ronin.jpg' },
  { id: 'anime_mecha', label: 'Mecha', category: 'ANIME', mark: 'MC', colorStart: '#3B82F6', colorEnd: '#6366F1', imageUrl: '/avatars/anime_mecha.jpg' },
  { id: 'anime_spirit', label: 'Spirit', category: 'ANIME', mark: 'SP', colorStart: '#8B5CF6', colorEnd: '#EC4899', imageUrl: '/avatars/anime_spirit.jpg' },
  { id: 'movie_noir', label: 'Noir', category: 'MOVIE', mark: 'NR', colorStart: '#334155', colorEnd: '#0F172A', imageUrl: '/avatars/movie_noir.jpg' },
  { id: 'movie_scifi', label: 'Sci-Fi', category: 'MOVIE', mark: 'SF', colorStart: '#4F46E5', colorEnd: '#0EA5E9', imageUrl: '/avatars/movie_scifi.jpg' },
  { id: 'movie_action', label: 'Action', category: 'MOVIE', mark: 'AC', colorStart: '#D97706', colorEnd: '#DC2626', imageUrl: '/avatars/movie_action.jpg' },
  { id: 'movie_cinema', label: 'Cinema', category: 'MOVIE', mark: 'CN', colorStart: '#0F766E', colorEnd: '#14B8A6', imageUrl: '/avatars/movie_cinema.jpg' },
  { id: 'tv_binge', label: 'Binge', category: 'TV', mark: 'BG', colorStart: '#E11D48', colorEnd: '#9333EA', imageUrl: '/avatars/tv_binge.jpg' },
  { id: 'tv_drama', label: 'Drama', category: 'TV', mark: 'DR', colorStart: '#059669', colorEnd: '#0D9488', imageUrl: '/avatars/tv_drama.jpg' },
  { id: 'tv_mystery', label: 'Mystery', category: 'TV', mark: 'MY', colorStart: '#475569', colorEnd: '#312E81', imageUrl: '/avatars/tv_mystery.jpg' },
  { id: 'tv_series', label: 'Series', category: 'TV', mark: 'SR', colorStart: '#0284C7', colorEnd: '#2563EB', imageUrl: '/avatars/tv_series.jpg' }
];

export interface AppStateBackup {
  version: number;
  exportedAt: string;
  preferences: UserPreferencesState;
  watchLater: MediaItem[];
  favorites: MediaItem[];
  playlists: CustomPlaylist[];
  watchHistory: WatchHistoryEntry[];
  reminders: EpisodeReminder[];
}
