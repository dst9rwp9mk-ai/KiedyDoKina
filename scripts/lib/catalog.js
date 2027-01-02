import { readFile } from 'node:fs/promises';
import { norm, slugify } from './util.js';

const rows = JSON.parse(await readFile(new URL('../cinemas.json', import.meta.url), 'utf8'));
const ids = new Set();
const legacyHeliosIds = new Map([
  ['gdansk|helios metropolia', 'helios-gdansk-metropolia'],
  ['gdansk|helios forum dream', 'helios-gdansk-forum'],
  ['gdynia|helios dream imax', 'helios-gdynia'],
  ['tczew|helios', 'helios-tczew'],
  ['grudziadz|helios dream', 'helios-grudziadz'],
  ['koszalin|helios dream', 'helios-koszalin'],
]);

export const CINEMA_CATALOG = rows.map((row) => {
  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(row.url) ? row.url : `https://${row.url}`);
  const isHelios = url.hostname.endsWith('helios.pl');
  const isGcf = url.hostname === 'gcf.org.pl';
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
    url: url.href,
    chain: isHelios ? 'Helios' : isGcf ? 'GCF' : row.name.split(/\s+/)[0],
    place: row.name,
    color: isHelios ? 'c3' : isGcf ? 'c4' : null,
    features: [],
    ...(isHelios ? { kind: 'helios' } : isGcf ? { kind: 'gcf' } : { kind: 'web' }),
  };
});

export const HELIOS_RECORDS = CINEMA_CATALOG.filter((cinema) => cinema.kind === 'helios');
export const WEB_RECORDS = CINEMA_CATALOG.filter((cinema) => cinema.kind === 'web');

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
