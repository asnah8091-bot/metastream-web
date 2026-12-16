import { Router } from 'express';
import * as cheerio from 'cheerio';
import {
  computeTorrentHealth,
  getTorrentQualityLabel,
  type TorrentCategory,
  type TorrentItem
} from '@metaserch/shared';
import { fetchResilientText } from './resilientFetch.js';

const TRACKERS = '&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.openbittorrent.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

function extractHash(magnet: string): string {
  const m = /btih:([a-zA-Z0-9]{32,40})/i.exec(magnet);
  return m?.[1]?.toLowerCase() ?? '';
}

async function queryYts(query: string, category: TorrentCategory): Promise<TorrentItem[]> {
  if (category !== 'ALL' && category !== 'MOVIE') return [];
  const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&sort_by=seeds&limit=20`;
  const res = await fetchResilientText(url, { timeoutMs: 6500, headers: { 'user-agent': BROWSER_UA } });
  if (!res.ok) return [];
  const data = JSON.parse(res.body) as {
    data?: {
      movies?: Array<{
        title_long?: string;
        title?: string;
        torrents?: Array<{
          quality?: string;
          type?: string;
          hash?: string;
          seeds?: number;
          peers?: number;
          size?: string;
          size_bytes?: number;
          date_uploaded?: string;
        }>;
      }>;
    };
  };
  const items: TorrentItem[] = [];
  for (const movie of data.data?.movies ?? []) {
    const baseTitle = movie.title_long ?? movie.title ?? 'Movie';
    for (const t of movie.torrents ?? []) {
      const hash = t.hash?.toLowerCase();
      if (!hash) continue;
      const quality = t.quality ?? '1080p';
      const fullTitle = `${baseTitle} [${quality}] [${t.type ?? 'WEB'}]`;
      items.push({
        id: `yts_${hash}`,
        title: fullTitle,
        magnetUri: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(fullTitle)}${TRACKERS}`,
        infoHash: hash,
        size: t.size ?? formatBytes(t.size_bytes ?? 0),
        sizeBytes: t.size_bytes ?? 0,
        seeders: t.seeds ?? 0,
        leechers: t.peers ?? 0,
        provider: 'YTS',
        category: 'MOVIE',
        uploadDate: t.date_uploaded,
        qualityTag: getTorrentQualityLabel(fullTitle, quality)
      });
    }
  }
  return items;
}

async function queryPirateBay(query: string, category: TorrentCategory): Promise<TorrentItem[]> {
  const catCode = category === 'ALL' ? '0' : '200';
  const url = `https://apibay.org/q.php?q=${encodeURIComponent(query)}&cat=${catCode}`;
  const res = await fetchResilientText(url, { timeoutMs: 6500, headers: { 'user-agent': BROWSER_UA } });
  if (!res.ok) return [];
  const arr = JSON.parse(res.body) as Array<{
    name?: string;
    info_hash?: string;
    seeders?: string;
    leechers?: string;
    size?: string;
    added?: string;
  }>;
  const items: TorrentItem[] = [];
  for (const row of arr) {
    if (!row.name || row.name === 'No results returned' || !row.info_hash) continue;
    const hash = row.info_hash.toLowerCase();
    const sizeBytes = Number(row.size ?? 0) || 0;
    const seeders = Number(row.seeders ?? 0) || 0;
    const leechers = Number(row.leechers ?? 0) || 0;
    items.push({
      id: `tpb_${hash}`,
      title: row.name,
      magnetUri: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(row.name)}${TRACKERS}`,
      infoHash: hash,
      size: formatBytes(sizeBytes),
      sizeBytes,
      seeders,
      leechers,
      provider: 'ThePirateBay',
      category: category === 'ALL' ? 'MOVIE' : category,
      qualityTag: getTorrentQualityLabel(row.name)
    });
  }
  return items;
}

async function queryAnimeTosho(query: string, category: TorrentCategory): Promise<TorrentItem[]> {
  if (category !== 'ALL' && category !== 'ANIME') return [];
  const url = `https://feed.animetosho.org/json?q=${encodeURIComponent(query)}&order=seeders_desc`;
  const res = await fetchResilientText(url, { timeoutMs: 6500, headers: { 'user-agent': BROWSER_UA } });
  if (!res.ok) return [];
  const arr = JSON.parse(res.body) as Array<{
    title?: string;
    magnet_uri?: string;
    info_hash?: string;
    seeders?: number;
    leechers?: number;
    total_size?: number;
  }>;
  const items: TorrentItem[] = [];
  for (const row of arr) {
    if (!row.title || !row.magnet_uri || !/^magnet:\?/i.test(row.magnet_uri.trim())) continue;
    const hash = (row.info_hash ?? extractHash(row.magnet_uri)).toLowerCase();
    if (!hash) continue;
    const sizeBytes = row.total_size ?? 0;
    items.push({
      id: `atosho_${hash}`,
      title: row.title,
      magnetUri: row.magnet_uri,
      infoHash: hash,
      size: formatBytes(sizeBytes),
      sizeBytes,
      seeders: row.seeders ?? 0,
      leechers: row.leechers ?? 0,
      provider: 'AnimeTosho',
      category: 'ANIME',
      qualityTag: getTorrentQualityLabel(row.title)
    });
  }
  return items;
}

async function queryNyaa(query: string, category: TorrentCategory): Promise<TorrentItem[]> {
  if (category !== 'ALL' && category !== 'ANIME') return [];
  const url = `https://nyaa.si/?f=0&c=0_0&q=${encodeURIComponent(query)}&s=seeders&o=desc`;
  const res = await fetchResilientText(url, { timeoutMs: 6500, headers: { 'user-agent': BROWSER_UA } });
  if (!res.ok) return [];
  const $ = cheerio.load(res.body);
  const items: TorrentItem[] = [];
  $('table.torrent-list tbody tr').each((_i, el) => {
    const title = $(el).find('td[colspan="2"] a:not(.comments)').last().text().trim();
    const magnet = $(el).find('td.text-center a[href^="magnet:"]').first().attr('href');
    if (!title || !magnet) return;
    const size = $(el).find('td.text-center:nth-child(4)').text().trim() || 'Unknown';
    const seeders = Number($(el).find('td.text-center:nth-child(6)').text().trim()) || 0;
    const leechers = Number($(el).find('td.text-center:nth-child(7)').text().trim()) || 0;
    const hash = extractHash(magnet);
    if (!hash) return;
    items.push({
      id: `nyaa_${hash}`,
      title,
      magnetUri: magnet,
      infoHash: hash,
      size,
      sizeBytes: 0,
      seeders,
      leechers,
      provider: 'Nyaa',
      category: 'ANIME',
      qualityTag: getTorrentQualityLabel(title)
    });
  });
  return items;
}

export function createTorrentsRouter(): Router {
  const router = Router();

  router.get('/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const category = (String(req.query.category ?? 'ALL').toUpperCase()) as TorrentCategory;
    if (!q) {
      res.json({ items: [] });
      return;
    }

    const settled = await Promise.allSettled([
      queryYts(q, category),
      queryPirateBay(q, category),
      queryAnimeTosho(q, category),
      queryNyaa(q, category)
    ]);

    const merged = new Map<string, TorrentItem & { health: ReturnType<typeof computeTorrentHealth> }>();
    for (const outcome of settled) {
      if (outcome.status !== 'fulfilled') continue;
      for (const item of outcome.value) {
        const key = item.infoHash || item.id;
        const prev = merged.get(key);
        if (!prev || item.seeders > prev.seeders) {
          merged.set(key, {
            ...item,
            health: computeTorrentHealth(item.seeders, item.leechers)
          });
        }
      }
    }

    const sorted = [...merged.values()].sort((a, b) => b.seeders - a.seeders);
    res.json({ items: sorted });
  });

  return router;
}
