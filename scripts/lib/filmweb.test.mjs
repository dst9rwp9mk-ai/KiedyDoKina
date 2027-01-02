import assert from 'node:assert/strict';
import test from 'node:test';
import { enrichWithFilmweb, parseFilmReleaseDates } from './filmweb.js';

test('uses Poland public release date and keeps world premiere separate', () => {
  const page = `window.IRI.setSource('filmDates', {
    countryPublicReleaseDate: { country: "PL", dateInt: 20270101 },
    worldReleaseDate: { country: "FR", dateInt: 20260515 },
    worldPublicReleaseDate: { country: "BR", dateInt: 20261011 }
  });`;

  assert.deepEqual(parseFilmReleaseDates(page), {
    polishPremiereDate: '2027-01-01',
    worldPremiereDate: '2026-05-15',
  });
});

test('does not treat another country release or invalid dates as a Polish premiere', () => {
  const page = `IRI.setSource('filmDates', {
    countryPublicReleaseDate: { country: "FR", dateInt: 20260515 },
    worldReleaseDate: { country: "FR", dateInt: 20260230 }
  });`;

  assert.deepEqual(parseFilmReleaseDates(page), {
    polishPremiereDate: null,
    worldPremiereDate: null,
  });
});

test('reports when the Filmweb page has no release-date source', () => {
  assert.equal(parseFilmReleaseDates('<html></html>'), null);
});

test('keeps the first matched poster and backdrop URLs in the cache', async () => {
  const today = '2027-01-02';
  const item = { title: 'Film testowy', year: 2026, directors: [] };
  const cache = {
    match: { 'film testowy|2026|': { id: 'film-1' } },
    preview: {
      'film-1': {
        title: { title: 'Film testowy' },
        year: 2026,
        poster: { path: 'poster-$' },
        coverPhoto: { photo: { sourcePath: 'backdrop-$' } },
      },
    },
    rating: { 'film-1': { at: today, rate: 7.5 } },
    dates: { 'film-1': { at: today, polishPremiereDate: null, worldPremiereDate: null } },
    images: {
      'film-1': {
        poster: 'https://images.example/selected-poster.jpg',
        backdrop: 'https://images.example/selected-backdrop.jpg',
      },
    },
  };

  await enrichWithFilmweb([item], cache, today, () => {});

  assert.equal(item.fwMeta.poster, 'https://images.example/selected-poster.jpg');
  assert.equal(item.fwMeta.backdrop, 'https://images.example/selected-backdrop.jpg');
  assert.deepEqual(cache.images['film-1'], {
    poster: 'https://images.example/selected-poster.jpg',
    backdrop: 'https://images.example/selected-backdrop.jpg',
  });
});
