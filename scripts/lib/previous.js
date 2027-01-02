// Poprzedni repertuar: gdy kino nie odda nowych danych, zostają jego seanse z ostatniego udanego pobrania.
import fs from 'node:fs/promises';
import { HELIOS_RECORDS, WEB_RECORDS } from './catalog.js';
import { GCF_CINEMA } from './gcf.js';
import { getJson, norm } from './util.js';

export const HELIOS = { id: 'helios', name: 'Helios', cinemaIds: HELIOS_RECORDS.map((c) => c.id) };
export const GCF = { id: 'gcf', name: 'GCF', cinemaIds: [GCF_CINEMA.id] };
export const WEB = { id: 'web', name: 'Pozostałe kina', cinemaIds: WEB_RECORDS.map((c) => c.id) };

/** Adres opublikowanej strony: SITE_URL albo GitHub Pages repozytorium, w którym działa akcja. */
function siteUrl() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY || '').split('/');
  const url = process.env.SITE_URL || (repo && `https://${owner}.github.io/${repo}`);
  return url ? `${url.replace(/\/+$/, '')}/` : null;
}

/**
 * Ostatnio zapisany repertuar: z dysku, a gdy go nie ma (GitHub Actions startuje z pustym katalogiem),
 * z opublikowanej strony. Zwraca null, jeśli nic jeszcze nie opublikowano; błąd sieci jest rzucany dalej.
 */
export async function readPrevious(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {}
  const site = siteUrl();
  if (!site) return null;
  const data = await getJson(`${site}data/repertoire.json?t=${Date.now()}`, { allow404: true });
  return data;
}

/** Wyciąga z gotowego repertuaru dane jednego źródła w postaci, którą zwraca jego scraper. */
function restore(prev, { cinemaIds }, today) {
  const own = (c) => cinemaIds.includes(c);
  const raw = (item) => {
    const links = item.links.filter((l) => own(l.c));
    return { ...item, flags: item.polish ? ['Film polski'] : [], cinemaUrls: Object.fromEntries(links.map((l) => [l.c, l.url])), url: links[0]?.url };
  };
  const films = (prev?.films || [])
    .map((f) => ({ ...raw(f), isEvent: !!f.parts, screenings: f.screenings.filter((s) => own(s.c) && s.t.slice(0, 10) >= today) }))
    .filter((f) => f.screenings.length);
  return {
    cinemas: (prev?.cinemas || []).filter((c) => own(c.id)),
    films: films.filter((f) => !f.isEvent),
    events: films.filter((f) => f.isEvent),
    upcoming: (prev?.upcoming || []).filter((u) => u.links.some((l) => own(l.c))).map(raw),
  };
}

const allFilms = (data) => [...data.films, ...(data.events || [])];
const signature = (data, now) => [...new Set(allFilms(data).flatMap((f) => f.screenings).filter((s) => s.t >= now).map((s) => `${s.c}|${s.t}|${s.url}`))].sort().join('\n');

function keepFailedCinemaShows(fresh, old, failedIds) {
  if (!failedIds?.length) return fresh;
  const failed = new Set(failedIds);
  const result = { ...fresh, films: [...fresh.films], events: [...(fresh.events || [])] };
  for (const previous of allFilms(old)) {
    const screenings = previous.screenings.filter((screening) => failed.has(screening.c));
    if (!screenings.length) continue;
    const current = allFilms(result).find((film) => norm(film.title) === norm(previous.title));
    if (current) current.screenings.push(...screenings);
    else result.films.push({ ...previous, screenings });
  }
  return result;
}

/**
 * Wybiera dane źródła: świeże, a po błędzie lub pustej odpowiedzi poprzednie.
 * `result` to wynik z Promise.allSettled. `info` trafia do stopki strony, `status`:
 * new – nowe dane, same – bez zmian, kept – został poprzedni repertuar, empty – nie ma nawet poprzedniego.
 */
export function settleSource(source, result, prev, now) {
  const old = restore(prev, source, now.slice(0, 10));
  const fresh = result.value;
  const info = { id: source.id, name: source.name };
  if (fresh) {
    const data = keepFailedCinemaShows(fresh, old, fresh.failedCinemaIds);
    const status = fresh.failedCinemaIds?.length
      ? 'partial'
      : allFilms(data).length
        ? signature(data, now) === signature(old, now) ? 'same' : 'new'
        : 'empty';
    return { data, info: { ...info, status, failed: fresh.failedCinemaIds?.length || 0, at: now } };
  }
  return {
    data: {
      ...old,
      cinemas: fresh?.cinemas.length ? fresh.cinemas : old.cinemas,
      upcoming: fresh?.upcoming.length ? fresh.upcoming : old.upcoming,
    },
    info: {
      ...info,
      status: allFilms(old).length ? 'kept' : 'empty',
      reason: result.reason ? 'error' : 'empty',
      at: prev?.sources?.find((s) => s.id === source.id)?.at || prev?.generatedAt || null,
    },
  };
}
