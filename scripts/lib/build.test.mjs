import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRepertoire } from './build.js';

test('builds screening data without downloading ratings or posters', async () => {
  const today = '2027-01-01';
  const film = {
    title: 'Film testowy',
    year: 2026,
    duration: 122,
    directors: ['Jan Kowalski'],
    flags: [],
    poster: 'https://example.test/poster.jpg',
    screenings: [{ c: 'cinema-test', t: `${today}T16:15`, url: 'https://example.test/show' }],
  };
  const secondCinemaFilm = {
    ...film,
    poster: undefined,
    cinemaUrls: { 'cinema-test': 'https://example.test/repertoire' },
    screenings: [{ c: 'cinema-other', t: `${today}T17:15`, url: 'https://example.test/other-show' }],
  };
  const emptyCinemaData = { films: [], upcoming: [], cinemas: [] };
  const { out } = await buildRepertoire({
    helios: { ...emptyCinemaData, cinemas: [{ id: 'cinema-test', name: 'Kino testowe' }, { id: 'cinema-other', name: 'Drugie kino' }], films: [film, secondCinemaFilm], events: [] },
    gcf: emptyCinemaData,
    today,
  });

  assert.equal(out.films[0].title, film.title);
  assert.equal(out.films.length, 1);
  assert.equal(out.films[0].screenings.length, 2);
  assert.equal('fw' in out.films[0], false);
  assert.equal('mc' in out.films[0], false);
  assert.equal('rt' in out.films[0], false);
  assert.equal('poster' in out.films[0], false);
  assert.deepEqual(out.stats.filmweb, { matched: 0, total: 0 });
  assert.deepEqual(out.stats.metacritic, { matched: 0, total: 0 });
  assert.deepEqual(out.stats.rottenTomatoes, { matched: 0, total: 0 });
});
