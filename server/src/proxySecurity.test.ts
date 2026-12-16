import { describe, expect, it } from 'vitest';
import {
  assertSafeIpAddress,
  isAllowedProxyMimeType,
  isPublicIpAddress,
  parseSafeExternalUrl,
  shouldStripAuthOnRedirect,
  signProxyParams,
  verifyProxyParams
} from './ssrfGuard.js';

describe('server SSRF and proxy security hardening', () => {
  it('blocks loopback, private, link-local, metadata, ULA, and transition IPv6 addresses', () => {
    const blockedIps = [
      '127.0.0.1',
      '127.255.255.254',
      '10.0.0.1',
      '172.16.0.5',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456:789a::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '64:ff9b::169.254.169.254',
      '2002:7f00:0001::1'
    ];
    for (const ip of blockedIps) {
      expect(isPublicIpAddress(ip), `Expected blocked IP: ${ip}`).toBe(false);
      expect(() => assertSafeIpAddress(ip)).toThrow();
    }

    const publicIps = ['8.8.8.8', '1.1.1.1', '151.101.1.69', '2606:4700:4700::1111'];
    for (const ip of publicIps) {
      expect(isPublicIpAddress(ip), `Expected public IP: ${ip}`).toBe(true);
      expect(() => assertSafeIpAddress(ip)).not.toThrow();
    }
  });

  it('rejects non-http schemes, embedded credentials, and localhost URLs', () => {
    expect(() => parseSafeExternalUrl('file:///etc/passwd')).toThrow();
    expect(() => parseSafeExternalUrl('ftp://example.com/a')).toThrow();
    expect(() => parseSafeExternalUrl('https://user:pass@example.com/a')).toThrow();
    expect(() => parseSafeExternalUrl('http://localhost:8787/api/health')).toThrow();
    expect(() => parseSafeExternalUrl('http://127.0.0.1/secret')).toThrow();
    expect(() => parseSafeExternalUrl('http://[::ffff:127.0.0.1]/secret')).toThrow();
    expect(() => parseSafeExternalUrl('http://metadata.google.internal/computeMetadata')).toThrow();

    expect(() => parseSafeExternalUrl('http://localhost./api/health')).toThrow();
    expect(() => parseSafeExternalUrl('http://metadata.google.internal./x')).toThrow();

    const ok = parseSafeExternalUrl('https://cdn.example.com/stream/index.m3u8');
    expect(ok.hostname).toBe('cdn.example.com');
  });

  it('strips sensitive auth headers and cookies across eTLD+1 changes and https->http downgrades', () => {
    expect(shouldStripAuthOnRedirect('https://a.example.com/1', 'https://b.example.com/2')).toBe(false);
    expect(shouldStripAuthOnRedirect('https://a.example.com/1', 'http://a.example.com/2')).toBe(true);
    expect(shouldStripAuthOnRedirect('https://a.example.com/1', 'https://evil.org/2')).toBe(true);
    expect(shouldStripAuthOnRedirect('https://a.co.uk/1', 'https://b.co.uk/2')).toBe(true);
  });

  it('validates HMAC signatures with scope and expiration enforcement', () => {
    const url = 'https://sub.example.com/en.srt';
    const ref = 'https://anixo.buzz/';
    const futureExp = String(Date.now() + 60_000);
    const sig = signProxyParams({ scope: 'subtitles', url, ref, exp: futureExp }, 'test-secret-key-32-chars-long-123');
    expect(verifyProxyParams({ scope: 'subtitles', url, ref, exp: futureExp }, sig, 'test-secret-key-32-chars-long-123')).toBe(true);
    expect(verifyProxyParams({ scope: 'proxy', url, ref, exp: futureExp }, sig, 'test-secret-key-32-chars-long-123')).toBe(false);
    const pastExp = String(Date.now() - 1000);
    const expiredSig = signProxyParams({ scope: 'subtitles', url, ref, exp: pastExp }, 'test-secret-key-32-chars-long-123');
    expect(verifyProxyParams({ scope: 'subtitles', url, ref, exp: pastExp }, expiredSig, 'test-secret-key-32-chars-long-123')).toBe(false);
    expect(verifyProxyParams({ scope: 'subtitles', url: 'https://evil.com/x', ref, exp: futureExp }, sig, 'test-secret-key-32-chars-long-123')).toBe(false);
    expect(verifyProxyParams({ scope: 'subtitles', url, ref, exp: futureExp }, '0000', 'test-secret-key-32-chars-long-123')).toBe(false);
  });

  it('allows media/playlist/subtitle MIME types and rejects active HTML/SVG documents', () => {
    expect(isAllowedProxyMimeType('application/vnd.apple.mpegurl')).toBe(true);
    expect(isAllowedProxyMimeType('video/mp4')).toBe(true);
    expect(isAllowedProxyMimeType('video/MP2T')).toBe(true);
    expect(isAllowedProxyMimeType('application/octet-stream')).toBe(true);
    expect(isAllowedProxyMimeType('text/html; charset=utf-8')).toBe(false);
    expect(isAllowedProxyMimeType('image/svg+xml')).toBe(false);
    expect(isAllowedProxyMimeType('application/javascript')).toBe(false);
  });
});
