import { useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import {
  applyAudioPreset,
  applyVideoPreset,
  exportAppBackupJson,
  importAppBackupJson,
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
          <label className="setting-row">
            <span>Region</span>
            <select
              className="pill-btn"
              value={p.region}
              onChange={(e) => updatePreferences({ region: e.target.value })}
            >
              {CONTENT_COUNTRIES.filter((c) => c.code).map((c) => (
                <option key={c.id} value={c.code} style={{ background: '#101B2E' }}>{c.displayName} ({c.code})</option>
              ))}
            </select>
          </label>

          <label className="setting-row">
            <span>Default Language Rail</span>
            <select
              className="pill-btn"
              value={p.contentLanguage}
              onChange={(e) => updatePreferences({ contentLanguage: e.target.value })}
            >
              {CONTENT_LANGUAGES.filter((l) => l.isoCode).map((l) => (
                <option key={l.id} value={l.id} style={{ background: '#101B2E' }}>{l.displayName}</option>
              ))}
            </select>
          </label>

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
          <label className="setting-row">
            <span>Preferred Movie/TV Server</span>
            <select
              className="pill-btn"
              value={p.preferredServer}
              onChange={(e) => updatePreferences({ preferredServer: e.target.value })}
            >
              {STREAM_SERVERS.map((s) => (
                <option key={s.name} value={s.name} style={{ background: '#101B2E' }}>{s.name}</option>
              ))}
            </select>
          </label>

          <label className="setting-row">
            <span>Preferred Anime Server</span>
            <select
              className="pill-btn"
              value={p.preferredAnimeServer}
              onChange={(e) => updatePreferences({ preferredAnimeServer: e.target.value })}
            >
              {ANIME_SERVERS.map((s) => (
                <option key={s.name} value={s.name} style={{ background: '#101B2E' }}>{s.name}</option>
              ))}
            </select>
          </label>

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
          <label className="setting-row">
            <span>Default 4K Video Enhance</span>
            <select
              className="pill-btn"
              value={p.videoEnhanceMode}
              onChange={(e) => applyVideoPreset(e.target.value as VideoEnhancePresetId)}
            >
              {VIDEO_ENHANCE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id} style={{ background: '#101B2E' }}>{preset.title}</option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Auto Crisp HD below 720p</span>
            <input
              type="checkbox"
              checked={p.autoCrispOnLowQuality}
              onChange={(e) => updatePreferences({ autoCrispOnLowQuality: e.target.checked })}
            />
          </label>

          <label className="setting-row">
            <span>Default Audio Mode</span>
            <select
              className="pill-btn"
              value={p.audioEnhanceMode}
              onChange={(e) => applyAudioPreset(e.target.value as AudioEnhancePresetId)}
            >
              {AUDIO_ENHANCE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id} style={{ background: '#101B2E' }}>{preset.title}</option>
              ))}
            </select>
          </label>

          <label className="setting-row">
            <span>Subtitle Style</span>
            <select
              className="pill-btn"
              value={p.subtitlePresetId}
              onChange={(e) => updatePreferences({ subtitlePresetId: e.target.value })}
            >
              {SUBTITLE_STYLE_PRESETS.map((sub) => (
                <option key={sub.id} value={sub.id} style={{ background: '#101B2E' }}>{sub.label}</option>
              ))}
            </select>
          </label>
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
      </main>
    </>
  );
}
