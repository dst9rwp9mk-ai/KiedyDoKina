// Helios – publiczne API CMS-a (to samo, z którego korzysta helios.pl).
import { getJson, pMap, htmlToText, clean, splitPeople, uniq } from './util.js';

const API = 'https://api.helios.pl/api/v1';

/** Kina Heliosa w Trójmieście (id z API). */
export const HELIOS_CINEMAS = [
  { id: 'helios-gdansk-metropolia', apiId: 18, name: 'Helios Gdańsk Metropolia', city: 'Gdańsk', place: 'Galeria Metropolia', color: 'c3' },
  { id: 'helios-gdansk-forum', apiId: 13, name: 'Helios Gdańsk Forum', city: 'Gdańsk', place: 'Forum Gdańsk', color: 'c3' },
  { id: 'helios-gdynia', apiId: 23, name: 'Helios Gdynia', city: 'Gdynia', place: 'Centrum Riviera', color: 'c3' },
  { id: 'helios-tczew', apiId: 30, name: 'Helios Tczew', city: 'Tczew', place: 'Galeria Kociewska', color: 'c3' },
  { id: 'helios-grudziadz', apiId: 19, name: 'Helios Grudziądz', city: 'Grudziądz', place: 'Galeria Alfa', color: 'c3' },
  { id: 'helios-koszalin', apiId: 54, name: 'Helios Koszalin', city: 'Koszalin', place: 'Galeria Emka', color: 'c3' },
];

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
    poster: m.posterPhoto?.url || null,
    trailer: m.trailers?.[0]?.youtubeCode || null,
    slug: m.slug,
    screenings: [],
  };
}

function applyDetails(film, d) {
  if (!d) return;
  film.year = d.productionYear || null;
  film.country = clean(d.country) || null;
  film.directors = splitPeople(d.director);
  film.cast = splitPeople(d.cast).slice(0, 8);
  film.description = htmlToText(d.description) || clean(d.summary) || null;
  film.summary = clean(d.summary) || null;
  film.backdrop = d.bigPhoto?.url || d.backgroundPhoto?.url || d.photos?.[0]?.url || null;
  film.photos = (d.photos || []).map((p) => p.url).filter(Boolean).slice(0, 6);
  film.distributor = clean(d.distributor?.name) || null;
  film.premiereDate = film.premiereDate || d.premiereDate || d.worldPremiereDate || null;
  if (!film.trailer) film.trailer = d.trailers?.[0]?.youtubeCode || null;
  if (!film.poster) film.poster = d.posterPhoto?.url || null;
}

export async function scrapeHelios(log = console.log) {
  const films = new Map(); // heliosId -> film
  const events = new Map(); // eventId -> wydarzenie wielofilmowe
  const upcoming = new Map();
  const cinemas = [];

  for (const cinema of HELIOS_CINEMAS) {
    const [info, rep, forecasts] = await Promise.all([
      getJson(`${API}/cinemas/${cinema.apiId}`).catch(() => null),
      getJson(`${API}/cinemas/${cinema.apiId}/screenings`),
      getJson(`${API}/cinemas/${cinema.apiId}/movies/forecasts`).catch(() => null),
    ]);
    const ci = info?.data || {};
    const loc = ci.location || {};
    cinemas.push({
      id: cinema.id,
      chain: 'Helios',
      name: cinema.name,
      city: cinema.city,
      place: cinema.place,
      color: cinema.color,
      address: [loc.street, [loc.postalCode, loc.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null,
      lat: loc.latitude ?? null,
      lng: loc.longitude ?? null,
      url: `https://helios.pl/${ci.slugCity || (cinema.city === 'Gdynia' ? 'gdynia' : 'gdansk')}/${ci.slug || 'kino-helios'}`,
      features: [ci.isImax && 'IMAX', (ci.isDream || ci.isPartialDream) && 'Dream', ci.isAllLaser && 'Laser'].filter(Boolean),
      screens: ci.screensNumber ?? null,
      seats: ci.seatsNumber ?? null,
    });
    const cinemaUrl = cinemas.at(-1).url;

    const data = rep.data;
    let count = 0;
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
                  poster: ev.posterPhoto?.url || null,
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

    for (const m of forecasts?.data || []) {
      if (!upcoming.has(m.id)) upcoming.set(m.id, { ...baseFilm(m), summary: clean(m.summary) || null, cinemaUrls: {}, announcedIn: [] });
      const u = upcoming.get(m.id);
      u.announcedIn.push(cinema.id);
      u.cinemaUrls[cinema.id] = `${cinemaUrl}/filmy/${m.slug}-${m.id}`;
    }
    log(`  ${cinema.name}: ${count} seansów`);
  }

  // Szczegóły filmów (opis, reżyser, obsada, kadry) – jeden strzał na film.
  const needDetails = [...films.values(), ...[...upcoming.values()].filter((u) => !films.has(u.heliosId))];
  await pMap(
    needDetails,
    async (f) => {
      const d = await getJson(`${API}/movies/${f.heliosId}`, { allow404: true });
      applyDetails(f, d?.data);
    },
    6,
  );
  await pMap(
    [...events.values()],
    async (e) => {
      const d = (await getJson(`${API}/events/${e.heliosEventId}`, { allow404: true }))?.data;
      if (!d) return;
      e.description = htmlToText(d.description) || clean(d.summary) || null;
      e.summary = clean(d.summary) || null;
      e.backdrop = d.bigPhoto?.url || d.backgroundPhoto?.url || null;
      e.tagsFromProject = clean(d.project?.name) || null;
    },
    6,
  );

  return { cinemas, films: [...films.values()], events: [...events.values()], upcoming: [...upcoming.values()] };
}
