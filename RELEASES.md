# MetaStream Web Release History

Check the bottom of **Profile** inside the live site (`MetaStream vX.Y.Z (<commit>)`) to see which version is currently running.

## Releases (Newest First)

| Version | Commit | Date (IST) | What Changed |
| --- | --- | --- | --- |
| `v1.0.31` | *(this commit)* | 2027-01-02 | Hide `Dubbed (English)`, `English (DUB)`, and `(Dub)` servers when an anime is confirmed Sub-only (`hasDub = false`, showing `Sub only` badge and keeping Dub visible when unknown); add `1337embed` subtitles tip in the player `Subtitles` tab; put all 3 no-ad / popup-blocked servers first for Movies and TV (`1337embed` -> `VidSrc PM` -> `SmashyStream`), keeping `1337embed (AniList)` #1 for Anime; disable viewport resolution capping and start direct HLS streams on the highest available quality level. Matches Android `v1.0.31`. |
| `v1.0.30` | `393e978` | 2026-12-31 | Add **1337embed** (`1337embed.wtf`) as #1 default ad-free, sandbox-safe server for Movies, TV (`/embed/series/...`), and Anime (Sub & Dub) with `accent=19c6e6`, `next`, `anigato-embed` progress events, and one-time default migration; remove dead/bad-ad servers (`AnimeEmbed`, `Anixo Sora/Zexy/Poko` Sub+Dub, `MegaPlay` Sub+Dub, and `2Embed`); align built-in Web player controls and glass pills 1-to-1 with Android ExoPlayer (red/gray buffer seek bar, `40px` dark-glass circular controls, 5 Android outline icons, `Autoplay` & `Auto-Next` pills, `0.25x-2x` speed); add `No Ads` / `No Popups` / `May Show Ad` badges, `TRY QUALITY / AUDIO` smart shortcuts with one-tap `Back to <previous>` button, mobile/tablet top-bar overlap fix, and KeepFast `autoplay`/`autonext` URL params; clean up unused CSS rules. |
| `v1.0.28` | `036a50a` | 2026-12-29 | Reorder anime servers so AniPM (AniList) plays first, followed by AniPM (MAL), VidRift, AnimeEmbed, Anixo, and MegaPlay; migrate default Web anime server from Anixo Sora to AniPM (AniList); check availability for the selected episode; add 48-hour per-title dead-server skipping; and add lightweight non-blocking NO STREAM badges on anime cards via `/api/anilist/availability/batch` matching Android `v1.0.28`. |
| `v1.0.27` | `7ae7449` | 2026-12-27 | Add multi-signal anime availability check (`/api/anilist/availability` using AniPM `beta-server`, `malId`, `api.ani.zip`, TMDB, and VidRift status) with soft `"No Stream Yet"` UX and `SUB • DUB` / `SUB ONLY` badges, fix doubled `OVA: ... OVA` labels, and fix `"1 episode"` singular grammar. |
| `v1.0.27` (prev) | `48ab58e` | 2026-12-27 | Enrich anime episode metadata (title, overview, air date, runtime) and episode thumbnails exclusively from `api.ani.zip/mappings` (numeric episodes plus parent-TV `S*` special fallback), and default unknown `OVA`/`SPECIAL` episode counts to `1` across both timeline and episode builders. |
| `v1.0.26` | `b1301e8` | 2026-12-27 | Enable selective popup-blocking iframe `sandbox` (`allow-scripts allow-same-origin allow-forms allow-presentation`, omitting `allow-popups` and `allow-top-navigation`) on verified sandbox-compatible Web servers (`vidsrc.pm` / `vidprime.top`, `smashystream.com` / `anyembed.xyz`, `2embed.cc` / `2embed.skin`) while keeping anti-sandbox servers (`vidlink.pro`, `vidsrc.su`, `anixo.buzz`, `embed.vidrift.net`, `keepfast.st`, etc.) working unsandboxed; attach AniPM publishable key (`pk_live_...`) to all 4 AniPM anime embeds matching Android `v1.0.26`. |
| `v1.0.25` | `c81907b` | 2026-12-27 | Add **VidRift (`embed.vidrift.net`)** directly for Movies, TV shows, and Anime (Sub & Dub via AniList ID with TMDB TV fallback), handle `vidrift:*` `postMessage` playback confirmation and `vidrift:wont-play` failover, and use `strict-origin-when-cross-origin` referrer policy for VidRift iframes matching Android `v1.0.25`. |
| `v1.0.24` | *(this commit)* | 2026-12-26 | Align Web version to `v1.0.24` with Android `v1.0.24` live-device playback fixes (Web `WatchPage.tsx` already preserves manual server pins without auto-bouncing and waits `8.5s` before showing a non-destructive Next Server hint). |
| `v1.0.23` | *(this commit)* | 2026-12-26 | Fix seek/fast-forward rebuffer stalls and premature playback fallback: tune `hls.js` forward/back buffers and retries, recover fatal network/media errors in-place before falling back to embed, and clear buffering cleanly on `seeked`, matching Android `v1.0.23`. |
| `v1.0.22` | `c3e8376` | 2026-12-26 | Add **AniPM (`ani.pm` / `anipm.pk`)** anime-only servers using both **AniList** and **MyAnimeList** ID libraries (`AniPM (AniList)`, `AniPM (MAL)`, plus Dub variants), add `{aniListId}` fallback support in `buildServerUrl`, and confirm `ani.pm` `postMessage` playback events + `screen-wake-lock` iframe permission matching Android `v1.0.22`. |
| `v1.0.21` | `f79e0fe` | 2026-12-25 | Hide **Vivarium** (`manualOnly`) from the top player bar dropdown/subtitle, Settings Preferred Server list, Auto routing, and auto-failover so it stays selectable inside the player **Servers** menu only, matching Android `v1.0.21`. |
| `v1.0.20` | `4018878` | 2026-12-25 | Add **Continue with AniList** and **Continue with MyAnimeList** OAuth sign-in, two-way list and episode progress sync (`/api/tracker/*`, `/oauth/:provider`), Remote Config / env Client ID resolution, and tracker username + avatar choices in Edit Profile matching Android `v1.0.20`. |
| `v1.0.19` | *(this commit)* | 2026-12-25 | Add Firebase Authentication (Google Sign-In + Email/Password) and Cloud Firestore cross-platform sync (history, watched status, watchlist, favorites, reminders, profile name/avatar); replace 2-letter avatar badges with 12 illustrated Anime, Movies, and TV Shows character/poster avatars plus Google photo support and recommended names in Edit Profile. |
| `v1.0.18` | *(this commit)* | 2026-12-24 | Remove the `See All` option from **TOP 10 on MetaStream** and align Web & Android version numbers to `v1.0.18`. |
| `v1.0.17` | `61efaec` | 2026-12-24 | Revert `v1.0.16` end-of-rail See More handoff animation, restoring Discovery rails to the clean `v1.0.15` state (keeping HeroCarousel optimizations). |
| `v1.0.16` | `11b0c0e` | 2026-12-24 | Add animated end-of-rail **See More** card across all Discovery rails (TOP 10, Browse by Provider, Browse by Language, etc.) with smooth handoff animation from the top `See All` link. |
| `v1.0.15` | `16084ce` | 2026-12-24 | Smooth and optimize HeroCarousel sliding: zero-re-render ref-based drag, adjacent backdrop/logo preloading (`decoding="async"`, `fetchPriority="high"`), GPU-only hover/slide transitions, and `prefers-reduced-motion` support. |
| `v1.0.14` | `ef0741a` | 2026-12-24 | Add recommended profile names and curated Anime, Movies, and TV Shows profile avatar picker in Profile matching Android `v1.0.12`. |
| `v1.0.13` | `e6af7c2` | 2026-12-24 | Fix mid-playback embed failover guard, add `/api/subtitles/search` (OpenSubtitles v3 + TMDB fallback + signed `.vtt` proxy), always expose Subtitles tab with online search + `.VTT` download, and add full subtitle customization (color, background, position, edge/bold, extended sync offset). |
| `v1.0.12` | `cf7b0ad` | 2026-12-19 | Add Vercel Web Analytics (`@vercel/analytics/react`) in `App.tsx` and exclude `/_vercel/` from SPA/SW rewrites. |
| `v1.0.11` | `0cb3169` | 2026-12-19 | Lock Back button to the exact same top-left coordinates (`top: 10px + safe-top`, `left: 16px`, full-width) across Detail, Browse, Calendar, Watch Later, Settings, and Legal pages. |
| `v1.0.10` | `59aa49f` | 2026-12-19 | Add `Provider` and `Language` dropdown filter pills on Movies and TV Shows browse pages matching Android `v1.0.4`. |
| `v1.0.9` | `86da3d9` | 2026-12-19 | Scale up dropdown pills (`.glass-pill-trigger`) and `See All` / `Notify All` links (`.see-all-link`) on large desktop screens (`>= 900px`). |
| `v1.0.8` | `8ef9e5f` | 2026-12-19 | Swap `Notify Me` and Season dropdown pill positions on TV/Anime detail page matching Android `v1.0.3`. |
| `v1.0.7` | `b573e8d` | 2026-12-19 | Add real multi-size `favicon.ico` + `icon-48.png` for Google Search, expand anime genres to all 33 requested genres, and add a `Hide CAM` filter pill on Movies browse. |
| `v1.0.6` | `caee8be` | 2026-12-19 | Fix hero banner black-tile dropouts & scroll-up shift (remove `contain`/`backface-visibility` GPU overflow, switch `86dvh` -> stable `82svh`, cap `ProgressiveBlur` DOM layers to 3); add animated skeleton shimmer to `MediaCard` poster loads/fallbacks and Movies grid pagination. |
| `v1.0.5` | `93a1a44` | 2026-12-19 | Fix scroll-up-to-top lag on Discover/Hero: GPU-cache `ProgressiveBlur` layers (`contain: layout paint`, `translate3d`, `backface-visibility: hidden`), reduce heavy `backdrop-filter` blur radii (`28-34px` -> `12-14px`) on sticky/fixed glass bars, and promote fixed bars to compositor layers. |
| `v1.0.4` | `083b8ce` | 2026-12-19 | Mobile UI/UX optimizations: fix Search category tabs wrapping on phones, reset scroll to top on SPA navigation, deepen Detail sticky top bar scrim, expand hero progress dot & pill tap targets, and enlarge TV episode play button hit area. |
| `v1.0.3` | `000fdac` | 2026-12-19 | Rename web manifest from `MetaSerch` to `MetaStream`, add `WebSite` JSON-LD structured data, `og:site_name`, and `<noscript>` brand summary for search engines. |
| `v1.0.2` | `871e381` | 2026-12-19 | Add Google Search Console verification (`google9ede811428b9d62a.html`), `robots.txt`, `sitemap.xml`, SEO meta tags, and exclude them from SPA rewrites. |
| `v1.0.1` | `5bf6e64` | 2026-12-19 | Show live build version (`MetaStream vX.Y.Z (<commit>)`) at the bottom of Profile and add `RELEASES.md` rollback log. |
| `v1.0.0` | `579403d` | 2026-12-19 | First live free Vercel production deploy (`api/index.mjs`, `vercel.json`). |
| `pre-vercel` | `f02d4e9` | 2026-12-19 | Full Web UI/UX parity, fixed Back button, Search autofocus, KeepFast server, system volume + keyboard focus fix, legal pages, Dockerfile + `render.yaml`. |
| `initial` | `90dd203` | 2026-12-16 | Initial MetaSerch monorepo (`shared`, `server`, `web`). |

## How to Roll Back

### Option 1: Instant Rollback on Vercel (~5 seconds)
1. Open **Vercel Dashboard** -> **`metastream-web`** -> **`Deployments`**.
2. Match the **Commit** hash from the table above (e.g. `579403d`).
3. Click **`...`** -> **`Promote to Production`** (or **`Rollback`**).

### Option 2: Permanent Git Undo
```bash
cd "/Applications/new/antigravity/metaSerch"
git revert <BAD_COMMIT_HASH>
git push origin main
```
Vercel automatically rebuilds and restores the previous working version.
