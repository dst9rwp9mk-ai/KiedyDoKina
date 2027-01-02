import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCinemaCityEvents, parseStructuredRepertoire } from './catalog-scraper.js';
import { CINEMA_CATALOG, HELIOS_RECORDS, WEB_RECORDS } from './catalog.js';

test('catalog contains every workbook cinema with a stable id and usable URL', () => {
  assert.equal(CINEMA_CATALOG.length, 207);
  assert.equal(new Set(CINEMA_CATALOG.map((cinema) => cinema.id)).size, 207);
  assert.ok(CINEMA_CATALOG.every((cinema) => cinema.url.startsWith('https://') || cinema.url.startsWith('http://')));
  assert.ok(HELIOS_RECORDS.length > 0);
  assert.ok(WEB_RECORDS.length > 0);
});

test('parses structured showtime events without importing poster data', () => {
  const cinema = {
    id: 'cinema-test',
    url: 'https://example.test/repertoire',
  };
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@graph': [
      {
        '@type': 'ScreeningEvent',
        name: 'Film testowy',
        startDate: '2027-01-02T18:45:00+01:00',
        url: '/tickets/123',
        image: 'https://example.test/poster.jpg',
      },
    ],
  })}</script>`;

  const [film] = parseStructuredRepertoire(html, cinema);
  assert.equal(film.title, 'Film testowy');
  assert.deepEqual(film.screenings, [{
    c: cinema.id,
    t: '2027-01-02T18:45',
    fmt: '2D',
    url: 'https://example.test/tickets/123',
  }]);
  assert.equal('poster' in film, false);
});

test('converts Cinema City showtime events into screenings without poster metadata', () => {
  const cinema = { id: 'cinema-city-test', url: 'https://www.cinema-city.pl/kina/test' };
  const films = parseCinemaCityEvents({
    body: {
      films: [{ id: 'movie-1', name: 'Film testowy', releaseYear: '2026', length: 110, posterLink: 'https://example.test/poster.jpg' }],
      events: [{
        filmId: 'movie-1',
        eventDateTime: '2027-01-03T19:20:00',
        attributeIds: ['imax', 'subtitles'],
        languages: { original: ['en'], subtitles: ['pl'] },
        auditorium: 'Sala 4',
        bookingLink: 'https://tickets.example.test/show/1',
      }],
    },
  }, cinema);

  assert.equal(films.length, 1);
  assert.equal(films[0].title, 'Film testowy');
  assert.deepEqual(films[0].screenings[0], {
    c: cinema.id,
    t: '2027-01-03T19:20',
    fmt: 'IMAX',
    tech: ['imax'],
    lang: 'napisy',
    hall: 'Sala 4',
    url: 'https://tickets.example.test/show/1',
  });
  assert.equal('poster' in films[0], false);
});
