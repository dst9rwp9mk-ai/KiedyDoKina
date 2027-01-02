// Trójkino — logika strony. Bez zależności i bez kroku budowania: czyste moduły ES.
import { accentHtml, applyAccent, bindWheel, setAccent } from './accent.js';
import { EXACT_LABELS, LABELS, exactLabelKey, labelKind } from './labels.js';
import { premiereCalendar } from './premieres.js';
import { filterByCityAndCinemas } from './screenings.js';
import { addTicket, exportTickets, getTicketPoster, hasTicket, importTickets, removeTicket, setTicketDay, setTicketMonth, setTicketView, setWatched, ticketKey, ticketsHtml, toggleTicketStats, updateTicketMonthsSticky } from './tickets.js';
import { $, $$, MON, MON_GEN, NOW, TODAY, WD_LONG, addDays, dayLong, dayShort, diffDays, esc, img, mins, nf, norm, nowWarsaw, parts, plural, reduced, relDay, setHtml, store, tick } from './util.js';

/* ───────── Stan ───────── */
const legacyCinemas = store.get('cinemas', []);
const savedAvailableCinemas = store.get('availableCinemas', null);
const savedActiveCinemas = store.get('activeCinemas', null);
const S = {
  view: 'repertuar',
  day: null, // 'all' albo data
  city: store.get('cinemaCity', ''),
  availableCinemas: new Set(Array.isArray(savedAvailableCinemas) ? savedAvailableCinemas : Array.isArray(legacyCinemas) ? legacyCinemas : []),
  cinemas: new Set(Array.isArray(savedActiveCinemas) ? savedActiveCinemas : Array.isArray(legacyCinemas) ? legacyCinemas : []),
  allCinemas: store.get('allCinemas', !Array.isArray(legacyCinemas) || legacyCinemas.length === 0),
  fmt: new Set(),
  lang: new Set(),
  tod: new Set(),
  genres: new Set(),
  kind: 'all',
  minRate: 0,
  favOnly: false,
  ticketToday: false,
  sort: store.get('sort', 'pop'),
  layout: (store.get('layout', 'tiles') === 'list' ? 'tiles' : store.get('layout', 'tiles')),
  calendarMonth: store.get('repertoireMonth', ''),
  q: '',
  favs: new Set(store.get('favs', [])),
  premMode: store.get('premMode', 'list'), // list | month
  premDay: store.get('premDay', null), // dzień wybrany w kalendarzu premier
  showWatched: false,
  hidden: new Set(store.get('hidden', [])), // wyłączone w Ustawieniach: widoki, logotypy albo etykiety i ich seanse
  scoreType: store.get('scoreType', 'audience') === 'critics' ? 'critics' : 'audience',
};
const savedSettingsCollapsed = store.get('settingsCollapsed', []);
const settingsCollapsed = new Set(Array.isArray(savedSettingsCollapsed) ? savedSettingsCollapsed : []);
const shown = (key) => !S.hidden.has(key);
const APPEARANCE_PREFERENCES = {
  textSize: { attribute: 'textSize', values: ['smaller', 'default', 'larger'], fallback: 'default' },
  density: { attribute: 'density', values: ['comfortable', 'compact'], fallback: 'comfortable' },
  motion: { attribute: 'motion', values: ['system', 'reduced'], fallback: 'system' },
};
const APPEARANCE_TOGGLES = ['glass', 'hero', 'cinemaLogos', 'fwLogo', 'mcLogo'];
const labelShown = (kind) => shown('labels') && shown(`label:${kind}`);
const selectedScore = (film, source) => {
  const audience = S.scoreType === 'audience';
  if (source === 'fw') return audience ? film.fw?.rate : film.fw?.criticsRate;
  if (source === 'mc') return audience ? film.mc?.user : film.mc?.score;
  if (source === 'rt') return audience ? film.rt?.popcornmeter : film.rt?.tomatometer;
  return null;
};
let DATA = null;
let FILMS = [];
let DAYS = [];
let ENDED_TODAY = false;
let CIN = {};
const byId = new Map();
const cityCinemas = () => DATA.cinemas.filter((cinema) => cinema.city === S.city);
function saveCinemaPreferences() {
  store.set('cinemaCity', S.city);
  store.set('availableCinemas', [...S.availableCinemas]);
  store.set('activeCinemas', [...S.cinemas]);
  store.set('allCinemas', S.allCinemas);
  store.set('cinemas', [...S.availableCinemas]);
}

const TOD = { rano: [0, 12 * 60], popoludnie: [12 * 60, 17 * 60], wieczor: [17 * 60, 21 * 60], noc: [21 * 60, 24 * 60] };
const TOD_LABEL = { rano: ['Rano', 'do 12'], popoludnie: ['Popołudnie', '12–17'], wieczor: ['Wieczór', '17–21'], noc: ['Noc', 'od 21'] };
const SORT_LABEL = { pop: 'Najwięcej seansów', rate: 'Najwyżej oceniane', next: 'Najbliższy seans', new: 'Najnowsze premiery', az: 'Tytuł A–Z' };
const LANG_LABEL = { napisy: 'Napisy', dubbing: 'Dubbing', PL: 'Film polski', lektor: 'Lektor', UA: 'Wersja ukraińska', oryginał: 'Wersja oryginalna' };
const LANG_SHORT = { napisy: 'Napisy', dubbing: 'Dubbing', PL: 'PL', lektor: 'Lektor', UA: 'UA', oryginał: 'Oryginał' };
const LAYOUTS = [
  ['list', 'Lista', 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01'],
  ['tiles', 'Kafelki', 'M4 5h5v5H4zM4 14h5v5H4zM13 7h7M13 16h7'],
  ['grid', 'Plakaty', 'M4 5h5v5H4zM4 14h5v5H4zM13 7h7M13 16h7'],
  ['calendar', 'Kalendarz', 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5M8 14h2M14 14h2M8 18h2M14 18h2'],
];
const shortCinema = (id) => (id === 'gcf' ? 'GCF Gdynia' : CIN[id].name);
const showCount = (n) => `${nf.format(n)} ${plural(n, 'seans', 'seanse', 'seansów')}`;
const screeningSummary = (shows) => {
  const cinemas = new Set(shows.map((show) => show.c)).size;
  return `${showCount(shows.length)} · ${nf.format(cinemas)} ${plural(cinemas, 'kino', 'kina', 'kin')}`;
};
const titles = (n) => `${n} ${plural(n, 'tytuł', 'tytuły', 'tytułów')}`;
if (!LAYOUTS.some(([key]) => key === S.layout)) S.layout = 'list';
if (typeof S.calendarMonth !== 'string') S.calendarMonth = '';

/* ───────── Przygotowanie danych ───────── */
function prepare(data) {
  DATA = data;
  tick();
  $('#repertoire-day').textContent = parts(TODAY).day;
  CIN = Object.fromEntries(data.cinemas.map((c, i) => [c.id, { ...c, order: i }]));
  const cityNames = new Set(data.cinemas.map((cinema) => cinema.city));
  const oldSelection = Array.isArray(savedAvailableCinemas) ? savedAvailableCinemas : Array.isArray(legacyCinemas) ? legacyCinemas : [];
  if (!cityNames.has(S.city)) S.city = CIN[oldSelection.find((id) => CIN[id])]?.city || '';
  if (S.city) {
    const cityIds = data.cinemas.filter((cinema) => cinema.city === S.city).map((cinema) => cinema.id);
    const configured = Array.isArray(savedAvailableCinemas) || (Array.isArray(legacyCinemas) && legacyCinemas.length > 0);
    S.availableCinemas = new Set(configured ? oldSelection.filter((id) => CIN[id]?.city === S.city) : cityIds);
    if (Array.isArray(savedActiveCinemas)) {
      S.cinemas = new Set(savedActiveCinemas.filter((id) => CIN[id]?.city === S.city && S.availableCinemas.has(id)));
    } else if (Array.isArray(legacyCinemas) && legacyCinemas.length) {
      S.cinemas = new Set(legacyCinemas.filter((id) => CIN[id]?.city === S.city));
      S.allCinemas = false;
    } else {
      S.cinemas.clear();
      S.allCinemas = true;
    }
    if (!Array.isArray(savedActiveCinemas) && S.availableCinemas.size === 0) S.allCinemas = true;
  } else {
    S.availableCinemas.clear();
    S.cinemas.clear();
    S.allCinemas = true;
  }
  saveCinemaPreferences();
  byId.clear();
  FILMS = [];
  const days = new Set();
  for (const f of data.films) {
    f.sc = f.screenings.filter((s) => s.t >= NOW);
    f._q = norm([f.title, f.originalTitle, ...(f.directors || []), ...(f.cast || []), ...(f.tags || []), ...(f.genres || [])].join(' '));
    byId.set(f.id, f);
    if (!f.sc.length) continue;
    FILMS.push(f);
    for (const s of f.sc) {
      days.add(s.t.slice(0, 10));
      s.kinds = kindsOf(f, s);
    }
  }
  for (const u of data.upcoming) if (!u.filmId) byId.set(u.id, u);
  DAYS = [...days].sort();
  ENDED_TODAY = !days.has(TODAY) && data.films.some((f) =>
    f.screenings.some((s) => s.t.slice(0, 10) === TODAY && s.t < NOW)
  );
  if (!S.day || (S.day !== 'all' && !days.has(S.day) && !(S.day === TODAY && ENDED_TODAY))) {
    S.day = ENDED_TODAY ? TODAY : DAYS[0] || 'all';
  }
}

/* ───────── Filtrowanie ───────── */
/** Rodzaje etykiet seansu: cykle kina, format sali oraz premiera albo nowość. */
function kindsOf(f, s) {
  const kinds = (s.tags || []).map(labelKind);
  for (const name of s.tags || []) kinds.push(exactLabelKey(name));
  for (const name of s.tech || []) kinds.push(exactLabelKey(name));
  if (s.tech?.length || s.fmt !== '2D') kinds.push('tech');
  const status = statusOf(f, s.t.slice(0, 10));
  if (status) kinds.push(status[0]);
  return kinds;
}
const offKinds = (s) => s.kinds.filter((k) =>
  k.startsWith('tag:')
    ? !shown(`label:${k}`)
    : k === 'labels' || !shown(`label:${k}`)
);
const isHidden = (s) => offKinds(s).length > 0;
const activeDay = () => (S.q ? 'all' : S.day);
const detailScreenings = (f) => {
  return filterByCityAndCinemas(f.sc || [], CIN, S.city, S.cinemas, S.allCinemas);
};
function screeningPass(s, day, ignoreCinema = false) {
  if (day !== 'all' && !s.t.startsWith(day)) return false;
  if (!S.city || CIN[s.c]?.city !== S.city) return false;
  if (!ignoreCinema && !S.allCinemas && !S.cinemas.has(s.c)) return false;
  if (S.fmt.size && !(S.fmt.has(s.fmt) || (s.tech || []).some((x) => S.fmt.has(x)))) return false;
  if (S.lang.size && !S.lang.has(s.lang)) return false;
  if (S.tod.size) {
    const m = mins(s.t);
    if (![...S.tod].some((k) => m >= TOD[k][0] && m < TOD[k][1])) return false;
  }
  return true;
}
function filmPass(f, words) {
  if (S.kind !== 'all' && f.kind !== S.kind) return false;
  if (S.favOnly && !S.favs.has(f.id)) return false;
  if (S.genres.size && !(f.genres || []).some((g) => S.genres.has(g))) return false;
  return words.every((w) => f._q.includes(w));
}
const queryWords = () => norm(S.q).split(/\s+/).filter(Boolean);
const byTitle = new Intl.Collator('pl');
/** Sortuje po pierwszej widocznej ocenie, sprowadzonej do skali 0–10. */
const sortRate = (f) => {
  for (const key of ['fw', 'rt', 'mc']) {
    const score = shown(key) ? selectedScore(f, key) : null;
    if (score != null) return key === 'fw' || (key === 'mc' && S.scoreType === 'audience') ? score : score / 10;
  }
  return 0;
};
function visible(day = activeDay(), ignoreCinema = false) {
  const out = [];
  const words = queryWords();
  for (const f of FILMS) {
    if (!filmPass(f, words)) continue;
    const shows = f.sc.filter((s) =>
      screeningPass(s, day, ignoreCinema) &&
      !isHidden(s) &&
      (!S.ticketToday || (s.t.startsWith(TODAY) && isMine(f, s)))
    );
    if (shows.length) out.push({ f, shows });
  }
  const cmp = {
    pop: (a, b) => b.shows.length - a.shows.length || (b.f.fw?.count || 0) - (a.f.fw?.count || 0),
    rate: (a, b) => sortRate(b.f) - sortRate(a.f) || b.shows.length - a.shows.length,
    next: (a, b) => (a.shows[0].t < b.shows[0].t ? -1 : a.shows[0].t > b.shows[0].t ? 1 : 0),
    new: (a, b) => (b.f.premiereDate || '0').localeCompare(a.f.premiereDate || '0') || b.shows.length - a.shows.length,
    az: (a, b) => byTitle.compare(a.f.title, b.f.title),
  }[S.sort];
  return out.sort(cmp);
}
/** Seanse, które pasują do filtrów, ale ukrywa je etykieta wyłączona w Ustawieniach. */
function hiddenNotice(day) {
  const words = queryWords();
  const off = FILMS.filter((f) => filmPass(f, words)).flatMap((f) => f.sc.filter((s) => screeningPass(s, day)).map(offKinds)).filter((k) => k.length);
  if (!off.length) return '';
  const kinds = new Set(off.flat());
  const names = LABELS.filter(([kind]) => kinds.has(kind)).map(([, name]) => name);
  return `<button class="notice" data-view="ustawienia" data-to="labels"><span>Ukryte: ${showCount(off.length)}<small>${esc(names.join(', '))}</small></span><b>Zmień</b></button>`;
}
const filterCount = () => S.fmt.size + S.lang.size + S.tod.size + S.genres.size + (S.kind !== 'all') + S.favOnly + S.ticketToday;

/* ───────── Klocki HTML ───────── */
const fmtRate = (r) => r.toFixed(1).replace('.', ',');
const SOURCE_LOGOS = { fw: 'filmweb-logo.png', mc: 'metacritic-logo.png' };
const sourceLogo = (key, extraClass = '') =>
  key !== 'rt' && shown(`${key}Logo`) ? `<img class="source-logo source-logo--${key} ${extraClass}" src="assets/${SOURCE_LOGOS[key]}" alt="">` : '';
const RT_ICON_ASSETS = {
  critics: { positive: 'rt-tomatometer-fresh.svg', negative: 'rt-tomatometer-rotten.svg' },
  audience: { positive: 'rt-popcornmeter-upright.svg', negative: 'rt-popcornmeter-spilled.svg' },
};
const rtScoreIcon = (meter, score) => {
  if (score == null) return '';
  const sentiment = score >= 60 ? 'positive' : 'negative';
  const description = meter === 'critics'
    ? sentiment === 'positive' ? 'Świeży pomidor' : 'Zgniły pomidor'
    : sentiment === 'positive' ? 'Pełny popcorn' : 'Rozsypany popcorn';
  return `<img class="rt-score-icon" src="assets/${RT_ICON_ASSETS[meter][sentiment]}" alt="${description}">`;
};
const scoreSourceIcon = (key, film) => key === 'rt'
  ? `<span class="rt-score-icons">${rtScoreIcon('critics', film.rt?.tomatometer)}${rtScoreIcon('audience', film.rt?.popcornmeter)}</span>`
  : sourceLogo(key);
const scoreTabIcon = (key) => key === 'rt'
  ? '<img class="rt-score-icon" src="assets/rt-tomatometer-fresh.svg" alt="">'
  : sourceLogo(key);
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20.500s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.600a4.300 4.300 0 0 1 7.500 2.700c0 5.600-7.500 10.200-7.500 10.200z"/></svg>';
const CALENDAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M12 12.500v5M9.500 15h5"/></svg>';
const TICKET_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM14.500 6v2.500M14.500 11v2M14.500 15.500V18"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const EXT = '<svg viewBox="0 0 24 24"><path d="M14 5h5v5M19 5l-8 8M11 7H6v11h11v-5"/></svg>';

const badge = (kind, name) => (name && labelShown(kind) ? `<span class="badge badge--${kind}">${esc(name)}</span>` : '');
const tagBadges = (tags) => tags
  .filter((name) => shown('labels') &&
    shown(`label:${exactLabelKey(name)}`) &&
    (name !== 'IMAX' || shown('label:tech')))
  .map((t) => badge(labelKind(t), t))
  .filter(Boolean);
/** Etykieta względem polskiej premiery kinowej i daty danego seansu. */
function statusOf(f, day) {
  if (!f.polishPremiereDate) return null;
  const screeningDay = day && day !== 'all' ? day : TODAY;
  const d = diffDays(f.polishPremiereDate, screeningDay);
  if (f.polishPremiereDate === screeningDay) return ['premiere', 'Premiera'];
  if (d < 0) return ['premiere', 'Przedpremiera'];
  if (d <= 6 && f.kind === 'film') return ['new', 'Nowość'];
  return null;
}
const statusBadge = (f, day) => badge(...(statusOf(f, day) || ['', '']));
const isMine = (f, s) => hasTicket(ticketKey(f.id, s.c, s.t));
function screeningLabels(s) {
  return [LANG_SHORT[s.lang] || LANG_LABEL[s.lang] || '', s.fmt || '2D', ...(s.tech || [])].filter(Boolean);
}
function screeningHall(s) {
  const hall = typeof s.hall === 'string' ? s.hall.replace(/^Sala\s+/i, '').trim() : '';
  return hall ? `Sala ${hall}` : '';
}
function screeningInfo(s) {
  return [...screeningLabels(s), screeningHall(s)].filter(Boolean).join(' · ');
}
function mineBadge(f, list, withDay) {
  const mine = list.filter((s) => isMine(f, s)).map((s) => `${withDay ? `${dayShort(s.t.slice(0, 10))}, ` : ''}${s.t.slice(11)}`);
  return mine.length ? `<span class="badge badge--mine">Masz bilet: ${esc(mine.join(' i '))}</span>` : '';
}

function timeChip(f, s, { withDay = false, showHall = false } = {}) {
  const day = s.t.slice(0, 10);
  const pre = (s.tags || []).includes('przedpremiera');
  const sub = screeningLabels(s).join(' ');
  const hall = showHall && screeningHall(s) ? `<small class="t__hall">${esc(screeningHall(s))}</small>` : '';
  const tip = [CIN[s.c].name, dayShort(day), s.t.slice(11), ...screeningLabels(s), screeningHall(s), pre && 'przedpremiera', s.note].filter(Boolean).join(' · ');
  return `<a class="t ${isMine(f, s) ? 't--mine' : ''}" data-show="${esc(ticketKey(f.id, s.c, s.t))}" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(tip)} — kup bilet">${withDay ? `<small>${esc(relDay(day))} ${parts(day).day}.${day.slice(5, 7)}</small>` : ''}${s.t.slice(11)}<small class="t__details">${esc(sub)}</small>${hall}</a>`;
}

function showsByCinema(shows) {
  const groups = new Map();
  for (const s of shows) (groups.get(s.c) || groups.set(s.c, []).get(s.c)).push(s);
  return [...groups.entries()].sort((a, b) => CIN[a[0]].order - CIN[b[0]].order);
}

const filmMeta = (f) => esc([f.year, f.duration && `${f.duration} min`, (f.genres || []).slice(0, 2).join(', '), f.age ? `${f.age}+` : null].filter(Boolean).join(', '));
const rateLine = (f, linked = false) => {
  const fwScore = selectedScore(f, 'fw');
  const mcScore = selectedScore(f, 'mc');
  const rtScore = selectedScore(f, 'rt');
  const rtMeter = S.scoreType === 'critics' ? 'critics' : 'audience';
  const rates = [
    { key: 'fw', value: fwScore != null ? fmtRate(fwScore) : null, name: 'Filmweb' },
    {
      key: 'mc',
      value: mcScore != null ? S.scoreType === 'audience' ? fmtRate(mcScore) : mcScore : null,
      name: 'Metacritic',
    },
    {
      key: 'rt',
      value: rtScore != null ? `${rtScoreIcon(rtMeter, rtScore)} ${rtScore}%` : null,
      ariaValue: rtScore != null ? `${S.scoreType === 'critics' ? 'krytycy' : 'widzowie'} ${rtScore}%` : '',
      name: 'Rotten Tomatoes',
    },
  ].filter(({ key, value }) => shown(key) && value != null);
  return rates.length ? `<p class="rate">${rates.map(({ key, value, name, ariaValue }) => {
    const content = `${sourceLogo(key)}${value} <small>${name}</small>`;
    const ariaLabel = `${name}: ${ariaValue || value}`;
    return linked && f[key]?.url
      ? `<a class="rate__item" href="${esc(f[key].url)}" target="_blank" rel="noopener" aria-label="${ariaLabel} — otwórz stronę">${content} ${EXT}</a>`
      : `<span class="rate__item">${content}</span>`;
  }).join('')}</p>` : '';
};

const PER_CINEMA = 3; // tyle najbliższych godzin na kino pokazuje karta, gdy wybrane są wszystkie dni
function filmCard({ f, shows: list }, day) {
  const all = day === 'all';
  const groups = showsByCinema(list);
  const scrollCinemas = groups.length > 3;
  const times = groups
    .map(([c, items]) => `<div class="ticket__cinema-group"><h4 class="ticket__cinema">${cinemaIcon(c)}<span class="ticket__cinema-name">${esc(shortCinema(c))}</span></h4><div class="times">${(all ? items.slice(0, PER_CINEMA) : items).map((s) => timeChip(f, s, { withDay: all })).join('')}</div></div>`)
    .join('');
  const more = all && groups.some(([, items]) => items.length > PER_CINEMA) ? `<button class="btn btn--wide" data-open="${f.id}">Wszystkie seanse (${list.length})</button>` : '';
  const mine = mineBadge(f, list, all);
  const tags = [...new Set([
    ...(f.tags || []).filter((name) => name.toLowerCase() !== 'przedpremiera'),
    ...list.flatMap((s) => (s.tags || []).filter((name) => name.toLowerCase() !== 'przedpremiera')),
    ...list.flatMap((s) => s.tech || []),
  ])];
  const badges = mine + statusBadge(f, day) + tagBadges(tags).slice(0, 3).join('');
  return `<article class="ticket ${mine ? 'ticket--mine' : ''}" data-id="${f.id}">
    <div class="ticket__top film" data-open="${f.id}">
      <div class="poster">${img(f.poster)}</div>
      <div class="film__body">
        <h3><button data-open="${f.id}">${esc(f.title)}</button></h3>
        <p class="meta">${filmMeta(f)}</p>
        ${rateLine(f)}
        ${badges ? `<div class="badges">${badges}</div>` : ''}
      </div>
      ${favBtn(f.id)}
    </div>
    <div class="ticket__bottom"><p class="ticket__summary">${screeningSummary(list)}</p><div class="ticket__cinemas${scrollCinemas ? ' ticket__cinemas--scroll' : ''}" role="region" aria-label="${scrollCinemas ? 'Seanse w kinach, przewiń pionowo aby zobaczyć kolejne' : 'Seanse w kinach'}"${scrollCinemas ? ' tabindex="0"' : ''}>${times}</div>${more}</div>
  </article>`;
}
const filmTile = ({ f, shows: list }, day) => {
  const mine = mineBadge(f, list, day === 'all');
  const tags = [...new Set([
    ...(f.tags || []).filter((name) => name.toLowerCase() !== 'przedpremiera'),
    ...list.flatMap((s) => (s.tags || []).filter((name) => name.toLowerCase() !== 'przedpremiera')),
    ...list.flatMap((s) => s.tech || []),
  ])];
  if (mine) {
    return `<article class="tile tile--mine" data-id="${f.id}">
      <button class="tile__top" data-open="${f.id}">
        <span class="poster">${img(f.poster)}</span>
        <span class="tile__top-body">
          <h3>${esc(f.title)}</h3>
          ${rateLine(f)}
          <span class="meta">${screeningSummary(list)}</span>
        </span>
      </button>
      <div class="tile__bottom"><span class="badges">${mine}</span></div>
    </article>`;
  }
  const labels = tagBadges(tags).slice(0, 3).join('');
  return `<button class="tile tile--ticket" data-open="${f.id}">
    <span class="tile__top">
      <span class="poster">${img(f.poster)}</span>
      <span class="tile__top-body">
        <h3>${esc(f.title)}</h3>
        ${rateLine(f)}
        <span class="meta">${screeningSummary(list)}</span>
      </span>
    </span>
    <span class="tile__bottom">${labels ? `<span class="badges">${labels}</span>` : ''}</span>
  </button>`;
};
const screeningList = ({ f, shows: list }, day) => {
  const mine = list.some((s) => isMine(f, s));
  const cinemas = new Set(list.map((s) => s.c)).size;
  const screenings = showCount(list.length);
  const badges = statusBadge(f, day === 'all' ? list[0]?.t.slice(0, 10) : day) + tagBadges(f.tags || []).slice(0, 2).join('');
  return `<article class="seans-row ${mine ? 'seans-row--mine' : ''}" data-id="${f.id}">
    <button class="seans-row__film" data-open="${f.id}">
      <span class="seans-row__poster">${img(f.poster)}</span>
      <span class="seans-row__body">
        <span class="seans-row__title">${esc(f.title)}</span>
        <span class="meta">${esc(filmMeta(f))}</span>
        ${badges ? `<span class="badges">${badges}</span>` : ''}
      </span>
    </button>
    <button class="seans-row__time ${mine ? 'seans-row__time--mine' : ''}" data-open="${f.id}" aria-label="${esc(f.title)}: ${screenings} w ${cinemas} ${plural(cinemas, 'kinie', 'kinach', 'kinach')}">
      <b>${nf.format(list.length)} ${plural(list.length, 'seans', 'seanse', 'seansów')}</b>
      <small>${nf.format(cinemas)} ${plural(cinemas, 'kino', 'kina', 'kin')}</small>
    </button>
  </article>`;
};
const favBtn = (id) => `<button class="fav" data-fav="${id}" aria-pressed="${S.favs.has(id)}" aria-label="Dodaj do ulubionych" title="Chcę zobaczyć">${HEART}</button>`;

/* ───────── Pasek dni ───────── */
function daysHtml(selected, { all = true, source = null } = {}) {
  const counts = {}; // dzień z samymi ukrytymi seansami ma 0, ale da się go wybrać
  for (const f of source || FILMS) for (const s of f.sc) counts[s.t.slice(0, 10)] = (counts[s.t.slice(0, 10)] || 0) + (source || !isHidden(s) ? 1 : 0);
  const near = source ? [] : Array.from({ length: 14 }, (_, i) => addDays(TODAY, i));
  const list = [...new Set([...near, ...Object.keys(counts)])].sort();
  const btn = (d) => {
    const p = parts(d);
    const n = counts[d] || 0;
    const todayClass = !source && d === TODAY ? ' day--today' : '';
    const selectable = d in counts || (!source && d === TODAY && ENDED_TODAY);
    return `<button class="day${todayClass}" role="tab" data-day="${d}" aria-selected="${d === selected}" ${selectable ? '' : 'disabled'} aria-label="${esc(dayLong(d))}, ${showCount(n)}"><small>${esc(relDay(d))}</small>${p.day}<small>${MON[p.m - 1]}</small></button>`;
  };
  return `${all ? `<button class="day day--all" role="tab" data-day="all" aria-selected="${selected === 'all'}">Wszystkie dni</button>` : ''}${list.map(btn).join('')}`;
}
function centerSelectedDay(root) {
  if (!root) return;
  const el = $('[aria-selected="true"]', root);
  if (el) root.scrollTo({ left: el.offsetLeft - root.clientWidth / 2 + el.offsetWidth / 2, behavior: reduced ? 'auto' : 'smooth' });
}

/* ───────── Widok: repertuar ───────── */
const ALL_CINEMAS_ICON = TICKET_ICON;
const CINEMA_LOGOS = {
  gcf: 'assets/gcf-mark.svg',
};
const cinemaLogoSrc = (cinema) => CINEMA_LOGOS[cinema] || null;
function cinemaIcon(id) {
  const cinema = id.split('-')[0];
  if (cinema === 'helios') return shown('cinemaLogos') ? '<i class="cinema-logo cinema-logo--helios" aria-hidden="true"></i>' : '';
  const logo = cinemaLogoSrc(cinema);
  return logo ? (shown('cinemaLogos') ? `<img class="cinema-logo" src="${logo}" alt="">` : '') : ALL_CINEMAS_ICON;
}
/** Małe kafelki kin w przyklejonym pasku. */
function miniCinemasHtml() {
  const mini = (id, short, label, on) => `<button class="mini" data-cinema="${id}" aria-pressed="${on}" aria-label="${esc(label)}">${cinemaIcon(id)}<span>${esc(short)}</span></button>`;
  if (!S.city) return '';
  const allLabel = `Wszystkie kina w mieście ${S.city}`;
  return mini('all', 'Kina', allLabel, S.allCinemas) + cityCinemas()
    .filter((cinema) => S.availableCinemas.has(cinema.id))
    .map((cinema) => mini(cinema.id, shortCinema(cinema.id).split(' ')[0], shortCinema(cinema.id), !S.allCinemas && S.cinemas.has(cinema.id)))
    .join('');
}
/** Gdy duże kafelki kin odjadą nad krawędź, przyklejony pasek pokazuje małe. */
function updateStuckBar() {
  if (S.view !== 'repertuar') return;
  const bar = $('#bar');
  const safeTop = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0;
  const stuck = !bar.closest('[hidden]') && bar.getBoundingClientRect().top <= safeTop + 1;
  bar.classList.toggle('is-stuck', stuck);
  $('#q').placeholder = stuck ? 'Szukaj' : 'Szukaj filmu lub aktora';
}
/** Po zmianie dnia, kina albo hasła z przyklejonego paska pokazujemy początek nowej listy. */
function toResults() {
  if ($('#bar').classList.contains('is-stuck')) $('#summary').scrollIntoView();
}
function cinemaTilesHtml(day) {
  if (!S.city) return '';
  const counts = {};
  let total = 0;
  for (const { shows: list } of visible(day, true))
    for (const s of list) {
      counts[s.c] = (counts[s.c] || 0) + 1;
      total++;
    }
  const tile = (id, label, n, on) =>
    `<button class="cinema" data-cinema="${id}" aria-pressed="${on}"><span>${cinemaIcon(id)}${esc(label)}</span><b>${n}<small>${plural(n, 'seans', 'seanse', 'seansów')}</small></b></button>`;
  return tile('all', 'Wszystkie kina', total, S.allCinemas) + cityCinemas()
    .filter((cinema) => S.availableCinemas.has(cinema.id))
    .map((cinema) => tile(cinema.id, shortCinema(cinema.id), counts[cinema.id] || 0, !S.allCinemas && S.cinemas.has(cinema.id)))
    .join('');
}
function renderCinemaSettings() {
  const cities = [...new Set(DATA.cinemas.map((cinema) => cinema.city))].sort((a, b) => a.localeCompare(b, 'pl'));
  const choices = cityCinemas();
  const selectedCount = choices.filter((cinema) => S.availableCinemas.has(cinema.id)).length;
  const cityOptions = cities.map((city) => `<option value="${esc(city)}"${city === S.city ? ' selected' : ''}>${esc(city)}</option>`).join('');
  const cinemaOptions = choices.map((cinema) => `<button class="option cinema-choice" data-managed-cinema="${cinema.id}" aria-pressed="${S.availableCinemas.has(cinema.id)}">
      ${cinemaIcon(cinema.id)}<span>${esc(cinema.name)}<small>${esc(cinema.address || cinema.place || cinema.city)}</small></span>
    </button>`).join('');
  $('#view-kina').innerHTML = `<h1>Kina</h1>
    <p class="cinema-settings__intro">Wybierz miasto, a następnie kina, które chcesz mieć dostępne w repertuarze. Ustawienia dotyczą jednego miasta naraz.</p>
    <label class="option cinema-city-select"><span>Miasto</span><select id="cinema-city" aria-label="Wybierz miasto"><option value="">Wybierz miasto</option>${cityOptions}</select></label>
    ${S.city ? `<section class="cinema-settings__section">
      <div class="cinema-settings__heading"><div><h2>Kina — ${esc(S.city)}</h2><p>Wybrano ${selectedCount} z ${choices.length} kin</p></div>
        <div class="cinema-settings__actions"><button class="btn" data-managed-all="all">Wybierz wszystkie</button><button class="btn" data-managed-all="none">Wyczyść wybór</button></div>
      </div>
      <div class="cinema-choices" role="group" aria-label="Wybierz kina">${cinemaOptions || '<p class="note">Brak kin w tym mieście.</p>'}</div>
    </section>` : '<div class="empty"><h3>Najpierw wybierz miasto</h3><p>Po wybraniu miasta możesz zaznaczyć jedno lub więcej kin.</p></div>'}`;
}
const isOn = (key, v) => (S[key] instanceof Set ? S[key].has(v) : String(S[key]) === v);
function filtersHtml() {
  const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
  const ticket = TICKET_ICON;
  const top = `<details class="fgroup fgroup--top" open><summary><h3>Moja lista i bilety</h3></summary><div class="options options--top">
    <button class="option filter-option" data-f="favOnly" data-v="true" aria-pressed="${S.favOnly}">${heart}<span>Ulubione<small>${titles(S.favs.size)}</small></span></button>
    <button class="option filter-option" data-f="ticketToday" data-v="true" aria-pressed="${S.ticketToday}">${ticket}<span>Bilet na dziś<small>Kupione seanse</small></span></button>
  </div></details>`;
  const group = (title, key, items) =>
    `<details class="fgroup" open><summary><h3>${title}</h3></summary><div class="options">${items.map(([v, label, sub, icon = '']) => `<button class="option filter-option" data-f="${key}" data-v="${esc(v)}" aria-pressed="${isOn(key, v)}">${icon}<span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`).join('')}</div></details>`;
  const has = { fmt: new Set(), lang: new Set() };
  const genreCount = {};
  for (const f of FILMS) {
    for (const s of f.sc) {
      has.fmt.add(s.fmt);
      (s.tech || []).forEach((x) => has.fmt.add(x));
      if (s.lang) has.lang.add(s.lang);
    }
    for (const g of f.genres || []) genreCount[g] = (genreCount[g] || 0) + 1;
  }
  const genres = Object.entries(genreCount).sort((a, b) => b[1] - a[1]).slice(0, 22);
  const icon = (body, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  const todIcons = {
    rano: icon('<path d="M4 17h16M7 17a5 5 0 0 1 10 0M12 4v4M5.5 8.5l2 2M18.5 8.5l-2 2"/>'),
    popoludnie: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
    wieczor: icon('<path d="M4 17h16M6 17a6 6 0 0 1 12 0M12 7v3M8 9l2 2M16 9l-2 2"/>'),
    noc: icon('<path d="M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11z"/>'),
  };
  return [
    top,
    group('Pora dnia', 'tod', Object.entries(TOD_LABEL).map(([k, [label, sub]]) => [k, label, sub, todIcons[k]])),
    group('Wersja językowa', 'lang', ['napisy', 'dubbing', 'PL', 'lektor', 'UA'].filter((x) => has.lang.has(x)).map((x) => [x, LANG_LABEL[x]])),
    group('Format i sala', 'fmt', ['2D', '3D', 'IMAX', 'Dream', 'Atmos'].filter((x) => has.fmt.has(x)).map((x) => [x, x])),
    group('Rodzaj', 'kind', [['all', 'Wszystko'], ['film', 'Filmy'], ['wydarzenie', 'Opera, balet, koncerty']]),
    group('Gatunek', 'genres', genres.map(([g, n]) => [g, g, titles(n)])),
  ].join('');
}

function renderControls() {
  setHtml($('#days'), daysHtml(S.day));
  $('#q-clear').hidden = !$('#q').value;
  $('#sort [value="rate"]').disabled = !shown('fw') && !shown('mc') && !shown('rt');
  $('#sort').value = S.sort;
}
function repertoireCalendar(day, list) {
  const months = [...new Set(DAYS.map((date) => date.slice(0, 7)))].sort();
  if (!months.length) return '<div class="empty"><h3>Nic tu nie gra</h3></div>';
  const targetMonth = day === 'all' ? S.calendarMonth || TODAY.slice(0, 7) : day.slice(0, 7);
  const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  const targetNumber = monthNumber(targetMonth);
  const month = months.includes(targetMonth)
    ? targetMonth
    : months.reduce((best, candidate) => Math.abs(monthNumber(candidate) - targetNumber) < Math.abs(monthNumber(best) - targetNumber) ? candidate : best);
  const monthIndex = months.indexOf(month);
  if (day === 'all' && S.calendarMonth !== month) {
    S.calendarMonth = month;
    store.set('repertoireMonth', month);
  }
  const byDay = new Map();
  for (const date of DAYS) {
    if (!date.startsWith(month)) continue;
    const films = visible(date);
    if (films.length) byDay.set(date, films);
  }
  const first = `${month}-01`;
  const cells = [];
  for (let date = first; date.startsWith(month); date = addDays(date, 1)) {
    const { day: number, m, wd } = parts(date);
    const films = byDay.get(date) || [];
    const count = films.reduce((total, film) => total + film.shows.length, 0);
    const cinemas = new Set(films.flatMap((film) => film.shows.map((show) => show.c))).size;
    const today = date === TODAY ? ' is-today' : '';
    const start = date === first ? ` style="grid-column-start:${((wd + 6) % 7) + 1}"` : '';
    const covers = films.length ? `<span class="ticket-calendar__covers">${films.slice(0, 3).map(({ f }) => img(f.poster)).join('')}</span>` : '';
    const label = count ? `${esc(dayLong(date))}, ${screeningSummary(films.flatMap((film) => film.shows))}` : `${esc(dayLong(date))}, obecnie brak seansów`;
    cells.push(`<button class="month__day${today}" data-day="${date}" aria-pressed="${date === day}" aria-label="${label}"${start}>${covers}<b>${number}</b>${count ? `<i><b>${nf.format(count)}</b><small>${nf.format(cinemas)} ${plural(cinemas, 'kino', 'kina', 'kin')}</small></i>` : ''}</button>`);
  }
  const arrow = (target, label, path) => `<button class="btn" ${target ? `data-repertoire-month="${target}"` : 'disabled'} aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
  const endedToday = day === TODAY && ENDED_TODAY;
  const empty = `<div class="empty"><h3>${endedToday ? 'Brak już dostępnych seansów' : day !== 'all' ? 'Brak seansów tego dnia' : 'Nic tu nie gra'}</h3><p>${endedToday ? 'Sprawdź inne dni.' : day !== 'all' ? 'Obecnie nie ma informacji o seansach na ten dzień. Repertuar może być uzupełniany w kolejnych dniach.' : 'Żaden seans nie pasuje do wybranych filtrów.'}</p>${endedToday ? '' : '<button class="btn btn--p btn--wide" id="reset-all">Pokaż wszystko</button>'}</div>`;
  const selected = day !== 'all'
    ? `<section class="sec repertoire-calendar__selected"><h2>${esc(dayLong(day))}</h2>${list.length ? `<div class="results">${list.map((film) => filmCard(film, day)).join('')}</div>` : empty}</section>`
    : list.length ? '' : `<section class="sec repertoire-calendar__selected">${empty}</section>`;
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `<div class="repertoire-calendar">
    <div class="card month">
      <div class="month__head">${arrow(months[monthIndex - 1], 'Poprzedni miesiąc', 'm15 5-7 7 7 7')}<h2>${esc(name)}</h2>${arrow(months[monthIndex + 1], 'Następny miesiąc', 'm9 5 7 7-7 7')}</div>
      <div class="month__grid">${['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'].map((name) => `<small>${name}</small>`).join('')}${cells.join('')}</div>
    </div>
    ${selected}
  </div>`;
}
function renderResults() {
  const day = activeDay();
  const list = visible(day);
  const total = list.reduce((n, x) => n + x.shows.length, 0);
  const cinemas = new Set(list.flatMap((film) => film.shows.map((show) => show.c))).size;
  const n = filterCount();
  setHtml($('#cinemas'), cinemaTilesHtml(day));
  $('#cinemas').classList.toggle('cinemas--scroll', S.city && cityCinemas().filter((cinema) => S.availableCinemas.has(cinema.id)).length + 1 > 3);
  setHtml($('#minis'), miniCinemasHtml());
  $('#sort-label').textContent = SORT_LABEL[S.sort];
  const layout = LAYOUTS.find(([key]) => key === S.layout) || LAYOUTS[0];
  $('#layout-label').textContent = layout[1];
  $('#layout-icon').innerHTML = `<path d="${layout[2]}"/>`;
  $('#layout').setAttribute('aria-label', `Układ: ${layout[1]}`);
  $('#filters-n').hidden = !n;
  $('#filters-n').textContent = n;
  $('#filters-show').textContent = list.length ? `Pokaż ${showCount(total)}` : 'Brak pasujących seansów';
  renderHero(S.q || n || !shown('hero') ? [] : list);
  setHtml($('#summary'), S.city
    ? `<h2>${S.q ? `Wyniki dla „${esc(S.q)}”` : day === 'all' ? 'Wszystkie dni' : esc(dayLong(day))}</h2><p>${titles(list.length)}, ${showCount(total)} · ${nf.format(cinemas)} ${plural(cinemas, 'kino', 'kina', 'kin')}${S.q ? ' we wszystkich dniach' : ''}</p>${hiddenNotice(day)}`
    : '<h2>Wybierz miasto</h2><p>Repertuar pokaże seanse z wybranego miasta.</p>');
  const root = $('#results');
  root.dataset.layout = S.layout;
  setHtml(root, resultsHtml(list, day));
}
function resultsHtml(list, day) {
  if (!S.city) return '<div class="empty"><h3>Wybierz miasto i kina</h3><p>Repertuar nie łączy kin z różnych miast.</p><button class="btn btn--p btn--wide" data-view="kina">Wybierz miasto</button></div>';
  if (S.layout === 'calendar') return repertoireCalendar(day, list);
  if (!list.length) {
    if (day === TODAY && ENDED_TODAY) return '<div class="empty"><h3>Brak już dostępnych seansów</h3><p>Sprawdź inne dni.</p></div>';
    return `<div class="empty"><h3>Nic tu nie gra</h3><p>Żaden seans nie pasuje do wybranych filtrów${day !== 'all' ? ' w tym dniu' : ''}.</p><button class="btn btn--p btn--wide" id="reset-all">Pokaż wszystko</button></div>`;
  }
  if (S.layout === 'list') return `<div class="seans-list">${list.map((x) => screeningList(x, day)).join('')}</div>`;
  return list.map((x) => (S.layout === 'grid' ? filmTile(x, day) : filmCard(x, day))).join('');
}

/* ───────── Polecane: przewijany w bok rząd biletów ───────── */
function renderHero(list) {
  const picks = list
    .filter(({ f }) => f.kind === 'film' && f.backdrop && selectedScore(f, 'fw') != null)
    .map((x) => ({ ...x, score: Math.sqrt(x.shows.length) * (selectedScore(x.f, 'fw') / 10) ** 2 * (1 + Math.log10(1 + x.f.fw.count) / 8) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const root = $('#hero');
  root.hidden = !picks.length;
  setHtml(root, picks
    .map(({ f, shows: [next] }) => `<article class="ticket">
      <div class="ticket__top" data-open="${f.id}"><div class="hero__img">${img(f.backdrop)}</div><h3>${esc(f.title)}</h3><p class="meta">${filmMeta(f)}</p>${rateLine(f)}</div>
      <div class="ticket__bottom hero__cta"><button class="btn btn--p" data-open="${f.id}"><span>Seanse i bilety<small>najbliższy ${esc(relDay(next.t.slice(0, 10)).toLowerCase())} ${next.t.slice(11)}</small></span></button>${f.trailer ? `<button class="btn" data-open="${f.id}" data-trailer="1">Zwiastun</button>` : ''}</div>
    </article>`)
    .join(''));
}

/* ───────── Widok: premiery ───────── */
function updatePremiereSticky() {
  if (S.view !== 'premiery' || S.premMode === 'month') return;
  const meta = $('#premiere-current');
  if (!meta) return;
  const sections = $$('[data-premiere-date]');
  if (!sections.length) return;
  const threshold = $('.premiere-tools')?.getBoundingClientRect().bottom || 100;
  let current = sections[0];
  let passed = false;
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= threshold) {
      current = section;
      passed = true;
    }
  }
  meta.hidden = !passed;
  const date = current.dataset.premiereDate;
  if (!passed || meta.dataset.date === date) return;
  meta.dataset.date = date;
  const p = parts(date);
  const d = diffDays(TODAY, date);
  meta.innerHTML = `<b>${p.day} ${MON_GEN[p.m - 1]}</b><span>${WD_LONG[p.wd]}, ${d === 1 ? 'jutro' : `za ${d} dni`}</span>`;
}
function premiereCard(u) {
  const f = u.filmId ? byId.get(u.filmId) : null;
  const early = f?.sc?.filter((s) => s.t.slice(0, 10) < u.premiereDate).length || 0;
  const sale = early ? `Przedpremiery: ${showCount(early)}` : f?.sc?.length ? `Bilety w sprzedaży: ${showCount(f.sc.length)}` : '';
  const want = u.fw?.wantToSee || 0;
  const filmId = u.filmId || u.id;
  const cinemas = u.where.map((id) => `<span class="premiere__cinema">${cinemaIcon(id)}${esc(shortCinema(id))}</span>`).join('');
  return `<article class="ticket premiere">
    <div class="ticket__top film" data-open="${filmId}">
      <span class="poster">${img(u.poster)}</span>
      <span class="film__body"><h3>${esc(u.title)}</h3>
        <span class="meta">${esc([(u.genres || []).slice(0, 2).join(', '), u.directors?.[0] && `reż. ${u.directors[0]}`].filter(Boolean).join(', '))}</span>
        ${sale ? `<span class="badges"><span class="badge badge--on">${sale}</span></span>` : ''}</span>
      ${favBtn(filmId)}
    </div>
    <button class="ticket__bottom premiere__foot" data-open="${filmId}"><span class="premiere__cinemas">${cinemas}</span>${want ? `<span class="meta">Chce zobaczyć: ${nf.format(want)}</span>` : ''}</button>
  </article>`;
}
function renderPremieres() {
  const groups = new Map();
  for (const u of DATA.upcoming.filter((x) => x.premiereDate > TODAY)) (groups.get(u.premiereDate) || groups.set(u.premiereDate, []).get(u.premiereDate)).push(u);
  for (const items of groups.values()) items.sort((a, b) => (b.fw?.wantToSee || 0) - (a.fw?.wantToSee || 0));
  const section = (date) => {
    const p = parts(date);
    const d = diffDays(TODAY, date);
    return `<section data-premiere-date="${date}"><div class="summary"><h2>${p.day} ${MON_GEN[p.m - 1]}</h2><p>${WD_LONG[p.wd]}, ${d === 1 ? 'jutro' : `za ${d} dni`}</p></div><div class="results">${groups.get(date).map(premiereCard).join('')}</div></section>`;
  };
  const month = S.premMode === 'month';
  if (!groups.has(S.premDay)) {
    S.premDay = [...groups.keys()].sort()[0];
    store.set('premDay', S.premDay);
  }
  const premiereModes = {
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
    month: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h2M14 14h2M8 18h2M14 18h2"/></svg>',
  };
  const mode = (v, label) => `<button class="option" data-prem-mode="${v}" aria-pressed="${v === S.premMode}">${premiereModes[v]}<span>${label}</span></button>`;
  const body = month ? premiereCalendar(groups, S.premDay) + section(S.premDay) : [...groups.keys()].map(section).join('');
  const stickyMeta = month
    ? (() => {
        const p = parts(S.premDay);
        const d = diffDays(TODAY, S.premDay);
        return `<div class="premiere-current"><b>${p.day} ${MON_GEN[p.m - 1]}</b><small>${WD_LONG[p.wd]}, ${d === 1 ? 'jutro' : `za ${d} dni`}</small></div>`;
      })()
    : '<div class="premiere-current" id="premiere-current"></div>';
  $('#view-premiery').innerHTML = `<h1>Premiery</h1>${groups.size ? `<div class="premiere-tools"><div class="options tools">${mode('list', 'Lista')}${mode('month', 'Kalendarz')}</div>${stickyMeta}</div>${body}` : '<div class="empty"><h3>Brak zapowiedzi</h3></div>'}`;
  updatePremiereSticky();
}

/* ───────── Widok: bilety ───────── */
function renderTickets() {
  $('#view-bilety').innerHTML = ticketsHtml({
    showWatched: S.showWatched,
    isListed: (id) => byId.has(id),
    showInfoFor: (ticket) => {
      const film = byId.get(ticket.filmId);
      const cinemaId = ticket.key.split('|')[1];
      const show = film?.screenings.find((s) => s.c === cinemaId && s.t === ticket.t);
      return show ? screeningInfo(show) : '';
    },
  });
  updateTicketMonthsSticky();
}

/* ───────── Widok: ustawienia ───────── */
function renderSettings() {
  const theme = document.documentElement.dataset.theme;
  const modes = [
    ['light', 'Jasny', 'Tryb jasny', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'],
    ['dark', 'Ciemny', 'Tryb ciemny', '<path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5z"/>'],
    ['amoled', 'AMOLED', 'AMOLED / czerń', '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/>'],
    ['system', 'Systemowy', 'Zgodny z systemem', '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 22h8m-4-4v4"/>'],
    ['contrast', 'Wysoki kontrast', 'Wysoki kontrast', '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>'],
    ['sepia', 'Sepia', 'Sepia / tryb czytania', '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22zM4 5.5V22M8 7h8M8 11h8"/>'],
  ];
  const mode = ([value, label, accessibleLabel, icon]) => `<button class="option appearance-option" data-mode="${value}" aria-label="${accessibleLabel}" aria-pressed="${value === theme}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><b>${label}</b></button>`;
  const toggle = (key, label) => `<button class="switch" role="switch" data-toggle="${key}" aria-checked="${shown(key)}"><span>${label}</span><i></i></button>`;
  const preference = (key, label, choices) => {
    const { attribute } = APPEARANCE_PREFERENCES[key];
    const selected = document.documentElement.dataset[attribute];
    return `<div class="appearance-setting" role="group" aria-label="${label}"><h3>${label}</h3><div class="appearance-choices">${choices.map(([value, name]) => `<button class="option" data-appearance-pref="${key}" data-value="${value}" aria-pressed="${value === selected}">${name}</button>`).join('')}</div></div>`;
  };
  const group = (key, label, content, id = '') => `<details class="sec settings-group" data-settings-group="${key}" ${id ? `id="${id}"` : ''}${settingsCollapsed.has(key) ? '' : ' open'}><summary><h2>${label}</h2></summary><div class="settings-group__body"${key === 'data' ? ' id="settings-data"' : ''}>${content}</div></details>`;
  const exactNames = [...new Set([
    ...EXACT_LABELS,
    'IMAX',
    'Dream',
    'Atmos',
    ...FILMS.flatMap((f) => [
      ...(f.tags || []),
      ...f.sc.flatMap((s) => s.tags || []),
      ...f.sc.flatMap((s) => s.tech || []),
    ]),
  ])].sort((a, b) => a.localeCompare(b, 'pl'));
  const statusToggles = LABELS
    .filter(([kind]) => ['new', 'premiere', 'tech'].includes(kind))
    .map(([kind, name, about, , cinema]) => `<div class="label-setting" data-label-cinema-row="${cinema || 'other'}">${toggle(`label:${kind}`, `<span class="badge badge--${kind}">${name}</span><small>${about}</small>`)}</div>`)
    .join('');
  const exactDescriptions = {
    'Apokalipsa według Béli Tarra': 'Etykieta wydarzenia artystycznego GCF',
    'Balet w centrum': 'Balet i występy sceniczne GCF',
    'Balet w kinie': 'Transmisje baletu i sceny GCF',
    'Dream': 'Format sali Helios Dream',
    'Atmos': 'Dźwięk Dolby Atmos',
    'Helios dla Dzieci': 'Seanse przeznaczone dla dzieci',
    'Helios na Scenie': 'Balet, opera, teatr i koncerty',
    'Helios Sport': 'Sport, góry i transmisje sportowe',
    'Hollywood classics reloaded': 'Klasyka kina w wersjach odnowionych',
    'IMAX': 'Format i sala IMAX',
    'Kino Kobiet': 'Seanse dla kobiet',
    'Kino Konesera': 'Kino artystyczne i przeglądy',
    'Maraton Filmowy': 'Maratony i seanse wielkoprojektowe',
    'Odrestaurowana wersja 4K': 'Odrestaurowana wersja w jakości 4K',
    'Pokaz Specjalny': 'Pokazy specjalne i wydarzenia',
    'przedpremiera': 'Seans przed oficjalną premierą',
    'rekonstrukcja 4K': 'Odrestaurowana wersja 4K',
    'Salon Kultury Helios': 'Etykieta wydarzeń salonu kultury',
    'Sylwester w kinie': 'Sylwestrowe seanse i maratony',
  };
  const exactToggles = statusToggles + exactNames
    .filter((name) => !['IMAX'].includes(name))
    .map((name) => {
    const kind = labelKind(name);
    const description = exactDescriptions[name] || 'Etykieta seansów i wydarzeń kina';
    return `<div class="label-setting" data-label-cinema-row="${kind === 'gcf' ? 'gcf' : kind === 'other' ? 'other' : 'helios'}">${toggle(`label:${exactLabelKey(name)}`, `<span class="badge badge--${kind}">${esc(name)}</span><small>${esc(description)}</small>`)}</div>`;
  }).join('');
  $('#settings-in').innerHTML = `
    ${group('data', 'Dane z dnia', dataSettingsHtml())}
    ${group('tickets', 'Bilety i kopia zapasowa', `<div class="settings-data-details">
      <p>Przenieś bilety między urządzeniami przez zapisanie pliku i zaimportowanie go na drugim urządzeniu. Możesz dopisać bilety do lokalnych albo je zastąpić.</p>
      <div class="ticket-transfer-actions">
        <button class="btn" id="tickets-export" aria-label="Eksportuj bilety do pliku JSON" title="Eksportuj bilety do pliku JSON">Eksport</button>
        <button class="btn" id="tickets-import-merge" aria-label="Import - dodaj bilety" title="Import - dodaj bilety">Import - dodaj bilety</button>
        <button class="btn" id="tickets-import-replace" aria-label="Import - zastąp bilety" title="Import - zastąp bilety">Import - zastąp bilety</button>
        <input id="ticket-import-file" type="file" accept="application/json,.json" hidden>
      </div>
      <p class="note" id="ticket-transfer-status" role="status" aria-live="polite"></p>
    </div>`)}
    ${group('appearance', 'Wygląd', `<div class="appearance-options">${modes.map(mode).join('')}</div>
      ${preference('textSize', 'Rozmiar tekstu', [['smaller', 'Mniejszy'], ['default', 'Domyślny'], ['larger', 'Większy']])}
      ${preference('density', 'Gęstość listy', [['comfortable', 'Wygodna'], ['compact', 'Kompaktowa']])}
      ${preference('motion', 'Animacje', [['system', 'Jak w systemie'], ['reduced', 'Ograniczone']])}
      <div class="card switches">${toggle('glass', 'Szklane menu na dole')}${toggle('hero', 'Duże kafelki polecanych filmów')}${toggle('cinemaLogos', 'Pokazuj logotypy kin')}${toggle('fwLogo', 'Pokazuj logo Filmweb')}${toggle('mcLogo', 'Pokazuj logo Metacritic')}</div>
      ${accentHtml()}
      <button class="btn appearance-reset" id="appearance-reset">Przywróć domyślny wygląd</button>`)}
    ${group('ratings', 'Oceny', `<p class="note">Wybierz wariant skróconych ocen w repertuarze i karcie filmu. W sekcji „Oceny” zawsze pokazujemy wyniki użytkowników i krytyków.</p>
      <div class="options score-type-options" role="group" aria-label="Rodzaj ocen">
        <button class="option" data-score-type="audience" aria-pressed="${S.scoreType === 'audience'}"><span>Użytkownicy i widzowie</span></button>
        <button class="option" data-score-type="critics" aria-pressed="${S.scoreType === 'critics'}"><span>Krytycy</span></button>
      </div>
      <div class="card switches">${toggle('fw', 'Filmweb')}${toggle('mc', 'Metacritic')}${toggle('rt', 'Rotten Tomatoes')}</div>`)}
    ${group('labels', 'Etykiety i seanse', `<div class="card switches">${toggle('labels', 'Pokazuj etykiety przy filmach')}</div>
      <p class="note">Wyłącz rodzaj, a jego seanse znikną z repertuaru.</p>
      <div class="label-cinema-filter" role="group" aria-label="Etykiety kina">
        <button class="option" data-label-cinema="all" aria-pressed="true">Wszystkie</button>
        <button class="option" data-label-cinema="helios" aria-pressed="false">Helios</button>
        <button class="option" data-label-cinema="gcf" aria-pressed="false">GCF</button>
      </div>
      <div class="card switches">${exactToggles}</div>`, 'labels')}`;
}
const applyGlass = () => document.documentElement.toggleAttribute('data-glass', shown('glass'));
function refreshRepertoirePreview() {
  if (S.view === 'repertuar') {
    rerender();
  } else if (S.view === 'premiery') {
    renderPremieres();
  } else if (S.view === 'bilety') {
    renderTickets();
  }
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('trojkino:theme', theme); // bez JSON-a: czyta to też skrypt w index.html
  } catch {}
  for (const b of $$('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === theme);
}
function setAppearancePreference(key, value) {
  const preference = APPEARANCE_PREFERENCES[key];
  if (!preference || !preference.values.includes(value)) return;
  document.documentElement.dataset[preference.attribute] = value;
  store.set(key, value);
  for (const button of $$(`[data-appearance-pref="${key}"]`)) {
    button.setAttribute('aria-pressed', button.dataset.value === value);
  }
}
function resetAppearance() {
  setTheme('system');
  setAccent(null);
  for (const key of APPEARANCE_TOGGLES) S.hidden.delete(key);
  store.set('hidden', [...S.hidden]);
  for (const button of $$('[data-toggle]')) button.setAttribute('aria-checked', shown(button.dataset.toggle));
  applyGlass();
  setAppearancePreference('textSize', 'default');
  setAppearancePreference('density', 'comfortable');
  setAppearancePreference('motion', 'system');
  refreshRepertoirePreview();
}
function toggleSetting(btn) {
  const key = btn.dataset.toggle;
  shown(key) ? S.hidden.add(key) : S.hidden.delete(key);
  store.set('hidden', [...S.hidden]);
  btn.setAttribute('aria-checked', shown(key));
  applyGlass();
  // filtr i sortowanie nie mogą działać według ocen, których nie widać
  if (!shown('fw')) S.minRate = 0;
  if (!shown('fw') && !shown('mc') && !shown('rt') && S.sort === 'rate') store.set('sort', (S.sort = 'pop'));
  refreshRepertoirePreview();
}
function setScoreType(btn) {
  const type = btn.dataset.scoreType;
  if (type === S.scoreType) return;
  S.scoreType = type;
  store.set('scoreType', type);
  for (const option of $$('[data-score-type]')) option.setAttribute('aria-pressed', option.dataset.scoreType === type);
  refreshRepertoirePreview();
}

/* ───────── Stan danych w Ustawieniach ───────── */
function dataStatus() {
  const g = DATA.generatedAt;
  const ageH = (new Date(`${NOW}:00Z`) - new Date(`${g}:00Z`)) / 36e5;
  const failed = SYNC === 'error' ? ' · <span class="stale">nie udało się odświeżyć, zostają poprzednie dane</span>' : '';
  const stale = ageH > 36 ? ` · <span class="stale">dane mogą być nieaktualne (ostatnie odświeżenie ${Math.round(ageH / 24)} dni temu)</span>` : '';
  const date = new Date(`${g.slice(0, 10)}T${g.slice(11, 16)}:00`).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `Dane z dnia <b>${esc(date)}</b>${failed}${stale}`;
}
// kina, dla których ostatnie pobranie nie przyniosło nowych seansów
function sourceStatus({ name, status, reason, at, failed }) {
  if (status === 'same') return `<span>${esc(name)}: repertuar bez zmian</span>`;
  if (status === 'new') return '';
  if (status === 'partial') return `<span class="stale">${esc(name)}: nie udało się pobrać repertuaru z ${nf.format(failed || 0)} kin; zachowano poprzednie seanse tam, gdzie to możliwe</span>`;
  const why = reason === 'error' ? 'nie udało się pobrać repertuaru' : 'kino nie podało nowego repertuaru';
  if (status === 'empty') return `<span class="stale">${esc(name)}: ${why}, a poprzedniego już nie ma</span>`;
  const date = new Date(`${at.slice(0, 10)}T${at.slice(11, 16)}:00`).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `<span class="stale">${esc(name)}: ${why}, zostaje poprzedni (${esc(date)})</span>`;
}
function dataSettingsHtml() {
  const st = DATA.stats;
  return `<div class="settings-data-details">
    <p class="note" role="status">${dataStatus()}</p>
    ${(DATA.sources || []).map(sourceStatus).join('')}
    <span><b>${st.films}</b> tytułów · <b>${nf.format(st.screenings)}</b> seansów · oceny i plakaty są wyłączone</span>
    <span>Źródła: repertuary kin z katalogu (${Object.keys(CIN).length} placówek). Oceny i plakaty są obecnie pomijane. Godziny mogą się zmienić — przed wyjściem sprawdź stronę kina.</span></div>`;
}
function renderSettingsData() {
  const content = $('#settings-data');
  if (content) content.innerHTML = dataSettingsHtml();
}
function ticketTransferStatus(message, isError = false) {
  const status = $('#ticket-transfer-status');
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('stale', isError);
}
function exportTicketBackup() {
  const blob = new Blob([exportTickets()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `trojkino-bilety-${TODAY}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  ticketTransferStatus('Zapisano plik z biletami. Przenieś go na drugie urządzenie.');
}
async function importTicketBackup(file, mode) {
  try {
    const backup = JSON.parse(await file.text());
    if (mode === 'replace' && !confirm('Zastąpić wszystkie lokalne bilety zawartością wybranego pliku?')) {
      ticketTransferStatus('Import anulowany. Lokalne bilety nie zostały zmienione.');
      return;
    }
    const result = importTickets(backup, mode);
    ticketTransferStatus(mode === 'replace'
      ? `Zastąpiono lokalne bilety. Zaimportowano: ${result.added}.`
      : `Import zakończony. Dodano: ${result.added}, zaktualizowano: ${result.updated}.`);
    if (S.view === 'bilety') renderTickets();
  } catch (error) {
    ticketTransferStatus(`Nie udało się zaimportować pliku: ${error.message}`, true);
  }
}

/* ───────── Karta filmu ───────── */
const sheet = $('#sheet');
let sheetDay = null;
let sheetFilm = null; // film z otwartej karty; zostaje nawet, gdy odświeżone dane już go nie mają
const factCell = (label, value, sub) => `<div><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
const fullDate = (date) => {
  const p = parts(date);
  return `${p.day} ${MON_GEN[p.m - 1]} ${p.y}`;
};
function histHtml(label, bars) {
  const max = Math.max(...bars.map(([, v]) => v), 1);
  return `<div class="hist" style="--n:${bars.length}" aria-label="${label}">${bars.map(([name, v]) => `<div class="${v === max ? 'is-max' : ''}" title="${name}: ${nf.format(v)}"><i style="--h:${(v / max).toFixed(3)}"></i>${name}</div>`).join('')}</div>`;
}
function filmwebHtml(fw) {
  if (!fw) return '<p class="note">Nie znaleziono tego tytułu w Filmwebie.</p>';
  const audienceCount = fw.count
    ? `${nf.format(fw.count)} ${plural(fw.count, 'ocena', 'oceny', 'ocen')}`
    : 'jeszcze bez ocen użytkowników';
  const criticsCount = fw.criticsCount
    ? `${nf.format(fw.criticsCount)} ${plural(fw.criticsCount, 'recenzja krytyka', 'recenzje krytyków', 'recenzji krytyków')}`
    : 'jeszcze bez recenzji krytyków';
  return `<div class="facts">
      ${factCell('Użytkownicy', fw.rate != null ? fmtRate(fw.rate) : 'Brak', audienceCount)}
      ${factCell('Krytycy', fw.criticsRate != null ? fmtRate(fw.criticsRate) : 'Brak', criticsCount)}
      ${fw.wantToSee ? factCell('Chce zobaczyć', nf.format(fw.wantToSee), 'użytkowników Filmwebu') : ''}
    </div>${fw.votes ? histHtml('Rozkład ocen użytkowników', fw.votes.map((v, i) => [i + 1, v])) : ''}`;
}
function metacriticHtml(mc) {
  if (!mc) return '<p class="note">Nie znaleziono tego tytułu w Metacritic.</p>';
  const criticsCount = mc.count
    ? `na 100, ${nf.format(mc.count)} ${plural(mc.count, 'recenzja', 'recenzje', 'recenzji')}`
    : 'za mało recenzji';
  const audienceCount = mc.userCount
    ? `${nf.format(mc.userCount)} ${plural(mc.userCount, 'ocena', 'oceny', 'ocen')}`
    : 'jeszcze bez ocen użytkowników';
  return `<div class="facts">
      ${factCell('Metascore', mc.score != null ? mc.score : 'Brak', criticsCount)}
      ${factCell('Użytkownicy', mc.user != null ? fmtRate(mc.user) : 'Brak', audienceCount)}
    </div>${mc.split ? histHtml('Recenzje krytyków', ['Pozytywne', 'Mieszane', 'Negatywne'].map((name, i) => [`${name} ${mc.split[i]}`, mc.split[i]])) : ''}`;
}
function rottenTomatoesHtml(rt) {
  if (!rt) return '<p class="note">Nie znaleziono tego tytułu w Rotten Tomatoes.</p>';
  const criticsCount = rt.criticsCount != null
    ? `${nf.format(rt.criticsCount)} ${plural(rt.criticsCount, 'recenzja krytyka', 'recenzje krytyków', 'recenzji krytyków')}`
    : 'jeszcze bez recenzji krytyków';
  const audienceCount = rt.audienceCount != null
    ? `${nf.format(rt.audienceCount)}${rt.audienceCountPlus ? '+' : ''} ${plural(rt.audienceCount, 'zweryfikowana ocena widza', 'zweryfikowane oceny widzów', 'zweryfikowanych ocen widzów')}`
    : 'jeszcze bez ocen widzów';
  return `<div class="facts">
      ${factCell(`${rtScoreIcon('critics', rt.tomatometer)} Tomatometer krytyków`, rt.tomatometer != null ? `${rt.tomatometer}%` : 'Brak', criticsCount)}
      ${factCell(`${rtScoreIcon('audience', rt.popcornmeter)} Popcornmeter widzów`, rt.popcornmeter != null ? `${rt.popcornmeter}%` : 'Brak', audienceCount)}
    </div>`;
}
function scoresHtml(f) {
  const sources = [['fw', 'Filmweb', filmwebHtml], ['mc', 'Metacritic', metacriticHtml], ['rt', 'Rotten Tomatoes', rottenTomatoesHtml]].filter(([key]) => shown(key));
  const found = sources.some(([key]) => f[key]);
  if (!sources.length || (!found && f.kind === 'wydarzenie')) return '';
  if (!found) return '';
  const tabs = sources.map(([key, name], i) => `<button class="option" data-rates="${i}" aria-pressed="${!i}">${scoreTabIcon(key)}${name}</button>`).join('');
  return `<details class="sec detail-section" open><summary><h2>Oceny</h2></summary>${sources.length > 1 ? `<div class="options">${tabs}</div>` : ''}
    <div class="rates" id="rates">${sources.map(([key, name, html]) => {
      const heading = `${scoreSourceIcon(key, f)}<span>${name}</span>`;
      const content = `<h3 class="score-source">${heading}</h3>${html(f[key])}`;
      return `<div class="card">${content}</div>`;
    }).join('')}</div></details>`;
}
const showRates = (i) => $('#rates').scrollTo({ left: $('#rates').children[i].offsetLeft, behavior: reduced ? 'auto' : 'smooth' });
function markRates() {
  const root = $('#rates');
  const i = Math.round(root.scrollLeft / root.clientWidth);
  for (const b of $$('[data-rates]')) b.setAttribute('aria-pressed', +b.dataset.rates === i);
}

function scheduleHtml(f) {
  const list = detailScreenings(f).filter((s) => s.t.startsWith(sheetDay));
  const noted = list.filter((s) => s.note && (!s.tags?.length || s.tags.some((t) => labelShown(labelKind(t)))));
  const notes = [...new Set(noted.map((s) => s.note))];
  return `${showsByCinema(list)
    .map(([c, items]) => `<div class="card"><h4 class="sched__cinema">${cinemaIcon(c)}<span>${esc(CIN[c].name)}<small>${esc(CIN[c].place)}, ${esc(CIN[c].city)}</small></span></h4><div class="times">${items.map((s) => timeChip(f, s, { showHall: true })).join('')}</div></div>`)
    .join('')}${notes.length ? `<p class="note">W tym dniu także w ramach: ${notes.map(esc).join(', ')}.</p>` : ''}`;
}

function cleanDescription(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/<div\s+class\s*=.*$/i, '')
    .replace(/<[^<]*$/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/\s{2,}/g, ' ')
    .replace(/\n\s*\n/g, '\n\n')
    .trim();
}

function sheetHtml(f) {
  const screenings = detailScreenings(f);
  const hasShows = screenings.length > 0;
  const cinemas = hasShows ? new Set(screenings.map((s) => s.c)).size : 0;
  const firstShow = screenings[0]?.t.slice(0, 10) || (!S.city ? f.firstShow || f.sc?.[0]?.t.slice(0, 10) : null);
  const premiereDate = f.polishPremiereDate;
  const worldPremiereDate = f.worldPremiereDate;
  const screenStart = firstShow || premiereDate;
  const facts = [f.year, f.duration && `${f.duration} min`, ...(f.genres || []).slice(0, 4), f.age ? `od ${f.age} lat` : null, f.country].filter(Boolean);
  const langs = hasShows ? [...new Set(screenings.map((s) => s.lang).filter(Boolean))].map((l) => LANG_LABEL[l]) : [];
  const techs = hasShows ? [...new Set(screenings.flatMap((s) => [s.fmt === '3D' ? '3D' : null, ...(s.tech || [])]).filter(Boolean))] : [];
  const plot = cleanDescription(f.plot);
  const desc = cleanDescription(f.description);
  const badges = statusBadge(f) + tagBadges(f.tags || []).join('') + techs.map((t) => badge('tech', t)).join('');
  const run = [];
  if (premiereDate) {
    run.push(['Polska premiera kinowa', fullDate(premiereDate), '']);
  }
  if (worldPremiereDate && worldPremiereDate !== premiereDate) {
    run.push(['Światowa premiera', fullDate(worldPremiereDate), '']);
  }
  if (screenStart) {
    const screenDays = diffDays(screenStart, TODAY);
    const weeks = Math.max(1, Math.floor(screenDays / 7) + 1);
    const duration = screenDays < 0
      ? `za ${-screenDays} ${plural(-screenDays, 'dzień', 'dni', 'dni')}`
      : `${screenDays} ${plural(screenDays, 'dzień', 'dni', 'dni')}`;
    run.push(['Na ekranach od', duration, `${weeks}. tydzień wyświetlania w kinach`]);
  }
  if (hasShows) {
    run.push(['Seanse do', fullDate(screenings.at(-1).t.slice(0, 10)), 'dalszy plan kina ogłaszają co tydzień']);
    run.push(['W planie', showCount(screenings.length), `${cinemas} ${plural(cinemas, 'kino', 'kina', 'kin')}`]);
  }
  const people = [['Reżyseria', f.directors], ['Obsada', f.cast], ['Wersje', langs]].filter(([, v]) => v?.length);
  return `<button class="panel__close sheet__close" data-close aria-label="Zamknij">${CLOSE}</button>
  <div class="sheet__scroll">
    <div class="sheet__hero" id="sheet-hero">${img(f.backdrop, '', true)}</div>
    <div class="sheet__main">
      <div class="film"><div class="poster">${img(f.poster, `Plakat: ${f.title}`, true)}</div>
        <div class="film__body"><h2 class="sheet__title">${esc(f.title)}</h2>${f.originalTitle ? `<p class="meta">${esc(f.originalTitle)}</p>` : ''}<p class="meta">${esc(facts.join(', '))}</p>${rateLine(f, true)}</div></div>
      ${badges ? `<div class="badges">${badges}</div>` : ''}
      <div class="actions">${f.trailer ? `<button class="btn btn--p" data-trailer-play="${esc(f.trailer)}">Zwiastun</button>` : ''}${byId.get(f.id)?.sc ? `<button class="btn" data-fav="${f.id}" aria-pressed="${S.favs.has(f.id)}">${HEART}<span>${S.favs.has(f.id) ? 'Na mojej liście' : 'Chcę zobaczyć'}</span></button>` : ''}</div>
      <section class="sec"><h2>Seanse</h2>${hasShows ? `<div class="days" id="sched-days" role="tablist" aria-label="Dzień">${daysHtml(sheetDay, { all: false, source: [{ ...f, sc: screenings }] })}</div><div class="sched" id="sched-list">${scheduleHtml(f)}</div><div class="schedule-actions"><button class="btn" id="cal-open">${CALENDAR}<span>Dodaj do kalendarza</span></button><button class="btn" id="ticket-open">${TICKET_ICON}<span>Dodaj do Biletów</span></button></div>` : `<p class="note">${S.city ? 'Brak seansów w wybranym mieście i kinach.' : 'Seanse nie są jeszcze w sprzedaży. Repertuar pojawi się bliżej premiery.'}</p>`}</section>
      ${plot || desc ? `<details class="sec detail-section" open><summary><h2>O filmie</h2></summary>${plot ? `<p>${esc(plot)}</p>` : ''}${desc && desc !== plot ? `<p class="desc" id="desc">${esc(desc)}</p><button class="btn btn--wide" id="desc-more" hidden>Rozwiń szczegóły filmu</button>` : ''}</details>` : ''}
      ${f.parts ? `<section class="sec"><h2>W programie</h2><p>${esc(f.parts.join(', '))}</p></section>` : ''}
      ${people.length ? `<details class="sec detail-section" open><summary><h2>Twórcy i wersje</h2></summary><dl class="card people">${people.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v.join(', '))}</dd>`).join('')}</dl></details>` : ''}
      ${scoresHtml(f)}
      ${run.length ? `<details class="sec detail-section" open><summary><h2>W kinach</h2></summary><div class="card facts">${run.map(([a, b, c]) => `<div><span>${a}</span><b>${esc(b)}</b>${c ? `<small>${esc(c)}</small>` : ''}</div>`).join('')}</div></details>` : ''}
    </div>
  </div>`;
}

function updateDescriptionToggle() {
  const description = $('#desc', sheet);
  const toggle = $('#desc-more', sheet);
  if (!sheet.open || !description || !toggle || !description.closest('details')?.open) return;

  const isOpen = description.classList.contains('is-open');
  description.classList.remove('is-open');
  const clippedHeight = description.getBoundingClientRect().height;
  description.classList.add('is-open');
  const expandedHeight = description.getBoundingClientRect().height;
  if (!isOpen) description.classList.remove('is-open');
  toggle.hidden = expandedHeight <= clippedHeight + 1;
}

function showFilm(id, { trailer = false } = {}) {
  const f = byId.get(id);
  if (!f) return false;
  const screenings = detailScreenings(f);
  const days = [...new Set(screenings.map((s) => s.t.slice(0, 10)))];
  sheetDay = days.includes(S.day) ? S.day : days[0] || null;
  sheetFilm = f;
  sheet.classList.remove('is-closing');
  sheet.classList.remove('is-swiping', 'is-swipe-reset');
  sheet.style.setProperty('--swipe-y', '0px');
  sheet.style.setProperty('--backdrop-opacity', '1');
  sheet.innerHTML = sheetHtml(f);
  $('#rates')?.addEventListener('scroll', markRates, { passive: true });
  if (!sheet.open) sheet.showModal();
  updateDescriptionToggle();
  const scroll = $('.sheet__scroll', sheet);
  scroll.scrollTop = 0;
  if ($('#sched-days')) centerSelectedDay($('#sched-days'));
  if (trailer && f.trailer) playTrailer(f.trailer);
  document.title = `${f.title} — Trójkino`;
  return true;
}
function hideFilm(swipeOffset = 0) {
  if (!sheet.open || sheet.classList.contains('is-closing')) return;
  $('#calendar').close();
  closeDialog(sheet, swipeOffset, () => {
    sheet.innerHTML = '';
    document.title = 'Trójkino — repertuar kin Trójmiasta';
  });
}
function closeDialog(dialog, swipeOffset = 0, after) {
  if (!dialog.open || dialog.classList.contains('is-closing')) return;
  const done = () => {
    if (!dialog.classList.contains('is-closing')) return;
    dialog.classList.remove('is-closing');
    dialog.close();
    dialog.style.setProperty('--backdrop-opacity', '1');
    after?.();
  };
  dialog.classList.remove('is-swiping', 'is-swipe-reset');
  dialog.style.setProperty('--swipe-y', `${Math.max(0, swipeOffset)}px`);
  dialog.classList.add('is-closing');
  dialog.addEventListener('animationend', done, { once: true });
  setTimeout(() => {
    if (dialog.open) done();
  }, 260);
}
function openFilm(id, opts) {
  if (!byId.has(id)) return;
  history.pushState({ tk: 1 }, '', `#film=${encodeURIComponent(id)}`);
  showFilm(id, opts);
}
let swipedBy = 0;
function closeFilm(swipeOffset = 0) {
  if (history.state?.tk) {
    swipedBy = swipeOffset; // zamknie ją dopiero popstate
    history.back();
  } else {
    history.replaceState(null, '', location.pathname + location.search);
    hideFilm(swipeOffset);
  }
}
function syncFromHash() {
  const id = /^#film=(.+)$/.exec(location.hash)?.[1];
  if (id && showFilm(decodeURIComponent(id))) return;
  hideFilm(swipedBy);
  swipedBy = 0;
}
function playTrailer(code) {
  const box = $('#sheet-hero');
  if (!box || !/^[\w-]{6,20}$/.test(code)) return;
  box.classList.add('has-video');
  box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${code}?autoplay=1&rel=0" title="Zwiastun" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  $('.sheet__scroll', sheet).scrollTo({ top: 0, behavior: 'smooth' });
}

/* ───────── Dodawanie seansu do kalendarza ───────── */
const DEFAULT_MINUTES = 120;
const CAL = { day: null, t: null, c: null, mode: 'calendar' };
const endTime = (t) => {
  const m = mins(t) + (sheetFilm.duration || DEFAULT_MINUTES);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
function buildIcsUrl(f, cId, t) {
  const cinema = CIN[cId] || {};
  const place = shortCinema(cId);
  const startDt = new Date(`${t}:00`);
  const endDt = new Date(startDt.getTime() + (f.duration || DEFAULT_MINUTES) * 60000);
  const fmt = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const loc = place;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trojkino//PL',
    'BEGIN:VEVENT',
    `UID:${f.id}-${cId}-${t.replace(/[-:]/g, '')}@trojkino`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(startDt)}`,
    `DTEND:${fmt(endDt)}`,
    `SUMMARY:${icsEsc(`${f.title} | ${t.slice(11)} | ${loc}`)}`,
    loc ? `LOCATION:${icsEsc(loc)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`;
}
function renderCalendar() {
  const f = sheetFilm;
  $('#calendar-film').innerHTML = `<div class="poster">${img(f.poster, `Plakat: ${f.title}`, true)}</div>
    <div class="calendar-film__body"><h3>${esc(f.title)}</h3>${f.originalTitle ? `<p class="meta">${esc(f.originalTitle)}</p>` : ''}<p class="meta">${esc([f.year, f.duration && `${f.duration} min`, ...(f.genres || []).slice(0, 2)].filter(Boolean).join(', '))}</p></div>`;
  $('#cal-list').innerHTML = showsByCinema(detailScreenings(f).filter((s) => s.t.startsWith(CAL.day)))
    .map(([c, items]) => `<div class="card"><h4 class="sched__cinema">${cinemaIcon(c)}<span>${esc(CIN[c].name)}<small>${esc(CIN[c].address || CIN[c].city)}</small></span></h4><div class="times">${items
      .map((s) => `<button class="t" data-cal="${s.t}" data-c="${s.c}" aria-pressed="false">${s.t.slice(11)}<small>do ${endTime(s.t)}</small></button>`)
      .join('')}</div></div>`)
    .join('');
  renderCalendarPick();
}
/** Sam wybór godziny: lista zostaje, żeby przewinięty rząd nie wracał na początek. */
function renderCalendarPick() {
  const f = sheetFilm;
  for (const b of $$('[data-cal]')) b.setAttribute('aria-pressed', b.dataset.cal === CAL.t && b.dataset.c === CAL.c);
  if (!CAL.t) {
    $('#cal-foot').innerHTML = '<button class="btn btn--wide" disabled>Wybierz godzinę seansu</button>';
    return;
  }
  const key = ticketKey(f.id, CAL.c, CAL.t);
  const alreadyAdded = hasTicket(key);
  const details = esc(`${shortCinema(CAL.c)}, ${dayShort(CAL.day)}, ${CAL.t.slice(11)}–${endTime(CAL.t)}`);
  const cinemaLogo = cinemaIcon(CAL.c);
  const show = f.screenings.find((s) => s.c === CAL.c && s.t === CAL.t);
  const labels = show ? screeningLabels(show).join(' · ') : '';
  const hall = show ? screeningHall(show) : '';
  const selection = `<div class="calendar-selection">${cinemaLogo}<span><span>${details}</span>${labels ? `<small>${esc(labels)}</small>` : ''}${hall ? `<small>${esc(hall)}</small>` : ''}</span></div>`;
  $('#cal-foot').innerHTML = CAL.mode === 'ticket'
    ? `${selection}<button class="btn btn--p btn--wide" id="ticket-save" ${alreadyAdded ? 'disabled' : ''}><span>${alreadyAdded ? 'Już w Biletach' : 'Dodaj do Biletów'}</span></button><p class="note" id="cal-saved" role="status">${alreadyAdded ? 'Ten seans jest już w Biletach.' : 'Seans zostanie dodany tylko do zakładki Bilety.'}</p>`
    : `${selection}<a class="btn btn--p btn--wide" data-ticket download="${esc(f.id)}.ics" href="${buildIcsUrl(f, CAL.c, CAL.t)}"><span>Dodaj do kalendarza</span></a><p class="note" id="cal-saved" role="status">${alreadyAdded ? 'Ten seans jest już w Biletach.' : 'Seans zapisze się też w Biletach.'}</p>`;
}
/** Przeglądarka otwiera plik kalendarza, a my zapisujemy seans w Biletach i zaznaczamy go pod kartą filmu. */
function saveTicket() {
  const f = sheetFilm;
  const cinema = CIN[CAL.c];
  const key = ticketKey(f.id, CAL.c, CAL.t);
  const show = f.screenings.find((s) => s.c === CAL.c && s.t === CAL.t);
  const showInfo = show ? screeningInfo(show) : '';
  addTicket({ key, filmId: f.id, title: f.title, poster: f.poster, t: CAL.t, minutes: f.duration || DEFAULT_MINUTES, cinema: cinema.name, address: cinema.address || cinema.city, ...(showInfo ? { showInfo } : {}) });
  if (CAL.mode === 'ticket') {
    renderCalendarPick();
    $('#cal-saved').textContent = 'Zapisano w Biletach.';
  }
  else $('#cal-saved').textContent = 'Zapisano w Biletach.';
  for (const el of $$('#sched-list [data-show]')) el.classList.toggle('t--mine', hasTicket(el.dataset.show));
  rerender();
}
function pickCalendarDay(day) {
  Object.assign(CAL, { day, t: null, c: null });
  $('#cal-days').innerHTML = daysHtml(day, { all: false, source: [{ ...sheetFilm, sc: detailScreenings(sheetFilm) }] });
  renderCalendar();
}
function openCalendar(mode) {
  CAL.mode = mode;
  $('#calendar-title').textContent = mode === 'ticket' ? 'Dodaj do Biletów' : 'Dodaj do kalendarza';
  pickCalendarDay(sheetDay);
  $('#calendar').classList.remove('is-swipe-reset');
  $('#calendar').style.setProperty('--backdrop-opacity', '1');
  $('#calendar').showModal();
  centerSelectedDay($('#cal-days'));
}

/* ───────── Widoki i nawigacja ───────── */
const RENDER = { repertuar: () => (renderControls(), renderResults()), kina: renderCinemaSettings, premiery: renderPremieres, bilety: renderTickets };
function setView(v) {
  if (v === 'ustawienia') {
    openSettings();
    v = 'repertuar';
  }
  if (!RENDER[v]) v = 'repertuar';
  S.view = v;
  for (const b of $$('.tab[data-view]')) b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  for (const el of $$('.view')) el.hidden = el.id !== `view-${v}`;
  RENDER[v]();
  scrollTo(0, 0);
  updateStuckBar();
  if (v === 'repertuar') centerSelectedDay($('#days'));
  store.set('view', v);
}
const rerender = () => RENDER[S.view]();

/** Filtry dotyczą repertuaru, więc z innego widoku najpierw do niego wracamy. */
function openFilters() {
  if (S.view !== 'repertuar') setView('repertuar');
  $('#filters-in').innerHTML = filtersHtml();
  $('#filters').classList.remove('is-swipe-reset');
  $('#filters').style.setProperty('--backdrop-opacity', '1');
  $('#filters').showModal();
}

/** section: identyfikator sekcji, do której od razu przewijamy. */
function openSettings(section) {
  renderSettings();
  $('#settings-in').scrollTop = 0;
  $('#settings').classList.remove('is-swipe-reset');
  $('#settings').style.setProperty('--backdrop-opacity', '1');
  $('#settings').showModal();
  const target = section && $(`#${section}`);
  if (!target) return;
  target.open = true;
  target.scrollIntoView();
}

function resetFilters(all = false) {
  S.fmt.clear();
  S.lang.clear();
  S.tod.clear();
  S.genres.clear();
  S.kind = 'all';
  S.minRate = 0;
  S.favOnly = false;
  S.ticketToday = false;
  if (all) {
    S.cinemas.clear();
    S.allCinemas = true;
    saveCinemaPreferences();
    S.q = '';
    $('#q').value = '';
  }
}

/* ───────── Zdarzenia ───────── */
function bind() {
  let stuckFrame = 0;
  const bindSwipeToClose = (dialog, close) => {
    if (!dialog) return;
    let startY = null;
    let startX = null;
    let startT = 0;
    let dragging = false;
    let distance = 0;
    dialog.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target.closest('button, a, input, select, textarea')) return;
      const rect = dialog.getBoundingClientRect();
      const scroll = dialog.querySelector('.panel__scroll, .sheet__scroll');
      if (event.clientY - rect.top > 110 || (scroll && scroll.scrollTop > 0)) return;
      startY = event.clientY;
      startX = event.clientX;
      startT = event.timeStamp;
      dragging = false;
      distance = 0;
      dialog.style.setProperty('--backdrop-opacity', '1');
    });
    dialog.addEventListener('pointermove', (event) => {
      if (startY === null) return;
      const dy = event.clientY - startY;
      const dx = event.clientX - startX;
      if (!dragging && dy > 8 && dy > Math.abs(dx)) {
        dragging = true;
        dialog.classList.remove('is-swipe-reset');
        dialog.setPointerCapture(event.pointerId); // dopiero teraz, bo wcześniej zabrałoby kliknięcie nagłówkom
      }
      if (!dragging) return;
      event.preventDefault();
      distance = Math.max(0, dy);
      dialog.classList.add('is-swiping');
      dialog.style.setProperty('--swipe-y', `${distance}px`);
      dialog.style.setProperty('--backdrop-opacity', `${Math.max(0, 1 - distance / dialog.offsetHeight)}`);
    });
    const finish = (event) => {
      if (startY === null) return;
      const elapsed = event.timeStamp - startT;
      const velocity = elapsed > 0 ? distance / elapsed : 0;
      startY = null;
      startX = null;
      if (!dragging) return;
      if (distance >= 80 || (distance > 20 && velocity > 0.4)) {
        dragging = false;
        close(distance);
        return;
      }
      dialog.classList.remove('is-swiping');
      dialog.classList.add('is-swipe-reset');
      dialog.style.setProperty('--swipe-y', '0px');
      dialog.style.setProperty('--backdrop-opacity', '1');
      dragging = false;
      distance = 0;
    };
    dialog.addEventListener('pointerup', finish);
    dialog.addEventListener('pointercancel', () => {
      startY = null;
      startX = null;
      distance = 0;
      dialog.classList.remove('is-swiping');
      if (dragging) dialog.classList.add('is-swipe-reset');
      dragging = false;
      dialog.style.setProperty('--swipe-y', '0px');
      dialog.style.setProperty('--backdrop-opacity', '1');
    });
  };
  const bindPanel = (dialog, close) => {
    bindSwipeToClose(dialog, close);
    dialog.addEventListener('cancel', (event) => {
      if (event.target !== dialog) return;
      event.preventDefault();
      close();
    });
    dialog.addEventListener('click', (event) => {
      const { top, left, right } = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientY < top || event.clientX < left || event.clientX > right)) close();
    });
  };
  bindPanel(sheet, closeFilm);
  for (const id of ['filters', 'settings', 'calendar']) bindPanel($(`#${id}`), (distance) => closeDialog($(`#${id}`), distance));
  const onScroll = () => {
    cancelAnimationFrame(stuckFrame);
    stuckFrame = requestAnimationFrame(() => {
      updateStuckBar();
      updatePremiereSticky();
      if (S.view === 'bilety') updateTicketMonthsSticky();
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  addEventListener('resize', updateDescriptionToggle);
  document.addEventListener('toggle', (e) => {
    const group = e.target;
    if (!(group instanceof HTMLDetailsElement)) return;
    const description = $('#desc', sheet);
    if (description?.closest('details') === group) updateDescriptionToggle();
    if (!group.dataset.settingsGroup) return;
    if (group.open) settingsCollapsed.delete(group.dataset.settingsGroup);
    else settingsCollapsed.add(group.dataset.settingsGroup);
    store.set('settingsCollapsed', [...settingsCollapsed]);
  }, true);
  document.addEventListener('error', async (e) => {
    const image = e.target;
    if (!(image instanceof HTMLImageElement) || !image.dataset.posterHistory) return;
    if (image.dataset.posterFallback) {
      console.warn(`Nie udało się wyświetlić zarchiwizowanej okładki filmu ${image.dataset.posterHistory}.`);
      image.remove();
      return;
    }
    image.dataset.posterFallback = '1';
    try {
      const blob = await getTicketPoster(image.dataset.posterHistory);
      if (!blob) {
        console.warn(`Brak zarchiwizowanej okładki filmu ${image.dataset.posterHistory}.`);
        image.remove();
        return;
      }
      const src = URL.createObjectURL(blob);
      const revoke = () => URL.revokeObjectURL(src);
      image.addEventListener('load', revoke, { once: true });
      image.addEventListener('error', revoke, { once: true });
      image.src = src;
    } catch (error) {
      console.warn(`Nie udało się odczytać zarchiwizowanej okładki filmu ${image.dataset.posterHistory}.`, error);
      image.remove();
    }
  }, true);
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-view],[data-day],[data-repertoire-month],[data-cinema],[data-managed-cinema],[data-managed-all],[data-f],[data-open],[data-fav],[data-close],[data-trailer-play],[data-rates],[data-cal],#sync,#cal-open,#ticket-open,#ticket-save,#cal-close,#layout,#filters-open,#filters-show,#clear-filters,#reset-all,#desc-more,#filters-close,#settings-open,#settings-close,#watched-toggle,#ticket-stats-toggle,#tickets-export,#tickets-import-merge,#tickets-import-replace,#appearance-reset,[data-mode],[data-score-type],[data-toggle],[data-appearance-pref],[data-accent],[data-ticket],[data-ticket-view],[data-ticket-month],[data-ticket-day],[data-watched],[data-drop],[data-prem],[data-prem-mode],[data-label-cinema]');
    if (!t) return;
    const d = t.dataset;
    if (t.id === 'tickets-export') return exportTicketBackup();
    if (t.id === 'tickets-import-merge' || t.id === 'tickets-import-replace') {
      const input = $('#ticket-import-file');
      input.dataset.ticketImportMode = t.id === 'tickets-import-replace' ? 'replace' : 'merge';
      return input.click();
    }
    if (d.labelCinema) {
      for (const b of $$('[data-label-cinema]')) b.setAttribute('aria-pressed', b === t);
      for (const row of $$('.label-setting')) {
        row.hidden = d.labelCinema !== 'all' && row.dataset.labelCinemaRow !== d.labelCinema;
      }
      return;
    }
    if (d.mode && ['light', 'dark', 'amoled', 'system', 'contrast', 'sepia'].includes(d.mode)) return setTheme(d.mode);
    if (d.appearancePref) return setAppearancePreference(d.appearancePref, d.value);
    if (t.id === 'appearance-reset') return resetAppearance();
    if (d.scoreType === 'audience' || d.scoreType === 'critics') return setScoreType(t);
    if (d.toggle) return toggleSetting(t);
    if (d.accent !== undefined) {
      return setAccent(d.accent === '' ? null : +d.accent);
    }
    if (d.ticketView) {
      setTicketView(d.ticketView);
      return renderTickets();
    }
    if (d.ticketMonth) {
      setTicketMonth(d.ticketMonth);
      return renderTickets();
    }
    if (d.ticketDay) {
      setTicketDay(d.ticketDay);
      return renderTickets();
    }
    if (t.id === 'ticket-stats-toggle') {
      toggleTicketStats();
      return renderTickets();
    }
    if (d.ticket !== undefined) return saveTicket();
    if (d.watched) {
      setWatched(d.watched, hasTicket(d.watched));
      return renderTickets();
    }
    if (d.drop) {
      if (d.sure) {
        removeTicket(d.drop);
        return renderTickets();
      }
      d.sure = '1';
      t.textContent = 'Na pewno?';
      return;
    }
    if (t.id === 'watched-toggle') {
      S.showWatched = !S.showWatched;
      return renderTickets();
    }
    if (d.premMode) {
      S.premMode = d.premMode;
      store.set('premMode', S.premMode);
      return renderPremieres();
    }
    if (d.prem) {
      S.premDay = d.prem;
      store.set('premDay', S.premDay);
      renderPremieres();
      return $(`.month__day[data-prem="${d.prem}"]`).focus({ preventScroll: true });
    }
    if (t.id === 'filters-open') return openFilters();
    if (t.id === 'settings-open') return openSettings();
    if (t.id === 'settings-close') return closeDialog($('#settings'));
    if (t.id === 'filters-show' || t.id === 'filters-close') return closeDialog($('#filters'));
    if (t.id === 'sync') return sync(true);
    if (t.id === 'cal-open') return openCalendar('calendar');
    if (t.id === 'ticket-open') return openCalendar('ticket');
    if (t.id === 'ticket-save') return saveTicket();
    if (t.id === 'cal-close') return closeDialog($('#calendar'));
    if (d.rates) return showRates(+d.rates);
    if (d.cal) {
      Object.assign(CAL, { t: d.cal, c: d.c });
      return renderCalendarPick();
    }
    if (d.close !== undefined) return closeFilm();
    if (d.trailerPlay) return playTrailer(d.trailerPlay);
    if (t.id === 'desc-more') {
      const open = $('#desc').classList.toggle('is-open');
      t.textContent = open ? 'Zwiń szczegóły filmu' : 'Rozwiń szczegóły filmu';
      return;
    }
    if (d.fav) {
      e.stopPropagation();
      S.favs.has(d.fav) ? S.favs.delete(d.fav) : S.favs.add(d.fav);
      store.set('favs', [...S.favs]);
      for (const b of $$(`[data-fav="${CSS.escape(d.fav)}"]`)) {
        b.setAttribute('aria-pressed', S.favs.has(d.fav));
        const label = $('span', b);
        if (label) label.textContent = S.favs.has(d.fav) ? 'Na mojej liście' : 'Chcę zobaczyć';
      }
      if (S.favOnly && S.view === 'repertuar') renderResults();
      return;
    }
    if (d.open) return openFilm(d.open, { trailer: !!d.trailer });
    if (d.view) {
      if (d.view === 'ustawienia') return openSettings(d.to);
      return setView(d.view);
    }
    if (d.day) {
      if (t.closest('#cal-days')) return pickCalendarDay(d.day);
      if (t.closest('#sched-days')) {
        sheetDay = d.day;
        for (const b of $$('#sched-days .day')) b.setAttribute('aria-selected', b.dataset.day === sheetDay);
        $('#sched-list').innerHTML = scheduleHtml(sheetFilm);
        return;
      }
      S.day = d.day;
      if (d.day !== 'all') {
        S.calendarMonth = d.day.slice(0, 7);
        store.set('repertoireMonth', S.calendarMonth);
      }
      if (S.q) {
        S.q = '';
        $('#q').value = '';
      }
      rerender();
      toResults();
      centerSelectedDay($('#days'));
      return;
    }
    if (d.repertoireMonth) {
      S.calendarMonth = d.repertoireMonth;
      S.day = 'all';
      store.set('repertoireMonth', S.calendarMonth);
      return rerender();
    }
    if (d.managedCinema) {
      if (CIN[d.managedCinema]?.city !== S.city) return;
      S.availableCinemas.has(d.managedCinema) ? S.availableCinemas.delete(d.managedCinema) : S.availableCinemas.add(d.managedCinema);
      S.cinemas.clear();
      S.allCinemas = true;
      saveCinemaPreferences();
      renderCinemaSettings();
      if (S.view === 'repertuar') renderResults();
      return;
    }
    if (d.managedAll) {
      S.availableCinemas = new Set(d.managedAll === 'all' ? cityCinemas().map((cinema) => cinema.id) : []);
      S.cinemas.clear();
      S.allCinemas = true;
      saveCinemaPreferences();
      renderCinemaSettings();
      if (S.view === 'repertuar') renderResults();
      return;
    }
    if (d.cinema) {
      if (!S.city) return;
      if (d.cinema === 'all') {
        S.cinemas.clear();
        S.allCinemas = true;
      } else {
        if (CIN[d.cinema]?.city !== S.city || !S.availableCinemas.has(d.cinema)) return;
        if (S.allCinemas) {
          S.cinemas = new Set([d.cinema]);
          S.allCinemas = false;
        } else if (S.cinemas.has(d.cinema)) {
          S.cinemas.delete(d.cinema);
        } else {
          S.cinemas.add(d.cinema);
        }
      }
      saveCinemaPreferences();
      renderResults();
      return toResults();
    }
    if (d.f) {
      const k = d.f;
      if (S[k] instanceof Set) S[k].has(d.v) ? S[k].delete(d.v) : S[k].add(d.v);
      else if (k === 'favOnly') S.favOnly = !S.favOnly;
      else if (k === 'ticketToday') S.ticketToday = !S.ticketToday;
      else S[k] = k === 'minRate' ? +d.v : d.v;
      for (const b of $$(`[data-f="${k}"]`)) b.setAttribute('aria-pressed', isOn(k, b.dataset.v));
      return renderResults();
    }
    if (t.id === 'layout') {
      const currentLayout = LAYOUTS.findIndex(([key]) => key === S.layout);
      S.layout = LAYOUTS[(currentLayout + 1) % LAYOUTS.length][0];
      store.set('layout', S.layout);
      return renderResults();
    }
    if (t.id === 'clear-filters' || t.id === 'reset-all') {
      resetFilters(t.id === 'reset-all');
      if (t.id === 'reset-all' && activeDay() !== 'all' && !visible().length) S.day = 'all';
      $('#filters-in').innerHTML = filtersHtml();
      return rerender();
    }
  });

  document.addEventListener('change', (e) => {
    const input = e.target;
    if (input instanceof HTMLSelectElement && input.id === 'cinema-city') {
      S.city = input.value;
      S.availableCinemas = new Set(cityCinemas().map((cinema) => cinema.id));
      S.cinemas.clear();
      S.allCinemas = true;
      saveCinemaPreferences();
      renderCinemaSettings();
      renderResults();
      return;
    }
    if (!(input instanceof HTMLInputElement) || input.id !== 'ticket-import-file') return;
    const [file] = input.files || [];
    const mode = input.dataset.ticketImportMode;
    delete input.dataset.ticketImportMode;
    input.value = '';
    if (file && (mode === 'merge' || mode === 'replace')) void importTicketBackup(file, mode);
  });

  $('#q-clear').addEventListener('click', () => {
    $('#q').value = '';
    $('#q-clear').hidden = true;
    S.q = '';
    $('#q').focus();
    renderResults();
  });
  $('#sort').addEventListener('change', (e) => {
    S.sort = e.target.value;
    store.set('sort', S.sort);
    renderResults();
  });
  let qTimer;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    $('#q-clear').hidden = !e.target.value;
    qTimer = setTimeout(() => {
      S.q = e.target.value.trim();
      renderResults();
      toResults();
    }, 140);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      if (S.view !== 'repertuar') setView('repertuar');
      $('#q').focus();
    } else if (e.key === 'Escape' && document.activeElement === $('#q')) {
      $('#q').value = '';
      $('#q').dispatchEvent(new Event('input'));
      $('#q').blur();
    }
  });

  addEventListener('popstate', syncFromHash);
  bindWheel($('#settings'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (nowWarsaw().slice(0, 13) !== NOW.slice(0, 13)) show(DATA); // ukryj seanse, które już się zaczęły
    sync(); // skrót na iPhonie zwykle wraca do otwartej strony, zamiast ładować ją od nowa
  });
}

/* ───────── Wczytywanie repertuaru ───────── */
let SYNC = 'idle'; // idle | syncing | ok | error
let syncMessageTimer;

function showSyncMessage(message) {
  const status = $('#sync-message');
  clearTimeout(syncMessageTimer);
  status.textContent = message;
  syncMessageTimer = setTimeout(() => { status.textContent = ''; }, 8000);
}

function upcomingScreeningKeys(data, now) {
  const keys = new Set();
  for (const film of data.films) {
    for (const { c, t, url } of film.screenings) {
      if (t >= now) keys.add(`${c}|${t}|${url}`);
    }
  }
  return keys;
}

async function load() {
  const res = await fetch(`data/repertoire.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function show(data) {
  prepare(data);
  renderSettingsData();
  rerender();
}
async function sync(manual = false) {
  if (SYNC === 'syncing') return;
  if (manual) $('#sync-message').textContent = '';
  SYNC = 'syncing';
  renderSettingsData();
  try {
    const data = await load();
    const now = nowWarsaw();
    const previous = upcomingScreeningKeys(DATA, now);
    const current = upcomingScreeningKeys(data, now);
    const added = [...current].filter((key) => !previous.has(key)).length;
    SYNC = 'ok';
    if (data.generatedAt !== DATA.generatedAt || added || current.size !== previous.size) show(data);
    else renderSettingsData();
    if (manual || added) {
      const count = `${nf.format(added)} ${plural(added, 'nowy seans', 'nowe seanse', 'nowych seansów')}`;
      showSyncMessage(added ? `Dodano ${count}.` : 'Brak nowych seansów.');
    }
  } catch (err) {
    console.warn(`Odświeżanie danych: ${err.message}`);
    SYNC = 'error';
    renderSettingsData();
    if (manual) showSyncMessage('Nie udało się odświeżyć repertuaru.');
  }
}

/* ───────── Start ───────── */
applyAccent();
applyGlass();
async function boot() {
  let data;
  try {
    data = await load();
  } catch {
    $('#results').innerHTML = '<div class="boot"><h2>Brak danych repertuaru</h2><p>Nie udało się pobrać repertuaru. Spróbuj ponownie za chwilę.</p><button class="btn btn--p" id="boot-retry">Spróbuj ponownie</button></div>';
    $('#boot-retry').addEventListener('click', () => location.reload());
    return;
  }
  $('#results').innerHTML = '';
  prepare(data);
  $('#controls').hidden = false;
  $('#tabs').hidden = false;
  bind();
  renderSettingsData();
  setView(store.get('view', 'repertuar'));
  syncFromHash();
}
boot();
