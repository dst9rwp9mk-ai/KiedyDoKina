// Seans jako plik kalendarza (.ics, iCalendar) – format, który otwiera Kalendarz na iPhonie.
export const DEFAULT_MINUTES = 120; // gdy kino nie podaje czasu trwania

const text = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

/** „YYYY-MM-DDTHH:MM” czasu warszawskiego → milisekundy UTC. */
function warsawToUtc(local) {
  const wall = Date.parse(`${local}:00Z`);
  const shown = new Date(wall).toLocaleString('sv-SE', { timeZone: 'Europe/Warsaw' }).replace(' ', 'T');
  return wall - (Date.parse(`${shown}Z`) - wall);
}

/** Wiersze iCalendar mogą mieć najwyżej 75 bajtów; dalszy ciąg zaczyna się od spacji. */
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  return [...out, cur].join('\r\n ');
}

export function screeningIcs(film, cinema, s) {
  const start = warsawToUtc(s.t);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KiedyDoKina//Repertuar//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${film.id}-${s.c}-${s.t.replace(/\D/g, '')}@kiedy-do-kina`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + (film.duration || DEFAULT_MINUTES) * 6e4)}`,
    `SUMMARY:${text(`Kino: ${film.title} ${s.t.slice(11)}`)}`,
    `LOCATION:${text([cinema.name, cinema.place, cinema.address || cinema.city].filter(Boolean).join(', '))}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}
