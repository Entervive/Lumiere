import { useEffect, useState } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';

export type LegalDoc = 'privacy' | 'terms';
export type LegalLang = 'en' | 'pl';

interface LegalPageProps {
  doc: LegalDoc;
  initialLang?: LegalLang;
  onNavigateDoc: (doc: LegalDoc, lang?: LegalLang) => void;
  onBack: () => void;
}

const CONTACT_EMAIL = 'staszkowaleksander@gmail.com';
const SITE_URL = 'https://lumaire.entervive.pl';
const UPDATED_DATE_EN = 'December 23, 2026';
const UPDATED_DATE_PL = '23 grudnia 2026 r.';

interface Section {
  heading: string;
  body: string[];
  bullets?: string[];
}

const PRIVACY_EN: Section[] = [
  {
    heading: '1. Overview',
    body: [
      'Lumaire (“we”, “the app”) is a personal cloud media player and library organizer available at lumaire.entervive.pl. This Privacy Policy explains what information Lumaire accesses, how it is used, where it is stored, and the choices you have.',
      'We do not sell your personal information, serve ads, or use third-party advertising trackers.',
    ],
  },
  {
    heading: '2. Information We Access & Google Drive Permissions',
    body: [
      'When you sign in with Google, Lumaire requests read-only Google Drive access (drive.readonly) along with basic Google account identity (name, email address, and profile identifier).',
    ],
    bullets: [
      'We only list and stream video files and matching sidecar subtitle files (.srt, .vtt) from the folders you choose.',
      'Access is strictly read-only — Lumaire never modifies, renames, moves, shares, or deletes files in your Google Drive.',
      'Google Drive OAuth access tokens remain in memory only in your browser and inside short-lived, revocable server streaming sessions. They are never saved to localStorage, cookies, URLs, or Firestore.',
      'Watch Together guests and users opening local files or direct URLs do not need to sign in with Google.',
    ],
  },
  {
    heading: '3. Google API Services User Data Policy (Limited Use)',
    body: [
      'Lumaire’s use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.',
      'Data retrieved from Google Drive is used solely to organize and stream your own media library back to you (and to temporary Watch Together rooms or casting devices that you explicitly initiate). It is never used for advertising, profiling, or training AI/ML models.',
    ],
  },
  {
    heading: '4. Cross-Device Sync (Firebase) & Local Storage',
    body: [
      'To keep your library fast and optionally synced across devices, Lumaire stores non-media metadata in two places:',
    ],
    bullets: [
      'Browser localStorage: caches your folder index, parsed movie/series metadata, watch progress, collections, playback preferences, and artwork matches on this device.',
      'Firebase Authentication & Cloud Firestore (optional sync): when you sign in and cloud sync is enabled, Lumaire stores only your owner-scoped records — watch progress and resume timestamps, watched episodes, custom collections, Dimension tags, IMDb artwork matches, connected Drive folder IDs, and playback settings (including subtitle/audio styling and auto-skip toggles). Your video files and Google Drive tokens are never stored in Firestore.',
      'You can pause cloud sync at any time inside Folders & Settings.',
    ],
  },
  {
    heading: '5. External Metadata & Skip Timestamp Services',
    body: [
      'To display posters, widescreen banners, synopses, episode stills, and optional intro/recap/credits skip prompts, Lumaire’s server queries third-party services:',
    ],
    bullets: [
      'IMDb, TVMaze, and Wikimedia/Wikipedia receive only cleaned title names, release years, or IMDb IDs — never your email, account ID, or Drive tokens.',
      'IntroDB (api.introdb.app) and TheIntroDB (api.theintrodb.org) receive only the IMDb ID and season/episode numbers to look up verified intro, recap, outro, and post-credits timestamps.',
      'Fetched artwork and segment responses are cached temporarily on the server to minimize outbound requests and improve loading speed.',
    ],
  },
  {
    heading: '6. Watch Together Rooms & Remote Casting (Chromecast / AirPlay)',
    body: [
      'When you start a Watch Together room or cast to a TV, Lumaire generates a temporary, random, revocable token granting playback access solely to the selected video and its sidecar subtitles.',
    ],
    bullets: [
      'Cast grants and room sessions expire automatically and are revoked as soon as you stop casting or close the room.',
      'In-room chat messages and floating reactions exist in server memory only while the room is active and are discarded when the room ends.',
    ],
  },
  {
    heading: '7. Data Security',
    body: [
      'All connections use HTTPS/TLS encryption. Firestore security rules enforce strict per-user ownership and schema validation so only your authenticated account can read or write your synced records. Server-side caches are confined to dedicated directories, and streaming endpoints require valid session or revocable cast/room tokens.',
    ],
  },
  {
    heading: '8. Retention, Your Rights & Data Deletion',
    body: [
      'You stay in full control of your data at all times:',
    ],
    bullets: [
      'Clear watch history or disconnect Drive folders anytime from Folders & Settings.',
      'Pause cloud sync or delete collections directly inside the app.',
      'Revoke Lumaire’s Google Drive access at any time from your Google Account permissions page (https://myaccount.google.com/permissions).',
      'To request deletion of your Firebase Authentication account and all synced Cloud Firestore records, email us at ' + CONTACT_EMAIL + ' from your signed-in Google account address. We will process deletion requests promptly.',
    ],
  },
  {
    heading: '9. Children’s Privacy',
    body: [
      'Lumaire is not directed to children under 13 (or the minimum digital consent age in your jurisdiction), and we do not knowingly collect personal information from children.',
    ],
  },
  {
    heading: '10. Changes & Contact',
    body: [
      'We may update this Privacy Policy as features evolve. Material changes will be reflected by updating the date at the top of this page.',
      `If you have questions about this Privacy Policy or your data, contact the operator at ${CONTACT_EMAIL}.`,
    ],
  },
];

const PRIVACY_PL: Section[] = [
  {
    heading: '1. Informacje ogólne',
    body: [
      'Lumaire („my”, „aplikacja”) to osobisty odtwarzacz multimedialny w chmurze i organizer biblioteki dostępny pod adresem lumaire.entervive.pl. Niniejsza Polityka prywatności wyjaśnia, do jakich danych aplikacja uzyskuje dostęp, w jaki sposób je wykorzystuje, gdzie są przechowywane oraz jakie prawa przysługują użytkownikowi.',
      'Nie sprzedajemy danych osobowych, nie wyświetlamy reklam i nie korzystamy z zewnętrznych trackerów reklamowych.',
    ],
  },
  {
    heading: '2. Zakres danych i uprawnienia Dysku Google',
    body: [
      'Po zalogowaniu przez Google aplikacja Lumaire prosi wyłącznie o dostęp w trybie tylko do odczytu do Dysku Google (drive.readonly) oraz podstawowe dane identyfikacyjne konta Google (imię i nazwisko, adres e-mail oraz identyfikator profilu).',
    ],
    bullets: [
      'Wyświetlamy i strumieniujemy wyłącznie pliki wideo oraz towarzyszące napisy (.srt, .vtt) z folderów wybranych przez użytkownika.',
      'Dostęp ma charakter wyłącznie do odczytu — Lumaire nigdy nie modyfikuje, nie zmienia nazw, nie przenosi, nie udostępnia ani nie usuwa plików na Dysku Google.',
      'Tokeny dostępu OAuth Dysku Google są przechowywane wyłącznie w pamięci przeglądarki oraz w krótkotrwałych, odwoływalnych sesjach strumieniowania na serwerze. Nigdy nie są zapisywane w localStorage, plikach cookie, adresach URL ani w bazie Firestore.',
      'Goście dołączający do pokoju Watch Together oraz osoby odtwarzające pliki lokalne lub bezpośrednie linki nie muszą się logować przez Google.',
    ],
  },
  {
    heading: '3. Zgodność z polityką danych użytkownika usług API Google (Limited Use)',
    body: [
      'Wykorzystanie i przekazywanie innym aplikacjom informacji otrzymanych z interfejsów API Google przez Lumaire odbywa się zgodnie z zasadami Google API Services User Data Policy, w tym z wymogami Limited Use (ograniczonego użycia).',
      'Dane pobierane z Dysku Google służą wyłącznie do organizacji i strumieniowania Twojej własnej biblioteki multimediów (oraz do tymczasowych pokoi Watch Together lub urządzeń castingowych uruchomionych bezpośrednio przez Ciebie). Nigdy nie są używane do reklam, profilowania ani trenowania modeli AI/ML.',
    ],
  },
  {
    heading: '4. Synchronizacja między urządzeniami (Firebase) i pamięć lokalna',
    body: [
      'Aby zapewnić szybkie działanie biblioteki oraz opcjonalną synchronizację między urządzeniami, Lumaire zapisuje wyłącznie metadane (bez plików wideo) w dwóch miejscach:',
    ],
    bullets: [
      'Lokalna pamięć przeglądarki (localStorage): przechowuje indeks wybranych folderów, sparsowane informacje o filmach i serialach, postęp oglądania, kolekcje, preferencje odtwarzacza oraz dopasowania okładek na danym urządzeniu.',
      'Firebase Authentication i Cloud Firestore (opcjonalna synchronizacja): po zalogowaniu i włączeniu synchronizacji w chmurze zapisywane są wyłącznie dane przypisane do Twojego konta — postęp oglądania, obejrzane odcinki, własne kolekcje, filtry Dimensions, dopasowania okładek IMDb, identyfikatory połączonych folderów oraz ustawienia odtwarzacza (napisy, dźwięk, auto-skip). Pliki wideo i tokeny Dysku Google nigdy nie trafiają do Firestore.',
      'Synchronizację w chmurze można w każdej chwili wstrzymać w zakładce Folders & Settings.',
    ],
  },
  {
    heading: '5. Zewnętrzne bazy metadanych i znaczników czasu (Skip Intro)',
    body: [
      'Aby wyświetlać plakaty, szerokie banery, opisy, kadry z odcinków oraz opcjonalne przyciski pomijania intro/podsumowań/napisów końcowych, serwer aplikacji odpytuje zewnętrzne usługi:',
    ],
    bullets: [
      'IMDb, TVMaze oraz Wikimedia/Wikipedia otrzymują wyłącznie oczyszczony tytuł, rok produkcji lub identyfikator IMDb — nigdy adres e-mail, identyfikator konta ani tokeny Dysku Google.',
      'IntroDB (api.introdb.app) oraz TheIntroDB (api.theintrodb.org) otrzymują wyłącznie identyfikator IMDb oraz numer sezonu i odcinka w celu pobrania zweryfikowanych znaczników intro, recap, outro i scen po napisach.',
      'Pobrane grafiki i znaczniki są tymczasowo buforowane (cache) na serwerze w celu przyspieszenia działania i ograniczenia liczby zapytań.',
    ],
  },
  {
    heading: '6. Pokoje Watch Together i przesyłanie na TV (Chromecast / AirPlay)',
    body: [
      'Podczas uruchamiania pokoju Watch Together lub przesyłania obrazu na telewizor Lumaire generuje tymczasowy, losowy i odwoływalny token dający dostęp wyłącznie do wybranego pliku wideo oraz jego napisów.',
    ],
    bullets: [
      'Uprawnienia do castingowania i pokoje wygasają automatycznie oraz są natychmiast unieważniane po zakończeniu odtwarzania lub zamknięciu pokoju.',
      'Wiadomości czatu i reakcje w pokoju Watch Together istnieją wyłącznie w pamięci serwera na czas trwania sesji i są usuwane po jej zakończeniu.',
    ],
  },
  {
    heading: '7. Bezpieczeństwo danych',
    body: [
      'Wszystkie połączenia są szyfrowane przez HTTPS/TLS. Reguły bezpieczeństwa Firestore wymuszają ścisłą weryfikację właściciela i schematu danych, dzięki czemu wyłącznie Twoje uwierzytelnione konto może odczytywać i zapisywać swoje zsynchronizowane dane. Pliki cache na serwerze są odizolowane w dedykowanych katalogach, a dostęp do strumieniowania wymaga ważnej sesji lub tokena.',
    ],
  },
  {
    heading: '8. Przechowywanie, prawa użytkownika i usuwanie danych',
    body: [
      'Użytkownik zachowuje pełną kontrolę nad swoimi danymi:',
    ],
    bullets: [
      'Historię oglądania można wyczyścić, a foldery Dysku odłączyć w dowolnym momencie w zakładce Folders & Settings.',
      'Synchronizację w chmurze można wstrzymać, a kolekcje usuwać bezpośrednio w aplikacji.',
      'Dostęp aplikacji Lumaire do Dysku Google można w każdej chwili cofnąć w ustawieniach konta Google: https://myaccount.google.com/permissions.',
      'Aby usunąć konto Firebase Authentication oraz wszystkie zsynchronizowane rekordy w Cloud Firestore, wyślij wiadomość na adres ' + CONTACT_EMAIL + ' z adresu e-mail powiązanego z kontem.',
    ],
  },
  {
    heading: '9. Ochrona prywatności dzieci',
    body: [
      'Aplikacja Lumaire nie jest przeznaczona dla osób poniżej 13. roku życia (lub minimalnego wieku wymaganego przez lokalne przepisy do wyrażenia zgody cyfrowej) i nie zbieramy świadomie danych osobowych dzieci.',
    ],
  },
  {
    heading: '10. Zmiany i kontakt',
    body: [
      'Niniejsza Polityka prywatności może być aktualizowana wraz z rozwojem aplikacji. Aktualna data obowiązywania jest zawsze podana na górze tej strony.',
      `W sprawach dotyczących prywatności i przetwarzania danych prosimy o kontakt pod adresem ${CONTACT_EMAIL}.`,
    ],
  },
];

const TERMS_EN: Section[] = [
  {
    heading: '1. Acceptance of Terms',
    body: [
      'By accessing or using Lumaire at lumaire.entervive.pl, you agree to these Terms of Service. If you do not agree with these terms, please do not use the service.',
    ],
  },
  {
    heading: '2. Description of the Service',
    body: [
      'Lumaire is a personal cloud media player and library organizer that lets you browse, organize, and play video files stored in your own Google Drive, direct media URLs, HLS streams, or local files on your device.',
      'Lumaire does not host, upload, index, distribute, or provide any movies, television series, or copyrighted media content of its own.',
    ],
  },
  {
    heading: '3. Your Content & Copyright Responsibility',
    body: [
      'You are solely responsible for all media files, subtitle files, URLs, and folders you connect or stream through Lumaire.',
    ],
    bullets: [
      'Only connect or share content that you own or have legal permission to access and view.',
      'When hosting a Watch Together room or casting to a display, you confirm that you have the right to share that playback session with your invited viewers.',
      'Lumaire respects intellectual property rights. If you believe any misuse is occurring involving the service, contact ' + CONTACT_EMAIL + '.',
    ],
  },
  {
    heading: '4. Google Account & Connected Services',
    body: [
      'Using Google Drive features requires a Google account and grants Lumaire read-only access solely to the files you choose to sync. You may revoke access at any time through your Google Account settings. Your use of Google Drive and Firebase remains subject to Google’s own terms of service.',
    ],
  },
  {
    heading: '5. Acceptable Use',
    body: [
      'You agree not to:',
    ],
    bullets: [
      'Use Lumaire for unlawful distribution, public broadcasting, or copyright infringement.',
      'Attempt to bypass authentication, probe other users’ data, abuse streaming/transcoding relay capacity, or disrupt the service.',
      'Send abusive, harassing, or illegal content through Watch Together room chat.',
    ],
  },
  {
    heading: '6. Third-Party Services & Metadata',
    body: [
      'Lumaire integrates with optional third-party services including Google Drive, Firebase, IMDb, TVMaze, Wikipedia, IntroDB, and TheIntroDB. We do not control the availability, accuracy, or content of third-party metadata or timestamps, and skip markers are provided as a best-effort convenience only.',
    ],
  },
  {
    heading: '7. License & Open Source',
    body: [
      'Lumaire’s source code is distributed under the MIT License unless otherwise noted. Trademarks, posters, backdrops, and media metadata remain the property of their respective owners.',
    ],
  },
  {
    heading: '8. Disclaimer of Warranties & Limitation of Liability',
    body: [
      'Lumaire is provided “as is” and “as available” without warranties of any kind, whether express or implied, including uninterrupted availability, codec compatibility, or error-free operation.',
      'To the maximum extent permitted by applicable law, the operator of Lumaire shall not be liable for any indirect, incidental, or consequential damages resulting from your use of or inability to use the service.',
    ],
  },
  {
    heading: '9. Changes & Termination',
    body: [
      'We may modify or discontinue features, or update these Terms from time to time. Continued use of Lumaire after changes are posted constitutes acceptance of the revised Terms. We may suspend access if necessary to protect the service or comply with applicable law.',
    ],
  },
  {
    heading: '10. Contact',
    body: [
      `Questions regarding these Terms of Service can be sent to ${CONTACT_EMAIL}.`,
    ],
  },
];

const TERMS_PL: Section[] = [
  {
    heading: '1. Akceptacja warunków',
    body: [
      'Korzystając z serwisu Lumaire pod adresem lumaire.entervive.pl, akceptujesz niniejsze Warunki korzystania z usługi. Jeśli nie zgadzasz się z tymi postanowieniami, prosimy o niekorzystanie z aplikacji.',
    ],
  },
  {
    heading: '2. Opis usługi',
    body: [
      'Lumaire to osobisty odtwarzacz multimedialny w chmurze i organizer biblioteki, który umożliwia przeglądanie, porządkowanie i odtwarzanie plików wideo przechowywanych na własnym Dysku Google, pod bezpośrednimi adresami URL, w strumieniach HLS lub lokalnie na urządzeniu.',
      'Lumaire nie hostuje, nie przechowuje, nie udostępnia ani nie dostarcza żadnych własnych filmów, seriali ani innych treści chronionych prawem autorskim.',
    ],
  },
  {
    heading: '3. Treści użytkownika i prawa autorskie',
    body: [
      'Wyłączną odpowiedzialność za wszystkie pliki wideo, napisy, adresy URL oraz foldery podłączone lub odtwarzane w Lumaire ponosi użytkownik.',
    ],
    bullets: [
      'Podłączaj i odtwarzaj wyłącznie materiały, do których posiadasz prawa lub legalną zgodę na dostęp.',
      'Tworząc pokój Watch Together lub przesyłając obraz na telewizor, potwierdzasz, że masz prawo udostępnić sesję odtwarzania zaproszonym osobom.',
      'W przypadku zgłoszeń dotyczących nadużyć prosimy o kontakt na adres ' + CONTACT_EMAIL + '.',
    ],
  },
  {
    heading: '4. Konto Google i usługi powiązane',
    body: [
      'Funkcje Dysku Google wymagają konta Google i udzielenia uprawnień wyłącznie do odczytu dla wybranych folderów. Dostęp można cofnąć w każdej chwili w ustawieniach konta Google. Korzystanie z Dysku Google i Firebase podlega również warunkom firmy Google.',
    ],
  },
  {
    heading: '5. Dozwolone korzystanie',
    body: [
      'Użytkownik zobowiązuje się, że nie będzie:',
    ],
    bullets: [
      'Wykorzystywać Lumaire do bezprawnego rozpowszechniania, publicznego nadawania ani naruszania praw autorskich.',
      'Podejmować prób obejścia uwierzytelniania, uzyskiwania dostępu do danych innych użytkowników, nadużywania zasobów strumieniowania/transkodowania ani zakłócania działania usługi.',
      'Wysyłać treści obraźliwych, nękających ani niezgodnych z prawem na czacie w pokojach Watch Together.',
    ],
  },
  {
    heading: '6. Usługi firm trzecich i metadane',
    body: [
      'Lumaire integruje się z opcjonalnymi usługami zewnętrznymi, takimi jak Google Drive, Firebase, IMDb, TVMaze, Wikipedia, IntroDB oraz TheIntroDB. Nie odpowiadamy za dostępność, dokładność ani zawartość zewnętrznych metadanych i znaczników czasu (Skip Intro).',
    ],
  },
  {
    heading: '7. Licencja i otwarte oprogramowanie',
    body: [
      'Kod źródłowy aplikacji Lumaire jest udostępniany na licencji MIT, chyba że wskazano inaczej. Znaki towarowe, plakaty, tła oraz opisy filmów pozostają własnością ich odpowiednich właścicieli.',
    ],
  },
  {
    heading: '8. Wyłączenie gwarancji i ograniczenie odpowiedzialności',
    body: [
      'Usługa Lumaire jest udostępniana w stanie „takim, w jakim jest” („as is”), bez jakichkolwiek gwarancji — wyraźnych lub dorozumianych — dotyczących ciągłości działania, kompatybilności kodeków czy braku błędów.',
      'W najszerszym zakresie dozwolonym przez obowiązujące prawo operator Lumaire nie ponosi odpowiedzialności za jakiekolwiek szkody pośrednie, przypadkowe lub następcze wynikające z korzystania z usługi lub braku możliwości jej użycia.',
    ],
  },
  {
    heading: '9. Zmiany i zakończenie świadczenia usługi',
    body: [
      'Zastrzegamy sobie prawo do modyfikowania funkcji lub aktualizacji niniejszych Warunków. Dalsze korzystanie z Lumaire po opublikowaniu zmian oznacza ich akceptację. Możemy zawiesić dostęp, jeśli jest to konieczne do ochrony usługi lub zgodności z prawem.',
    ],
  },
  {
    heading: '10. Kontakt',
    body: [
      `Pytania dotyczące niniejszych Warunków korzystania z usługi można kierować na adres ${CONTACT_EMAIL}.`,
    ],
  },
];

export function LegalPage({
  doc,
  initialLang = 'en',
  onNavigateDoc,
  onBack,
}: LegalPageProps) {
  const [lang, setLang] = useState<LegalLang>(initialLang);

  useEffect(() => {
    setLang(initialLang);
  }, [initialLang, doc]);

  useEffect(() => {
    const isPrivacy = doc === 'privacy';
    const title = isPrivacy
      ? lang === 'pl'
        ? 'Polityka prywatności — Lumaire'
        : 'Privacy Policy — Lumaire Personal Cloud Cinema'
      : lang === 'pl'
      ? 'Warunki korzystania z usługi — Lumaire'
      : 'Terms of Service — Lumaire Personal Cloud Cinema';
    const desc = isPrivacy
      ? lang === 'pl'
        ? 'Dowiedz się, jak Lumaire obsługuje dostęp tylko do odczytu do Dysku Google, opcjonalną synchronizację Firebase, metadane filmów oraz usuwanie danych użytkownika.'
        : 'Learn how Lumaire handles read-only Google Drive access, optional Firebase sync, IMDb and IntroDB metadata lookups, Watch Together sessions, and data deletion.'
      : lang === 'pl'
      ? 'Zapoznaj się z warunkami korzystania z aplikacji Lumaire: strumieniowanie z własnego Dysku Google, pokoje Watch Together, odpowiedzialność za treści i licencja MIT.'
      : 'Read the Terms of Service for Lumaire, covering personal Google Drive streaming, user content responsibility, Watch Together rooms, MIT license, and warranties.';
    const canonicalPath = isPrivacy
      ? lang === 'pl'
        ? '/polityka-prywatnosci'
        : '/privacy'
      : lang === 'pl'
      ? '/warunki-korzystania'
      : '/terms';

    document.title = title;
    document.documentElement.lang = lang;

    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') || null;
    metaDesc?.setAttribute('content', desc);

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const prevCanonical = canonicalEl?.getAttribute('href') || null;
    canonicalEl?.setAttribute('href', `https://lumaire.entervive.pl${canonicalPath}`);

    window.scrollTo({ top: 0, behavior: 'auto' });
    return () => {
      document.title = 'Lumaire — Personal Cloud Cinema for Google Drive';
      document.documentElement.lang = 'en';
      if (prevDesc) metaDesc?.setAttribute('content', prevDesc);
      if (prevCanonical) canonicalEl?.setAttribute('href', prevCanonical);
    };
  }, [doc, lang]);

  const sections =
    doc === 'privacy'
      ? lang === 'pl'
        ? PRIVACY_PL
        : PRIVACY_EN
      : lang === 'pl'
      ? TERMS_PL
      : TERMS_EN;

  const pageTitle =
    doc === 'privacy'
      ? lang === 'pl'
        ? 'Polityka prywatności'
        : 'Privacy Policy'
      : lang === 'pl'
      ? 'Warunki korzystania z usługi'
      : 'Terms of Service';

  const subtitle =
    doc === 'privacy'
      ? lang === 'pl'
        ? 'Jak Lumaire obsługuje dostęp do Dysku Google, synchronizację w chmurze i dane odtwarzania.'
        : 'How Lumaire handles Google Drive read-only access, optional cloud sync, and playback data.'
      : lang === 'pl'
      ? 'Zasady korzystania z osobistego odtwarzacza multimedialnego Lumaire.'
      : 'Terms governing your use of the Lumaire personal cloud media player.';

  const updatedLabel = lang === 'pl' ? `Ostatnia aktualizacja: ${UPDATED_DATE_PL}` : `Last updated: ${UPDATED_DATE_EN}`;

  const handleLangChange = (nextLang: LegalLang) => {
    setLang(nextLang);
    onNavigateDoc(doc, nextLang);
  };

  return (
    <div className="min-h-screen w-full bg-[#050505] text-[#f5f5f7] flex flex-col">
      {/* Clean top bar */}
      <header className="sticky top-0 z-30 h-16 bg-[#050505]/92 backdrop-blur-md border-b border-white/10">
        <div className="max-w-4xl mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm text-[#b4b7bf] hover:text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{lang === 'pl' ? 'Wróć' : 'Back'}</span>
            </button>
            <span className="text-white/20" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={onBack}
              className="font-display text-lg font-semibold tracking-tight text-[#f5f5f7] cursor-pointer whitespace-nowrap"
            >
              Lumaire
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Document switcher */}
            <nav aria-label="Legal documents" className="hidden sm:flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => onNavigateDoc('privacy', lang)}
                className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  doc === 'privacy'
                    ? 'bg-white/12 text-[#f5f5f7] font-medium'
                    : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                {lang === 'pl' ? 'Prywatność' : 'Privacy'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateDoc('terms', lang)}
                className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  doc === 'terms'
                    ? 'bg-white/12 text-[#f5f5f7] font-medium'
                    : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                {lang === 'pl' ? 'Warunki' : 'Terms'}
              </button>
            </nav>

            {/* EN / PL language toggle */}
            <div className="inline-flex items-center p-0.5 rounded-md bg-[#111114] border border-white/10 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => handleLangChange('en')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  lang === 'en' ? 'bg-[#f2a93b] text-[#050505] font-semibold' : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleLangChange('pl')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  lang === 'pl' ? 'bg-[#f2a93b] text-[#050505] font-semibold' : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                PL
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main legal document */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        {/* Mobile doc switcher */}
        <div className="flex sm:hidden items-center gap-2 mb-6">
          <button
            type="button"
            onClick={() => onNavigateDoc('privacy', lang)}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              doc === 'privacy'
                ? 'bg-white/12 text-[#f5f5f7] font-medium'
                : 'text-[#9ca3af] bg-[#111114]'
            }`}
          >
            {lang === 'pl' ? 'Polityka prywatności' : 'Privacy Policy'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateDoc('terms', lang)}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              doc === 'terms'
                ? 'bg-white/12 text-[#f5f5f7] font-medium'
                : 'text-[#9ca3af] bg-[#111114]'
            }`}
          >
            {lang === 'pl' ? 'Warunki usługi' : 'Terms of Service'}
          </button>
        </div>

        <header className="pb-8 border-b border-white/10 mb-10">
          <p className="text-xs font-mono text-[#f2a93b] tracking-wide mb-3">
            {SITE_URL.replace('https://', '')} · {updatedLabel}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7] mb-3">
            {pageTitle}
          </h1>
          <p className="text-sm sm:text-base text-[#b4b7bf] leading-relaxed">{subtitle}</p>
        </header>

        <div className="space-y-9">
          {sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[#f5f5f7]">
                {section.heading}
              </h2>
              {section.body.map((para, idx) => (
                <p key={idx} className="text-sm sm:text-[15px] text-[#c4c7ce] leading-relaxed">
                  {para}
                </p>
              ))}
              {section.bullets && (
                <ul className="space-y-2 pt-1 pl-5 list-disc marker:text-[#f2a93b] text-sm sm:text-[15px] text-[#c4c7ce] leading-relaxed">
                  {section.bullets.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {/* Contact card */}
        <div className="mt-12 p-5 sm:p-6 rounded-2xl bg-[#111114] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-display text-sm font-semibold text-[#f5f5f7]">
              {lang === 'pl' ? 'Kontakt z operatorem' : 'Contact Lumaire'}
            </p>
            <p className="text-xs text-[#9ca3af] mt-0.5">{CONTACT_EMAIL}</p>
          </div>
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/16 text-xs font-medium text-[#f5f5f7] transition-colors whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
            {lang === 'pl' ? 'Napisz wiadomość' : 'Send email'}
          </a>
        </div>
      </main>

      <footer className="border-t border-white/10 bg-[#050505]">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#9ca3af]">
          <span>© 2026 Lumaire · lumaire.entervive.pl</span>
          <div className="flex items-center gap-5">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigateDoc('privacy', lang);
              }}
              className="hover:text-[#f5f5f7] transition-colors"
            >
              {lang === 'pl' ? 'Polityka prywatności' : 'Privacy Policy'}
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigateDoc('terms', lang);
              }}
              className="hover:text-[#f5f5f7] transition-colors"
            >
              {lang === 'pl' ? 'Warunki usługi' : 'Terms of Service'}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
