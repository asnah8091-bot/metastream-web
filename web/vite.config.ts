import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function resolveAppVersion(): string {
  let pkgVersion = '1.0.0';
  try {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string };
    if (pkg.version) pkgVersion = pkg.version;
  } catch {
    // Fallback to default version
  }
  const envSha = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').trim().slice(0, 7);
  if (envSha) return `v${pkgVersion} (${envSha})`;
  try {
    const gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (gitSha) return `v${pkgVersion} (${gitSha})`;
  } catch {
    // No git metadata available
  }
  return `v${pkgVersion}`;
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(resolveAppVersion())
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: null,
      devOptions: {
        enabled: true,
        type: 'module'
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,png,svg,webp,jpg,woff2}'],
        globIgnores: ['**/google*.html']
      },
      manifest: {
        id: '/',
        name: 'MetaStream',
        short_name: 'MetaStream',
        description: 'Discover and explore movies, TV shows, and anime with calendar schedules, watchlists, and fast search.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#060A14',
        theme_color: '#060A14',
        categories: ['entertainment', 'video'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    })
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true
      }
    }
  }
});
