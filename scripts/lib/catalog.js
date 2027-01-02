import { readFile } from 'node:fs/promises';
import { norm, slugify } from './util.js';

const rows = JSON.parse(await readFile(new URL('../cinemas.json', import.meta.url), 'utf8'));
const ids = new Set();
const drivers = new Set(['helios', 'gcf', 'cinema-city', 'multikino', 'jsonld', 'ticketing', 'aggregator', 'unsupported']);
const legacyHeliosIds = new Map([
  ['gdansk|helios metropolia', 'helios-gdansk-metropolia'],
  ['gdansk|helios forum dream', 'helios-gdansk-forum'],
  ['gdynia|helios dream imax', 'helios-gdynia'],
  ['tczew|helios', 'helios-tczew'],
  ['grudziadz|helios dream', 'helios-grudziadz'],
  ['koszalin|helios dream', 'helios-koszalin'],
]);

function normalizeUrl(value, row) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Brak URL kina: ${row.name} (${row.city})`);
  }
  const raw = value.trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error(`Nieprawidłowy URL kina "${raw}": ${row.name} (${row.city})`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`Niedozwolony protokół URL kina "${raw}": ${row.name} (${row.city})`);
  }
  url.hash = '';
  return url.href;
}

function urlKey(value) {
  const url = new URL(value);
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.href;
}

const catalog = rows.map((row) => {
  const url = normalizeUrl(row.url, row);
  const driver = row.driver;
  if (!drivers.has(driver)) {
    throw new Error(`Brak jawnego lub nieznany driver "${driver || ''}": ${row.name} (${row.city})`);
  }
  const isHelios = driver === 'helios';
  const isGcf = driver === 'gcf';
  const legacyId = isHelios ? legacyHeliosIds.get(`${norm(row.city)}|${norm(row.name)}`) : null;
  const baseId = isGcf ? 'gcf' : legacyId || slugify(`${row.city} ${row.name}`);
  let id = baseId;
  for (let suffix = 2; ids.has(id); suffix++) id = `${baseId}-${suffix}`;
  ids.add(id);
  return {
    id,
    city: row.city,
    name: row.name,
    address: row.address || null,
    url,
    chain: isHelios ? 'Helios' : isGcf ? 'GCF' : driver === 'cinema-city' ? 'Cinema City' : driver === 'multikino' ? 'Multikino' : row.name.split(/\s+/)[0],
    place: row.name,
    color: isHelios ? 'c3' : isGcf ? 'c4' : null,
    features: [],
    driver,
    kind: isHelios ? 'helios' : isGcf ? 'gcf' : 'web',
    sharedUrlGroup: row.sharedUrlGroup || null,
  };
});

const byUrl = new Map();
for (const cinema of catalog) {
  const key = urlKey(cinema.url);
  byUrl.set(key, [...(byUrl.get(key) || []), cinema]);
}
for (const group of byUrl.values()) {
  if (group.length < 2) continue;
  const groupName = group.find((cinema) => cinema.sharedUrlGroup)?.sharedUrlGroup ||
    `shared-${slugify(group.map((cinema) => cinema.name).join(' '))}`;
  for (const cinema of group) {
    cinema.sharedUrlGroup = groupName;
    cinema.duplicateUrlIds = group.filter((other) => other.id !== cinema.id).map((other) => other.id);
  }
}

export const CINEMA_CATALOG = catalog;
export const HELIOS_RECORDS = CINEMA_CATALOG.filter((cinema) => cinema.driver === 'helios');
export const WEB_RECORDS = CINEMA_CATALOG.filter((cinema) => !['helios', 'gcf'].includes(cinema.driver));
export const CATALOG_URL_DUPLICATES = CINEMA_CATALOG.filter((cinema) => cinema.duplicateUrlIds?.length);

export function matchHeliosCinema(record, apiCinemas) {
  const addressKey = (value) => norm(value)
    .replace(/^(ul|aleja|al|plac|pl|osiedle|os)\s+/, '')
    .replace(/\bgen\b/g, 'generala')
    .replace(/\bal\b/g, 'aleja');
  const recordAddress = addressKey(record.address || '');
  const city = norm(record.city);
  const exact = apiCinemas.find((cinema) => {
    const loc = cinema.location || {};
    const apiAddress = addressKey(loc.street || '');
    return norm(loc.city || '') === city && apiAddress && apiAddress === recordAddress;
  });
  if (exact) return exact;

  return apiCinemas.find((cinema) => {
    const loc = cinema.location || {};
    const apiAddress = addressKey(loc.street || '');
    return norm(loc.city || '') === city &&
      apiAddress && recordAddress &&
      (apiAddress.includes(recordAddress) || recordAddress.includes(apiAddress));
  }) || null;
}
