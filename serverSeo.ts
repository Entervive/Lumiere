const SITE_ORIGIN = 'https://lumaire.entervive.pl';
const OG_IMAGE_URL = `${SITE_ORIGIN}/og-preview.jpg`;
const OG_IMAGE_WIDTH = '1376';
const OG_IMAGE_HEIGHT = '768';
const LAST_MOD = '2026-12-23';

interface RouteAlternate {
  hreflang: 'en' | 'pl' | 'x-default';
  href: string;
}

interface RouteSeoSpec {
  lang: 'en' | 'pl';
  ogLocale: 'en_US' | 'pl_PL';
  ogLocaleAlt: 'pl_PL' | 'en_US';
  title: string;
  description: string;
  canonical: string;
  robots: 'index, follow' | 'noindex, nofollow';
  alternates: RouteAlternate[];
  imageAlt: string;
  jsonLd: Record<string, unknown>;
  noscriptHeading: string;
  noscriptSummary: string;
  noscriptNote: string;
}

const HOME_FEATURE_LIST = [
  'Read-only Google Drive video folder streaming',
  'Automatic movie and TV series season grouping',
  'Cached IMDb and TVMaze posters and episode stills',
  'Live MKV remuxing and compatibility transcoding',
  'SRT and WebVTT subtitles with timing offset and styling',
  'Smart intro, recap, and credits skip prompts',
  'Synchronized Watch Together rooms with chat and reactions',
  'Chromecast and AirPlay remote casting',
  'Optional cross-device watch progress sync',
];

const HOME_SEO: RouteSeoSpec = {
  lang: 'en',
  ogLocale: 'en_US',
  ogLocaleAlt: 'pl_PL',
  title: 'Lumaire — Personal Cloud Cinema for Google Drive',
  description:
    'Stream your Google Drive movies and series in an ad-free personal cinema with automatic grouping, cached posters, MKV playback, subtitles, and Watch Together.',
  canonical: `${SITE_ORIGIN}/`,
  robots: 'index, follow',
  alternates: [
    { hreflang: 'en', href: `${SITE_ORIGIN}/` },
    { hreflang: 'pl', href: `${SITE_ORIGIN}/` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}/` },
  ],
  imageAlt: 'Lumaire — OLED-dark personal cloud cinema for streaming Google Drive videos',
  jsonLd: {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Lumaire',
        url: `${SITE_ORIGIN}/`,
        inLanguage: ['en', 'pl'],
        description:
          'Personal cloud cinema for streaming movies and TV series directly from Google Drive.',
      },
      {
        '@type': 'WebApplication',
        name: 'Lumaire',
        url: `${SITE_ORIGIN}/`,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'All',
        browserRequirements: 'Requires a modern browser with HTML5 video support.',
        inLanguage: ['en', 'pl'],
        description:
          'Stream your Google Drive movies and series in an ad-free personal cinema with automatic grouping, cached posters, MKV playback, subtitles, and Watch Together.',
        screenshot: OG_IMAGE_URL,
        license: 'https://opensource.org/licenses/MIT',
        featureList: HOME_FEATURE_LIST,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
    ],
  },
  noscriptHeading: 'Lumaire — Personal Cloud Cinema for Google Drive',
  noscriptSummary:
    'Turn your Google Drive video folders into a private, ad-free cloud cinema with automatic movie and series grouping, cached posters and episode stills, MKV compatibility playback, subtitle controls, smart skip prompts, Chromecast/AirPlay casting, and Watch Together rooms.',
  noscriptNote: 'Enable JavaScript to browse your library and stream video.',
};

const PRIVACY_EN_SEO: RouteSeoSpec = {
  lang: 'en',
  ogLocale: 'en_US',
  ogLocaleAlt: 'pl_PL',
  title: 'Privacy Policy — Lumaire Personal Cloud Cinema',
  description:
    'Learn how Lumaire handles read-only Google Drive access, optional Firebase sync, IMDb and IntroDB metadata lookups, Watch Together sessions, and data deletion.',
  canonical: `${SITE_ORIGIN}/privacy`,
  robots: 'index, follow',
  alternates: [
    { hreflang: 'en', href: `${SITE_ORIGIN}/privacy` },
    { hreflang: 'pl', href: `${SITE_ORIGIN}/polityka-prywatnosci` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}/privacy` },
  ],
  imageAlt: 'Lumaire Privacy Policy',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Privacy Policy — Lumaire',
    url: `${SITE_ORIGIN}/privacy`,
    inLanguage: 'en',
    dateModified: LAST_MOD,
    isPartOf: { '@type': 'WebSite', name: 'Lumaire', url: `${SITE_ORIGIN}/` },
    description:
      'How Lumaire handles read-only Google Drive access, optional cross-device sync, metadata lookups, and user data deletion.',
  },
  noscriptHeading: 'Privacy Policy — Lumaire',
  noscriptSummary:
    'Lumaire uses read-only Google Drive access (drive.readonly), adheres to the Google API Services User Data Policy Limited Use requirements, shows no ads or trackers, and lets you revoke access or delete synced records anytime via staszkowaleksander@gmail.com.',
  noscriptNote: 'Enable JavaScript to view the full bilingual Privacy Policy.',
};

const PRIVACY_PL_SEO: RouteSeoSpec = {
  lang: 'pl',
  ogLocale: 'pl_PL',
  ogLocaleAlt: 'en_US',
  title: 'Polityka prywatności — Lumaire',
  description:
    'Dowiedz się, jak Lumaire obsługuje dostęp tylko do odczytu do Dysku Google, opcjonalną synchronizację Firebase, metadane filmów oraz usuwanie danych użytkownika.',
  canonical: `${SITE_ORIGIN}/polityka-prywatnosci`,
  robots: 'index, follow',
  alternates: [
    { hreflang: 'en', href: `${SITE_ORIGIN}/privacy` },
    { hreflang: 'pl', href: `${SITE_ORIGIN}/polityka-prywatnosci` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}/privacy` },
  ],
  imageAlt: 'Polityka prywatności Lumaire',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Polityka prywatności — Lumaire',
    url: `${SITE_ORIGIN}/polityka-prywatnosci`,
    inLanguage: 'pl',
    dateModified: LAST_MOD,
    isPartOf: { '@type': 'WebSite', name: 'Lumaire', url: `${SITE_ORIGIN}/` },
    description:
      'Jak Lumaire obsługuje dostęp tylko do odczytu do Dysku Google, opcjonalną synchronizację w chmurze, bazy metadanych i usuwanie danych.',
  },
  noscriptHeading: 'Polityka prywatności — Lumaire',
  noscriptSummary:
    'Lumaire korzysta wyłącznie z dostępu tylko do odczytu do Dysku Google (drive.readonly), działa zgodnie z polityką Limited Use Google, nie wyświetla reklam ani trackerów i pozwala cofnąć dostęp lub usunąć dane pod adresem staszkowaleksander@gmail.com.',
  noscriptNote: 'Włącz JavaScript, aby przeczytać pełną treść Polityki prywatności.',
};

const TERMS_EN_SEO: RouteSeoSpec = {
  lang: 'en',
  ogLocale: 'en_US',
  ogLocaleAlt: 'pl_PL',
  title: 'Terms of Service — Lumaire Personal Cloud Cinema',
  description:
    'Read the Terms of Service for Lumaire, covering personal Google Drive streaming, user content responsibility, Watch Together rooms, MIT license, and warranties.',
  canonical: `${SITE_ORIGIN}/terms`,
  robots: 'index, follow',
  alternates: [
    { hreflang: 'en', href: `${SITE_ORIGIN}/terms` },
    { hreflang: 'pl', href: `${SITE_ORIGIN}/warunki-korzystania` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}/terms` },
  ],
  imageAlt: 'Lumaire Terms of Service',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Terms of Service — Lumaire',
    url: `${SITE_ORIGIN}/terms`,
    inLanguage: 'en',
    dateModified: LAST_MOD,
    isPartOf: { '@type': 'WebSite', name: 'Lumaire', url: `${SITE_ORIGIN}/` },
    description:
      'Terms governing use of the Lumaire personal cloud cinema, Google Drive connection, Watch Together rooms, and open-source software.',
  },
  noscriptHeading: 'Terms of Service — Lumaire',
  noscriptSummary:
    'Lumaire is a personal cloud media player hosted under the MIT License. Lumaire hosts no media of its own; users are responsible for media they connect or stream. Contact: staszkowaleksander@gmail.com.',
  noscriptNote: 'Enable JavaScript to view the full bilingual Terms of Service.',
};

const TERMS_PL_SEO: RouteSeoSpec = {
  lang: 'pl',
  ogLocale: 'pl_PL',
  ogLocaleAlt: 'en_US',
  title: 'Warunki korzystania z usługi — Lumaire',
  description:
    'Zapoznaj się z warunkami korzystania z aplikacji Lumaire: strumieniowanie z własnego Dysku Google, pokoje Watch Together, odpowiedzialność za treści i licencja MIT.',
  canonical: `${SITE_ORIGIN}/warunki-korzystania`,
  robots: 'index, follow',
  alternates: [
    { hreflang: 'en', href: `${SITE_ORIGIN}/terms` },
    { hreflang: 'pl', href: `${SITE_ORIGIN}/warunki-korzystania` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}/terms` },
  ],
  imageAlt: 'Warunki korzystania z usługi Lumaire',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Warunki korzystania z usługi — Lumaire',
    url: `${SITE_ORIGIN}/warunki-korzystania`,
    inLanguage: 'pl',
    dateModified: LAST_MOD,
    isPartOf: { '@type': 'WebSite', name: 'Lumaire', url: `${SITE_ORIGIN}/` },
    description:
      'Zasady korzystania z osobistego odtwarzacza Lumaire, połączenia z Dyskiem Google i pokoi Watch Together.',
  },
  noscriptHeading: 'Warunki korzystania z usługi — Lumaire',
  noscriptSummary:
    'Lumaire to osobisty odtwarzacz multimedialny w chmurze na licencji MIT. Aplikacja nie hostuje własnych filmów ani seriali — użytkownik odpowiada za podłączane materiały. Kontakt: staszkowaleksander@gmail.com.',
  noscriptNote: 'Włącz JavaScript, aby przeczytać pełną treść Warunków korzystania z usługi.',
};

const ROOM_NOINDEX_SEO: RouteSeoSpec = {
  ...HOME_SEO,
  title: 'Join Watch Together Room — Lumaire',
  description:
    'Open this private invite link to join a synchronized Watch Together screening on Lumaire.',
  robots: 'noindex, nofollow',
  canonical: `${SITE_ORIGIN}/`,
  alternates: [],
  noscriptHeading: 'Join Watch Together Room — Lumaire',
  noscriptSummary: 'This is a private, temporary Watch Together invite link on Lumaire.',
  noscriptNote: 'Enable JavaScript to join this screening room.',
};

const TV_PAIR_NOINDEX_SEO: RouteSeoSpec = {
  ...HOME_SEO,
  title: 'Sign in on TV — Lumaire',
  description:
    'Enter the code shown on your Google TV to connect your read-only Google Drive library to Lumaire.',
  robots: 'noindex, nofollow',
  canonical: `${SITE_ORIGIN}/tv`,
  alternates: [],
  noscriptHeading: 'Sign in on TV — Lumaire',
  noscriptSummary: 'Pair your Google TV or Android TV device with your Lumaire account.',
  noscriptNote: 'Enable JavaScript to approve your TV pairing code.',
};

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function resolveRouteSeo(pathname: string, hasRoomParam: boolean): RouteSeoSpec {
  if (hasRoomParam) {
    return ROOM_NOINDEX_SEO;
  }
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/tv') {
    return TV_PAIR_NOINDEX_SEO;
  }
  switch (clean) {
    case '/privacy':
    case '/privacy-policy':
      return PRIVACY_EN_SEO;
    case '/polityka-prywatnosci':
      return PRIVACY_PL_SEO;
    case '/terms':
    case '/terms-of-service':
      return TERMS_EN_SEO;
    case '/warunki-korzystania':
      return TERMS_PL_SEO;
    default:
      return HOME_SEO;
  }
}

export function renderSeoHeadBlock(spec: RouteSeoSpec): string {
  const title = escapeHtmlAttr(spec.title);
  const desc = escapeHtmlAttr(spec.description);
  const canonical = escapeHtmlAttr(spec.canonical);
  const imgAlt = escapeHtmlAttr(spec.imageAlt);
  const altLinks = spec.alternates
    .map(
      (a) =>
        `    <link rel="alternate" hreflang="${escapeHtmlAttr(a.hreflang)}" href="${escapeHtmlAttr(a.href)}" />`
    )
    .join('\n');
  const jsonLdStr = JSON.stringify(spec.jsonLd).replace(/</g, '\\u003c');

  return [
    `<title>${title}</title>`,
    `    <meta name="description" content="${desc}" />`,
    `    <meta name="robots" content="${spec.robots}" />`,
    `    <link rel="canonical" href="${canonical}" />`,
    altLinks,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="Lumaire" />`,
    `    <meta property="og:locale" content="${spec.ogLocale}" />`,
    `    <meta property="og:locale:alternate" content="${spec.ogLocaleAlt}" />`,
    `    <meta property="og:url" content="${canonical}" />`,
    `    <meta property="og:title" content="${title}" />`,
    `    <meta property="og:description" content="${desc}" />`,
    `    <meta property="og:image" content="${OG_IMAGE_URL}" />`,
    `    <meta property="og:image:type" content="image/jpeg" />`,
    `    <meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`,
    `    <meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`,
    `    <meta property="og:image:alt" content="${imgAlt}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${title}" />`,
    `    <meta name="twitter:description" content="${desc}" />`,
    `    <meta name="twitter:image" content="${OG_IMAGE_URL}" />`,
    `    <meta name="twitter:image:alt" content="${imgAlt}" />`,
    `    <script type="application/ld+json">${jsonLdStr}</script>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function renderNoscriptBlock(spec: RouteSeoSpec): string {
  const h = escapeHtmlAttr(spec.noscriptHeading);
  const s = escapeHtmlAttr(spec.noscriptSummary);
  const n = escapeHtmlAttr(spec.noscriptNote);
  return `<noscript>
      <main style="max-width:760px;margin:0 auto;padding:48px 24px;font-family:system-ui,-apple-system,sans-serif;color:#f5f5f7;background:#050505;line-height:1.6;">
        <h1>${h}</h1>
        <p>${s}</p>
        <p>${n}</p>
        <nav aria-label="Public links">
          <a href="/" style="color:#f2a93b;margin-right:16px;">Home</a>
          <a href="/privacy" style="color:#f2a93b;margin-right:16px;">Privacy Policy</a>
          <a href="/terms" style="color:#f2a93b;margin-right:16px;">Terms of Service</a>
          <a href="/polityka-prywatnosci" style="color:#f2a93b;margin-right:16px;">Polityka prywatności</a>
          <a href="/warunki-korzystania" style="color:#f2a93b;">Warunki korzystania</a>
        </nav>
      </main>
    </noscript>`;
}

export function injectRouteSeoHtml(templateHtml: string, spec: RouteSeoSpec): string {
  let out = templateHtml.replace(
    /<html\s+lang="[^"]*"/i,
    `<html lang="${spec.lang}"`
  );
  out = out.replace(
    /<!--\s*SEO:START\s*-->[\s\S]*?<!--\s*SEO:END\s*-->/,
    `<!-- SEO:START -->\n    ${renderSeoHeadBlock(spec)}\n    <!-- SEO:END -->`
  );
  out = out.replace(
    /<!--\s*NOSCRIPT:START\s*-->[\s\S]*?<!--\s*NOSCRIPT:END\s*-->/,
    `<!-- NOSCRIPT:START -->\n    ${renderNoscriptBlock(spec)}\n    <!-- NOSCRIPT:END -->`
  );
  return out;
}

export function buildRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /privacy',
    'Allow: /terms',
    'Allow: /polityka-prywatnosci',
    'Allow: /warunki-korzystania',
    'Disallow: /api/',
    'Disallow: /ws/',
    '',
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapXml(): string {
  const entries = [
    {
      loc: `${SITE_ORIGIN}/`,
      changefreq: 'weekly',
      priority: '1.0',
      alternates: [
        { hreflang: 'en', href: `${SITE_ORIGIN}/` },
        { hreflang: 'pl', href: `${SITE_ORIGIN}/` },
        { hreflang: 'x-default', href: `${SITE_ORIGIN}/` },
      ],
    },
    {
      loc: `${SITE_ORIGIN}/privacy`,
      changefreq: 'monthly',
      priority: '0.5',
      alternates: [
        { hreflang: 'en', href: `${SITE_ORIGIN}/privacy` },
        { hreflang: 'pl', href: `${SITE_ORIGIN}/polityka-prywatnosci` },
        { hreflang: 'x-default', href: `${SITE_ORIGIN}/privacy` },
      ],
    },
    {
      loc: `${SITE_ORIGIN}/polityka-prywatnosci`,
      changefreq: 'monthly',
      priority: '0.5',
      alternates: [
        { hreflang: 'en', href: `${SITE_ORIGIN}/privacy` },
        { hreflang: 'pl', href: `${SITE_ORIGIN}/polityka-prywatnosci` },
        { hreflang: 'x-default', href: `${SITE_ORIGIN}/privacy` },
      ],
    },
    {
      loc: `${SITE_ORIGIN}/terms`,
      changefreq: 'monthly',
      priority: '0.4',
      alternates: [
        { hreflang: 'en', href: `${SITE_ORIGIN}/terms` },
        { hreflang: 'pl', href: `${SITE_ORIGIN}/warunki-korzystania` },
        { hreflang: 'x-default', href: `${SITE_ORIGIN}/terms` },
      ],
    },
    {
      loc: `${SITE_ORIGIN}/warunki-korzystania`,
      changefreq: 'monthly',
      priority: '0.4',
      alternates: [
        { hreflang: 'en', href: `${SITE_ORIGIN}/terms` },
        { hreflang: 'pl', href: `${SITE_ORIGIN}/warunki-korzystania` },
        { hreflang: 'x-default', href: `${SITE_ORIGIN}/terms` },
      ],
    },
  ];

  const urlsXml = entries
    .map((entry) => {
      const altXml = entry.alternates
        .map(
          (a) =>
            `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}" />`
        )
        .join('\n');
      return `  <url>
    <loc>${entry.loc}</loc>
    <lastmod>${LAST_MOD}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
${altXml}
  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urlsXml}
</urlset>
`;
}
