// Kropki pozycji przy przewijanych listach. Lista ma `data-dots="x|y"`, a element z kropkami stoi zaraz za nią.
import { $$, reduced } from './util.js';

const axisOf = (list) => (list.dataset.dots === 'y'
  ? { size: list.clientHeight, total: list.scrollHeight, position: list.scrollTop, side: 'top' }
  : { size: list.clientWidth, total: list.scrollWidth, position: list.scrollLeft, side: 'left' });

function updateDots(list) {
  const dots = list.nextElementSibling;
  const { size, total, position } = axisOf(list);
  if (!size) return; // lista jest teraz ukryta
  const range = total - size;
  const gap = Number.parseFloat(getComputedStyle(list)[list.dataset.dots === 'y' ? 'rowGap' : 'columnGap']) || 0;
  const pages = range > 1 ? Math.max(2, Math.ceil((total + gap) / (size + gap) - 0.1)) : 0; // 0,1: zaokrąglenia pikseli
  const count = Math.min(pages, Number(list.dataset.dotsMax) || Infinity);
  if (dots.childElementCount !== count) dots.innerHTML = '<button type="button" tabindex="-1"></button>'.repeat(count);
  dots.hidden = !count;
  const active = Math.round((position / range) * (count - 1));
  [...dots.children].forEach((dot, i) => dot.classList.toggle('is-active', i === active));
}

export const refreshDots = () => $$('[data-dots]').forEach(updateDots);

export function bindDots() {
  // zdarzenie scroll nie bąbelkuje, więc łapiemy je w fazie przechwytywania
  document.addEventListener('scroll', ({ target }) => {
    if (target instanceof Element && target.matches('[data-dots]')) updateDots(target);
  }, { capture: true, passive: true });
  addEventListener('resize', refreshDots);
  document.addEventListener('click', ({ target }) => {
    const dot = target.closest('.dots button');
    if (!dot) return;
    const dots = dot.parentElement;
    const list = dots.previousElementSibling;
    const { size, total, side } = axisOf(list);
    const index = [...dots.children].indexOf(dot);
    list.scrollTo({ [side]: (index / (dots.childElementCount - 1)) * (total - size), behavior: reduced ? 'auto' : 'smooth' });
  });
}
