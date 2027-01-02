export function filterBySelectedCinemas(screenings, selectedCinemas) {
  return selectedCinemas.size
    ? screenings.filter((screening) => selectedCinemas.has(screening.c))
    : screenings;
}

export function filterByCityAndCinemas(screenings, cinemas, city, selectedCinemas, allCinemas) {
  if (!city) return [];
  const inCity = screenings.filter((screening) => cinemas[screening.c]?.city === city);
  if (allCinemas) return inCity;
  return selectedCinemas.size ? filterBySelectedCinemas(inCity, selectedCinemas) : [];
}

export function selectCinemasInCity(cinemaIds, cinemas, city, selectedCinemas, screeningCinemas = null) {
  if (!city || !selectedCinemas.size) return [];
  return [...new Set(cinemaIds)].filter((id) =>
    cinemas[id]?.city === city && selectedCinemas.has(id) && (!screeningCinemas || screeningCinemas.has(id)),
  );
}
