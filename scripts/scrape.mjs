#!/usr/bin/env node
// Zbiera repertuar Heliosa Gdynia i GCF, dokleja oceny z serwisów filmowych, zapisuje dane dla strony.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scrapeHelios } from './lib/helios.js';
import { scrapeGcf } from './lib/gcf.js';
import { buildRepertoire } from './lib/build.js';
import { GCF, HELIOS, readPrevious, settleSource } from './lib/previous.js';
import { nowWarsaw } from './lib/util.js';
import { localizeImages } from './lib/images.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const OUT = path.join(PUBLIC, 'data/repertoire.json');
const CACHE_DIR = path.join(ROOT, 'data');
const FW_CACHE = path.join(CACHE_DIR, 'filmweb-cache.json');
const MC_CACHE = path.join(CACHE_DIR, 'metacritic-cache.json');
const RT_CACHE = path.join(CACHE_DIR, 'rottentomatoes-cache.json');
const HISTORY = path.join(CACHE_DIR, 'history.json');

const log = (...a) => console.log(...a);
const readJson = async (p, fallback) => {
  try {
    return JSON.parse(await fs.readFile(p, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = async (p, data, pretty = false) => {
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, pretty ? 1 : 0));
  await fs.rename(tmp, p); // podmiana atomowa – strona nigdy nie zobaczy połowy pliku
};

async function main() {
  const started = Date.now();
  const now = nowWarsaw();
  const today = now.slice(0, 10);
  log(`▶ Kiedy do kina? – zbieranie repertuaru (${now.replace('T', ' ')})`);

  // awaria jednego źródła nie przerywa pracy – zostaje jego poprzedni repertuar
  const [previous, ...results] = await Promise.allSettled([readPrevious(OUT), scrapeHelios(log), scrapeGcf(log)]);
  const [helios, gcf] = [HELIOS, GCF].map((source, i) => settleSource(source, results[i], previous.value, now));
  const sources = [helios.info, gcf.info];
  for (const [i, s] of sources.entries()) {
    if (!s.reason) continue;
    console.warn(`  ! ${s.name}: ${results[i].reason?.message || 'pusty repertuar'} – ${s.status === 'kept' ? `zostaje poprzedni z ${s.at.replace('T', ' ')}` : 'nie ma poprzedniego'}`);
    // bez poprzednich danych publikacja skasowałaby seanse tego kina ze strony
    if (previous.reason) throw new Error(`Nie udało się odczytać poprzedniego repertuaru: ${previous.reason.message}`);
  }
  if (!previous.value && sources.every((s) => s.status === 'empty')) throw new Error('Żadne kino nie podało repertuaru i nie ma poprzednich danych.');

  const { out, filmwebCache, metacriticCache, rottenTomatoesCache, history } = await buildRepertoire({
    helios: helios.data,
    gcf: gcf.data,
    filmwebCache: await readJson(FW_CACHE, {}),
    metacriticCache: await readJson(MC_CACHE, {}),
    rottenTomatoesCache: await readJson(RT_CACHE, {}),
    history: await readJson(HISTORY, {}),
    today,
    log,
  });
  await writeJson(FW_CACHE, filmwebCache, true);
  await writeJson(MC_CACHE, metacriticCache, true);
  await writeJson(RT_CACHE, rottenTomatoesCache, true);
  await writeJson(HISTORY, history, true);

  await localizeImages([...out.films, ...out.upcoming], PUBLIC, log);

  await writeJson(OUT, { ...out, sources });
  log(`✔ Zapisano ${out.stats.films} tytułów, ${out.stats.screenings} seansów, ${out.stats.upcoming} zapowiedzi → ${path.relative(ROOT, OUT)} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

main().catch((err) => {
  console.error(`✖ ${err.stack || err.message}`);
  process.exit(1);
});
