// Scalanie źródeł w gotowy repertuar (używane przez `scripts/scrape.mjs`).
import { norm, slugify, surnames, uniq, nowWarsaw } from './util.js';

const GENRE_ALIASES = { 'sci-fi': 'science fiction', 'animacja': 'animowany', 'familiny': 'familijny', 'dokument': 'dokumentalny', 'film-noir': 'noir', 'muzyczny': 'musical', 'kryminalny': 'kryminał', 'komedia rom.': 'komedia romantyczna', 'biografia': 'biograficzny' };
const normGenres = (list) => uniq((list || []).map((g) => g.trim().toLowerCase()).map((g) => GENRE_ALIASES[g] || g)).filter((g) => g && g !== 'różne');

const DROP_TAGS = new Set(['premiera', 'familijny']);
const STAGE_RE = /balet|opera|koncert|royal ballet|live viewing|helios na scenie|sztuka w centrum|andr[eé] rieu|world tour/i;

function cleanDescription(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/<div\s+class\s*=.*$/i, '')
    .replace(/<[^<]*$/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/\s{2,}/g, ' ')
    .replace(/\n\s*\n/g, '\n\n')
    .trim();
  return cleaned || null;
}

const dirsCompatible = (a = [], b = []) => {
  const x = surnames(a);
  const y = surnames(b);
  return !x.length || !y.length || x.some((s) => y.includes(s));
};

function unify(h, g) {
  // 1. Wersje ukraińskie Heliosa to osobne „filmy” – podpinamy ich seanse pod wersję główną.
  const baseFilms = h.films.filter((f) => !f.flags.includes('Wersja językowa UA'));
  for (const ua of h.films.filter((f) => f.flags.includes('Wersja językowa UA'))) {
    const target = baseFilms.find((b) => b.originalTitle && norm(b.originalTitle) === norm(ua.originalTitle));
    if (target) target.screenings.push(...ua.screenings);
    else baseFilms.push(ua);
  }

  const films = [];
  const byKey = new Map();
  const find = (title, directors, isEvent = false) => (byKey.get(norm(title)) || []).find((f) => !!f.isEvent === isEvent && dirsCompatible(f.directors, directors));
  const register = (f) => {
    films.push(f);
    const k = norm(f.title);
    byKey.set(k, [...(byKey.get(k) || []), f]);
    return f;
  };
  const cinemaName = Object.fromEntries([...h.cinemas, ...g.cinemas].map((c) => [c.id, c.name]));

  for (const m of [...baseFilms, ...h.events]) {
    const isEvent = !!m.isEvent;
    let f = find(m.title, m.directors, isEvent);
    if (!f) {
      f = register({
        title: m.title,
        originalTitle: m.originalTitle && norm(m.originalTitle) !== norm(m.title) ? m.originalTitle : null,
        year: m.year || null,
        duration: m.duration || null,
        age: m.age ?? null,
        genres: normGenres(m.genres),
        directors: m.directors || [],
        cast: m.cast || [],
        country: m.country || null,
        description: cleanDescription(m.description),
        summary: cleanDescription(m.summary),
        trailer: m.trailer || null,
        premiereDate: m.premiereDate || null,
        isEvent,
        parts: m.parts || null,
        polish: (m.flags || []).includes('Film polski'),
        links: [],
        screenings: [],
      });
    }
    f.originalTitle ||= m.originalTitle && norm(m.originalTitle) !== norm(m.title) ? m.originalTitle : null;
    f.year ||= m.year;
    f.duration ||= m.duration;
    f.age ??= m.age;
    if (!f.genres.length) f.genres = normGenres(m.genres);
    if (!f.directors.length) f.directors = m.directors || [];
    if (!f.cast.length) f.cast = m.cast || [];
    f.country ||= m.country;
    f.description ||= cleanDescription(m.description);
    f.summary ||= cleanDescription(m.summary);
    f.trailer ||= m.trailer;
    f.premiereDate ||= m.premiereDate;
    f.polish ||= (m.flags || []).includes('Film polski');
    for (const [cinema, url] of Object.entries(m.cinemaUrls || {})) {
      if (!f.links.some((link) => link.c === cinema)) f.links.push({ label: cinemaName[cinema], url, c: cinema });
    }
    f.screenings.push(...m.screenings);
  }

  for (const m of g.films) {
    let f = find(m.title, m.directors);
    if (!f) {
      f = register({
        title: m.title, originalTitle: null, year: m.year, duration: m.duration, age: m.age, genres: normGenres(m.genres),
        directors: m.directors, cast: m.cast, country: m.country, description: cleanDescription(m.description), summary: null,
        trailer: m.trailer, premiereDate: m.premiereDate,
        isEvent: false, parts: null, polish: /^polska$/i.test(m.country || ''), links: [], screenings: [],
      });
    } else {
      f.year ||= m.year;
      f.duration ||= m.duration;
      f.age ??= m.age;
      if (!f.genres.length) f.genres = normGenres(m.genres);
      if (!f.directors.length) f.directors = m.directors;
      if (!f.cast.length) f.cast = m.cast;
      f.country ||= m.country;
      // opisy GCF bywają pełniejsze, ale zaczynają się od opisu cyklu – bierzemy je tylko, gdy nie ma innego
      f.description ||= cleanDescription(m.description);
      f.trailer ||= m.trailer;
      f.premiereDate ||= m.premiereDate;
    }
    if (!f.links.some((l) => l.url === m.url)) f.links.push({ label: 'GCF', url: m.url, c: 'gcf' });
    f.screenings.push(...m.screenings);
  }

  // Zapowiedzi
  const upcoming = [];
  const upKey = new Map();
  for (const m of [...h.upcoming.map((x) => ({ ...x, src: 'helios' })), ...g.upcoming.map((x) => ({ ...x, src: 'gcf' }))]) {
    if (!m.premiereDate) continue;
    const k = norm(m.title);
    let u = upKey.get(k);
    if (!u) {
      u = {
        title: m.title, originalTitle: m.originalTitle && norm(m.originalTitle) !== k ? m.originalTitle : null,
        year: m.year || null, duration: m.duration || null, age: m.age ?? null, genres: normGenres(m.genres),
        directors: m.directors || [], cast: m.cast || [], country: m.country || null,
        description: cleanDescription(m.description || m.summary), summary: cleanDescription(m.summary),
        trailer: m.trailer || null,
        premiereDate: m.premiereDate, where: [], links: [],
      };
      upKey.set(k, u);
      upcoming.push(u);
    } else {
      u.duration ||= m.duration;
      if (!u.directors.length) u.directors = m.directors || [];
      if (!u.genres.length) u.genres = normGenres(m.genres);
      u.description ||= cleanDescription(m.description || m.summary);
      u.trailer ||= m.trailer;
      if (m.premiereDate < u.premiereDate) u.premiereDate = m.premiereDate;
    }
    if (m.src === 'helios') {
      for (const [c, url] of Object.entries(m.cinemaUrls || {})) {
        u.where.push(c);
        u.links.push({ label: cinemaName[c], url, c });
      }
    } else {
      u.where.push('gcf');
      u.links.push({ label: 'GCF', url: m.url, c: 'gcf' });
    }
  }
  for (const u of upcoming) u.where = uniq(u.where);
  return { films, upcoming };
}

function finalizeFilm(f, today, history) {
  f.cast = (f.cast || []).slice(0, 8);

  if (f.screenings) {
    const seen = new Set();
    f.screenings = f.screenings
      .filter((s) => {
        const k = `${s.c}|${s.t}|${s.url}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((s) => {
        const tags = uniq((s.tags || []).filter((t) => !DROP_TAGS.has(t)));
        const o = { c: s.c, t: s.t, fmt: s.fmt || '2D', url: s.url };
        if (s.tech?.length) o.tech = s.tech;
        if (s.lang) o.lang = s.lang;
        if (s.hall) o.hall = s.hall.replace(/^Sala\s+/i, '');
        if (tags.length) o.tags = tags;
        if (s.note) o.note = s.note;
        return o;
      })
      .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.c < b.c ? -1 : 1));

    f.tags = uniq(f.screenings.flatMap((s) => s.tags || []).filter((t) => t !== 'przedpremiera'));
    f.kind = f.isEvent || STAGE_RE.test([f.title, ...f.tags, ...f.genres].join(' ')) ? 'wydarzenie' : 'film';
    f.lastShow = f.screenings.at(-1).t.slice(0, 10);
    const firstScheduled = f.screenings[0].t.slice(0, 10);
    const hist = (history[f.id] ||= { firstSeen: today, firstShow: firstScheduled });
    if (firstScheduled < hist.firstShow) hist.firstShow = firstScheduled;
    hist.lastSeen = today;
    // „grane od”: polska premiera kinowa, jeśli już minęła; inaczej najwcześniejszy seans z historii
    f.firstShow = f.polishPremiereDate && f.polishPremiereDate <= hist.firstShow ? f.polishPremiereDate : hist.firstShow;
  }
  delete f.isEvent;
  if (!f.parts) delete f.parts;
  return f;
}

/**
 * Składa repertuar z pobranych źródeł: scalanie filmów, identyfikatory, zapowiedzi,
 * historię „grane od / do kiedy”. Oceny uzupełnia osobno skrypt scrape, plakaty są pomijane.
 */
export async function buildRepertoire({ helios: h, gcf: g, history = {}, today }) {
  const { films, upcoming } = unify(h, g);

  // identyfikatory
  const ids = new Set();
  for (const f of films) {
    let id = slugify(f.title);
    for (let n = 2; ids.has(id); n++) id = `${slugify(f.title)}-${n}`;
    ids.add(id);
    f.id = id;
  }
  const filmByKey = new Map(films.map((f) => [norm(f.title), f]));
  const freshUpcoming = [];
  for (const u of upcoming) {
    if (u.premiereDate <= today) continue;
    const f = filmByKey.get(norm(u.title));
    if (f) {
      u.filmId = f.id;
      f.premiereDate ||= u.premiereDate;
    }
    u.id = `u-${slugify(u.title)}`;
    freshUpcoming.push(u);
  }
  // filmy z pokazami przedpremierowymi też należą do zapowiedzi
  for (const f of films) {
    if (f.premiereDate && f.premiereDate > today && !f.isEvent && !freshUpcoming.some((u) => u.filmId === f.id)) {
      freshUpcoming.push({ id: `u-${f.id}`, filmId: f.id, title: f.title, premiereDate: f.premiereDate, where: uniq(f.screenings.map((s) => s.c)), links: f.links, _ref: f });
    }
  }

  const standalone = freshUpcoming.filter((u) => !u.filmId);

  for (const f of films) finalizeFilm(f, today, history);
  for (const u of standalone) finalizeFilm(u, today, history);
  for (const k of Object.keys(history)) {
    if ((Date.parse(today) - Date.parse(history[k].lastSeen || today)) / 864e5 > 120) delete history[k];
  }

  const filmById = new Map(films.map((f) => [f.id, f]));
  const thisYear = +today.slice(0, 4);
  const upcomingOut = freshUpcoming
    // transmisje, powtórki klasyki i pokazy specjalne to nie premiery
    .filter((u) => {
      const f = u.filmId && filmById.get(u.filmId);
      return !f || (f.kind === 'film' && f.year && f.year >= thisYear - 1);
    })
    .map((u) => {
      if (!u.filmId) return u;
      const f = filmById.get(u.filmId);
      return { id: u.id, filmId: u.filmId, title: f.title, premiereDate: u.premiereDate, where: uniq([...u.where, ...f.screenings.map((s) => s.c)]), genres: f.genres, directors: f.directors, links: u.links };
    })
    .sort((a, b) => (a.premiereDate < b.premiereDate ? -1 : a.premiereDate > b.premiereDate ? 1 : a.title.localeCompare(b.title, 'pl')));

  const screenings = films.reduce((n, f) => n + f.screenings.length, 0);
  const out = {
    generatedAt: nowWarsaw(),
    stats: {
      films: films.length,
      screenings,
      upcoming: upcomingOut.length,
      filmweb: { matched: 0, total: 0 },
      metacritic: { matched: 0, total: 0 },
      rottenTomatoes: { matched: 0, total: 0 },
      perCinema: Object.fromEntries([...h.cinemas, ...g.cinemas].map((c) => [c.id, films.reduce((n, f) => n + f.screenings.filter((s) => s.c === c.id).length, 0)])),
    },
    cinemas: [...h.cinemas, ...g.cinemas],
    films: films.sort((a, b) => b.screenings.length - a.screenings.length),
    upcoming: upcomingOut,
  };
  return { out, history };
}
