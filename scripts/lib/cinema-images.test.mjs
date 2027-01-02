import assert from 'node:assert/strict';
import test from 'node:test';
import { enrichWithCinemaImages, parseCinemaImages } from './cinema-images.js';

test('parses a movie poster and wide preloaded backdrop from a cinema page', () => {
  const page = `
    <script type="application/ld+json">{"@type":"Movie","image":"https://img.helios.pl/plakat.png"}</script>
    <link rel="preload" as="image" imagesrcset="https://img.helios.pl/obrazy/1920x440/film/tla.jpg 1x">`;

  assert.deepEqual(parseCinemaImages(page, 'https://helios.pl/film'), {
    poster: 'https://img.helios.pl/plakat.png',
    backdrop: 'https://img.helios.pl/obrazy/1920x440/film/tla.jpg',
  });
});

test('uses the first cinema with a matching image and keeps the selected URLs cached', async () => {
  const item = {
    id: 'film-1',
    title: 'Film testowy',
    links: [
      { url: 'https://kino-a.example/film' },
      { url: 'https://kino-b.example/film' },
    ],
  };
  const cache = {};
  const requested = [];
  const fetchPage = async (url) => {
    requested.push(url);
    return `
      <meta property="og:image" content="/poster.jpg">
      <link rel="preload" as="image" imagesrcset="/images/1920x440/cover.jpg 1x">`;
  };

  await enrichWithCinemaImages([item], cache, () => {}, fetchPage);
  assert.deepEqual(requested, ['https://kino-a.example/film']);
  assert.equal(item.poster, 'https://kino-a.example/poster.jpg');
  assert.equal(cache['film-1'].sourceUrl, 'https://kino-a.example/film');
  assert.equal(cache['film-1'].checked, true);

  const nextRunItem = { ...item, poster: null, links: [{ url: 'https://kino-b.example/film' }] };
  await enrichWithCinemaImages([nextRunItem], cache, () => {}, async () => {
    throw new Error('cache should prevent another cinema lookup');
  });
  assert.equal(nextRunItem.poster, 'https://kino-a.example/poster.jpg');
});

test('tries a second cinema only when the first has no matching image', async () => {
  const item = {
    id: 'film-2',
    title: 'Film bez plakatu',
    links: [
      { url: 'https://kino-a.example/film' },
      { url: 'https://helios.pl/film' },
    ],
  };
  const requested = [];

  await enrichWithCinemaImages([item], {}, () => {}, async (url) => {
    requested.push(url);
    return url.includes('helios.pl')
      ? '<meta property="og:image" content="https://img.helios.pl/poster.png">'
      : '<html><body>Brak obrazu</body></html>';
  });

  assert.deepEqual(requested, ['https://kino-a.example/film', 'https://helios.pl/film']);
  assert.equal(item.poster, 'https://img.helios.pl/poster.png');
});

test('fills a missing backdrop without replacing a poster already found in another cinema', async () => {
  const item = {
    id: 'film-4',
    title: 'Film z dwóch źródeł',
    links: [
      { url: 'https://kino-a.example/film' },
      { url: 'https://helios.pl/film' },
    ],
  };
  const requested = [];
  await enrichWithCinemaImages([item], {}, () => {}, async (url) => {
    requested.push(url);
    return url.includes('helios.pl')
      ? `<meta property="og:image" content="https://img.helios.pl/another-poster.png">
        <link rel="preload" as="image" imagesrcset="https://img.helios.pl/obrazy/1920x440/tla.jpg 1x">`
      : '<meta property="og:image" content="https://kino-a.example/selected-poster.jpg">';
  });

  assert.deepEqual(requested, ['https://kino-a.example/film', 'https://helios.pl/film']);
  assert.equal(item.poster, 'https://kino-a.example/selected-poster.jpg');
  assert.equal(item.backdrop, 'https://img.helios.pl/obrazy/1920x440/tla.jpg');
});

test('does not query cinemas when the Filmweb poster and backdrop are already available', async () => {
  const item = {
    id: 'film-3',
    title: 'Film z obrazami',
    poster: 'https://fwcdn.pl/poster.jpg',
    backdrop: 'https://fwcdn.pl/backdrop.jpg',
    links: [{ url: 'https://helios.pl/film' }],
  };
  await enrichWithCinemaImages([item], {}, () => {}, async () => {
    throw new Error('existing images should prevent the lookup');
  });
  assert.equal(item.poster, 'https://fwcdn.pl/poster.jpg');
});
