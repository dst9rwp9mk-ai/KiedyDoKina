// Gdyńskie Centrum Filmowe – repertuar Kina Studyjnego parsowany z HTML (WordPress, bez API).
import { getText, pMap, htmlToText, clean, decodeEntities, splitPeople, uniq } from './util.js';

const BASE = 'https://gcf.org.pl';

export const GCF_CINEMA = {
  id: 'gcf',
  driver: 'gcf',
  chain: 'GCF',
  name: 'Gdyńskie Centrum Filmowe',
  city: 'Gdynia',
  place: 'Kino Studyjne',
  color: 'c4',
  address: 'pl. Grunwaldzki 2, 81-372 Gdynia',
  lat: 54.5156,
  lng: 18.5466,
  url: `${BASE}/kino-studyjne/`,
  features: ['Kino studyjne'],
  screens: 3,
  seats: null,
};

function parseDuration(s) {
  const h = /(\d+)\s*godz/.exec(s || '');
  const m = /(\d+)\s*min/.exec(s || '');
  const total = (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  return total || null;
}

/** Lista filmów (repertuar lub zapowiedzi) + mapa event_id → sala. */
function parseList(html, halls) {
  const items = [];
  for (const block of html.split('<div class="film-width">').slice(1)) {
    const href = /<a href="(\/repertuar\/[^"]+)"\s+title="([^"]*)"/.exec(block);
    if (!href) continue;
    const dir = /<div class="sub-text">\s*re[żz]\.?:?\s*([^<]*)</.exec(block);
    const time = /details-time">([^<]*)</.exec(block);
    const prem = /details-premiere">\s*Premiera\s*([\d-]+)/.exec(block);
    items.push({
      slug: href[1].replace('/repertuar/', '').replace(/\/$/, ''),
      rawTitle: clean(href[2]),
      directors: splitPeople(dir?.[1]),
      duration: parseDuration(time?.[1]),
      premiereDate: prem?.[1] || null,
    });
    // sale są podane tylko na listach
    for (const p of block.split('<div class="projection">').slice(1)) {
      const hall = clean(/projection-location">([^<]*)</.exec(p)?.[1]);
      for (const m of p.matchAll(/event_id=(\d+)/g)) if (hall) halls.set(m[1], hall);
    }
  }
  return items;
}

const LANG_TAGS = { napisy: 'napisy', dubbing: 'dubbing', lektor: 'lektor' };
const isShouty = (x) => {
  const letters = x.replace(/[^\p{L}]/gu, '');
  return letters.length > 3 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.6;
};
/** „BALET W KINIE” → „Balet w kinie”. */
const prettyTag = (x) => (isShouty(x) ? x.charAt(0).toUpperCase() + x.slice(1).toLowerCase() : x);

/**
 * GCF upycha w tytule cykl, wersję językową i dopiski:
 * „Tytuł | CYKL”, „CYKL | Tytuł | PRZEDPREMIERA”, „Tytuł | NAPISY”.
 */
export function splitTitle(raw) {
  let parts = raw.split(/\s+\|\s+/).map((x) => x.trim()).filter(Boolean);
  // cykl na początku (pisany wersalikami), właściwy tytuł jako drugi człon
  if (parts.length > 1 && isShouty(parts[0]) && !isShouty(parts[1])) parts = [parts[1], parts[0], ...parts.slice(2)];
  let title = parts[0];
  const cycles = [];
  let lang = null;
  let preview = false;
  for (const part of parts.slice(1)) {
    const key = part.toLowerCase();
    if (LANG_TAGS[key]) lang = LANG_TAGS[key];
    else if (/przedpremier/i.test(part)) preview = true;
    else cycles.push(prettyTag(part));
  }
  const extra = /\s*[-–(]\s*(wersja odrestaurowana[^)]*|pokaz przedpremierowy|przedpremiera)\)?\s*$/i.exec(title);
  if (extra) {
    if (/przedpremier/i.test(extra[1])) preview = true;
    else cycles.push(prettyTag(extra[1].trim()));
    title = title.slice(0, extra.index).trim();
  }
  if (preview) cycles.push('przedpremiera');
  return { title, cycles, lang };
}

function parseDetail(html) {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const screenings = [];
  for (const m of main.matchAll(/<a class="font-bold film-hours" href="([^"]+)"[\s\S]*?data-date="([\d-]+)" data-hour="([\d:]+)"/g)) {
    const url = decodeEntities(m[1]);
    screenings.push({ t: `${m[2]}T${m[3]}`, url, eventId: /event_id=(\d+)/.exec(url)?.[1] || null });
  }
  const trailer = /class="sub-youtube" data-id="([^"]+)"/.exec(main)?.[1] || null;

  const cStart = main.indexOf('content-film');
  let content = cStart > -1 ? main.slice(main.indexOf('>', cStart) + 1) : '';
  const cEnd = content.indexOf('elemnet-film-mobile');
  if (cEnd > -1) content = content.slice(0, cEnd);

  const meta = {};
  const paragraphs = [];
  for (const raw of htmlToText(content).split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-ZĄĆĘŁŃÓŚŹŻ][A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż ]{1,24}):\s*(.+)$/.exec(line);
    if (m && (m[1] === m[1].toUpperCase() || /^(Czas trwania|Obsada|Twórcy|Reżyseria|Gatunek|Produkcja|Rok|Opis|Scenariusz|Od lat|Język|Napisy)/i.test(m[1]))) {
      const key = m[1].toLowerCase();
      if (key === 'opis') paragraphs.push(m[2]);
      else meta[key] = m[2].trim();
    } else {
      paragraphs.push(line);
    }
  }
  return { screenings, trailer, meta, description: paragraphs.join('\n\n').trim() || null };
}

export async function scrapeGcf(log = console.log) {
  const halls = new Map();
  const [fullHtml, upcomingHtml, calendarHtml] = await Promise.all([
    getText(`${BASE}/kino-studyjne/repertuar/?full`),
    getText(`${BASE}/kino-studyjne/zapowiedzi/`),
    getText(`${BASE}/kino-studyjne/`).catch(() => ''),
  ]);
  const current = parseList(fullHtml, halls);
  const announced = parseList(upcomingHtml, halls);
  parseList(calendarHtml, halls);

  const bySlug = new Map();
  for (const it of [...current, ...announced]) if (!bySlug.has(it.slug)) bySlug.set(it.slug, it);

  const items = [...bySlug.values()];
  const detailErrors = [];
  await pMap(
    items,
    async (it) => {
      try {
        const d = parseDetail(await getText(`${BASE}/repertuar/${it.slug}`));
        Object.assign(it, { detail: d });
      } catch (error) {
        detailErrors.push(error);
        log(`  ! GCF /repertuar/${it.slug}: ${error.message}`);
      }
    },
    5,
  );

  // Nazwy sal są tylko w widoku dziennym kalendarium.
  const dates = uniq(items.flatMap((it) => (it.detail?.screenings || []).map((x) => x.t.slice(0, 10)))).sort().slice(0, 45);
  await pMap(dates, async (d) => {
    try {
      parseList(await getText(`${BASE}/kino-studyjne/${d.replaceAll('-', '/')}`), halls);
    } catch (error) {
      detailErrors.push(error);
      log(`  ! GCF kalendarium ${d}: ${error.message}`);
    }
  }, 5);

  const films = [];
  const upcoming = [];
  let count = 0;
  for (const it of items) {
    const d = it.detail || { screenings: [], meta: {} };
    const { title, cycles, lang } = splitTitle(it.rawTitle);
    const meta = d.meta;
    const prod = meta['produkcja'] || meta['kraj'] || '';
    const year = +(/(19|20)\d{2}/.exec(meta['rok'] || meta['rok produkcji'] || prod)?.[0] || 0) || null;
    const film = {
      gcfSlug: it.slug,
      title,
      rawTitle: it.rawTitle,
      cycles,
      directors: it.directors.length ? it.directors : splitPeople(meta['reżyseria']),
      cast: splitPeople(meta['obsada']).slice(0, 8),
      duration: it.duration || parseDuration(meta['czas trwania']),
      age: +(/\d+/.exec(meta['od lat'] || '')?.[0] ?? NaN) || null,
      genres: uniq(splitPeople(meta['gatunek']).map((g) => g.toLowerCase())),
      country: clean(prod.replace(/,?\s*(19|20)\d{2}.*$/, '')) || null,
      year,
      description: d.description,
      trailer: d.trailer,
      premiereDate: it.premiereDate,
      url: `${BASE}/repertuar/${it.slug}`,
      screenings: d.screenings.map((s) => ({
        c: 'gcf',
        t: s.t,
        fmt: '2D',
        tech: [],
        lang,
        hall: halls.get(s.eventId) || null,
        url: s.url,
        tags: cycles,
      })),
    };
    count += film.screenings.length;
    if (film.screenings.length) films.push(film);
    else if (film.premiereDate) upcoming.push(film);
  }
  log(`  GCF: ${films.length} tytułów, ${count} seansów, ${upcoming.length} zapowiedzi`);
  const status = detailErrors.length ? 'error' : count ? 'ok' : 'empty';
  return {
    cinemas: [GCF_CINEMA],
    films,
    upcoming,
    failedCinemaIds: status === 'error' ? ['gcf'] : [],
    cinemaStatuses: [{
      id: GCF_CINEMA.id,
      city: GCF_CINEMA.city,
      cinema: GCF_CINEMA.name,
      url: GCF_CINEMA.url,
      driver: 'gcf',
      status,
      screenings: count,
      ...(detailErrors.length ? {
        errorCategory: detailErrors[0].category || 'network',
        errorMessage: `${detailErrors.length} części repertuaru nie udało się pobrać`,
      } : {}),
    }],
  };
}
