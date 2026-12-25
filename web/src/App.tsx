import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { FloatingDock } from './components/FloatingDock';
import { CalendarPage } from './pages/CalendarPage';
import { CategoryBrowsePage } from './pages/CategoryBrowsePage';
import { DiscoverPage } from './pages/DiscoverPage';
import { LegalPage } from './pages/LegalPage';
import { MediaDetailPage } from './pages/MediaDetailPage';
import { OAuthCallbackPage } from './pages/OAuthCallbackPage';
import { ProfilePage } from './pages/ProfilePage';
import { SearchPage } from './pages/SearchPage';
import { WatchLaterPage } from './pages/WatchLaterPage';
import { WatchPage } from './pages/WatchPage';
import { initAnimeTrackerSync } from './services/animeTrackerSync';
import { initInstallPromptCapture, showLocalEpisodeNotification } from './services/installAndNotify';
import { initFirebaseSync } from './services/firebaseSync';
import { loadStoreState } from './state/store';

function AppShell() {
  const { pathname } = useLocation();
  const isWatchRoute = pathname.startsWith('/watch/');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={`app-shell ${isWatchRoute ? 'app-shell-watch' : ''}`}>
      <div key={pathname} className="tab-transition-stage">
        <Routes>
          <Route path="/" element={<DiscoverPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/browse" element={<CategoryBrowsePage />} />
          <Route path="/detail/:type/:id" element={<MediaDetailPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/watch-later" element={<WatchLaterPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<ProfilePage />} />
          <Route path="/legal" element={<LegalPage />} />
          <Route path="/oauth/:provider" element={<OAuthCallbackPage />} />
          <Route path="/watch/:type/:id" element={<WatchPage />} />
        </Routes>
      </div>
      <FloatingDock />
    </div>
  );
}

export function App() {
  useEffect(() => {
    initFirebaseSync();
    initAnimeTrackerSync();
    initInstallPromptCapture();
    const todayIso = new Date().toISOString().slice(0, 10);
    const dueReminders = loadStoreState().reminders.filter((r) => r.airDate && r.airDate.slice(0, 10) === todayIso);
    if (dueReminders.length > 0) {
      const first = dueReminders[0]!;
      showLocalEpisodeNotification(
        `${first.showTitle} releases today`,
        dueReminders.length > 1
          ? `${first.episodeName} and ${dueReminders.length - 1} more reminder(s) today`
          : first.episodeName
      );
    }
  }, []);

  return (
    <BrowserRouter>
      <AppShell />
      <Analytics />
    </BrowserRouter>
  );
}

export default App;
