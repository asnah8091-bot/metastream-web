import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import compression from 'compression';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createAniListRouter } from './anilistRouter.js';
import { createStreamRouter } from './streamRouter.js';
import { createAniSkipRouter, createSubtitlesRouter } from './subtitlesAndSkipRouter.js';
import { createTmdbBridge, createTmdbRouter } from './tmdbRouter.js';
import { createTorrentsRouter } from './torrentsRouter.js';
import { createTrackerRouter } from './trackerRouter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  const cspDirectives = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://image.tmdb.org', 'https://s4.anilist.co', 'https:'],
    mediaSrc: ["'self'", 'blob:', 'data:', 'https:'],
    connectSrc: ["'self'", 'https:', 'wss:'],
    frameSrc: ["'self'", 'https:'],
    workerSrc: ["'self'", 'blob:'],
    manifestSrc: ["'self'"]
  };
  const httpsHelmet = helmet({
    contentSecurityPolicy: { directives: cspDirectives },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  });
  const httpHelmet = helmet({
    contentSecurityPolicy: { directives: { ...cspDirectives, upgradeInsecureRequests: null } },
    strictTransportSecurity: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  });
  app.use((req, res, next) => (req.secure ? httpsHelmet : httpHelmet)(req, res, next));

  const corsOriginsRaw = process.env.CORS_ORIGINS ?? '';
  const allowedOrigins = corsOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const reqHost = req.headers.host?.toLowerCase();
    cors({
      origin: (origin, cb) => {
        if (!origin) {
          cb(null, false);
          return;
        }
        try {
          const originUrl = new URL(origin);
          if (reqHost && originUrl.host.toLowerCase() === reqHost && originUrl.protocol === `${req.protocol}:`) {
            cb(null, true);
            return;
          }
        } catch {
          // Malformed Origin
        }
        if (allowedOrigins.includes(origin)) {
          cb(null, true);
          return;
        }
        cb(null, false);
      },
      credentials: false
    })(req, res, next);
  });

  app.use(compression());

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false
  });
  app.use('/api/', apiLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'metaserch-relay',
      tmdbConfigured: Boolean(process.env.TMDB_API_KEY || process.env.TMDB_READ_TOKEN),
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/tmdb', createTmdbRouter());
  app.use('/api/anilist', createAniListRouter(createTmdbBridge()));
  app.use('/api/streams', createStreamRouter());
  app.use('/api/subtitles', createSubtitlesRouter());
  app.use('/api/aniskip', createAniSkipRouter());
  app.use('/api/torrents', createTorrentsRouter());
  app.use('/api/tracker', createTrackerRouter());

  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    app.use((req, res, next) => {
      if (
        req.path === '/' ||
        req.path === '/index.html' ||
        req.path === '/sw.js' ||
        req.path === '/manifest.webmanifest' ||
        req.path.endsWith('/sw.js')
      ) {
        res.setHeader('Cache-Control', 'no-store');
      }
      next();
    });
    app.use(express.static(webDistDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexHtml = path.join(webDistDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Web client build not found');
      }
    });
  }

  return app;
}

const entryScript = process.env.pm_exec_path || process.argv[1];
if (!process.env.VITEST && entryScript && import.meta.url === pathToFileURL(path.resolve(entryScript)).href) {
  const app = createApp();
  const port = Number(process.env.PORT ?? 8787);
  const rawHost = process.env.HOST?.trim();
  const explicitHost = rawHost && rawHost !== '0.0.0.0' ? rawHost : undefined;
  const certPath = process.env.HTTPS_CERT?.trim();
  const keyPath = process.env.HTTPS_KEY?.trim();

  const server = (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath))
    ? https.createServer({ cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }, app)
    : http.createServer(app);
  const proto = server instanceof https.Server ? 'https' : 'http';
  const logListen = () => {
    const addr = server.address();
    const bound = addr && typeof addr === 'object' ? `${addr.address}:${addr.port}` : `${explicitHost ?? '::'}:${port}`;
    console.log(`MetaSerch ${proto.toUpperCase()} server listening on ${proto}://${bound}`);
  };
  if (explicitHost) {
    server.listen(port, explicitHost, logListen);
  } else {
    server.listen(port, logListen);
  }
}
