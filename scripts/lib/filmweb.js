// Filmweb – dopasowanie tytułu do bazy i pobranie ocen (publiczne API używane przez filmweb.pl).
import { getJson, getText, pMap, norm, surnames, clean, uniq, sleep } from './util.js';

const FW = 'https://www.filmweb.pl/api/v1';
const IMG = 'https://fwcdn.pl';
const RETRY_MISS_DAYS = 3;
const ACCEPT_SCORE = 55;

const COUNTRIES = { US: 'USA', GB: 'Wielka Brytania', PL: 'Polska', FR: 'Francja', DE: 'Niemcy', ES: 'Hiszpania', IT: 'Włochy', HU: 'Węgry', JP: 'Japonia', KR: 'Korea Południowa', CA: 'Kanada', AU: 'Australia', IN: 'Indie', SE: 'Szwecja', NO: 'Norwegia', DK: 'Dania', CZ: 'Czechy', UA: 'Ukraina', RO: 'Rumunia', BE: 'Belgia', NL: 'Holandia', CH: 'Szwajcaria', AT: 'Austria', IE: 'Irlandia', CN: 'Chiny', BR: 'Brazylia', MX: 'Meksyk', CL: 'Chile', FI: 'Finlandia', PT: 'Portugalia', GR: 'Grecja', IS: 'Islandia', RS: 'Serbia', HR: 'Chorwacja', SI: 'Słowenia', ME: 'Czarnogóra', LU: 'Luksemburg', NZ: 'Nowa Zelandia', AR: 'Argentyna', TR: 'Turcja', IR: 'Iran', IL: 'Izrael', EE: 'Estonia', LT: 'Litwa', LV: 'Łotwa', SK: 'Słowacja', BG: 'Bułgaria', HK: 'Hongkong', TW: 'Tajwan' };

function titleScore(ours, theirs) {
  let best = 0;
  for (const a of ours) {
    for (const b of theirs) {
      if (!a || !b) continue;
      if (a === b) return 56; // sam zgodny tytuł na 1. miejscu wyników wystarcza do akceptacji
      if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) best = Math.max(best, 24);
    }
  }
  return best;
}

function score(item, hit, p, rank) {
  const ours = uniq([norm(item.title), norm(item.originalTitle || '')]);
  const theirs = uniq([norm(p.title?.title || ''), norm(p.originalTitle?.title || ''), norm(hit.matchedTitle || '')]);
  const ts = titleScore(ours, theirs);
  if (!ts) return -100;
  let s = ts - rank * 2;

  const premYear = item.premiereDate ? +item.premiereDate.slice(0, 4) : null;
  if (item.year && p.year) {
    const d = Math.abs(item.year - p.year);
    s += d === 0 ? 30 : d === 1 ? 22 : d === 2 ? 4 : -30;
  } else if (premYear && p.year) {
    // tylko premia: powtórki klasyki (np. świąteczny „Kevin”) też mają „datę premiery” w kinie
    s += p.year <= premYear && p.year >= premYear - 2 ? 15 : 0;
  }

  const od = surnames(item.directors || []);
  const td = surnames((p.directors || []).map((x) => x.name));
  if (od.length && td.length) s += od.some((x) => td.includes(x)) ? 40 : -40;

  if (item.duration && p.duration) s += Math.abs(item.duration - p.duration) <= 6 ? 8 : 0;
  return s;
}

async function preview(id, cache) {
  if (cache.preview[id]) return cache.preview[id];
  const p = await getJson(`${FW}/film/${id}/preview`, { allow404: true, retries: 2 });
  if (p) cache.preview[id] = p;
  return p;
}

async function findMatch(item, cache) {
  const queries = uniq([item.title, item.originalTitle && norm(item.originalTitle) !== norm(item.title) ? item.originalTitle : null]);
  const seen = new Set();
  let best = null;
  for (const q of queries) {
    const res = await getJson(`${FW}/live/search?query=${encodeURIComponent(q)}`, { allow404: true, retries: 2 });
    const hits = (res?.searchHits || []).filter((h) => h.type === 'film').slice(0, 6);
    let rank = 0;
    for (const hit of hits) {
      const r = rank++;
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      const p = await preview(hit.id, cache);
      if (!p) continue;
      const sc = score(item, hit, p, r);
      if (!best || sc > best.score) best = { id: hit.id, score: sc };
    }
    if (best && best.score >= 80) break;
    await sleep(60);
  }
  return best && best.score >= ACCEPT_SCORE ? best : null;
}

function filmwebUrl(p, id) {
  const t = p.title?.title || p.originalTitle?.title || 'film';
  return `https://www.filmweb.pl/film/${encodeURIComponent(t).replace(/%20/g, '+')}-${p.year || ''}-${id}`;
}

const sized = (path, size) => (path ? path.replace('$', size) : null);
function dateFromInt(value) {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}
export function parseFilmReleaseDates(page) {
  const source = /(?:window\.)?IRI\.setSource\(['"]filmDates['"],\s*\{([\s\S]*?)\}\)/.exec(page)?.[1];
  if (!source) return null;
  const field = (name) => new RegExp(`\\b${name}\\s*:\\s*\\{([^}]*)\\}`).exec(source)?.[1] || '';
  const countryDate = field('countryPublicReleaseDate');
  const polishPremiereDate = /\bcountry\s*:\s*["']PL["']/.test(countryDate)
    ? dateFromInt(/\bdateInt\s*:\s*(\d{8})\b/.exec(countryDate)?.[1])
    : null;
  const worldPremiereDate = dateFromInt(/\bdateInt\s*:\s*(\d{8})\b/.exec(field('worldReleaseDate'))?.[1]);
  return { polishPremiereDate, worldPremiereDate };
}
async function releaseDates(id, previewData, cache, today, title) {
  const previous = cache.dates[id];
  if (previous?.at === today) return previous;
  try {
    const page = await getText(filmwebUrl(previewData, id), { retries: 2 });
    const parsedDates = parseFilmReleaseDates(page);
    if (!parsedDates) throw new Error('brak danych filmDates na stronie filmu');
    const dates = { ...parsedDates, at: today };
    cache.dates[id] = dates;
    return dates;
  } catch (error) {
    console.warn(`  ! Filmweb daty premier ${title}: ${error.message} (zostają poprzednie)`);
    return previous || null;
  }
}

/**
 * Dla każdej pozycji szuka filmu w Filmwebie i dokleja `fw` (oceny) oraz `fwMeta` (dane uzupełniające).
 * `cache` przechowuje trwałe dopasowania, żeby kolejne uruchomienia pytały tylko o świeże oceny.
 */
export async function enrichWithFilmweb(items, cache, today, log = console.log) {
  cache.match ||= {};
  cache.preview ||= {};
  cache.rating ||= {};
  cache.dates ||= {};
  cache.images ||= {};
  let matched = 0;

  await pMap(
    items,
    async (item) => {
      const key = [norm(item.title), item.year || '', surnames(item.directors || [])[0] || ''].join('|');
      let m = cache.match[key];
      const stale = m && !m.id && (Date.parse(today) - Date.parse(m.at)) / 864e5 >= RETRY_MISS_DAYS;
      if (!m || stale) {
        const found = await findMatch(item, cache);
        m = cache.match[key] = { id: found?.id || null, score: found?.score ?? null, at: today, title: item.title };
      }
      if (!m.id) return;
      const p = await preview(m.id, cache);
      if (!p) return;
      const dates = await releaseDates(m.id, p, cache, today, item.title);
      item.polishPremiereDate = dates?.polishPremiereDate || null;
      item.worldPremiereDate = dates?.worldPremiereDate || null;

      let rating = cache.rating[m.id];
      // repertuar odświeża się przy każdym otwarciu strony, oceny wystarczą raz dziennie
      if (rating?.at !== today) try {
        const [r, c] = await Promise.all([
          getJson(`${FW}/film/${m.id}/rating`, { allow404: true, retries: 2 }),
          getJson(`${FW}/film/${m.id}/critics/rating`, { allow404: true, retries: 2 }),
        ]);
        rating = cache.rating[m.id] = {
          rate: r?.rate ? Math.round(r.rate * 100) / 100 : null,
          count: r?.count || 0,
          wantToSee: r?.countWantToSee || 0,
          votes: r?.count ? Array.from({ length: 10 }, (_, i) => r[`countVote${i + 1}`] || 0) : null,
          criticsRate: c?.rate ? Math.round(c.rate * 100) / 100 : null,
          criticsCount: c?.count || 0,
          at: today,
        };
      } catch (err) {
        console.warn(`  ! Filmweb ocena ${item.title}: ${err.message} (zostaje poprzednia)`);
      }

      matched++;
      item.fw = { id: m.id, url: filmwebUrl(p, m.id), ...(rating || {}) };
      const images = cache.images[m.id] ||= {};
      images.poster ||= p.poster?.path ? `${IMG}/fpo${sized(p.poster.path, '3')}` : null;
      images.backdrop ||= p.coverPhoto?.photo?.sourcePath ? `${IMG}/fph${sized(p.coverPhoto.photo.sourcePath, '1')}` : null;
      item.fwMeta = {
        title: clean(p.title?.title),
        originalTitle: clean(p.originalTitle?.title),
        internationalTitle: clean(p.internationalTitle?.title),
        year: p.year || null,
        duration: p.duration || null,
        directors: (p.directors || []).map((x) => clean(x.name)),
        cast: (p.mainCast || []).map((x) => clean(x.name)),
        genres: (p.genres || []).map((g) => clean(g.name?.text).toLowerCase()).filter(Boolean),
        countries: (p.countries || []).map((c) => COUNTRIES[c.code] || c.code),
        plot: clean(p.plot?.synopsis || p.plotOrDescriptionSynopsis || ''),
        poster: images.poster,
        backdrop: images.backdrop,
      };
    },
    4,
  );

  // sprzątanie podglądów, których już nikt nie używa
  const used = new Set(Object.values(cache.match).map((m) => String(m.id)));
  for (const id of Object.keys(cache.preview)) if (!used.has(id)) delete cache.preview[id];
  for (const id of Object.keys(cache.dates)) if (!used.has(id)) delete cache.dates[id];

  log(`  Filmweb: dopasowano ${matched} z ${items.length}`);
  return { matched, total: items.length };
}
