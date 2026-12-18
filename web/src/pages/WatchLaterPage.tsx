import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MediaCard } from '../components/MediaCard';
import {
  createPlaylist,
  deletePlaylist,
  saveStoreState,
  toggleFavoriteItem,
  toggleReminder,
  toggleWatchLaterItem,
  useAppStore
} from '../state/store';

type Tab = 'WATCH_LATER' | 'CONTINUE_WATCHING' | 'FAVORITES' | 'PLAYLISTS' | 'REMINDERS';

function resolveInitialTab(rawTab: string | null): Tab {
  switch ((rawTab || '').toLowerCase()) {
    case 'continue-watching':
    case 'continue':
    case 'history':
      return 'CONTINUE_WATCHING';
    case 'favorites':
      return 'FAVORITES';
    case 'playlists':
      return 'PLAYLISTS';
    case 'reminders':
      return 'REMINDERS';
    default:
      return 'WATCH_LATER';
  }
}

export function WatchLaterPage() {
  const store = useAppStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => resolveInitialTab(searchParams.get('tab')));
  const [playlistName, setPlaylistName] = useState('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab) {
      setTab(resolveInitialTab(paramTab));
    }
  }, [searchParams]);

  const selectTab = (next: Tab) => {
    setTab(next);
    const slug = next === 'CONTINUE_WATCHING'
      ? 'continue-watching'
      : next === 'FAVORITES'
        ? 'favorites'
        : next === 'PLAYLISTS'
          ? 'playlists'
          : next === 'REMINDERS'
            ? 'reminders'
            : '';
    if (slug) {
      setSearchParams({ tab: slug }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <>
      <header className="top-bar">
        <span className="brand-mark">Your Library</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className={`pill-btn ${tab === 'WATCH_LATER' ? 'active' : ''}`} onClick={() => selectTab('WATCH_LATER')}>
            Watch Later ({store.watchLater.length})
          </button>
          <button className={`pill-btn ${tab === 'CONTINUE_WATCHING' ? 'active' : ''}`} onClick={() => selectTab('CONTINUE_WATCHING')}>
            Continue Watching ({store.watchHistory.length})
          </button>
          <button className={`pill-btn ${tab === 'FAVORITES' ? 'active' : ''}`} onClick={() => selectTab('FAVORITES')}>
            Favorites ({store.favorites.length})
          </button>
          <button className={`pill-btn ${tab === 'PLAYLISTS' ? 'active' : ''}`} onClick={() => selectTab('PLAYLISTS')}>
            Playlists ({store.playlists.length})
          </button>
          <button className={`pill-btn ${tab === 'REMINDERS' ? 'active' : ''}`} onClick={() => selectTab('REMINDERS')}>
            Reminders ({store.reminders.length})
          </button>
        </div>
      </header>

      <main className="page-container">
        {tab === 'WATCH_LATER' && (
          store.watchLater.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No saved items in Watch Later yet.</p>
          ) : (
            <div className="media-grid">
              {store.watchLater.map((item) => (
                <div key={`${item.mediaType}-${item.tmdbId || item.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <MediaCard item={item} />
                  <button className="pill-btn" style={{ justifyContent: 'center', fontSize: '0.75rem' }} onClick={() => toggleWatchLaterItem(item)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'CONTINUE_WATCHING' && (
          store.watchHistory.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No playback history recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  {store.watchHistory.length} {store.watchHistory.length === 1 ? 'title' : 'titles'} in progress
                </span>
                <button
                  className="pill-btn"
                  style={{ color: 'var(--accent-red)', borderColor: 'rgba(229, 9, 20, 0.35)' }}
                  onClick={() => saveStoreState({ ...store, watchHistory: [] })}
                >
                  Clear All
                </button>
              </div>
              <div className="continue-grid">
                {store.watchHistory.map((h) => {
                  const isAniOnly = h.tmdbId <= 0 && Boolean(h.aniListId);
                  const navId = isAniOnly ? h.aniListId! : h.tmdbId || h.mediaId;
                  const navType = isAniOnly ? 'anilist' : String(h.mediaType).toLowerCase();
                  const pct = h.durationMs > 0 ? Math.round((h.positionMs / h.durationMs) * 100) : 0;
                  const watchHref = `/watch/${navType}/${navId}${h.seasonNumber > 0 ? `?season=${h.seasonNumber}&episode=${h.episodeNumber}` : ''}`;

                  return (
                    <div key={`${h.mediaId}-${h.seasonNumber}-${h.episodeNumber}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Link to={watchHref} className="continue-card continue-card-grid">
                        <img src={h.backdropUrl || h.posterUrl} alt={h.title} loading="lazy" />
                        <div className="continue-play-center">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="#ffffff">
                            <polygon points="8,5 19,12 8,19" />
                          </svg>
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
                      <button
                        className="pill-btn"
                        style={{ justifyContent: 'center', fontSize: '0.75rem' }}
                        onClick={() =>
                          saveStoreState({
                            ...store,
                            watchHistory: store.watchHistory.filter(
                              (entry) => !(entry.mediaId === h.mediaId && entry.seasonNumber === h.seasonNumber && entry.episodeNumber === h.episodeNumber)
                            )
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        )}

        {tab === 'FAVORITES' && (
          store.favorites.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No favorites marked yet.</p>
          ) : (
            <div className="media-grid">
              {store.favorites.map((item) => (
                <div key={`${item.mediaType}-${item.tmdbId || item.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <MediaCard item={item} />
                  <button className="pill-btn" style={{ justifyContent: 'center', fontSize: '0.75rem' }} onClick={() => toggleFavoriteItem(item)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'PLAYLISTS' && (
          <div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createPlaylist(playlistName);
                setPlaylistName('');
              }}
              style={{ display: 'flex', gap: 10, marginBottom: 20 }}
            >
              <input
                type="text"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--stroke-subtle)',
                  background: 'var(--surface-midnight)'
                }}
              />
              <button type="submit" className="pill-btn primary">Create Playlist</button>
            </form>

            {store.playlists.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No playlists created yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {store.playlists.map((pl) => (
                  <div key={pl.id} className="surface-card" style={{ padding: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <strong>{pl.name} ({pl.items.length})</strong>
                      <button className="pill-btn" onClick={() => deletePlaylist(pl.id)}>Delete</button>
                    </div>
                    {pl.items.length > 0 && (
                      <div className="rail-scroll">
                        {pl.items.map((item) => (
                          <MediaCard key={`${pl.id}-${item.tmdbId || item.id}`} item={item} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'REMINDERS' && (
          store.reminders.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>
              No release reminders set. Open <Link to="/calendar" style={{ color: 'var(--accent-cyan)' }}>Release Calendar</Link> to add one.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {store.reminders.map((rem) => (
                <div key={rem.id} className="surface-card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{rem.showTitle}</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      {rem.episodeName} • {rem.airDate || 'Upcoming'}
                    </div>
                  </div>
                  <button className="pill-btn" onClick={() => toggleReminder(rem)}>Remove</button>
                </div>
              ))}
            </div>
          )
        )}
      </main>
    </>
  );
}
