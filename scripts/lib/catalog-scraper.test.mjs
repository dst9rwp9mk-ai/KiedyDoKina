import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCinemaCityEvents, parseMultikinoRepertoire, parseStructuredRepertoire } from './catalog-scraper.js';
import { CINEMA_CATALOG, HELIOS_RECORDS, WEB_RECORDS } from './catalog.js';

test('catalog contains every workbook cinema with a stable id, explicit driver, and usable URL', () => {
  assert.equal(CINEMA_CATALOG.length, 207);
  assert.equal(new Set(CINEMA_CATALOG.map((cinema) => cinema.id)).size, 207);
  assert.ok(CINEMA_CATALOG.every((cinema) => cinema.url.startsWith('https://') || cinema.url.startsWith('http://')));
  assert.ok(CINEMA_CATALOG.every((cinema) => cinema.driver));
  assert.ok(HELIOS_RECORDS.length > 0);
  assert.ok(WEB_RECORDS.length > 0);
  assert.equal(CINEMA_CATALOG.find((cinema) => cinema.name === 'Helios' && cinema.city === 'Bełchatów')?.id, 'belchatow-helios');
  const aggregators = CINEMA_CATALOG.filter((cinema) => cinema.driver === 'aggregator');
  assert.equal(aggregators.length, 3);
  const sharedUrlRecords = CINEMA_CATALOG.filter((cinema) => cinema.sharedUrlGroup === 'kinomikro-repertuar');
  assert.equal(sharedUrlRecords.length, 2);
  assert.ok(sharedUrlRecords.every((cinema) => cinema.duplicateUrlIds?.length === 1));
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

test('parses JSON-LD events in @graph and converts offset timestamps to Warsaw time', () => {
  const cinema = { id: 'cinema-test', url: 'https://example.test/repertoire' };
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@graph': [{
      '@type': ['Movie', 'ScreeningEvent'],
      name: 'Film w zimie',
      startDate: '2027-01-03T18:45:00Z',
      url: '/tickets/456',
    }],
  })}</script>`;
  const [film] = parseStructuredRepertoire(html, cinema);
  assert.equal(film.screenings[0].t, '2027-01-03T19:45');
  assert.equal(film.screenings[0].url, 'https://example.test/tickets/456');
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

test('converts Multikino showtime groups to normalized screenings', () => {
  const cinema = { id: 'multikino-test', url: 'https://www.multikino.pl/repertuar/bydgoszcz/teraz-gramy' };
  const films = parseMultikinoRepertoire({
    responseCode: 0,
    result: [{
      filmTitle: 'Film z Multikina',
      originalTitle: 'Original title',
      releaseDate: '2026-10-01T00:00:00',
      runningTime: 105,
      director: 'A. Reżyser, B. Reżyser',
      filmUrl: 'https://www.multikino.pl/filmy/film-testowy',
      posterImageSrc: 'https://example.test/poster.jpg',
      showingGroups: [{
        sessions: [{
          startTime: '2027-01-03T18:45:00',
          showTimeWithTimeZone: '2027-01-03T18:45:00+01:00',
          bookingUrl: '/rezerwacja-biletow/0006/film/123',
          screenName: 'Sala 4',
          attributes: [
            { attributeType: 'Session', value: '3D' },
            { attributeType: 'Session_Special', value: 'IMAX' },
            { attributeType: 'Language', value: 'NAPISY POLSKIE' },
          ],
        }],
      }],
    }],
  }, cinema);

  assert.equal(films.length, 1);
  assert.equal(films[0].title, 'Film z Multikina');
  assert.equal(films[0].screenings[0].t, '2027-01-03T18:45');
  assert.equal(films[0].screenings[0].fmt, '3D');
  assert.equal(films[0].screenings[0].lang, 'napisy');
  assert.equal(films[0].screenings[0].hall, 'Sala 4');
  assert.equal(films[0].screenings[0].url, 'https://www.multikino.pl/rezerwacja-biletow/0006/film/123');
  assert.deepEqual(films[0].screenings[0].tech, ['IMAX']);
  assert.equal('poster' in films[0], false);
  assert.equal('posterImageSrc' in films[0], false);
});
