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
