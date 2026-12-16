import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { OfflineDownloadRecord } from '@metaserch/shared';
import {
  deleteOfflineDownload,
  estimateStorageUsage,
  listOfflineDownloads
} from '../services/offlineStorage';

function formatMb(bytes: number): string {
  if (!bytes) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadsPage() {
  const [records, setRecords] = useState<OfflineDownloadRecord[]>([]);
  const [quota, setQuota] = useState<{ usageMb: number; quotaMb: number }>({ usageMb: 0, quotaMb: 0 });
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    const [list, est] = await Promise.all([listOfflineDownloads(), estimateStorageUsage()]);
    setRecords(list);
    setQuota(est);
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <>
      <header className="top-bar">
        <span className="brand-mark">Offline Downloads</span>
        <button className="pill-btn" onClick={() => void refresh()}>Refresh</button>
      </header>

      <main className="page-container page-medium">
        {quota.quotaMb > 0 && (
          <div className="surface-card" style={{ padding: 14, marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: 8 }}>
              <span>Device App Storage Used</span>
              <span style={{ color: 'var(--accent-cyan)' }}>{quota.usageMb} MB / {quota.quotaMb} MB</span>
            </div>
            <div style={{ height: 6, background: 'var(--surface-secondary)', borderRadius: 999, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.min(100, (quota.usageMb / Math.max(1, quota.quotaMb)) * 100)}%`,
                  height: '100%',
                  background: 'var(--accent-cyan)'
                }}
              />
            </div>
          </div>
        )}

        {loading && <p style={{ color: 'var(--text-muted)' }}>Checking offline vault...</p>}

        {!loading && records.length === 0 && (
          <div className="surface-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
            <p style={{ margin: '0 0 10px' }}>No offline streams saved yet.</p>
            <p style={{ margin: 0, fontSize: '0.86rem' }}>
              Open any direct HLS or MP4 video stream and click Save Offline to watch without internet.
            </p>
          </div>
        )}

        <div className="responsive-cards-grid">
          {records.map((rec) => {
            const pct = rec.segmentsTotal > 0
              ? Math.round((rec.segmentsDone / rec.segmentsTotal) * 100)
              : rec.totalBytes > 0
                ? Math.round((rec.bytesDownloaded / rec.totalBytes) * 100)
                : 0;
            const epText = rec.seasonNumber > 0 ? `S${rec.seasonNumber}:E${rec.episodeNumber}` : 'Movie';

            return (
              <div key={rec.id} className="surface-card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ width: 64, aspectRatio: '2 / 3', borderRadius: 8, overflow: 'hidden', background: 'var(--surface-secondary)', flexShrink: 0 }}>
                  {rec.posterUrl && <img src={rec.posterUrl} alt={rec.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                </div>

                <div style={{ flex: '1 1 220px' }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>{rec.title}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                    {epText} • {rec.qualityLabel} • {formatMb(rec.bytesDownloaded)} • Status: {rec.status}
                  </div>
                  {rec.status === 'FAILED' && rec.errorMessage && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--accent-red)' }}>{rec.errorMessage}</div>
                  )}
                  {rec.status === 'DOWNLOADING' && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--accent-cyan)' }}>Progress: {pct}%</div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  {rec.status === 'COMPLETED' && (
                    <Link
                      to={`/watch/${rec.tmdbId <= 0 && String(rec.mediaType).toUpperCase() === 'ANIME' ? 'anilist' : String(rec.mediaType).toLowerCase()}/${rec.tmdbId > 0 ? rec.tmdbId : rec.mediaId}?offlineId=${encodeURIComponent(rec.id)}${rec.seasonNumber > 0 ? `&season=${rec.seasonNumber}&episode=${rec.episodeNumber}` : ''}`}
                      className="pill-btn primary"
                    >
                      Play Offline
                    </Link>
                  )}
                  <button
                    className="pill-btn"
                    onClick={async () => {
                      await deleteOfflineDownload(rec.id);
                      await refresh();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </>
  );
}
