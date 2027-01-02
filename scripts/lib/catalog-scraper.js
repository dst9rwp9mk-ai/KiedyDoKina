import { getJson, getText, htmlToText, nowWarsaw, pMap, slugify } from './util.js';

const CINEMA_CITY_DAYS = 7;

function showTime(value, time) {
  const raw = String(value || '').trim();
  if (!time && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(raw)).map(({ type, value: part }) => [type, part]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(raw)?.[1];
  const clock = /(\d{1,2}:\d{2})/.exec(String(time || ''))?.[1] ||
    /(?:T|\s)(\d{1,2}:\d{2})(?::\d{2})?/.exec(raw)?.[1];
  if (!date || !clock) return null;
  return `${date}T${clock.padStart(5, '0')}`;
}

function scheduleRows(value, cinema, output, seen) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) scheduleRows(item, cinema, output, seen);
    return;
  }

  const nameOf = (item) => typeof item === 'string' ? item : item?.name || item?.title || item?.filmName;
  const movie = value.movie || value.film || value.itemOffered || value.workPerformed || {};
  const title = nameOf(movie) || value.movieName || value.filmName || value.title || value.name;
  const startsAt = value.startDate || value.dateTime || value.showDate || value.date;
  const time = showTime(startsAt, value.time || value.hour || value.showTime || value.startTime);
  if (typeof title === 'string' && time) {
    const showUrl = value.url || value.ticketUrl || value.bookingUrl || value.offers?.url || cinema.url;
    const absoluteUrl = new URL(showUrl, cinema.url).href;
    const key = `${title.trim()}|${time}|${absoluteUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      output.push({
        title: htmlToText(title).trim(),
        screening: { c: cinema.id, t: time, fmt: value.format || '2D', url: absoluteUrl },
      });
    }
  }
  for (const [key, child] of Object.entries(value)) {
    if (['image', 'imageObject', 'thumbnail', 'poster', 'backdrop'].includes(key)) continue;
    if (child && typeof child === 'object') scheduleRows(child, cinema, output, seen);
  }
}

export function parseStructuredRepertoire(html, cinema) {
  const output = [];
  const seen = new Set();
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/(?:ld\+json|json)["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      scheduleRows(JSON.parse(match[1]), cinema, output, seen);
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
  }

  const byTitle = new Map();
  for (const { title, screening } of output) {
    const key = slugify(title);
    const film = byTitle.get(key) || { title, flags: [], cinemaUrls: {}, screenings: [] };
    film.cinemaUrls[cinema.id] = cinema.url;
    film.screenings.push(screening);
    byTitle.set(key, film);
  }
  return [...byTitle.values()];
}

export function parseCinemaCityEvents(response, cinema) {
  const filmsById = new Map((response?.body?.films || []).map((film) => [film.id, film]));
  const byFilm = new Map();
  for (const event of response?.body?.events || []) {
    const source = filmsById.get(event.filmId);
    const t = showTime(event.eventDateTime);
    if (!source || !t) continue;

    const film = byFilm.get(source.id) || {
      title: htmlToText(source.name || '').trim(),
      year: Number(source.releaseYear) || null,
      duration: source.length || null,
      flags: [],
      cinemaUrls: { [cinema.id]: source.link || cinema.url },
      screenings: [],
    };
    const attributes = event.attributeIds || [];
    const languages = event.languages || {};
    const fmt = attributes.includes('imax') ? 'IMAX' : attributes.includes('3d') ? '3D' : '2D';
    const tech = attributes.filter((attribute) => ['4dx', 'screenx', 'dolby-atmos', 'imax'].includes(attribute));
    const lang = languages.dubbed?.length ? 'dubbing' : languages.subtitles?.length ? 'napisy' : languages.original?.length ? 'oryginał' : null;
    film.screenings.push({
      c: cinema.id,
      t,
      fmt,
      ...(tech.length ? { tech } : {}),
      ...(lang ? { lang } : {}),
      ...(event.auditorium ? { hall: event.auditorium } : {}),
      url: event.bookingRouterLaunchLink || event.bookingLink || cinema.url,
    });
    byFilm.set(source.id, film);
  }
  return [...byFilm.values()];
}

async function scrapeCinemaCity(cinema) {
  const html = await getText(cinema.url, { retries: 0, timeout: 12000 });
  const tenantId = /tenantId\s*=\s*['"]([^'"]+)['"]/.exec(html)?.[1];
  const externalCode = /var\s+externalCode\s*=\s*['"]([^'"]+)['"]/.exec(html)?.[1];
  if (!tenantId || !externalCode) throw new Error('nie znaleziono identyfikatora kina na stronie Cinema City');

  const day = new Date(`${nowWarsaw().slice(0, 10)}T12:00:00Z`);
  const films = new Map();
  for (let offset = 0; offset < CINEMA_CITY_DAYS; offset++) {
    const date = new Date(day);
    date.setUTCDate(date.getUTCDate() + offset);
    const dateText = date.toISOString().slice(0, 10);
    const endpoint = new URL(`/pl/data-api-service/v1/quickbook/${tenantId}/film-events/in-cinema/${externalCode}/at-date/${dateText}?attr=`, cinema.url);
    const response = await getJson(endpoint, { retries: 0, timeout: 12000 });
    for (const film of parseCinemaCityEvents(response, cinema)) {
      const current = films.get(slugify(film.title)) || { ...film, screenings: [] };
      current.screenings.push(...film.screenings);
      films.set(slugify(film.title), current);
    }
  }
  return [...films.values()];
}

export async function scrapeWebCinemas(cinemas, log = console.log) {
  const failedCinemaIds = [];
  const results = await pMap(cinemas, async (cinema) => {
    try {
      const films = new URL(cinema.url).hostname.endsWith('cinema-city.pl')
        ? await scrapeCinemaCity(cinema)
        : parseStructuredRepertoire(await getText(cinema.url, { retries: 0, timeout: 12000 }), cinema);
      if (!films.length) {
        failedCinemaIds.push(cinema.id);
        log(`  ! ${cinema.name} (${cinema.city}): brak rozpoznanego repertuaru na podanej stronie`);
      }
      else log(`  ${cinema.name} (${cinema.city}): ${films.reduce((count, film) => count + film.screenings.length, 0)} seansów`);
      return films;
    } catch (error) {
      failedCinemaIds.push(cinema.id);
      log(`  ! ${cinema.name} (${cinema.city}): ${error.message}`);
      return [];
    }
  }, 8);

  return { films: results.flat(), cinemas, failedCinemaIds };
}
