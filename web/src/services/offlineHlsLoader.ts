import Hls, {
  type HlsConfig,
  type Loader,
  type LoaderCallbacks,
  type LoaderConfiguration,
  type LoaderContext
} from 'hls.js';
import { OFFLINE_CACHE_NAME } from './offlineStorage';

const BaseHlsLoader = Hls.DefaultConfig.loader as new (config: HlsConfig) => Loader<LoaderContext>;

export class OfflineHlsLoader extends BaseHlsLoader {
  override load(
    context: LoaderContext,
    config: LoaderConfiguration,
    callbacks: LoaderCallbacks<LoaderContext>
  ): void {
    const absUrl = new URL(context.url, window.location.origin).toString();
    if (absUrl.startsWith(`${window.location.origin}/offline-stream/`)) {
      this.loadFromOfflineCache(absUrl, context, callbacks);
      return;
    }
    super.load(context, config, callbacks);
  }

  private async loadFromOfflineCache(
    url: string,
    context: LoaderContext,
    callbacks: LoaderCallbacks<LoaderContext>
  ): Promise<void> {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const cached = await cache.match(url);
      if (!cached) {
        callbacks.onError({ code: 404, text: `Offline asset not cached: ${url}` }, context, null, this.stats);
        return;
      }

      const data = context.responseType === 'arraybuffer'
        ? await cached.arrayBuffer()
        : await cached.text();
      const loadedBytes = data instanceof ArrayBuffer ? data.byteLength : data.length;
      const now = performance.now();

      this.stats.loading = { start: now, first: now, end: now };
      this.stats.loaded = loadedBytes;
      this.stats.total = loadedBytes;

      callbacks.onSuccess(
        { url, data },
        this.stats,
        context,
        null
      );
    } catch (err) {
      callbacks.onError(
        { code: 500, text: (err as Error).message || 'Offline cache read error' },
        context,
        null,
        this.stats
      );
    }
  }
}
