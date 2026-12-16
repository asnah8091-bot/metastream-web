import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AUDIO_ENHANCE_PRESETS,
  SUBTITLE_STYLE_PRESETS,
  VIDEO_ENHANCE_PRESETS,
  type AudioEnhancePresetId,
  type VideoEnhancePresetId
} from '@metaserch/shared';
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import {
  applyAudioPreset,
  applyVideoPreset,
  saveStoreState,
  setDisplayName,
  updatePreferences,
  useAppStore
} from '../state/store';

export function ProfilePage() {
  const store = useAppStore();
  const prefs = store.preferences;
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(store.displayName);
  const [copiedId, setCopiedId] = useState(false);

  const initials = store.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'MS';

  const savedTotal = store.watchLater.length + store.favorites.length;

  return (
    <main className="page-container page-medium" style={{ paddingTop: 'calc(18px + var(--safe-top))' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 900 }}>Profile</h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Your profile ID, watch history, reminders &amp; playback controls
          </div>
        </div>
        <Link to="/settings" className="pill-btn">Full Settings</Link>
      </div>

      <section className="surface-card" style={{ padding: 18, marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div
            style={{
              width: 62,
              height: 62,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #FF1F2E 0%, #8B5CF6 100%)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '1.35rem',
              fontWeight: 900,
              color: '#ffffff',
              flexShrink: 0
            }}
          >
            {initials}
          </div>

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

      {store.watchHistory.length > 0 && (
        <section className="rail-section">
          <div className="rail-header">
            <div className="rail-title-block">
              <span className="section-accent-bar" />
              <h2 className="rail-title">Continue Watching</h2>
            </div>
            <button
              className="see-all-link"
              style={{ color: 'var(--accent-red)' }}
              onClick={() => saveStoreState({ ...store, watchHistory: [] })}
            >
              Clear
            </button>
          </div>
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
        </section>
      )}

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
            <button className="pill-btn" onClick={() => void requestEpisodeNotificationPermission()}>
              Enable Alerts
            </button>
          </div>
        </div>
      </section>

      <section className="rail-section">
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--accent-cyan)', letterSpacing: '0.08em', marginBottom: 8 }}>
          PLAYER SETTINGS
        </div>
        <div className="surface-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Default Video Enhancement</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Applied automatically when playback starts</div>
            </div>
            <select
              className="pill-btn"
              value={prefs.videoEnhanceMode}
              onChange={(e) => applyVideoPreset(e.target.value as VideoEnhancePresetId)}
            >
              {VIDEO_ENHANCE_PRESETS.map((p) => (
                <option key={p.id} value={p.id} style={{ background: '#101B2E' }}>{p.title}</option>
              ))}
            </select>
          </label>

          <label className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Default Audio Mode</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Web Audio DSP voice/loudness/bass curve</div>
            </div>
            <select
              className="pill-btn"
              value={prefs.audioEnhanceMode}
              onChange={(e) => applyAudioPreset(e.target.value as AudioEnhancePresetId)}
            >
              {AUDIO_ENHANCE_PRESETS.map((p) => (
                <option key={p.id} value={p.id} style={{ background: '#101B2E' }}>{p.title}</option>
              ))}
            </select>
          </label>

          <label className="setting-row">
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontWeight: 700 }}>Subtitle Style</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Appearance preset for VTT captions</div>
            </div>
            <select
              className="pill-btn"
              value={prefs.subtitlePresetId}
              onChange={(e) => updatePreferences({ subtitlePresetId: e.target.value })}
            >
              {SUBTITLE_STYLE_PRESETS.map((s) => (
                <option key={s.id} value={s.id} style={{ background: '#101B2E' }}>{s.label}</option>
              ))}
            </select>
          </label>
        </div>
      </section>
    </main>
  );
}
