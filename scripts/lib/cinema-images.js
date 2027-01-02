import { getText, pMap } from './util.js';

function attributes(tag) {
  const out = {};
  for (const match of tag.matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[match[1].toLowerCase()] = (match[2] ?? match[3] ?? match[4] ?? '').replace(/&amp;/gi, '&');
  }
  return out;
}

function absoluteImage(value, pageUrl) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), pageUrl);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function imageUrl(value, pageUrl) {
  if (Array.isArray(value)) return value.map((item) => imageUrl(item, pageUrl)).find(Boolean) || null;
  if (value && typeof value === 'object') return imageUrl(value.url || value.contentUrl, pageUrl);
  return absoluteImage(value, pageUrl);
}

function structuredMovieImages(html, pageUrl) {
  const found = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const type = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
    if (type.includes('Movie')) {
      const url = imageUrl(value.image, pageUrl);
      if (url) found.push(url);
    }
    Object.values(value).forEach(visit);
  };
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(match[1]));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return found[0] || null;
}

function preloadedBackdrop(html, pageUrl) {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    if (!attrs.rel?.toLowerCase().split(/\s+/).includes('preload') || attrs.as?.toLowerCase() !== 'image') continue;
    const sourceSet = attrs.imagesrcset || attrs.href || '';
    const first = sourceSet.split(',')[0].trim().split(/\s+/)[0];
    if (!/(?:1920x440|backdrop|background|cover|tla)/i.test(`${first} ${match[0]}`)) continue;
    const url = absoluteImage(first, pageUrl);
    if (url) return url;
  }
  return null;
}

export function parseCinemaImages(html, pageUrl) {
  const result = { poster: structuredMovieImages(html, pageUrl), backdrop: preloadedBackdrop(html, pageUrl) };
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const name = (attrs.property || attrs.name || '').toLowerCase();
    if (!result.poster && ['og:image', 'og:image:secure_url', 'twitter:image'].includes(name)) {
      result.poster = absoluteImage(attrs.content, pageUrl);
    }
  }
  return result;
}

function cinemaPages(item) {
  const seen = new Set();
  const pages = [];
  for (const link of item.links || []) {
    try {
      const url = new URL(link.url);
      if (!['http:', 'https:'].includes(url.protocol) || seen.has(url.host)) continue;
      seen.add(url.host);
      pages.push(url.href);
      if (pages.length === 3) break;
    } catch {
      continue;
    }
  }
  return pages;
}

export async function enrichWithCinemaImages(items, cache, log = console.log, fetchPage = getText) {
  let matched = 0;
  await pMap(items, async (item) => {
    const saved = cache[item.id] || {};
    let poster = item.poster || saved.poster || null;
    let backdrop = item.backdrop || saved.backdrop || null;
    if ((poster && backdrop) || saved.checked) {
      item.poster = poster;
      item.backdrop = backdrop;
      return;
    }

    let sourceUrl = saved.sourceUrl || null;
    let pageRead = false;
    let pageFailed = false;
    for (const url of cinemaPages(item)) {
      try {
        const found = parseCinemaImages(await fetchPage(url), url);
        pageRead = true;
        if (!poster && found.poster) {
          poster = found.poster;
          sourceUrl ||= url;
        }
        if (!backdrop && found.backdrop) {
          backdrop = found.backdrop;
          sourceUrl ||= url;
        }
        if (poster && backdrop) break;
      } catch (error) {
        pageFailed = true;
        console.warn(`  ! Obrazy z kina ${item.title}: ${error.message}`);
      }
    }

    if (pageRead || pageFailed) {
      cache[item.id] = { sourceUrl, poster, backdrop, checked: !pageFailed };
    }
    if (poster !== (item.poster || saved.poster || null) || backdrop !== (item.backdrop || saved.backdrop || null)) matched++;
    item.poster = poster;
    item.backdrop = backdrop;
  }, 4);
  log(`  Obrazy z kin: dopasowano ${matched}`);
  return { matched, total: items.length };
}
