import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ANIME_SERVERS,
  AUDIO_ENHANCE_PRESETS,
  CONTENT_COUNTRIES,
  CONTENT_LANGUAGES,
  PROFILE_AVATARS,
  RECOMMENDED_PROFILE_NAMES,
  STREAM_SERVERS,
  SUBTITLE_STYLE_PRESETS,
  VIDEO_ENHANCE_PRESETS,
  isManualOnlyServer,
  type AudioEnhancePresetId,
  type ProfileAvatarCategory,
  type VideoEnhancePresetId
} from '@metaserch/shared';
import { GlassPopoverSelect } from '../components/GlassPopoverSelect';
import { SeeAllLink } from '../components/MediaRail';
import {
  disconnectTrackerAccount,
  saveTrackerClientOverrides,
  startAniListOAuth,
  startMalOAuth,
  syncAniListLists,
  syncMalLists,
  useAnimeTrackerState
} from '../services/animeTrackerSync';
import { buildRecommendedNames } from '../services/cloudSyncMerge';
import {
  signInWithEmailAccount,
  signInWithGoogleAccount,
  signOutCloudAccount,
  signUpWithEmailAccount,
  syncWithCloud,
  useCloudAccountState
} from '../services/firebaseSync';
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import {
  applyAudioPreset,
  applyVideoPreset,
  exportAppBackupJson,
  importAppBackupJson,
  saveStoreState,
  setDisplayName,
  updatePreferences,
  useAppStore
} from '../state/store';

export function ProfilePage() {
  const store = useAppStore();
  const prefs = store.preferences;
  const cloud = useCloudAccountState();
  const trackers = useAnimeTrackerState();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(store.displayName);
  const [avatarCategory, setAvatarCategory] = useState<'ALL' | ProfileAvatarCategory>('ALL');
  const [copiedId, setCopiedId] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [showTrackerConfig, setShowTrackerConfig] = useState(false);
  const [anilistIdInput, setAnilistIdInput] = useState(trackers.config.anilistClientId);
  const [malIdInput, setMalIdInput] = useState(trackers.config.malClientId);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [googleImgBroken, setGoogleImgBroken] = useState(false);

  const initials = store.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'MS';

  const activeAvatar = PROFILE_AVATARS.find((a) => a.id === prefs.profileAvatarId) ?? null;
  const useGooglePhoto = prefs.profileAvatarId === 'google' && Boolean(cloud.googlePhotoUrl) && !googleImgBroken;
  const useAniListPhoto = prefs.profileAvatarId === 'anilist' && Boolean(trackers.anilist?.avatarUrl);
  const useMalPhoto = prefs.profileAvatarId === 'mal' && Boolean(trackers.mal?.avatarUrl);
  const heroAvatarImage = useGooglePhoto
    ? cloud.googlePhotoUrl
    : useAniListPhoto
      ? trackers.anilist?.avatarUrl ?? null
      : useMalPhoto
        ? trackers.mal?.avatarUrl ?? null
        : activeAvatar?.imageUrl ?? null;
  const recommendedNames = buildRecommendedNames(cloud.googleName, cloud.email, [
    trackers.anilist?.username,
    trackers.mal?.username
  ]);
  const visibleAvatars = avatarCategory === 'ALL'
    ? PROFILE_AVATARS
    : PROFILE_AVATARS.filter((a) => a.category === avatarCategory);

  const savedTotal = store.watchLater.length + store.favorites.length;

  const handleDownloadBackup = () => {
    const json = exportAppBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `metaserch-backup-${prefs.userId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported MetaSerch JSON backup.');
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importAppBackupJson(text);
      setStatusMessage('Imported backup and restored watch lists, history, and preferences.');
    } catch (err) {
      setStatusMessage(`Import failed: ${(err as Error).message}`);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <main className="page-container page-medium" style={{ paddingTop: 'calc(18px + var(--safe-top))' }}>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 900 }}>Profile &amp; Settings</h1>
        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>
          Your profile ID, watch history, catalog, playback, backup &amp; legal preferences
        </div>
      </div>

      {statusMessage && (
        <div className="surface-card" style={{ padding: 12, marginBottom: 16, borderColor: 'var(--accent-cyan)' }}>
          {statusMessage}
        </div>
      )}

      <section className="surface-card" style={{ padding: 18, marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              setNameDraft(store.displayName);
              setEditingName((prev) => !prev);
            }}
            title="Edit profile photo and name"
            style={{
              width: 66,
              height: 66,
              padding: 0,
              overflow: 'hidden',
              borderRadius: 16,
              border: '2px solid rgba(255,255,255,0.18)',
              background: activeAvatar
                ? `linear-gradient(135deg, ${activeAvatar.colorStart} 0%, ${activeAvatar.colorEnd} 100%)`
                : 'linear-gradient(135deg, #FF1F2E 0%, #8B5CF6 100%)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '1.28rem',
              fontWeight: 900,
              color: '#ffffff',
              flexShrink: 0,
              cursor: 'pointer'
            }}
          >
            {heroAvatarImage ? (
              <img
                src={heroAvatarImage}
                alt={activeAvatar?.label ?? 'Profile photo'}
                onError={() => {
                  if (useGooglePhoto) setGoogleImgBroken(true);
                }}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            ) : (
              initials
            )}
          </button>

          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setDisplayName(nameDraft);
                    setEditingName(false);
                  }}
                  style={{ display: 'flex', gap: 6 }}
                >
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    style={{
                      background: 'var(--surface-secondary)',
                      border: '1px solid var(--accent-cyan)',
                      borderRadius: 8,
                      padding: '4px 10px',
                      fontWeight: 700
                    }}
                  />
                  <button type="submit" className="pill-btn active" style={{ padding: '4px 10px', fontSize: '0.78rem' }}>
                    Save
                  </button>
                </form>
              ) : (
                <>
                  <strong style={{ fontSize: '1.22rem' }}>{store.displayName}</strong>
                  <button
                    className="pill-btn"
                    style={{ padding: '3px 10px', fontSize: '0.75rem', borderColor: 'rgba(25,198,230,0.45)', color: 'var(--accent-cyan)' }}
                    onClick={() => {
                      setNameDraft(store.displayName);
                      setEditingName(true);
                    }}
                  >
                    Edit
                  </button>
                </>
              )}
            </div>

            <button
              className="pill-btn"
              style={{ marginTop: 8, padding: '4px 12px', fontSize: '0.8rem', borderColor: 'rgba(25,198,230,0.45)', color: 'var(--accent-cyan)' }}
              onClick={() => {
                navigator.clipboard?.writeText(prefs.userId);
                setCopiedId(true);
                window.setTimeout(() => setCopiedId(false), 1800);
              }}
            >
              ID: {prefs.userId} {copiedId ? '(Copied)' : ''}
            </button>
          </div>
        </div>

        {editingName && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--stroke-subtle)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-cyan)', marginBottom: 8 }}>
              Recommended Names
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {recommendedNames.map((suggested) => (
                <button
                  key={suggested}
                  type="button"
                  className={`pill-btn ${nameDraft === suggested ? 'active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                  onClick={() => {
                    setNameDraft(suggested);
                    setDisplayName(suggested);
                  }}
                >
                  {suggested}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                Profile Photo (Anime, Movies, TV Shows)
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['ALL', 'ANIME', 'MOVIE', 'TV'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`pill-btn ${avatarCategory === cat ? 'active' : ''}`}
                    style={{ padding: '3px 9px', fontSize: '0.72rem' }}
                    onClick={() => setAvatarCategory(cat)}
                  >
                    {cat === 'ALL' ? 'All' : cat === 'ANIME' ? 'Anime' : cat === 'MOVIE' ? 'Movies' : 'TV Shows'}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(78px, 1fr))', gap: 8 }}>
              {cloud.googlePhotoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setGoogleImgBroken(false);
                    updatePreferences({ profileAvatarId: 'google' });
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px',
                    borderRadius: 12,
                    background: 'var(--surface-secondary)',
                    border: prefs.profileAvatarId === 'google' ? '2px solid var(--accent-cyan)' : '1px solid var(--stroke-subtle)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer'
                  }}
                >
                  <img
                    src={cloud.googlePhotoUrl}
                    alt="Google Account"
                    style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', display: 'block' }}
                  />
                  <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>Google</span>
                </button>
              )}
              {trackers.anilist?.avatarUrl && (
                <button
                  type="button"
                  onClick={() => updatePreferences({ profileAvatarId: 'anilist' })}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px',
                    borderRadius: 12,
                    background: 'var(--surface-secondary)',
                    border: prefs.profileAvatarId === 'anilist' ? '2px solid var(--accent-cyan)' : '1px solid var(--stroke-subtle)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer'
                  }}
                >
                  <img
                    src={trackers.anilist.avatarUrl}
                    alt="AniList Avatar"
                    style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', display: 'block' }}
                  />
                  <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>AniList</span>
                </button>
              )}
              {trackers.mal?.avatarUrl && (
                <button
                  type="button"
                  onClick={() => updatePreferences({ profileAvatarId: 'mal' })}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '6px',
                    borderRadius: 12,
                    background: 'var(--surface-secondary)',
                    border: prefs.profileAvatarId === 'mal' ? '2px solid var(--accent-cyan)' : '1px solid var(--stroke-subtle)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer'
                  }}
                >
                  <img
                    src={trackers.mal.avatarUrl}
                    alt="MyAnimeList Avatar"
                    style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', display: 'block' }}
                  />
                  <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>MAL</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => updatePreferences({ profileAvatarId: 'default' })}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px',
                  borderRadius: 12,
                  background: 'var(--surface-secondary)',
                  border: !activeAvatar && !useGooglePhoto && !useAniListPhoto && !useMalPhoto ? '2px solid var(--accent-cyan)' : '1px solid var(--stroke-subtle)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer'
                }}
              >
                <span style={{
                  width: 52,
                  height: 52,
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #FF1F2E 0%, #8B5CF6 100%)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '0.92rem',
                  fontWeight: 900,
                  color: '#fff'
                }}>
                  {initials}
                </span>
                <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>Initials</span>
              </button>
              {visibleAvatars.map((avatar) => {
                const isSel = prefs.profileAvatarId === avatar.id;
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    onClick={() => updatePreferences({ profileAvatarId: avatar.id })}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      padding: '6px',
                      borderRadius: 12,
                      background: 'var(--surface-secondary)',
                      border: isSel ? '2px solid var(--accent-cyan)' : '1px solid var(--stroke-subtle)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer'
                    }}
                  >
                    <img
                      src={avatar.imageUrl}
                      alt={avatar.label}
                      loading="lazy"
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 10,
                        objectFit: 'cover',
                        display: 'block',
                        background: `linear-gradient(135deg, ${avatar.colorStart} 0%, ${avatar.colorEnd} 100%)`
                      }}
                    />
                    <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>{avatar.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            marginTop: 18,
            paddingTop: 14,
            borderTop: '1px solid var(--stroke-subtle)',
            textAlign: 'center'
          }}
        >
          <div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>{store.watchHistory.length}</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Watching</div>
          </div>
          <div style={{ borderLeft: '1px solid var(--stroke-subtle)', borderRight: '1px solid var(--stroke-subtle)' }}>
            <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>{store.reminders.length}</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Reminders</div>
          </div>
          <div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>{savedTotal}</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Saved</div>
          </div>
        </div>
      </section>

      <section className="rail-section">
        <div className="rail-header">
          <div className="rail-title-block">
            <span className="section-accent-bar" />
            <h2 className="rail-title">Continue Watching</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {store.watchHistory.length > 0 && (
              <button
                className="see-all-link"
                style={{ color: 'var(--accent-red)' }}
                onClick={() => {
                  saveStoreState({ ...store, watchHistory: [] });
                  setStatusMessage('Cleared Continue Watching history.');
                }}
              >
                Clear
              </button>
            )}
            <SeeAllLink to="/watch-later?tab=continue-watching" />
          </div>
        </div>
        {store.watchHistory.length > 0 ? (
          <div className="continue-scroll">
            {store.watchHistory.slice(0, 12).map((h) => {
              const isAniOnly = h.tmdbId <= 0 && Boolean(h.aniListId);
              const navId = isAniOnly ? h.aniListId! : h.tmdbId || h.mediaId;
              const navType = isAniOnly ? 'anilist' : String(h.mediaType).toLowerCase();
              const pct = h.durationMs > 0 ? Math.round((h.positionMs / h.durationMs) * 100) : 0;
              const watchHref = `/watch/${navType}/${navId}${h.seasonNumber > 0 ? `?season=${h.seasonNumber}&episode=${h.episodeNumber}` : ''}`;

              return (
                <Link key={`${navType}-${navId}-${h.seasonNumber}-${h.episodeNumber}`} to={watchHref} className="continue-card">
                  <img src={h.backdropUrl || h.posterUrl} alt={h.title} loading="lazy" />
                  <div className="continue-play-center">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff">
                      <polygon points="8,5 19,12 8,19" />
                    </svg>
                  </div>
                  <div style={{ position: 'absolute', top: 8, left: 8 }}>
                    <span className="badge badge-rating">HD</span>
                  </div>
                  <div className="continue-card-overlay">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: '0.84rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {h.title}
                      </strong>
                      {(h.episodeBadge || h.seasonNumber > 0) && (
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                          {h.episodeBadge || `S${h.seasonNumber}:E${h.episodeNumber}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, background: 'rgba(255,255,255,0.2)' }}>
                    <div style={{ width: `${Math.min(100, Math.max(4, pct))}%`, height: '100%', background: 'var(--accent-red)' }} />
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="surface-card" style={{ padding: 14, color: 'var(--text-muted)', fontSize: '0.86rem' }}>
            No playback history saved yet. Start watching any movie, show, or anime to resume here.
          </div>
        )}
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          REMINDERS &amp; LIBRARY
        </div>
        <div className="surface-card" style={{ overflow: 'hidden' }}>
          <Link to="/watch-later" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottom: '1px solid var(--stroke-subtle)' }}>
            <div>
              <div style={{ fontWeight: 700 }}>Release &amp; Episode Reminders / Saved Lists</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {store.reminders.length} active release reminders • {savedTotal} saved titles
              </div>
            </div>
            <span style={{ color: 'var(--text-muted)' }}>&gt;</span>
          </Link>

          <div className="setting-row" style={{ padding: 16 }}>
            <div style={{ flex: '1 1 180px' }}>
              <div style={{ fontWeight: 700 }}>Auto-Notify Upcoming Releases</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Enable browser notifications for saved reminders
              </div>
            </div>
            <button
              className="pill-btn"
              onClick={async () => {
                const perm = await requestEpisodeNotificationPermission();
                setStatusMessage(`Browser notification permission: ${perm}`);
              }}
            >
              Enable Alerts
            </button>
          </div>
        </div>
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          CATALOG &amp; LOCALIZATION
        </div>
        <div className="surface-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Region</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Release dates and regional discovery catalogs</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Region"
              columns={2}
              value={prefs.region}
              onChange={(val) => updatePreferences({ region: val })}
              options={CONTENT_COUNTRIES.filter((c) => c.code).map((c) => ({
                value: c.code,
                label: `${c.displayName} (${c.code})`
              }))}
            />
          </div>

          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Default Language Rail</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Preferred language spotlight on Discover</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Default Language Rail"
              columns={2}
              value={prefs.contentLanguage}
              onChange={(val) => updatePreferences({ contentLanguage: val })}
              options={CONTENT_LANGUAGES.filter((l) => l.isoCode).map((l) => ({
                value: l.id,
                label: l.displayName
              }))}
            />
          </div>

          <label className="setting-toggle-row">
            <div>
              <div style={{ fontWeight: 700 }}>Include Adult Results in Search</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Allow mature matches in search queries</div>
            </div>
            <span className="toggle-switch">
              <input
                type="checkbox"
                className="toggle-input"
                checked={prefs.adultFilter}
                onChange={(e) => updatePreferences({ adultFilter: e.target.checked })}
              />
              <span className="toggle-track" aria-hidden="true" />
            </span>
          </label>
        </div>
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          STREAMING &amp; PLAYER SETTINGS
        </div>
        <div className="surface-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Preferred Movie/TV Server</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Primary web embed server for movies and series</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Preferred Movie or TV Server"
              value={isManualOnlyServer({ name: prefs.preferredServer }) ? 'VidLink' : prefs.preferredServer}
              onChange={(val) => updatePreferences({ preferredServer: val })}
              options={STREAM_SERVERS.filter((s) => !isManualOnlyServer(s)).map((s) => ({ value: s.name, label: s.name }))}
            />
          </div>

          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Preferred Anime Server</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Primary web embed server for anime playback</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Preferred Anime Server"
              value={prefs.preferredAnimeServer}
              onChange={(val) => updatePreferences({ preferredAnimeServer: val })}
              options={ANIME_SERVERS.map((s) => ({ value: s.name, label: s.name }))}
            />
          </div>

          <label className="setting-toggle-row">
            <div>
              <div style={{ fontWeight: 700 }}>Auto-Skip Intro / Outro</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Automatically skip opening and ending segments</div>
            </div>
            <span className="toggle-switch">
              <input
                type="checkbox"
                className="toggle-input"
                checked={prefs.autoSkipIntro}
                onChange={(e) => updatePreferences({ autoSkipIntro: e.target.checked })}
              />
              <span className="toggle-track" aria-hidden="true" />
            </span>
          </label>

          <label className="setting-toggle-row">
            <div>
              <div style={{ fontWeight: 700 }}>Auto-Play Next Episode</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Advance automatically when an episode finishes</div>
            </div>
            <span className="toggle-switch">
              <input
                type="checkbox"
                className="toggle-input"
                checked={prefs.autoPlayNext}
                onChange={(e) => updatePreferences({ autoPlayNext: e.target.checked })}
              />
              <span className="toggle-track" aria-hidden="true" />
            </span>
          </label>

          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Default Video Enhancement</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Applied automatically when playback starts</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Default Video Enhancement"
              value={prefs.videoEnhanceMode}
              onChange={(val) => applyVideoPreset(val as VideoEnhancePresetId)}
              options={VIDEO_ENHANCE_PRESETS.map((p) => ({ value: p.id, label: p.title }))}
            />
          </div>

          <label className="setting-toggle-row">
            <div>
              <div style={{ fontWeight: 700 }}>Auto Crisp HD below 720p</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Sharpen low-resolution streams automatically</div>
            </div>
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

          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Default Audio Mode</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Web Audio DSP voice/loudness/bass curve</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Default Audio Mode"
              value={prefs.audioEnhanceMode}
              onChange={(val) => applyAudioPreset(val as AudioEnhancePresetId)}
              options={AUDIO_ENHANCE_PRESETS.map((p) => ({ value: p.id, label: p.title }))}
            />
          </div>

          <div className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Subtitle Style</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Appearance preset for VTT captions</div>
            </div>
            <GlassPopoverSelect
              ariaLabel="Subtitle Style"
              value={prefs.subtitlePresetId}
              onChange={(val) => updatePreferences({ subtitlePresetId: val })}
              options={SUBTITLE_STYLE_PRESETS.map((s) => ({ value: s.id, label: s.label }))}
            />
          </div>
        </div>
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          ACCOUNT &amp; CLOUD SYNC
        </div>
        <div className="surface-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem' }}>
              {cloud.uid
                ? `Signed in: ${cloud.email || cloud.googleName || 'Cloud Account'}`
                : 'Sign In to Sync Across Web & Android'}
            </div>
            <div style={{ fontSize: '0.82rem', color: cloud.errorMessage ? 'var(--accent-red)' : 'var(--text-muted)', marginTop: 4, lineHeight: 1.45 }}>
              {cloud.errorMessage || cloud.statusText}
            </div>
          </div>

          {cloud.uid ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="pill-btn active"
                disabled={cloud.syncing}
                onClick={() => void syncWithCloud()}
              >
                {cloud.syncing ? 'Syncing...' : 'Sync Now'}
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  setNameDraft(store.displayName);
                  setEditingName(true);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Customize Name &amp; Photo
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ borderColor: 'rgba(255,69,58,0.45)', color: 'var(--accent-red)' }}
                onClick={() => {
                  void signOutCloudAccount().then(() => {
                    setStatusMessage('Signed out. Your local history and lists remain saved on this device.');
                  });
                }}
              >
                Sign Out
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="pill-btn active"
                  disabled={authBusy || cloud.syncing}
                  onClick={async () => {
                    setAuthBusy(true);
                    try {
                      await signInWithGoogleAccount();
                      setStatusMessage('Signed in with Google and synced your MetaStream data.');
                    } catch {
                      // Error shown in status banner
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                >
                  {authBusy ? 'Connecting...' : 'Sign in with Google'}
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setShowEmailForm((v) => !v)}
                >
                  {showEmailForm ? 'Hide Email Form' : 'Use Email & Password'}
                </button>
              </div>

              {showEmailForm && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!emailInput.trim() || passwordInput.length < 6) {
                      setStatusMessage('Enter a valid email and a password of at least 6 characters.');
                      return;
                    }
                    setAuthBusy(true);
                    try {
                      await signInWithEmailAccount(emailInput, passwordInput);
                      setPasswordInput('');
                      setShowEmailForm(false);
                      setStatusMessage('Signed in and synced cloud data.');
                    } catch {
                      // Error surfaced via cloud.errorMessage
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}
                >
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Email address"
                    style={{
                      background: 'var(--surface-secondary)',
                      border: '1px solid var(--stroke-subtle)',
                      borderRadius: 10,
                      padding: '8px 12px',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Password (min 6 characters)"
                    style={{
                      background: 'var(--surface-secondary)',
                      border: '1px solid var(--stroke-subtle)',
                      borderRadius: 10,
                      padding: '8px 12px',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="submit" className="pill-btn active" disabled={authBusy}>
                      Sign In
                    </button>
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        if (!emailInput.trim() || passwordInput.length < 6) {
                          setStatusMessage('Enter a valid email and a password of at least 6 characters.');
                          return;
                        }
                        setAuthBusy(true);
                        try {
                          await signUpWithEmailAccount(emailInput, passwordInput, store.displayName);
                          setPasswordInput('');
                          setShowEmailForm(false);
                          setStatusMessage('Created cloud account and uploaded your current MetaStream data.');
                        } catch {
                          // Error surfaced via cloud.errorMessage
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                    >
                      Create Account
                    </button>
                  </div>
                </form>
              )}
            </>
          )}

          <div style={{ borderTop: '1px solid var(--stroke-subtle)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                ANIME TRACKERS (2-WAY LIST &amp; EPISODE SYNC)
              </div>
              <button
                type="button"
                className="pill-btn"
                style={{ padding: '3px 10px', fontSize: '0.72rem' }}
                onClick={() => {
                  setAnilistIdInput(trackers.config.anilistClientId);
                  setMalIdInput(trackers.config.malClientId);
                  setShowTrackerConfig((v) => !v);
                }}
              >
                {showTrackerConfig ? 'Hide OAuth Setup' : 'OAuth Client IDs'}
              </button>
            </div>

            {trackers.statusMessage && !trackers.errorMessage && (
              <div style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>{trackers.statusMessage}</div>
            )}
            {trackers.errorMessage && (
              <div style={{ fontSize: '0.8rem', color: 'var(--accent-red)' }}>{trackers.errorMessage}</div>
            )}

            {trackers.anilist ? (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                padding: '10px 14px',
                borderRadius: 14,
                background: 'var(--surface-secondary)',
                border: '1px solid rgba(25,198,230,0.4)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: '#1E2634',
                    color: '#3DB4F2',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 900,
                    fontSize: '0.78rem'
                  }}>
                    AL
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>AniList: {trackers.anilist.username}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Connected &amp; 2-way anime sync enabled</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="pill-btn active" disabled={trackers.syncing} onClick={() => void syncAniListLists()}>
                    Sync
                  </button>
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ borderColor: 'rgba(255,69,58,0.45)', color: 'var(--accent-red)' }}
                    onClick={() => disconnectTrackerAccount('anilist')}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={trackers.syncing}
                onClick={async () => {
                  const res = await startAniListOAuth();
                  if (res === 'missing_client') {
                    setAnilistIdInput(trackers.config.anilistClientId);
                    setMalIdInput(trackers.config.malClientId);
                    setShowTrackerConfig(true);
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: 999,
                  background: '#222428',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  cursor: 'pointer'
                }}
              >
                <span style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: '#181E2B',
                  display: 'grid',
                  placeItems: 'center',
                  fontWeight: 900,
                  fontSize: '0.8rem',
                  color: '#3DB4F2'
                }}>
                  AL
                </span>
                <span>Continue with AniList</span>
                <span aria-hidden="true" style={{ opacity: 0.85, fontSize: '1rem' }}>-&gt;</span>
              </button>
            )}

            {trackers.mal ? (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                padding: '10px 14px',
                borderRadius: 14,
                background: 'var(--surface-secondary)',
                border: '1px solid rgba(46,81,162,0.6)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: '#2E51A2',
                    color: '#FFFFFF',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 900,
                    fontSize: '0.72rem'
                  }}>
                    MAL
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>MyAnimeList: {trackers.mal.username}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Connected &amp; 2-way anime sync enabled</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="pill-btn active" disabled={trackers.syncing} onClick={() => void syncMalLists()}>
                    Sync
                  </button>
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ borderColor: 'rgba(255,69,58,0.45)', color: 'var(--accent-red)' }}
                    onClick={() => disconnectTrackerAccount('mal')}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={trackers.syncing}
                onClick={async () => {
                  const res = await startMalOAuth();
                  if (res === 'missing_client') {
                    setAnilistIdInput(trackers.config.anilistClientId);
                    setMalIdInput(trackers.config.malClientId);
                    setShowTrackerConfig(true);
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: 999,
                  background: '#222428',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  cursor: 'pointer'
                }}
              >
                <span style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: '#2E51A2',
                  display: 'grid',
                  placeItems: 'center',
                  fontWeight: 900,
                  fontSize: '0.68rem',
                  color: '#FFFFFF'
                }}>
                  MAL
                </span>
                <span>Continue with MyAnimeList</span>
                <span aria-hidden="true" style={{ opacity: 0.85, fontSize: '1rem' }}>-&gt;</span>
              </button>
            )}

            {showTrackerConfig && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveTrackerClientOverrides({
                    anilistClientId: anilistIdInput,
                    malClientId: malIdInput
                  });
                  setShowTrackerConfig(false);
                  setStatusMessage('Saved local AniList / MyAnimeList Client IDs.');
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--surface-secondary)',
                  border: '1px solid var(--stroke-subtle)'
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Set <code>anilist_client_id</code> / <code>mal_client_id</code> in Firebase Remote Config or Vercel Env Vars, or test right now by pasting them here. Redirect URIs: <code>{trackers.config.anilistRedirectUri}</code> and <code>{trackers.config.malRedirectUri}</code>.
                </div>
                <input
                  value={anilistIdInput}
                  onChange={(e) => setAnilistIdInput(e.target.value)}
                  placeholder="AniList Client ID"
                  style={{
                    background: 'var(--surface-primary)',
                    border: '1px solid var(--stroke-subtle)',
                    borderRadius: 8,
                    padding: '7px 10px',
                    color: 'var(--text-primary)'
                  }}
                />
                <input
                  value={malIdInput}
                  onChange={(e) => setMalIdInput(e.target.value)}
                  placeholder="MyAnimeList Client ID"
                  style={{
                    background: 'var(--surface-primary)',
                    border: '1px solid var(--stroke-subtle)',
                    borderRadius: 8,
                    padding: '7px 10px',
                    color: 'var(--text-primary)'
                  }}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="pill-btn active">Save Client IDs</button>
                  <button type="button" className="pill-btn" onClick={() => setShowTrackerConfig(false)}>Close</button>
                </div>
              </form>
            )}
          </div>
        </div>

        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          DEVICE DATA BACKUP
        </div>
        <div className="surface-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.84rem', lineHeight: 1.5 }}>
            On iOS Safari, adding MetaStream to your Home Screen creates an isolated app sandbox. Use Export / Import JSON to move your ID ({prefs.userId}), lists, and watch history cleanly.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button className="pill-btn active" onClick={handleDownloadBackup}>
              Export JSON Backup
            </button>
            <label className="pill-btn" style={{ cursor: 'pointer' }}>
              Import JSON Backup
              <input type="file" accept="application/json" style={{ display: 'none' }} onChange={handleImportBackup} />
            </label>
          </div>
        </div>
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          LEGAL &amp; ABOUT
        </div>
        <div className="surface-card" style={{ overflow: 'hidden' }}>
          <Link to="/legal?tab=terms" className="profile-legal-row" style={{ borderBottom: '1px solid var(--stroke-subtle)' }}>
            <div>
              <div style={{ fontWeight: 700 }}>Terms, Privacy &amp; DMCA Policy</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Non-hosting disclaimer, IP exposure notice &amp; copyright takedowns
              </div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2.2" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </Link>
          <Link to="/legal?tab=attribution" className="profile-legal-row">
            <div>
              <div style={{ fontWeight: 700 }}>About &amp; Metadata Attribution</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
                TMDB, AniList, open-source player &amp; privacy-first architecture
              </div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2.2" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </Link>
        </div>
      </section>

      <div
        style={{
          textAlign: 'center',
          fontSize: '0.74rem',
          color: 'var(--text-muted)',
          opacity: 0.72,
          padding: '8px 0 6px'
        }}
      >
        MetaStream {__APP_VERSION__}
      </div>
    </main>
  );
}
