import { useEffect, useState } from 'react';
import {
  AUDIO_ENHANCE_PRESETS,
  SUBTITLE_STYLE_PRESETS,
  VIDEO_ENHANCE_PRESETS,
  filterAnimeServersForDub,
  getServerCapabilityTag,
  resolveEmbedSandbox,
  type AudioEnhancePresetId,
  type SubtitleTrack,
  type VideoEnhancePresetId
} from '@metaserch/shared';
import { applyAudioPreset, applyVideoPreset, updatePreferences, useAppStore } from '../state/store';

export interface QualityOption {
  index: number; // -1 = auto
  label: string;
}

export interface AudioTrackOption {
  index: number;
  label: string;
}

export type SettingsDrawerTab = 'SOURCES' | 'QUALITY' | 'AUDIO' | 'SUBTITLES';

interface Props {
  open: boolean;
  initialTab?: SettingsDrawerTab;
  onClose: () => void;
  isAnime: boolean;
  isDub: boolean;
  hasDub?: boolean | null;
  onToggleDub: (dub: boolean) => void;
  qualities: QualityOption[];
  activeQualityIndex: number;
  onSelectQuality: (idx: number) => void;
  playbackSpeed: number;
  onSelectSpeed: (speed: number) => void;
  aspectFill: boolean;
  onToggleAspectFill: (fill: boolean) => void;
  audioTracks?: AudioTrackOption[];
  activeAudioTrackIndex?: number;
  onSelectAudioTrack?: (idx: number) => void;
  subtitles: SubtitleTrack[];
  activeSubtitleUrl: string | null;
  onSelectSubtitle: (sub: SubtitleTrack | null) => void;
  onSearchOnlineSubtitles?: (query: string, lang: string) => Promise<SubtitleTrack[]>;
  mediaTitle?: string;
  servers: Array<{
    name: string;
    primaryDomain: string;
    embedUrl: string;
    requiresInWebViewPlayback: boolean;
    manualOnly?: boolean;
    isDub?: boolean;
  }>;
  activeServerName: string;
  userPinnedServer: boolean;
  playbackMode: 'direct' | 'embed';
  onSelectServer: (name: string, forceEmbed?: boolean) => void;
  onSmartJump?: (kind: '4k' | 'language' | 'nopopups', label?: string) => void;
  onAudioApplied?: (mode: AudioEnhancePresetId) => void;
  sessionVideoEnhanceMode?: VideoEnhancePresetId | null;
  onSessionVideoEnhanceChange?: (mode: VideoEnhancePresetId) => void;
}

const SIZE_PRESETS: Array<{ label: string; scale: number }> = [
  { label: 'Small', scale: 0.8 },
  { label: 'Medium', scale: 1.0 },
  { label: 'Large', scale: 1.25 },
  { label: 'XL', scale: 1.5 }
];

const SUB_TEXT_COLORS = [
  { id: 'DEFAULT', label: 'Default' },
  { id: 'WHITE', label: 'White' },
  { id: 'YELLOW', label: 'Yellow' },
  { id: 'CYAN', label: 'Cyan' },
  { id: 'GREEN', label: 'Green' }
] as const;

const SUB_BG_OPTIONS = [
  { id: 'DEFAULT', label: 'Default' },
  { id: 'NONE', label: 'None' },
  { id: 'SEMI', label: 'Semi' },
  { id: 'SOLID', label: 'Solid' }
] as const;

const SUB_POSITION_OPTIONS = [
  { id: 'LOW', label: 'Low' },
  { id: 'NORMAL', label: 'Normal' },
  { id: 'HIGH', label: 'High' }
] as const;

const SUB_EDGE_OPTIONS = [
  { id: 'DEFAULT', label: 'Default' },
  { id: 'OUTLINE', label: 'Outline' },
  { id: 'SHADOW', label: 'Shadow' },
  { id: 'BOLD', label: 'Bold' },
  { id: 'NONE', label: 'None' }
] as const;

const SUB_SEARCH_LANGS = [
  { id: 'all', label: 'All' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'es', label: 'Spanish' },
  { id: 'ja', label: 'Japanese' },
  { id: 'fr', label: 'French' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'ar', label: 'Arabic' },
  { id: 'ko', label: 'Korean' }
] as const;

function ActiveCheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" strokeWidth="2.6" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function PlayerSettingsModal({
  open,
  initialTab = 'SOURCES',
  onClose,
  isAnime,
  isDub,
  hasDub = null,
  onToggleDub,
  qualities,
  activeQualityIndex,
  onSelectQuality,
  playbackSpeed,
  onSelectSpeed,
  aspectFill,
  onToggleAspectFill,
  audioTracks = [],
  activeAudioTrackIndex = 0,
  onSelectAudioTrack,
  subtitles,
  activeSubtitleUrl,
  onSelectSubtitle,
  onSearchOnlineSubtitles,
  mediaTitle = '',
  servers,
  activeServerName,
  userPinnedServer,
  playbackMode,
  onSelectServer,
  onSmartJump,
  onAudioApplied,
  sessionVideoEnhanceMode,
  onSessionVideoEnhanceChange
}: Props) {
  const store = useAppStore();
  const prefs = store.preferences;
  const [tab, setTab] = useState<SettingsDrawerTab>(initialTab);
  const [subQuery, setSubQuery] = useState(mediaTitle);
  const [subLang, setSubLang] = useState('all');
  const [subSearching, setSubSearching] = useState(false);
  const [subSearchMsg, setSubSearchMsg] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (mediaTitle) setSubQuery(mediaTitle);
      setSubSearchMsg('');
    }
  }, [open, initialTab, mediaTitle]);

  if (!open) return null;

  const activeEnhanceMode = sessionVideoEnhanceMode ?? prefs.videoEnhanceMode;
  const activeVideoPreset = VIDEO_ENHANCE_PRESETS.find((v) => v.id === activeEnhanceMode) ?? VIDEO_ENHANCE_PRESETS[0]!;
  const dubUnavailable = isAnime && hasDub === false;
  const effectiveIsDub = dubUnavailable ? false : isDub;
  const visibleServers = filterAnimeServersForDub(servers, isAnime, effectiveIsDub, hasDub);
  const currentAudioBadge = AUDIO_ENHANCE_PRESETS.find((a) => a.id === prefs.audioEnhanceMode)?.badge;
  const isDirectMode = playbackMode !== 'embed';
  const showSidebar = true;
  const activeServerObj = servers.find((s) => s.name === activeServerName);
  const isVivariumActive =
    activeServerName.toLowerCase().includes('vivarium') ||
    Boolean(activeServerObj?.primaryDomain.toLowerCase().includes('vivarium.st'));

  return (
    <div className="player-drawer-backdrop" role="dialog" aria-modal="true" aria-label="Playback Settings" onClick={onClose}>
      <div className="player-drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', borderBottom: '1px solid var(--stroke-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#19C6E6" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68V4a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z" />
            </svg>
            <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
              {showSidebar ? 'Playback Settings' : 'Stream Sources'}
            </h2>
          </div>
          <button className="circle-icon-btn" style={{ width: 42, height: 42 }} onClick={onClose} aria-label="Close Settings">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className={`player-drawer-body ${showSidebar ? '' : 'player-drawer-body-single'}`.trim()}>
          {showSidebar && (
            <aside className="player-drawer-tabs">
              <button className={`player-drawer-tab ${tab === 'SOURCES' ? 'active' : ''}`} onClick={() => setTab('SOURCES')}>
                <span>Sources</span>
                <span className="badge badge-upcoming" style={{ fontSize: '0.68rem' }}>{visibleServers.length}</span>
              </button>
              {isDirectMode && (
                <button className={`player-drawer-tab ${tab === 'QUALITY' ? 'active' : ''}`} onClick={() => setTab('QUALITY')}>
                  <span>Quality</span>
                  <span className="badge badge-rating" style={{ fontSize: '0.66rem' }}>
                    {activeEnhanceMode === 'OFF' ? 'Auto' : activeVideoPreset.badge}
                  </span>
                </button>
              )}
              {isDirectMode && (
                <button className={`player-drawer-tab ${tab === 'AUDIO' ? 'active' : ''}`} onClick={() => setTab('AUDIO')}>
                  <span>Audio</span>
                  <span className="badge badge-rating" style={{ fontSize: '0.66rem' }}>
                    {prefs.audioEnhanceMode !== 'OFF' ? currentAudioBadge : Math.max(1, audioTracks.length)}
                  </span>
                </button>
              )}
              <button className={`player-drawer-tab ${tab === 'SUBTITLES' ? 'active' : ''}`} onClick={() => setTab('SUBTITLES')}>
                <span>Subtitles</span>
                <span className="badge badge-rating" style={{ fontSize: '0.66rem' }}>{subtitles.length}</span>
              </button>
            </aside>
          )}

          <div style={{ padding: 16, overflowY: 'auto' }}>
            {tab === 'SOURCES' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <h3 style={{ margin: '0 0 2px', fontSize: '1rem' }}>
                    {showSidebar ? 'Stream Sources' : 'Choose Streaming Server'}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {userPinnedServer
                      ? `Pinned manually to ${activeServerName} (${playbackMode === 'direct' ? 'Direct' : 'Embed'})`
                      : `Auto-routing enabled (${activeServerName || 'Fastest'})`}
                  </div>
                </div>

                {isAnime && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button className={`pill-btn ${!effectiveIsDub ? 'active' : ''}`} style={{ minHeight: 40 }} onClick={() => onToggleDub(false)}>
                      Subtitled (Japanese)
                    </button>
                    {dubUnavailable ? (
                      <span className="badge badge-upcoming" style={{ padding: '6px 10px', fontSize: '0.72rem' }}>
                        Sub only
                      </span>
                    ) : (
                      <button className={`pill-btn ${effectiveIsDub ? 'active' : ''}`} style={{ minHeight: 40 }} onClick={() => onToggleDub(true)}>
                        Dubbed (English)
                      </button>
                    )}
                  </div>
                )}

                {!isAnime && onSmartJump && (
                  <div
                    className="surface-card"
                    style={{
                      padding: '10px 12px',
                      borderColor: 'rgba(25, 198, 230, 0.24)'
                    }}
                  >
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.06em', marginBottom: 7 }}>
                      TRY QUALITY / AUDIO (WITH BACK BUTTON)
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('4k', '4K')}>
                        4K (Vivarium)
                      </button>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('language', 'Hindi')}>
                        Hindi
                      </button>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('language', 'Tamil')}>
                        Tamil
                      </button>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('language', 'Telugu')}>
                        Telugu
                      </button>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('language', '16 languages')}>
                        More Languages
                      </button>
                      <button type="button" className="pill-btn" style={{ minHeight: 34, fontSize: '0.74rem', padding: '4px 10px' }} onClick={() => onSmartJump('nopopups', 'No Ads')}>
                        No Ads (1337embed)
                      </button>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 6 }}>
                      Jumps to the best matching server. If it is missing inside the player, tap Back in the bottom bar.
                    </div>
                  </div>
                )}

                <button
                  className={`surface-card drawer-option-card ${!userPinnedServer ? 'is-selected' : ''}`}
                  onClick={() => onSelectServer('', false)}
                  style={{ padding: 12, textAlign: 'left' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: '0.94rem', color: !userPinnedServer ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                      Auto (Fastest)
                    </span>
                    {!userPinnedServer && <ActiveCheckIcon />}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 3 }}>
                    {!userPinnedServer
                      ? `Routing automatically • Current: ${activeServerName || 'Auto'}`
                      : 'Switch back to automatic fastest server selection'}
                  </div>
                  <span className="badge badge-upcoming" style={{ marginTop: 7 }}>RECOMMENDED</span>
                </button>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 8 }}>
                    SERVERS ({visibleServers.length})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                    {visibleServers.map((srv) => {
                      const isCurrentHost = activeServerName === srv.name;
                      const isManualSelected = userPinnedServer && isCurrentHost;
                      const isAutoCurrent = !userPinnedServer && isCurrentHost;
                      const capTag = getServerCapabilityTag(srv.name, srv.primaryDomain, isAnime);
                      const popupsBlocked = Boolean(resolveEmbedSandbox(srv.embedUrl));
                      const isZeroAd = srv.primaryDomain.toLowerCase().includes('1337embed.wtf');
                      return (
                        <button
                          key={srv.name}
                          className={`surface-card drawer-option-card ${isManualSelected ? 'is-selected' : isAutoCurrent ? 'is-auto-current' : ''}`}
                          style={{ padding: '11px 12px', textAlign: 'left', minHeight: 62 }}
                          onClick={() => onSelectServer(srv.name, srv.requiresInWebViewPlayback)}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.88rem' }}>
                            <span style={{ color: isManualSelected || isAutoCurrent ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>{srv.name}</span>
                            {isManualSelected ? (
                              <ActiveCheckIcon />
                            ) : isAutoCurrent ? (
                              <span style={{ fontSize: '0.62rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.04em' }}>AUTO</span>
                            ) : null}
                          </div>
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                            <span className="badge badge-upcoming">{capTag}</span>
                            <span
                              className="badge"
                              style={{
                                background: popupsBlocked ? 'rgba(25, 198, 230, 0.14)' : 'rgba(255, 255, 255, 0.06)',
                                color: popupsBlocked ? 'var(--accent-cyan)' : 'var(--text-muted)',
                                border: popupsBlocked ? '1px solid rgba(25, 198, 230, 0.35)' : '1px solid rgba(255, 255, 255, 0.12)'
                              }}
                            >
                              {isZeroAd ? 'No Ads' : popupsBlocked ? 'No Popups' : 'May Show Ad'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="surface-card"
                  style={{
                    padding: '10px 12px',
                    fontSize: '0.78rem',
                    color: 'var(--text-muted)',
                    lineHeight: 1.45,
                    borderColor: 'rgba(255, 255, 255, 0.14)'
                  }}
                >
                  <strong style={{ color: 'var(--text-primary)', fontSize: '0.74rem', letterSpacing: '0.05em', display: 'block', marginBottom: 4 }}>
                    WHY SOME SERVERS SHOW POPUP ADS
                  </strong>
                  <span>
                    Browsers block websites from stopping ads inside another site&apos;s video frame, and free hosts like AniPM (1 popup tab every 5 min), VidLink, VidSrc SU, VidRift, and KeepFast refuse to play if sandboxed. To avoid popup tabs on Web, pick a No Popups server (Movies/TV), use Brave or uBlock Origin Lite, or watch in the MetaStream Android app.
                  </span>
                </div>

                {['vivarium', 'keepfast', 'vidsrc', 'vidy'].some((k) => activeServerName.toLowerCase().includes(k)) && (
                  <div
                    className="surface-card"
                    style={{
                      padding: '10px 12px',
                      fontSize: '0.78rem',
                      color: 'var(--text-muted)',
                      lineHeight: 1.45,
                      borderColor: 'rgba(25, 198, 230, 0.24)'
                    }}
                  >
                    <strong style={{ color: 'var(--accent-cyan)', fontSize: '0.74rem', letterSpacing: '0.05em', display: 'block', marginBottom: 4 }}>
                      MULTI-HOST INTERNAL SERVERS
                    </strong>
                    <span>
                      Some players like {activeServerName} carry extra sub-servers inside their player frame (for example KeepFast&apos;s &ldquo;Select a server&rdquo; pill or Vivarium&apos;s source icon inside the video controls).
                    </span>
                  </div>
                )}
              </div>
            )}

            {tab === 'QUALITY' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <h3 style={{ margin: '0 0 2px', fontSize: '1rem' }}>Video Quality</h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Resolution and real-time 4K shader pipeline</div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className={`pill-btn ${activeQualityIndex === -1 ? 'active' : ''}`} onClick={() => onSelectQuality(-1)}>
                    Auto
                  </button>
                  {qualities.map((q) => (
                    <button key={q.index} className={`pill-btn ${activeQualityIndex === q.index ? 'active' : ''}`} onClick={() => onSelectQuality(q.index)}>
                      {q.label}
                    </button>
                  ))}
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 8 }}>
                    4K ENHANCE PRESETS
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 8 }}>
                    {VIDEO_ENHANCE_PRESETS.map((preset) => {
                      const active = activeEnhanceMode === preset.id;
                      return (
                        <button
                          key={preset.id}
                          className="surface-card"
                          onClick={() => {
                            applyVideoPreset(preset.id as VideoEnhancePresetId);
                            onSessionVideoEnhanceChange?.(preset.id as VideoEnhancePresetId);
                          }}
                          style={{
                            padding: 10,
                            textAlign: 'left',
                            borderColor: active ? 'var(--accent-cyan)' : 'var(--stroke-subtle)',
                            background: active ? 'rgba(25,198,230,0.1)' : '#0f192d'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.84rem', color: active ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                              {preset.title}
                            </strong>
                            <span className="badge badge-upcoming">{preset.badge}</span>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>{preset.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeEnhanceMode !== 'OFF' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>CAS Sharpness: {prefs.sharpnessPercent}%</span>
                      <input type="range" min={0} max={100} value={prefs.sharpnessPercent} onChange={(e) => updatePreferences({ sharpnessPercent: Number(e.target.value) })} />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Highlight Bloom Glow: {prefs.glowPercent}%</span>
                      <input type="range" min={0} max={100} value={prefs.glowPercent} onChange={(e) => updatePreferences({ glowPercent: Number(e.target.value) })} />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>S-Curve Contrast: {prefs.contrastPercent}%</span>
                      <input type="range" min={0} max={100} value={prefs.contrastPercent} onChange={(e) => updatePreferences({ contrastPercent: Number(e.target.value) })} />
                    </label>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 6 }}>Playback Speed &amp; Screen Fit</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((spd) => (
                      <button key={spd} className={`pill-btn ${playbackSpeed === spd ? 'active' : ''}`} style={{ padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => onSelectSpeed(spd)}>
                        {spd}x
                      </button>
                    ))}
                    <button className={`pill-btn ${aspectFill ? 'active' : ''}`} style={{ padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => onToggleAspectFill(!aspectFill)}>
                      {aspectFill ? 'Fill / Crop' : 'Fit Screen'}
                    </button>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 8 }}>
                    PC Shortcuts: Space/K Play • F Fullscreen • T Theater • W/Z Fit/Fill • M Mute • C Subs • ? Help
                  </div>
                </div>

                <label className="setting-toggle-row">
                  <span style={{ fontSize: '0.84rem' }}>Auto Crisp HD when stream &le; 720p</span>
                  <span className="toggle-switch">
                    <input
                      type="checkbox"
                      className="toggle-input"
                      checked={prefs.autoCrispOnLowQuality}
                      onChange={(e) => updatePreferences({ autoCrispOnLowQuality: e.target.checked })}
                    />
                    <span className="toggle-track" aria-hidden="true" />
                  </span>
                </label>
              </div>
            )}

            {tab === 'AUDIO' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <h3 style={{ margin: '0 0 2px', fontSize: '1rem' }}>Audio &amp; Sound</h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Sound enhancer presets and stream audio tracks</div>
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 8 }}>
                    SOUND ENHANCER
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                    {AUDIO_ENHANCE_PRESETS.map((preset) => {
                      const active = prefs.audioEnhanceMode === preset.id;
                      return (
                        <button
                          key={preset.id}
                          className="surface-card"
                          onClick={() => {
                            applyAudioPreset(preset.id);
                            onAudioApplied?.(preset.id);
                          }}
                          style={{
                            padding: 10,
                            textAlign: 'left',
                            borderColor: active ? 'var(--accent-cyan)' : 'var(--stroke-subtle)',
                            background: active ? 'rgba(25,198,230,0.1)' : '#0f192d'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.84rem', color: active ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                              {preset.title}
                            </strong>
                            {active && <ActiveCheckIcon />}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 3 }}>{preset.description}</div>
                          <span className="badge badge-upcoming" style={{ marginTop: 6 }}>{preset.badge}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.07em', marginBottom: 8 }}>
                    AUDIO TRACKS
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {isAnime && (
                      <>
                        <button
                          className="surface-card"
                          style={{
                            padding: '10px 12px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            borderColor: !effectiveIsDub ? 'var(--accent-cyan)' : 'var(--stroke-subtle)'
                          }}
                          onClick={() => onToggleDub(false)}
                        >
                          <span>Japanese</span>
                          <span className="badge badge-upcoming">SUB</span>
                        </button>
                        {!dubUnavailable && (
                          <button
                            className="surface-card"
                            style={{
                              padding: '10px 12px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              borderColor: effectiveIsDub ? 'var(--accent-cyan)' : 'var(--stroke-subtle)'
                            }}
                            onClick={() => onToggleDub(true)}
                          >
                            <span>English</span>
                            <span className="badge badge-upcoming">DUB</span>
                          </button>
                        )}
                      </>
                    )}
                    {audioTracks.map((trk) => (
                      <button
                        key={trk.index}
                        className="surface-card"
                        style={{
                          padding: '10px 12px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          borderColor: activeAudioTrackIndex === trk.index ? 'var(--accent-cyan)' : 'var(--stroke-subtle)'
                        }}
                        onClick={() => onSelectAudioTrack?.(trk.index)}
                      >
                        <span>{trk.label}</span>
                        {activeAudioTrackIndex === trk.index && <ActiveCheckIcon />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'SUBTITLES' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <h3 style={{ margin: '0 0 2px', fontSize: '1rem' }}>Subtitles</h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {isDirectMode
                      ? 'Search online captions and customize appearance'
                      : 'Search online subtitles (download .VTT; embedded iframes block direct caption injection)'}
                  </div>
                </div>

                {!isDirectMode && isAnime && activeServerName.toLowerCase().includes('1337embed') && (
                  <div
                    className="surface-card"
                    style={{
                      padding: '10px 12px',
                      fontSize: '0.78rem',
                      color: 'var(--text-muted)',
                      lineHeight: 1.45,
                      borderColor: 'rgba(25, 198, 230, 0.28)'
                    }}
                  >
                    <strong style={{ color: 'var(--accent-cyan)', fontSize: '0.74rem', letterSpacing: '0.05em', display: 'block', marginBottom: 4 }}>
                      1337EMBED SUBTITLES TIP
                    </strong>
                    <span>
                      English subtitles start on inside 1337embed (tap Subtitles / CC in the bottom player controls if hidden). Some episodes have no spoken dialogue for the first 45-60 seconds. If subtitles look faint or missing, switch to AniPM (AniList) in Sources.
                    </span>
                  </div>
                )}

                {onSearchOnlineSubtitles && (
                  <div className="surface-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>Search Online Subtitles</div>
                    <form
                      style={{ display: 'flex', gap: 8 }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setSubSearching(true);
                        setSubSearchMsg('');
                        try {
                          const found = await onSearchOnlineSubtitles(subQuery.trim(), subLang);
                          setSubSearchMsg(
                            found.length > 0
                              ? `Found ${found.length} online subtitle track(s).`
                              : 'No matching online subtitles found. Try editing the title or language.'
                          );
                        } catch {
                          setSubSearchMsg('Subtitle search failed. Please retry.');
                        } finally {
                          setSubSearching(false);
                        }
                      }}
                    >
                      <input
                        type="search"
                        value={subQuery}
                        onChange={(e) => setSubQuery(e.target.value)}
                        placeholder="Search title for subtitles..."
                        aria-label="Subtitle search title"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          minHeight: 38,
                          borderRadius: 10,
                          border: '1px solid var(--stroke-subtle)',
                          background: '#0d1628',
                          color: 'var(--text-primary)',
                          padding: '6px 10px',
                          fontSize: '0.84rem'
                        }}
                      />
                      <button
                        type="submit"
                        className="pill-btn active"
                        disabled={subSearching}
                        style={{ flexShrink: 0, padding: '6px 14px', fontSize: '0.8rem' }}
                      >
                        {subSearching ? 'Searching...' : 'Search'}
                      </button>
                    </form>
                    <div className="horiz-chips-scroll">
                      {SUB_SEARCH_LANGS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`pill-btn ${subLang === opt.id ? 'active' : ''}`}
                          style={{ flexShrink: 0, padding: '4px 10px', fontSize: '0.74rem' }}
                          onClick={() => setSubLang(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {subSearchMsg && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{subSearchMsg}</div>
                    )}
                  </div>
                )}

                <div className="surface-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>Subtitle Customization</div>

                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6 }}>Preset</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {SUBTITLE_STYLE_PRESETS.map((stylePreset) => (
                        <button
                          key={stylePreset.id}
                          className={`pill-btn ${prefs.subtitlePresetId === stylePreset.id ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                          onClick={() => updatePreferences({ subtitlePresetId: stylePreset.id })}
                        >
                          {stylePreset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6 }}>Text Size</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {SIZE_PRESETS.map((sz) => (
                        <button
                          key={sz.label}
                          className={`pill-btn ${Math.abs(prefs.subtitleSizeScale - sz.scale) < 0.08 ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                          onClick={() => updatePreferences({ subtitleSizeScale: sz.scale })}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6 }}>Text Color</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {SUB_TEXT_COLORS.map((col) => (
                        <button
                          key={col.id}
                          className={`pill-btn ${(prefs.subtitleTextColor || 'DEFAULT') === col.id ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                          onClick={() => updatePreferences({ subtitleTextColor: col.id })}
                        >
                          {col.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6 }}>Background</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {SUB_BG_OPTIONS.map((bg) => (
                        <button
                          key={bg.id}
                          className={`pill-btn ${(prefs.subtitleBgOpacity || 'DEFAULT') === bg.id ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                          onClick={() => updatePreferences({ subtitleBgOpacity: bg.id })}
                        >
                          {bg.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6 }}>Position &amp; Edge</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                      {SUB_POSITION_OPTIONS.map((pos) => (
                        <button
                          key={pos.id}
                          className={`pill-btn ${(prefs.subtitlePosition || 'NORMAL') === pos.id ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                          onClick={() => updatePreferences({ subtitlePosition: pos.id })}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {SUB_EDGE_OPTIONS.map((edge) => (
                        <button
                          key={edge.id}
                          className={`pill-btn ${(prefs.subtitleEdgeStyle || 'DEFAULT') === edge.id ? 'active' : ''}`}
                          style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                          onClick={() => updatePreferences({ subtitleEdgeStyle: edge.id })}
                        >
                          {edge.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Sync Offset: {prefs.subtitleOffsetMs} ms</span>
                      <button
                        type="button"
                        className="see-all-link"
                        style={{ fontSize: '0.74rem', padding: 0 }}
                        onClick={() => updatePreferences({ subtitleOffsetMs: 0 })}
                      >
                        Reset
                      </button>
                    </div>
                    <input type="range" min={-10000} max={10000} step={250} value={prefs.subtitleOffsetMs} onChange={(e) => updatePreferences({ subtitleOffsetMs: Number(e.target.value) })} />
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <button
                    className="surface-card"
                    style={{
                      padding: '10px 12px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      borderColor: activeSubtitleUrl === null ? 'var(--accent-cyan)' : 'var(--stroke-subtle)'
                    }}
                    onClick={() => onSelectSubtitle(null)}
                  >
                    <span>Off</span>
                    {activeSubtitleUrl === null && <ActiveCheckIcon />}
                  </button>
                  {subtitles.map((sub) => (
                    <div
                      key={sub.url}
                      className="surface-card"
                      style={{
                        padding: '8px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        borderColor: activeSubtitleUrl === sub.url ? 'var(--accent-cyan)' : 'var(--stroke-subtle)'
                      }}
                    >
                      <button
                        type="button"
                        style={{ flex: 1, textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 }}
                        onClick={() => onSelectSubtitle(sub)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.84rem' }}>{sub.label}</span>
                        {activeSubtitleUrl === sub.url && <ActiveCheckIcon />}
                      </button>
                      <a
                        href={sub.vttProxyUrl || sub.url}
                        download={`${sub.language || 'subtitle'}.vtt`}
                        target="_blank"
                        rel="noreferrer"
                        className="pill-btn"
                        style={{ flexShrink: 0, padding: '4px 9px', fontSize: '0.72rem' }}
                      >
                        .VTT
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
