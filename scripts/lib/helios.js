// Helios – publiczne API CMS-a (to samo, z którego korzysta helios.pl).
import { getJson, pMap, clean, uniq } from './util.js';
import { matchHeliosCinema } from './catalog.js';

const API = 'https://api.helios.pl/api/v1';

const names = (list) => uniq((list || []).map((x) => clean(x?.name)));

function langOf(print, isUa, isPolish) {
  if (isUa) return 'UA';
  const rel = print?.printRelease || '';
  if (/DUB/.test(rel)) return 'dubbing';
  if (/NAP/.test(rel)) return 'napisy';
  if (isPolish) return 'PL';
  return 'oryginał';
}

function screeningOf(s, print, cinema, extra) {
  const tech = [];
  const feature = s.cinemaScreen?.feature;
  if (feature) tech.push(feature);
  if (print?.soundType === 'ATM') tech.push('Atmos');
  return {
    c: cinema.id,
    t: s.timeFrom.slice(0, 16).replace(' ', 'T'),
    fmt: print?.printType || '2D',
    tech,
    url: `https://bilety.helios.pl/screen/${s.sourceId}?cinemaId=${s.cinemaSourceId}`,
    ...extra,
  };
}

function baseFilm(m) {
  return {
    heliosId: m.id,
    title: clean(m.title),
    originalTitle: clean(m.titleOriginal) || null,
    premiereDate: m.premiereDate || m.cinemaPremiereDate || null,
    duration: m.duration || null,
    age: m.age ?? null,
    genres: names(m.genres),
    flags: names(m.flags),
    trailer: m.trailers?.[0]?.youtubeCode || null,
    slug: m.slug,
    screenings: [],
  };
}

export async function scrapeHelios(records, log = console.log) {
  const films = new Map(); // heliosId -> film
  const events = new Map(); // eventId -> wydarzenie wielofilmowe
  const upcoming = new Map();
  const cinemaStatuses = [];
  const apiCinemas = (await getJson(`${API}/cinemas`)).data || [];
  const matches = records.flatMap((record) => {
    const apiCinema = matchHeliosCinema(record, apiCinemas);
    if (!apiCinema) {
      cinemaStatuses.push({
        id: record.id,
        city: record.city,
        cinema: record.name,
        url: record.url,
        driver: 'helios',
        status: 'unsupported',
        screenings: 0,
        errorCategory: 'mapping',
        errorMessage: 'nie znaleziono kina w API Heliosa',
      });
      return [];
    }
    return [{ record, apiCinema }];
  });
  const apiByRecord = new Map(matches.map(({ record, apiCinema }) => [record.id, apiCinema]));
  const cinemas = records.map((record) => {
    const apiCinema = apiByRecord.get(record.id);
    const loc = apiCinema?.location || {};
    return {
      id: record.id,
      chain: 'Helios',
      name: record.name,
      city: record.city,
      place: record.place,
      color: record.color,
      address: record.address || [loc.street, [loc.postalCode, loc.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null,
      lat: loc.latitude ?? null,
      lng: loc.longitude ?? null,
      url: record.url,
      features: [apiCinema?.isImax && 'IMAX', (apiCinema?.isDream || apiCinema?.isPartialDream) && 'Dream', apiCinema?.isAllLaser && 'Laser'].filter(Boolean),
      screens: apiCinema?.screensNumber ?? null,
      seats: apiCinema?.seatsNumber ?? null,
    };
  });

  await pMap(matches, async ({ record: cinema, apiCinema: ci }) => {
    let count = 0;
    try {
      const rep = await getJson(`${API}/cinemas/${ci.id}/screenings`);
      const cinemaUrl = cinema.url;
      const data = rep.data;
      if (!data?.screenings) throw new Error('API nie zwróciło repertuaru');
      const getFilm = (m) => {
        if (!films.has(m.id)) films.set(m.id, { ...baseFilm(m), cinemaUrls: {} });
        const f = films.get(m.id);
        f.cinemaUrls[cinema.id] = `${cinemaUrl}/filmy/${m.slug}-${m.id}`;
        return f;
      };

      for (const day of Object.keys(data.screenings || {})) {
        for (const [key, entry] of Object.entries(data.screenings[day])) {
          const entryFlags = (entry.flags || []).map(clean).filter(Boolean);
          if (key.startsWith('m')) {
            const m = data.movies?.[key];
            if (!m) continue;
            const f = getFilm(m);
            const isUa = f.flags.includes('Wersja językowa UA');
            const isPl = f.flags.includes('Film polski');
            for (const s of entry.screenings || []) {
              f.screenings.push(screeningOf(s, s.moviePrint, cinema, { lang: langOf(s.moviePrint, isUa, isPl), tags: entryFlags }));
              count++;
            }
          } else {
            const ev = data.events?.[key];
            if (!ev) continue;
            for (const s of entry.screenings || []) {
              const sm = s.screeningMovies || [];
              count++;
              if (sm.length === 1 && sm[0].movie) {
                // Wydarzenie z jednym filmem (np. Kino Konesera) – seans przypisujemy do filmu.
                const m = sm[0].movie;
                const f = getFilm(m);
                const isUa = f.flags.includes('Wersja językowa UA');
                const isPl = f.flags.includes('Film polski');
                f.screenings.push(
                  screeningOf(s, sm[0].moviePrint, cinema, {
                    lang: langOf(sm[0].moviePrint, isUa, isPl),
                    tags: entryFlags,
                    note: clean(ev.name),
                  }),
                );
              } else {
                // Maratony, zestawy, transmisje – osobna pozycja.
                if (!events.has(ev.id)) {
                  events.set(ev.id, {
                    heliosEventId: ev.id,
                    isEvent: true,
                    title: clean(ev.name),
                    duration: ev.duration || null,
                    age: ev.age ?? null,
                    genres: names(ev.genres),
                    flags: [],
                    trailer: ev.trailers?.[0]?.youtubeCode || null,
                    slug: ev.slug,
                    parts: uniq(sm.map((x) => clean(x.movie?.title))),
                    cinemaUrls: {},
                    screenings: [],
                  });
                }
                const e = events.get(ev.id);
                e.cinemaUrls[cinema.id] = `${cinemaUrl}/wydarzenie/${ev.slug}-${ev.id}`;
                e.screenings.push(screeningOf(s, sm[0]?.moviePrint, cinema, { lang: null, tags: entryFlags }));
              }
            }
          }
        }
      }
      cinemaStatuses.push({
        id: cinema.id,
        city: cinema.city,
        cinema: cinema.name,
        url: cinema.url,
        driver: 'helios',
        status: count ? 'ok' : 'empty',
        screenings: count,
      });
    } catch (error) {
      const category = error.category || 'network';
      cinemaStatuses.push({
        id: cinema.id,
        city: cinema.city,
        cinema: cinema.name,
        url: cinema.url,
        driver: 'helios',
        status: category === 'blocked_403' || category === 'rate_limit_429' ? 'blocked' : 'error',
        screenings: 0,
        errorCategory: category,
        errorMessage: error.message,
      });
    }
  }, 4);
  for (const entry of cinemaStatuses) {
    if (entry.status === 'ok') log(`  ${entry.cinema} (${entry.city}): ${entry.screenings} seansów`);
    else log(`  ! ${entry.cinema} (${entry.city}): ${entry.status} — ${entry.errorMessage || 'brak seansów'}`);
  }
  const failedCinemaIds = cinemaStatuses
    .filter((entry) => ['blocked', 'error', 'unsupported'].includes(entry.status))
    .map((entry) => entry.id);
  return {
    cinemas,
    films: [...films.values()],
    events: [...events.values()],
    upcoming: [...upcoming.values()],
    failedCinemaIds,
    cinemaStatuses,
  };
}
