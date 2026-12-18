export type LegalSectionId = 'disclaimer' | 'terms' | 'privacy' | 'dmca' | 'attribution';

export interface LegalSection {
  id: LegalSectionId;
  tabLabel: string;
  badge: string;
  title: string;
  summary: string;
  bullets: string[];
}

export const LEGAL_LAST_UPDATED = '2026-12-17';

export const LEGAL_SECTIONS: LegalSection[] = [
  {
    id: 'disclaimer',
    tabLabel: 'Disclaimer',
    badge: 'NON-HOSTING AGGREGATOR',
    title: 'Third-Party Content & Non-Hosting Disclaimer',
    summary:
      'MetaStream operates strictly as an automated client-side metadata index, search interface, and playback aggregator. MetaStream does not host, upload, store, transcode, or distribute any video or audio files on its own servers.',
    bullets: [
      'All streams, embedded players, subtitle tracks, and peer-to-peer magnet links originate from independent, unaffiliated third-party providers already publicly accessible on the internet.',
      'Like a search engine, MetaStream indexes and resolves public links in real time and exercises no editorial or infrastructure control over external media servers.',
      'External provider domains, embed mirrors, and stream availability may rotate or go offline without notice.',
      'Any legal or content-level dispute regarding specific media files hosted externally must be directed to the originating third-party hosting provider.'
    ]
  },
  {
    id: 'terms',
    tabLabel: 'Terms',
    badge: 'TERMS OF SERVICE',
    title: 'Terms of Service & Acceptable Use',
    summary:
      'By accessing or using MetaStream (Android app or Web PWA), you agree to these terms and accept sole responsibility for complying with all laws applicable in your jurisdiction.',
    bullets: [
      'Eligibility & Local Compliance: You access third-party streams, embeds, and downloads at your own discretion and risk, and are solely responsible for ensuring lawful use under local copyright and communications laws.',
      'As-Is Service: MetaStream is provided on an "as is" and "as available" basis without warranties of uptime, stream quality, subtitle accuracy, or uninterrupted availability.',
      'Acceptable Use: You agree not to automate abusive scraping, flood APIs, attempt unauthorized access to relays, or bypass security controls.',
      'Policy Updates: MetaStream may update these terms and legal disclosures as integrations and platform requirements evolve.'
    ]
  },
  {
    id: 'privacy',
    tabLabel: 'Privacy',
    badge: 'LOCAL-FIRST PRIVACY',
    title: 'Privacy Policy & Network Exposure Notice',
    summary:
      'MetaStream requires no account registration, email address, or password. Watchlists, watch history, release reminders, and preferences are stored locally on your device.',
    bullets: [
      'Zero Account Tracking & Zero Data Sales: MetaStream does not collect personal profiles or sell, rent, or trade user data to advertisers or data brokers.',
      'Local Device Storage: Your profile ID, playback progress, saved lists, and settings remain in on-device storage (Android SharedPreferences or browser LocalStorage / IndexedDB) and can be exported or cleared anytime.',
      'Third-Party IP Exposure Warning: When streaming embedded players, direct video links, or peer-to-peer torrents, your device connects directly to external third-party hosts or peers, which can observe your IP address and standard HTTP headers.',
      'Privacy Controls: Users who want to mask their IP address from external video hosts should use a trusted VPN or configure DNS-over-HTTPS / proxy options in Settings.',
      'Stateless Catalog Relay: Search and catalog lookups sent through the MetaStream relay are handled ephemerally to retrieve public metadata and subtitles without building persistent user logs.'
    ]
  },
  {
    id: 'dmca',
    tabLabel: 'DMCA',
    badge: 'COPYRIGHT & TAKEDOWNS',
    title: 'DMCA & Copyright Takedown Policy',
    summary:
      'MetaStream respects intellectual property rights and processes valid copyright takedown notices targeting indexed links or embed sources surfaced in the interface.',
    bullets: [
      'Required Notice Details: Copyright owners or authorized agents must provide identification of the copyrighted work, the specific MetaStream page or third-party embed/source URL to delist, contact details, and a good-faith statement of unauthorized use.',
      'Scope of Action: Because MetaStream does not store media files on its own infrastructure, valid takedown action consists of blacklisting or removing the offending third-party index link or provider entry from the app and web catalog.',
      'External Host Notice: Removing an indexed reference from MetaStream does not delete the underlying video file from independent third-party servers. Rights holders seeking permanent file deletion must contact the external hosting provider directly.'
    ]
  },
  {
    id: 'attribution',
    tabLabel: 'Attribution',
    badge: 'METADATA & OPEN SOURCE',
    title: 'Metadata Providers & Open-Source Attribution',
    summary:
      'Catalog artwork, synopses, episode guides, ratings, and release calendars are powered by public entertainment databases and open-source playback technologies.',
    bullets: [
      'TMDB Notice: Movie and TV show metadata, posters, and release dates are sourced from The Movie Database (TMDB) API. MetaStream uses the TMDB API but is not endorsed or certified by TMDB.',
      'AniList & Anime Timing: Anime catalog records, franchise timelines, and skip intervals integrate public AniList GraphQL and AniSkip data.',
      'Open-Source Stack: Built with Media3 ExoPlayer, libtorrent4j, ByeDPI / DoH network resilience, React, TypeScript, and Workbox PWA.'
    ]
  }
];

export function normalizeLegalTab(rawTab?: string | null): LegalSectionId | 'all' {
  const clean = (rawTab || '').trim().toLowerCase();
  if (clean === 'disclaimer' || clean === 'terms' || clean === 'privacy' || clean === 'dmca' || clean === 'attribution') {
    return clean;
  }
  return 'all';
}
