import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MediaCard } from '../components/MediaCard';
import {
  createPlaylist,
  deletePlaylist,
  toggleFavoriteItem,
  toggleReminder,
  toggleWatchLaterItem,
  useAppStore
} from '../state/store';

type Tab = 'WATCH_LATER' | 'FAVORITES' | 'PLAYLISTS' | 'REMINDERS';

export function WatchLaterPage() {
  const store = useAppStore();
  const [tab, setTab] = useState<Tab>('WATCH_LATER');
  const [playlistName, setPlaylistName] = useState('');

  return (
    <>
      <header className="top-bar">
        <span className="brand-mark">Your Library</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className={`pill-btn ${tab === 'WATCH_LATER' ? 'active' : ''}`} onClick={() => setTab('WATCH_LATER')}>
            Watch Later ({store.watchLater.length})
          </button>
          <button className={`pill-btn ${tab === 'FAVORITES' ? 'active' : ''}`} onClick={() => setTab('FAVORITES')}>
            Favorites ({store.favorites.length})
          </button>
          <button className={`pill-btn ${tab === 'PLAYLISTS' ? 'active' : ''}`} onClick={() => setTab('PLAYLISTS')}>
            Playlists ({store.playlists.length})
          </button>
          <button className={`pill-btn ${tab === 'REMINDERS' ? 'active' : ''}`} onClick={() => setTab('REMINDERS')}>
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
