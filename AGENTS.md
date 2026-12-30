# Project Rules & Guidelines

## Local-Only Until User Says Publish (Web + App)
1. **Default on every Web change**: Run `npm test && npm run build` and keep only the **local** server updated on `PORT=8787` (`HOST=0.0.0.0`, `http://localhost:8787` and Wi-Fi LAN URL) so the user can test locally first.
2. **Do NOT publish automatically**: Never bump `web/package.json`, push to `origin main`, or deploy to Vercel (`https://metastream-web.vercel.app`) until the user explicitly asks to publish.
3. **When the user explicitly asks to publish**: Verify `npm test && npm run build`, update `RELEASES.md` and `web/package.json`, commit clean source files only (never `.env`, `server/.env`, `node_modules/`, or `dist/`), push to `origin main`, and verify `https://metastream-web.vercel.app/api/health` returns `ok`.
4. **Zero Emojis**: Strictly zero emojis anywhere in code, comments, commit messages, or responses.
