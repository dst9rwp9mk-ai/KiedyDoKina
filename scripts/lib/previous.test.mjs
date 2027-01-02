import assert from 'node:assert/strict';
import test from 'node:test';
import { settleSource, WEB } from './previous.js';

test('preserves previous screenings for catalog cinemas whose pages failed', () => {
  const cinemaId = WEB.cinemaIds[0];
  const now = '2027-01-02T12:00';
  const previous = {
    generatedAt: now,
    cinemas: [{ id: cinemaId, name: 'Kino testowe' }],
    films: [{
      id: 'film-testowy',
      title: 'Film testowy',
      links: [{ c: cinemaId, url: 'https://example.test/repertoire' }],
      screenings: [{ c: cinemaId, t: '2027-01-03T18:00', url: 'https://example.test/old-show' }],
    }],
    upcoming: [],
    sources: [],
  };
  const fresh = {
    cinemas: previous.cinemas,
    films: [{
      title: 'Film testowy',
      flags: [],
      cinemaUrls: { [cinemaId]: 'https://example.test/repertoire' },
      screenings: [{ c: cinemaId, t: '2027-01-03T19:00', url: 'https://example.test/new-show' }],
    }],
    events: [],
    upcoming: [],
    failedCinemaIds: [cinemaId],
  };

  const result = settleSource(WEB, { status: 'fulfilled', value: fresh }, previous, now);
  assert.equal(result.info.status, 'partial');
  assert.deepEqual(result.data.films[0].screenings.map((show) => show.url), [
    'https://example.test/new-show',
    'https://example.test/old-show',
  ]);
});

test('does not preserve stale screenings for a successfully empty cinema', () => {
  const cinemaId = WEB.cinemaIds[0];
  const now = '2027-01-02T12:00';
  const previous = {
    generatedAt: now,
    cinemas: [{ id: cinemaId, name: 'Kino testowe' }],
    films: [{
      id: 'film-testowy',
      title: 'Film testowy',
      links: [{ c: cinemaId, url: 'https://example.test/repertoire' }],
      screenings: [{ c: cinemaId, t: '2027-01-03T18:00', url: 'https://example.test/old-show' }],
    }],
    upcoming: [],
    sources: [],
  };
  const fresh = { cinemas: previous.cinemas, films: [], events: [], upcoming: [], failedCinemaIds: [] };

  const result = settleSource(WEB, { status: 'fulfilled', value: fresh }, previous, now);
  assert.equal(result.info.status, 'empty');
  assert.deepEqual(result.data.films, []);
});
