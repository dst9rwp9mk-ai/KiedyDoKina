#!/usr/bin/env node
// Serwer strony: pliki z public/, odświeżanie repertuaru na żądanie i pliki kalendarza. npm start
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { refreshState, startRefresh } from './lib/refresh.js';
import { screeningIcs } from './lib/calendar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = +(process.env.PORT || process.argv[2] || 4173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon' };

const json = (res, data) => res.writeHead(200, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' }).end(JSON.stringify(data));

function sendCalendar(res, query) {
  fs.readFile(path.join(ROOT, 'data/repertoire.json'), 'utf8', (err, raw) => {
    const data = err ? null : JSON.parse(raw);
    const film = data?.films.find((f) => f.id === query.get('film'));
    const s = film?.screenings.find((x) => x.c === query.get('c') && x.t === query.get('t'));
    if (!s) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Tego seansu nie ma już w repertuarze.');
    const cinema = data.cinemas.find((c) => c.id === s.c);
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `inline; filename="${film.id}.ics"`, 'Cache-Control': 'no-store' });
    res.end(screeningIcs(film, cinema, s));
  });
}

http
  .createServer((req, res) => {
    let rel;
    let query;
    try {
      const url = new URL(req.url, 'http://x');
      rel = decodeURIComponent(url.pathname);
      query = url.searchParams;
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (rel === '/api/refresh') return req.method === 'POST' ? startRefresh().then((state) => json(res, state)) : json(res, refreshState());
    if (rel === '/api/calendar.ics') return sendCalendar(res, query);
    let file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT)) return res.writeHead(403).end();
    fs.stat(file, (err, st) => {
      if (!err && st.isDirectory()) file = path.join(file, 'index.html');
      fs.stat(file, (err2, st2) => {
        if (err2 || !st2.isFile()) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
        const ext = path.extname(file).toLowerCase();
        const isImg = file.includes(`${path.sep}data${path.sep}img${path.sep}`);
        const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': isImg ? 'public, max-age=604800, immutable' : 'no-cache' };
        const gzip = /\.(html|js|css|json|svg)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
        if (gzip) headers['Content-Encoding'] = 'gzip';
        res.writeHead(200, headers);
        const stream = fs.createReadStream(file);
        (gzip ? stream.pipe(zlib.createGzip()) : stream).pipe(res);
      });
    });
  })
  .listen(PORT, () => console.log(`Kiedy do kina? → http://localhost:${PORT}`));
