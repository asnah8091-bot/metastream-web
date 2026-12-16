import tokensJson from './tokens.json' with { type: 'json' };
import regJson from './generated_registries.json' with { type: 'json' };
import type {
  AudioEnhancePreset,
  ContentCountrySpec,
  ContentLanguageSpec,
  GenreSpec,
  StreamServerSpec,
  StreamingPlatformSpec,
  SubtitleStylePreset,
  UnifiedGenreSpec,
  VideoEnhancePreset,
  VivariumSourceNode
} from './models.js';

export const TOKENS = tokensJson;

export const STREAMING_PLATFORMS = regJson.platforms as StreamingPlatformSpec[];
export const CONTENT_LANGUAGES = regJson.languages as ContentLanguageSpec[];
export const CONTENT_COUNTRIES = regJson.countries as ContentCountrySpec[];
export const MOVIE_GENRES = regJson.movieGenres as GenreSpec[];
export const TV_GENRES = regJson.tvGenres as GenreSpec[];
export const ANIME_GENRES = regJson.animeGenres as GenreSpec[];
export const SEARCH_GENRES = regJson.searchGenres as UnifiedGenreSpec[];
export const STREAM_SERVERS = regJson.streamServers as StreamServerSpec[];
export const ANIME_SERVERS = regJson.animeServers as StreamServerSpec[];
export const VIVARIUM_DEFAULT_SOURCES = regJson.vivariumDefaultSources as VivariumSourceNode[];
export const SUBTITLE_STYLE_PRESETS = regJson.subtitleStylePresets as SubtitleStylePreset[];
export const VIDEO_ENHANCE_PRESETS = regJson.videoEnhancePresets as VideoEnhancePreset[];
export const AUDIO_ENHANCE_PRESETS = regJson.audioEnhancePresets as AudioEnhancePreset[];
