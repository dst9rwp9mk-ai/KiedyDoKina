import { getJson, getText, htmlToText, nowWarsaw, pMap, slugify } from './util.js';

const CINEMA_CITY_DAYS = 7;
const MULTIKINO_API_PATH = '/api/microservice';

function showTime(value, time) {
  const raw = String(value || '').trim();
  if (!time && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).map(({ type, value: part }) => [type, part]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(raw)?.[1];
  const clock = /(\d{1,2}:\d{2})/.exec(String(time || ''))?.[1] ||
    /(?:T|\s)(\d{1,2}:\d{2})(?::\d{2})?/.exec(raw)?.[1];
  if (!date || !clock) return null;
  return `${date}T${clock.padStart(5, '0')}`;
}

function eventType(value) {
  const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
  return types.some((type) => typeof type === 'string' && /(?:^|\/)(?:screening)?event$/i.test(type));
}

function scheduleRows(value, cinema, output, state, seen) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) scheduleRows(item, cinema, output, state, seen);
    return;
  }

  const nameOf = (item) => typeof item === 'string' ? item : item?.name || item?.title || item?.filmName;
  const movie = value.movie || value.film || value.itemOffered || value.workPerformed || {};
  const startsAt = value.startDate || value.dateTime || value.showDate || value.date;
  const looksLikeEvent = eventType(value) ||
    (startsAt && (value.movie || value.film || value.itemOffered || value.url || value.bookingUrl));
  if (looksLikeEvent) {
    state.eventCount++;
    const title = nameOf(movie) || value.movieName || value.filmName || value.title || value.name;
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
  }
  for (const [key, child] of Object.entries(value)) {
    if (['image', 'imageObject', 'thumbnail', 'poster', 'backdrop'].includes(key)) continue;
    if (child && typeof child === 'object') scheduleRows(child, cinema, output, state, seen);
  }
}

function structuredResult(html, cinema) {
  const output = [];
  const state = { eventCount: 0 };
  const seen = new Set();
  let validScripts = 0;
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      scheduleRows(JSON.parse(match[1]), cinema, output, state, seen);
      validScripts++;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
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
  return { films: [...byTitle.values()], recognized: state.eventCount > 0, validScripts };
}

export function parseStructuredRepertoire(html, cinema) {
  return structuredResult(html, cinema).films;
}

function embeddedValue(html, key) {
  const normalizedKey = key.toLowerCase();
  const scripts = html.matchAll(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi);
  const read = (value) => {
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = read(item);
        if (found) return found;
      }
      return null;
    }
    for (const [name, child] of Object.entries(value)) {
      if (name.toLowerCase() === normalizedKey) {
        const result = typeof child === 'object' && child !== null ? child.value : child;
        if (result != null && String(result).trim()) return String(result).trim();
      }
      const found = read(child);
      if (found) return found;
    }
    return null;
  };
  for (const match of scripts) {
    try {
      const found = read(JSON.parse(match[1]));
      if (found) return found;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const escaped = key.replace(/[A-Z]/g, (letter) => `[-_]?${letter.toLowerCase()}`);
  const pattern = new RegExp(`(?:data-${escaped}|${escaped})["']?\\s*[:=]\\s*["']?([\\w-]+)`, 'i');
  return pattern.exec(html)?.[1] || null;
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
  const html = await getText(cinema.url, { timeout: 15000 });
  const tenantId = embeddedValue(html, 'tenantId');
  const externalCode = embeddedValue(html, 'externalCode');
  if (!tenantId || !externalCode) {
    const error = new Error('nie znaleziono tenantId/externalCode na stronie Cinema City');
    error.category = 'unsupported';
    throw error;
  }

  const day = new Date(`${nowWarsaw().slice(0, 10)}T12:00:00Z`);
  const films = new Map();
  for (let offset = 0; offset < CINEMA_CITY_DAYS; offset++) {
    const date = new Date(day);
    date.setUTCDate(date.getUTCDate() + offset);
    const dateText = date.toISOString().slice(0, 10);
    const endpoint = new URL(`/pl/data-api-service/v1/quickbook/${tenantId}/film-events/in-cinema/${externalCode}/at-date/${dateText}?attr=`, cinema.url);
    const response = await getJson(endpoint, { timeout: 15000, referer: cinema.url });
    if (!Array.isArray(response?.body?.films) || !Array.isArray(response?.body?.events)) {
      const error = new Error(`nieprawidłowa odpowiedź Cinema City dla dnia ${dateText}`);
      error.category = 'invalid_response';
      throw error;
    }
    for (const film of parseCinemaCityEvents(response, cinema)) {
      const key = slugify(film.title);
      const current = films.get(key) || { ...film, screenings: [] };
      current.screenings.push(...film.screenings);
      films.set(key, current);
    }
  }
  return [...films.values()];
}

function multikinoCinemaId(html) {
  const match = /<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) return null;
  const data = JSON.parse(match[1]);
  const value = data?.props?.pageProps?.layoutData?.sitecore?.context?.cinema?.cinemaId?.value;
  return value == null ? null : String(value);
}

function multikinoLanguage(attributes) {
  const value = attributes.find((attribute) => attribute.attributeType === 'Language')?.value || '';
  if (/napisy/i.test(value)) return 'napisy';
  if (/dubbing/i.test(value)) return 'dubbing';
  if (/orygina|original/i.test(value)) return 'oryginał';
  return null;
}

export function parseMultikinoRepertoire(response, cinema) {
  const byTitle = new Map();
  for (const source of response?.result || []) {
    const title = htmlToText(source.filmTitle || '').trim();
    if (!title) continue;
    const key = slugify(title);
    const film = byTitle.get(key) || {
      title,
      originalTitle: source.originalTitle || null,
      year: Number(/^(\d{4})/.exec(source.releaseDate || '')?.[1]) || null,
      duration: source.runningTime || null,
      directors: source.director ? String(source.director).split(/\s*,\s*/) : [],
      genres: source.genres || [],
      summary: source.synopsisShort || null,
      flags: [],
      cinemaUrls: { [cinema.id]: source.filmUrl || cinema.url },
      screenings: [],
    };
    for (const group of source.showingGroups || []) {
      for (const session of group.sessions || []) {
        const t = showTime(session.showTimeWithTimeZone || session.startTime);
        if (!t) continue;
        const attributes = session.attributes || [];
        const sessionType = attributes.find((attribute) => attribute.attributeType === 'Session')?.value || '2D';
        const fmt = /imax/i.test(sessionType) ? 'IMAX' : /3d/i.test(sessionType) ? '3D' : '2D';
        const tech = attributes
          .filter((attribute) => attribute.attributeType === 'Session_Special')
          .map((attribute) => attribute.value || attribute.name)
          .filter(Boolean);
        const bookingUrl = session.bookingUrl
          ? new URL(session.bookingUrl, cinema.url).href
          : cinema.url;
        film.screenings.push({
          c: cinema.id,
          t,
          fmt,
          ...(tech.length ? { tech } : {}),
          ...(multikinoLanguage(attributes) ? { lang: multikinoLanguage(attributes) } : {}),
          ...(session.screenName ? { hall: session.screenName } : {}),
          url: bookingUrl,
        });
      }
    }
    byTitle.set(key, film);
  }
  return [...byTitle.values()].filter((film) => film.screenings.length);
}

async function scrapeMultikino(cinema) {
  const cookieJar = new Map();
  const html = await getText(cinema.url, { timeout: 15000, cookieJar });
  const cinemaId = multikinoCinemaId(html);
  if (!cinemaId) {
    const error = new Error('nie znaleziono cinemaId w danych strony Multikina');
    error.category = 'unsupported';
    throw error;
  }
  const endpoint = new URL(`${MULTIKINO_API_PATH}/showings/cinemas/${encodeURIComponent(cinemaId)}/films`, cinema.url);
  endpoint.searchParams.set('includesSession', 'true');
  endpoint.searchParams.set('includeSessionAttributes', 'true');
  const response = await getJson(endpoint, { timeout: 20000, referer: cinema.url, cookieJar });
  if (response?.responseCode !== 0) {
    const error = new Error(response?.errorMessage || `nieprawidłowa odpowiedź API Multikina (${response?.responseCode ?? 'brak kodu'})`);
    error.category = 'invalid_response';
    throw error;
  }
  if (response.result == null) return [];
  if (!Array.isArray(response.result)) {
    const error = new Error('API Multikina zwróciło nieprawidłowy format repertuaru');
    error.category = 'invalid_response';
    throw error;
  }
  return parseMultikinoRepertoire(response, cinema);
}

function failedStatus(cinema, error) {
  const category = error.category || 'network';
  const status = category === 'blocked_403' || category === 'rate_limit_429'
    ? 'blocked'
    : category === 'unsupported'
      ? 'unsupported'
      : 'error';
  return {
    id: cinema.id,
    city: cinema.city,
    cinema: cinema.name,
    url: cinema.url,
    driver: cinema.driver,
    status,
    screenings: 0,
    errorCategory: category,
    errorMessage: error.message,
    ...(cinema.sharedUrlGroup ? { sharedUrlGroup: cinema.sharedUrlGroup } : {}),
    ...(cinema.duplicateUrlIds?.length ? { duplicateUrlIds: cinema.duplicateUrlIds } : {}),
  };
}

async function scrapeCinema(cinema) {
  if (cinema.sharedUrlGroup && cinema.duplicateUrlIds?.length) {
    return {
      films: [],
      status: {
        id: cinema.id,
        city: cinema.city,
        cinema: cinema.name,
        url: cinema.url,
        driver: cinema.driver,
        status: 'unsupported',
        screenings: 0,
        errorCategory: 'shared_url',
        errorMessage: `URL współdzielony z: ${cinema.duplicateUrlIds.join(', ')}`,
        sharedUrlGroup: cinema.sharedUrlGroup,
        duplicateUrlIds: cinema.duplicateUrlIds,
      },
    };
  }

  try {
    let films;
    if (cinema.driver === 'cinema-city') films = await scrapeCinemaCity(cinema);
    else if (cinema.driver === 'multikino') films = await scrapeMultikino(cinema);
    else if (cinema.driver === 'jsonld' || cinema.driver === 'ticketing') {
      const parsed = structuredResult(await getText(cinema.url, { timeout: 15000 }), cinema);
      if (!parsed.recognized) {
        const error = new Error(parsed.validScripts
          ? 'struktura JSON-LD strony nie zawiera rozpoznawalnych seansów'
          : 'strona nie udostępnia obsługiwanej struktury JSON-LD');
        error.category = 'unsupported';
        throw error;
      }
      films = parsed.films;
    } else {
      const error = new Error(cinema.driver === 'aggregator'
        ? 'URL prowadzi do agregatora, nie do repertuaru pojedynczego kina'
        : 'brak adaptera dla tego drivera');
      error.category = 'unsupported';
      throw error;
    }
    const screenings = films.reduce((count, film) => count + film.screenings.length, 0);
    return {
      films,
      status: {
        id: cinema.id,
        city: cinema.city,
        cinema: cinema.name,
        url: cinema.url,
        driver: cinema.driver,
        status: screenings ? 'ok' : 'empty',
        screenings,
        ...(cinema.sharedUrlGroup ? { sharedUrlGroup: cinema.sharedUrlGroup } : {}),
      },
    };
  } catch (error) {
    return { films: [], status: failedStatus(cinema, error) };
  }
}

export async function scrapeWebCinemas(cinemas, log = console.log) {
  const results = await pMap(cinemas, scrapeCinema, 8);
  const cinemaStatuses = results.map(({ status }) => status);
  const failedCinemaIds = cinemaStatuses
    .filter((entry) => ['blocked', 'error', 'unsupported'].includes(entry.status))
    .map((entry) => entry.id);
  for (const entry of cinemaStatuses) {
    if (entry.status === 'ok') log(`  ${entry.cinema} (${entry.city}): ${entry.screenings} seansów`);
    else log(`  ! ${entry.cinema} (${entry.city}): ${entry.status} — ${entry.errorMessage || 'brak seansów'}`);
  }
  return {
    films: results.flatMap(({ films }) => films),
    cinemas,
    failedCinemaIds,
    cinemaStatuses,
  };
}
