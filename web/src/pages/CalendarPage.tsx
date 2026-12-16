import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CalendarCategoryFilter, CalendarRow } from '@metaserch/shared';
import { apiClient } from '../services/apiClient';
import { requestEpisodeNotificationPermission } from '../services/installAndNotify';
import { toggleReminder, useAppStore } from '../state/store';

const FILTERS: Array<{ id: CalendarCategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'TV', label: 'TV Shows' },
  { id: 'ANIME', label: 'Anime' },
  { id: 'MOVIES', label: 'Movies' }
];

export function CalendarPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const [filter, setFilter] = useState<CalendarCategoryFilter>('ALL');
  const [rows, setRows] = useState<CalendarRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = (signal?: AbortSignal) => {
    setLoading(true);
    apiClient
      .getCalendar(store.preferences.region, filter, signal)
      .then((res) => {
        setRows(res.rows);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [store.preferences.region, filter]);

  return (
    <>
      <header className="top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="pill-btn" onClick={() => navigate(-1)}>Back</button>
          <span className="brand-mark">Release Calendar ({store.preferences.region})</span>
        </div>
        <button className="pill-btn" onClick={() => load()}>Refresh</button>
      </header>

      <main className="page-container page-medium">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              className={`pill-btn ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {loading && <p style={{ color: 'var(--text-muted)' }}>Loading upcoming schedule...</p>}

        {!loading && rows.length === 0 && (
          <p style={{ color: 'var(--text-muted)' }}>No upcoming releases found in this filter.</p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.map((row) => {
            if (row.kind === 'header') {
              return (
                <div
                  key={row.stableKey}
                  style={{
                    marginTop: 14,
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--stroke-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <strong style={{ color: 'var(--accent-cyan)', fontSize: '0.98rem' }}>{row.title}</strong>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{row.count} titles</span>
                </div>
              );
            }

            const entry = row.item;
            const isAniListOnly = entry.mediaItem.tmdbId <= 0 && Boolean(entry.mediaItem.aniListId);
            const targetId = entry.mediaItem.tmdbId > 0 ? entry.mediaItem.tmdbId : (entry.mediaItem.aniListId || entry.mediaItem.id);
            const typePath = isAniListOnly ? 'anilist' : String(entry.mediaItem.mediaType).toLowerCase();
            const isReminded = store.reminders.some((r) => r.id === entry.id);

            return (
              <div
                key={row.stableKey}
                className="surface-card"
                style={{
                  padding: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14
                }}
              >
                <Link to={`/detail/${typePath}/${targetId}`} state={{ mediaItem: entry.mediaItem }} style={{ display: 'block', width: 54, height: 81, borderRadius: 8, overflow: 'hidden', background: 'var(--surface-secondary)', flexShrink: 0 }}>
                  {entry.mediaItem.posterUrl && (
                    <img src={entry.mediaItem.posterUrl} alt={entry.title} referrerPolicy="no-referrer" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  )}
                </Link>
                <Link to={`/detail/${typePath}/${targetId}`} state={{ mediaItem: entry.mediaItem }} style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>{entry.title}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {entry.episodeLabel} • {entry.timeLabel} • {entry.category}
                  </div>
                </Link>
                <button
                  className={`pill-btn ${isReminded ? 'active' : ''}`}
                  onClick={async () => {
                    await requestEpisodeNotificationPermission().catch(() => undefined);
                    toggleReminder({
                      id: entry.id,
                      tmdbId: entry.mediaItem.tmdbId,
                      aniListId: entry.mediaItem.aniListId,
                      showTitle: entry.title,
                      airDate: entry.airDate,
                      season: entry.seasonNumber,
                      episode: entry.episodeNumber,
                      episodeName: entry.episodeLabel,
                      posterUrl: entry.mediaItem.posterUrl,
                      createdAt: Date.now()
                    });
                  }}
                >
                  {isReminded ? 'Reminded' : 'Remind'}
                </button>
              </div>
            );
          })}
        </div>
      </main>
    </>
  );
}
