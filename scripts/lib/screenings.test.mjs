import assert from 'node:assert/strict';
import test from 'node:test';
import { filterByCityAndCinemas, filterBySelectedCinemas, selectCinemasInCity } from '../../public/assets/screenings.js';

const screenings = [
  { c: 'helios-gdynia', t: '2027-01-01T17:00' },
  { c: 'gcf', t: '2027-01-01T17:10' },
  { c: 'helios-gdansk', t: '2027-01-01T17:20' },
];
const cinemas = {
  'helios-gdynia': { city: 'Gdynia' },
  gcf: { city: 'Gdynia' },
  'helios-gdansk': { city: 'Gdańsk' },
};

test('filters screenings to the selected cinema', () => {
  assert.deepEqual(filterBySelectedCinemas(screenings, new Set(['gcf'])), [screenings[1]]);
});

test('keeps screenings from all cinemas when none is selected', () => {
  assert.deepEqual(filterBySelectedCinemas(screenings, new Set()), screenings);
});

test('returns no screenings when the selected cinema has no matches', () => {
  assert.deepEqual(filterBySelectedCinemas(screenings, new Set(['other-cinema'])), []);
});

test('limits all-city results to cinemas in the chosen city', () => {
  assert.deepEqual(filterByCityAndCinemas(screenings, cinemas, 'Gdynia', new Set(), true), screenings.slice(0, 2));
});

test('limits selected cinema results to the chosen city', () => {
  assert.deepEqual(filterByCityAndCinemas(screenings, cinemas, 'Gdynia', new Set(['gcf']), false), [screenings[1]]);
});

test('does not expose a selected cinema from another city', () => {
  assert.deepEqual(filterByCityAndCinemas(screenings, cinemas, 'Gdynia', new Set(['helios-gdansk']), false), []);
});

test('shows no screenings if there is no chosen city or cinema', () => {
  assert.deepEqual(filterByCityAndCinemas(screenings, cinemas, '', new Set(), true), []);
  assert.deepEqual(filterByCityAndCinemas(screenings, cinemas, 'Gdynia', new Set(), false), []);
});

test('limits premiere cinemas to the selected city and cinemas', () => {
  assert.deepEqual(
    selectCinemasInCity(['helios-gdynia', 'gcf', 'helios-gdansk'], cinemas, 'Gdynia', new Set(['gcf', 'helios-gdansk'])),
    ['gcf'],
  );
});

test('excludes selected premiere cinemas without a screening', () => {
  assert.deepEqual(
    selectCinemasInCity(['helios-gdynia', 'gcf'], cinemas, 'Gdynia', new Set(['helios-gdynia', 'gcf']), new Set(['gcf'])),
    ['gcf'],
  );
});

test('returns no premiere cinemas without a city or selected cinemas', () => {
  assert.deepEqual(selectCinemasInCity(['gcf'], cinemas, '', new Set(['gcf'])), []);
  assert.deepEqual(selectCinemasInCity(['gcf'], cinemas, 'Gdynia', new Set()), []);
});
