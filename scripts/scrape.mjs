#!/usr/bin/env node
// Zbiera repertuary, oceny i zdalne adresy obrazów do szczegółów filmów.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scrapeHelios } from './lib/helios.js';
import { GCF_CINEMA, scrapeGcf } from './lib/gcf.js';
import { scrapeWebCinemas } from './lib/catalog-scraper.js';
import { buildRepertoire } from './lib/build.js';
import { enrichWithFilmweb } from './lib/filmweb.js';
import { enrichWithMetacritic } from './lib/metacritic.js';
import { enrichWithCinemaImages } from './lib/cinema-images.js';
import { GCF, HELIOS, WEB, readPrevious, settleSource } from './lib/previous.js';
import { enrichWithRottenTomatoes } from './lib/rottentomatoes.js';
import { nowWarsaw } from './lib/util.js';
import { HELIOS_RECORDS, WEB_RECORDS } from './lib/catalog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const OUT = path.join(PUBLIC, 'data/repertoire.json');
const CACHE_DIR = path.join(ROOT, 'data');
const HISTORY = path.join(CACHE_DIR, 'history.json');
const RATINGS_CACHE = path.join(CACHE_DIR, 'ratings.json');
const SCRAPE_REPORT = path.join(CACHE_DIR, 'scrape-report.json');
const diagnosticsOnly = process.argv.includes('--diagnostics-only');

const log = (...a) => console.log(...a);
const writeJson = async (p, data, pretty = false) => {
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, pretty ? 1 : 0));
  await fs.rename(tmp, p); // podmiana atomowa – strona nigdy nie zobaczy połowy pliku
};

function statusForFailure(record, error) {
  const category = error?.category || 'network';
  return {
    id: record.id,
    city: record.city,
    cinema: record.name,
    url: record.url,
    driver: record.driver,
    status: category === 'blocked_403' || category === 'rate_limit_429'
      ? 'blocked'
      : category === 'unsupported'
        ? 'unsupported'
        : 'error',
    screenings: 0,
    errorCategory: category,
    errorMessage: error?.message || 'scraper zakończył się bez wyniku',
  };
}

function sourceStatuses(result, records) {
  if (result.status === 'fulfilled' && Array.isArray(result.value?.cinemaStatuses)) {
    return result.value.cinemaStatuses;
  }
  const error = result.status === 'rejected' ? result.reason : null;
  return records.map((record) => statusForFailure(record, error));
}

function logReportSummary(statusCounts) {
  const summary = Object.entries(statusCounts).map(([status, count]) => `${status} ${count}`).join(', ');
  const report = path.relative(ROOT, SCRAPE_REPORT);
  log(`Raport kin: ${summary} → ${report}`);
  const problems = statusCounts.blocked + statusCounts.error + statusCounts.unsupported;
  // Pojedyncze zablokowane lub nieobsługiwane źródła są trwałe, a dane i tak zostały zapisane:
  // ostrzeżenie (adnotacja GitHub Actions) zamiast kodu błędu, żeby nie blokować publikacji strony.
  if (problems > 0) {
    console.warn(`  ! Scraper: ${problems} źródeł wymaga uwagi (${summary}) – szczegóły w ${report}`);
    console.log(`::warning title=Scraper: źródła wymagające uwagi::${summary} – szczegóły w ${report}`);
  }
  // Brak choć jednego działającego kina oznacza, że przebieg nic nie wniósł – to nadal błąd.
  if (statusCounts.ok === 0) {
    console.error(`✖ Scraper nie pobrał repertuaru żadnego kina (${summary}) – szczegóły w ${report}`);
    process.exitCode = 1;
  }
}

async function main() {
  const started = Date.now();
  const now = nowWarsaw();
  const today = now.slice(0, 10);
  log(`▶ Kiedy do kina? – zbieranie repertuaru (${now.replace('T', ' ')})`);

  // awaria jednego źródła nie przerywa pracy – zostaje jego poprzedni repertuar
  const [previous, ...results] = await Promise.allSettled([
    diagnosticsOnly ? Promise.resolve(null) : readPrevious(OUT),
    scrapeHelios(HELIOS_RECORDS, log),
    scrapeGcf(log),
    scrapeWebCinemas(WEB_RECORDS, log),
  ]);
  const cinemaStatuses = [
    ...sourceStatuses(results[0], HELIOS_RECORDS),
    ...sourceStatuses(results[1], [GCF_CINEMA]),
    ...sourceStatuses(results[2], WEB_RECORDS),
  ].sort((a, b) => a.city.localeCompare(b.city, 'pl') || a.cinema.localeCompare(b.cinema, 'pl'));
  const statusCounts = Object.fromEntries(
    ['ok', 'empty', 'blocked', 'error', 'unsupported'].map((status) => [
      status,
      cinemaStatuses.filter((entry) => entry.status === status).length,
    ]),
  );
  await writeJson(SCRAPE_REPORT, {
    generatedAt: now,
    summary: statusCounts,
    cinemas: cinemaStatuses,
  }, true);
  if (diagnosticsOnly) {
    logReportSummary(statusCounts);
    return;
  }

  const [helios, gcf, web] = [HELIOS, GCF, WEB].map((source, i) => settleSource(source, results[i], previous.value, now));
  const previousImages = new Map(
    [...(previous.value?.films || []), ...(previous.value?.upcoming || [])]
      .filter((film) => film.poster || film.backdrop)
      .map((film) => [film.id, { poster: film.poster, backdrop: film.backdrop }]),
  );
  const sources = [helios.info, gcf.info, web.info];
  for (const [i, s] of sources.entries()) {
    if (!s.reason) continue;
    console.warn(`  ! ${s.name}: ${results[i].reason?.message || 'pusty repertuar'} – ${s.status === 'kept' ? `zostaje poprzedni z ${s.at.replace('T', ' ')}` : 'nie ma poprzedniego'}`);
    // bez poprzednich danych publikacja skasowałaby seanse tego kina ze strony
    if (previous.reason) throw new Error(`Nie udało się odczytać poprzedniego repertuaru: ${previous.reason.message}`);
  }
  if (!previous.value && sources.every((s) => s.status === 'empty')) throw new Error('Żadne kino nie podało repertuaru i nie ma poprzednich danych.');

  const { out, history } = await buildRepertoire({
    helios: {
      ...helios.data,
      cinemas: [...helios.data.cinemas, ...web.data.cinemas],
      films: [...helios.data.films, ...web.data.films],
    },
    gcf: gcf.data,
    history: JSON.parse(await fs.readFile(HISTORY, 'utf8').catch(() => '{}')),
    today,
  });
  const ratingCache = JSON.parse(await fs.readFile(RATINGS_CACHE, 'utf8').catch(() => '{}'));
  ratingCache.filmweb ||= {};
  ratingCache.metacritic ||= {};
  ratingCache.rottenTomatoes ||= {};
  ratingCache.cinemaImages ||= {};
  const ratingItems = [
    ...out.films.filter((film) => film.kind === 'film'),
    ...out.upcoming.filter((film) => !film.filmId),
  ];
  out.stats.filmweb = await enrichWithFilmweb(ratingItems, ratingCache.filmweb, today, log);
  await writeJson(RATINGS_CACHE, ratingCache, true);
  out.stats.metacritic = await enrichWithMetacritic(ratingItems, ratingCache.metacritic, today, log);
  await writeJson(RATINGS_CACHE, ratingCache, true);
  out.stats.rottenTomatoes = await enrichWithRottenTomatoes(ratingItems, ratingCache.rottenTomatoes, today, log);
  const imageItems = [...out.films, ...out.upcoming];
  for (const film of imageItems) {
    const savedImages = previousImages.get(film.id);
    const cachedImages = film.fw?.id ? (ratingCache.filmweb.images[film.fw.id] ||= {}) : {};
    film.poster = savedImages?.poster || film.poster || cachedImages.poster || film.fwMeta?.poster || null;
    film.backdrop = savedImages?.backdrop || film.backdrop || cachedImages.backdrop || film.fwMeta?.backdrop || null;
    if (film.fw?.id) {
      cachedImages.poster = film.poster;
      cachedImages.backdrop = film.backdrop;
    }
  }
  await enrichWithCinemaImages(imageItems, ratingCache.cinemaImages, log);
  for (const film of imageItems) {
    delete film.fwMeta;
  }
  for (const film of out.films) {
    const firstShow = history[film.id]?.firstShow;
    if (firstShow) {
      film.firstShow = film.polishPremiereDate && film.polishPremiereDate <= firstShow
        ? film.polishPremiereDate
        : firstShow;
    }
  }
  await writeJson(RATINGS_CACHE, ratingCache, true);
  await writeJson(HISTORY, history, true);

  await writeJson(OUT, { ...out, sources });
  log(`✔ Zapisano ${out.stats.films} tytułów, ${out.stats.screenings} seansów, ${out.stats.upcoming} zapowiedzi → ${path.relative(ROOT, OUT)} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  logReportSummary(statusCounts);
}

main().catch((err) => {
  console.error(`✖ ${err.stack || err.message}`);
  process.exit(1);
});
