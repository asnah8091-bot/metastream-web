import { useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ANIME_SERVERS,
  AUDIO_ENHANCE_PRESETS,
  CONTENT_COUNTRIES,
  CONTENT_LANGUAGES,
  STREAM_SERVERS,
  SUBTITLE_STYLE_PRESETS,
  VIDEO_ENHANCE_PRESETS,
  type AudioEnhancePresetId,
  type VideoEnhancePresetId
} from '@metaserch/shared';
import { GlassPopoverSelect } from '../components/GlassPopoverSelect';
import { SeeAllLink } from '../components/MediaRail';
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import {
  applyAudioPreset,
  applyVideoPreset,
  exportAppBackupJson,
  importAppBackupJson,
  saveStoreState,
  updatePreferences,
  useAppStore
} from '../state/store';

export function SettingsPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const p = store.preferences;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleDownloadBackup = () => {
    const json = exportAppBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `metaserch-backup-${p.userId}.json`;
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
    <>
      <header className="top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="pill-btn" onClick={() => navigate(-1)}>Back</button>
          <span className="brand-mark">Settings</span>
        </div>
        <span style={{ color: 'var(--accent-cyan)', fontWeight: 700, fontSize: '0.88rem' }}>{p.userId}</span>
      </header>

      <main className="page-container page-medium" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {statusMessage && (
          <div className="surface-card" style={{ padding: 12, borderColor: 'var(--accent-cyan)' }}>
            {statusMessage}
          </div>
        )}

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Catalog &amp; Localization</h2>
          <div className="setting-row">
            <span>Region</span>
            <GlassPopoverSelect
              ariaLabel="Region"
              columns={2}
              value={p.region}
              onChange={(val) => updatePreferences({ region: val })}
              options={CONTENT_COUNTRIES.filter((c) => c.code).map((c) => ({
                value: c.code,
                label: `${c.displayName} (${c.code})`
              }))}
            />
          </div>

          <div className="setting-row">
            <span>Default Language Rail</span>
            <GlassPopoverSelect
              ariaLabel="Default Language Rail"
              columns={2}
              value={p.contentLanguage}
              onChange={(val) => updatePreferences({ contentLanguage: val })}
              options={CONTENT_LANGUAGES.filter((l) => l.isoCode).map((l) => ({
                value: l.id,
                label: l.displayName
              }))}
            />
          </div>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Include Adult Results in Search</span>
            <input
              type="checkbox"
              checked={p.adultFilter}
              onChange={(e) => updatePreferences({ adultFilter: e.target.checked })}
            />
          </label>
        </section>

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Streaming &amp; Playback</h2>
          <div className="setting-row">
            <span>Preferred Movie/TV Server</span>
            <GlassPopoverSelect
              ariaLabel="Preferred Movie or TV Server"
              value={p.preferredServer}
              onChange={(val) => updatePreferences({ preferredServer: val })}
              options={STREAM_SERVERS.map((s) => ({ value: s.name, label: s.name }))}
            />
          </div>

          <div className="setting-row">
            <span>Preferred Anime Server</span>
            <GlassPopoverSelect
              ariaLabel="Preferred Anime Server"
              value={p.preferredAnimeServer}
              onChange={(val) => updatePreferences({ preferredAnimeServer: val })}
              options={ANIME_SERVERS.map((s) => ({ value: s.name, label: s.name }))}
            />
          </div>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Auto-Skip Intro / Outro</span>
            <input
              type="checkbox"
              checked={p.autoSkipIntro}
              onChange={(e) => updatePreferences({ autoSkipIntro: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Auto-Play Next Episode</span>
            <input
              type="checkbox"
              checked={p.autoPlayNext}
              onChange={(e) => updatePreferences({ autoPlayNext: e.target.checked })}
            />
          </label>
        </section>

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>4K Enhance, Audio &amp; Subtitles</h2>
          <div className="setting-row">
            <span>Default 4K Video Enhance</span>
            <GlassPopoverSelect
              ariaLabel="Default 4K Video Enhance"
              value={p.videoEnhanceMode}
              onChange={(val) => applyVideoPreset(val as VideoEnhancePresetId)}
              options={VIDEO_ENHANCE_PRESETS.map((preset) => ({ value: preset.id, label: preset.title }))}
            />
          </div>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Auto Crisp HD below 720p</span>
            <input
              type="checkbox"
              checked={p.autoCrispOnLowQuality}
              onChange={(e) => updatePreferences({ autoCrispOnLowQuality: e.target.checked })}
            />
          </label>

          <div className="setting-row">
            <span>Default Audio Mode</span>
            <GlassPopoverSelect
              ariaLabel="Default Audio Mode"
              value={p.audioEnhanceMode}
              onChange={(val) => applyAudioPreset(val as AudioEnhancePresetId)}
              options={AUDIO_ENHANCE_PRESETS.map((preset) => ({ value: preset.id, label: preset.title }))}
            />
          </div>

          <div className="setting-row">
            <span>Subtitle Style</span>
            <GlassPopoverSelect
              ariaLabel="Subtitle Style"
              value={p.subtitlePresetId}
              onChange={(val) => updatePreferences({ subtitlePresetId: val })}
              options={SUBTITLE_STYLE_PRESETS.map((sub) => ({ value: sub.id, label: sub.label }))}
            />
          </div>
        </section>

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Continue Watching</h2>
            <SeeAllLink to="/watch-later?tab=continue-watching" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              {store.watchHistory.length > 0
                ? `${store.watchHistory.length} in-progress ${store.watchHistory.length === 1 ? 'title' : 'titles'} saved locally`
                : 'No playback history saved yet'}
            </span>
            {store.watchHistory.length > 0 && (
              <button
                className="pill-btn"
                style={{ color: 'var(--accent-red)', borderColor: 'rgba(229, 9, 20, 0.35)' }}
                onClick={() => {
                  saveStoreState({ ...store, watchHistory: [] });
                  setStatusMessage('Cleared Continue Watching history.');
                }}
              >
                Clear History
              </button>
            )}
          </div>
        </section>

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Notifications &amp; Device Data Backup</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            On iOS Safari, adding MetaSerch to your Home Screen creates an isolated app sandbox. Use Export / Import JSON to move your ID ({p.userId}), lists, and watch history cleanly.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              className="pill-btn"
              onClick={async () => {
                const perm = await requestEpisodeNotificationPermission();
                setStatusMessage(`Browser notification permission: ${perm}`);
              }}
            >
              Enable Episode Alerts
            </button>
            <button className="pill-btn active" onClick={handleDownloadBackup}>
              Export JSON Backup
            </button>
            <label className="pill-btn" style={{ cursor: 'pointer' }}>
              Import JSON Backup
              <input type="file" accept="application/json" style={{ display: 'none' }} onChange={handleImportBackup} />
            </label>
          </div>
        </section>

        <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Legal, Privacy &amp; DMCA</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            Review third-party non-hosting disclaimers, terms of service, IP/network privacy notices, DMCA takedown procedures, and metadata attribution.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Link to="/legal?tab=disclaimer" className="pill-btn">Disclaimer</Link>
            <Link to="/legal?tab=terms" className="pill-btn">Terms of Service</Link>
            <Link to="/legal?tab=privacy" className="pill-btn">Privacy Policy</Link>
            <Link to="/legal?tab=dmca" className="pill-btn">DMCA &amp; Copyright</Link>
            <Link to="/legal?tab=attribution" className="pill-btn">Attribution</Link>
          </div>
        </section>
      </main>
    </>
  );
}
