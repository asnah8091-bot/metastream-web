import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  completeAniListToken,
  completeMalAuthorizationCode,
  parseAniListFragmentToken
} from '../services/animeTrackerSync';

function extractOpenerTargetOrigin(stateStr: string): string {
  if (stateStr.startsWith('web:')) {
    const candidate = stateStr.slice(4).split('|')[0] ?? '';
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall through
    }
  }
  return '*';
}

export function OAuthCallbackPage() {
  const { provider } = useParams<{ provider: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('Completing sign-in...');

  useEffect(() => {
    let active = true;
    const run = async () => {
      const normalizedProvider = (provider ?? '').toLowerCase();

      if (normalizedProvider === 'anilist') {
        const parsed = parseAniListFragmentToken(window.location.hash);
        if (!parsed) {
          if (active) setStatus('AniList did not return an authorization token.');
          return;
        }
        if (parsed.state.startsWith('android')) {
          window.location.replace(`metastream://auth/anilist${window.location.hash}`);
          return;
        }
        if (window.opener) {
          const targetOrigin = extractOpenerTargetOrigin(parsed.state);
          window.opener.postMessage(
            {
              type: 'metastream_oauth',
              provider: 'anilist',
              accessToken: parsed.accessToken,
              expiresInSec: parsed.expiresInSec,
              state: parsed.state
            },
            targetOrigin
          );
          window.close();
          if (active) setStatus('AniList connected. You can close this window.');
          return;
        }
        await completeAniListToken(parsed.accessToken, parsed.expiresInSec);
        if (active) navigate('/profile', { replace: true });
        return;
      }

      if (normalizedProvider === 'mal') {
        const code = (searchParams.get('code') ?? '').trim();
        const state = (searchParams.get('state') ?? '').trim();
        const err = (searchParams.get('error') ?? '').trim();
        if (err) {
          if (active) setStatus(`MyAnimeList authorization failed: ${err}`);
          return;
        }
        if (!code) {
          if (active) setStatus('MyAnimeList did not return an authorization code.');
          return;
        }
        if (state.startsWith('android')) {
          window.location.replace(
            `metastream://auth/mal?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`
          );
          return;
        }
        if (window.opener) {
          const targetOrigin = extractOpenerTargetOrigin(state);
          window.opener.postMessage(
            {
              type: 'metastream_oauth',
              provider: 'mal',
              code,
              state
            },
            targetOrigin
          );
          window.close();
          if (active) setStatus('MyAnimeList connected. You can close this window.');
          return;
        }
        await completeMalAuthorizationCode(code, state);
        if (active) navigate('/profile', { replace: true });
        return;
      }

      if (active) setStatus('Unknown sign-in provider.');
    };

    void run().catch((err) => {
      if (active) setStatus(err instanceof Error ? err.message : 'OAuth completion failed.');
    });
    return () => {
      active = false;
    };
  }, [provider, searchParams, navigate]);

  return (
    <main className="page-container page-medium" style={{ paddingTop: 'calc(48px + var(--safe-top))', textAlign: 'center' }}>
      <section className="surface-card" style={{ padding: 24, maxWidth: 460, margin: '0 auto' }}>
        <h2 style={{ margin: '0 0 8px' }}>Account Sign-In</h2>
        <p style={{ margin: '0 0 16px', color: 'var(--text-muted)' }}>{status}</p>
        <button className="pill-btn active" onClick={() => navigate('/profile', { replace: true })}>
          Return to Profile
        </button>
      </section>
    </main>
  );
}
