// Atelier des décors : sert src/scenes/ et enregistre les images calculées par la page.
// node scenes.mjs, puis ouvrir http://localhost:4174/?s=aero&save
import http from 'node:http'; import { readFileSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('src/scenes/', import.meta.url));
http.createServer((q, r) => {
  const m = q.url.match(/^\/save\/([a-z]+)\.webp$/);
  if (q.method === 'PUT' && m) { const b = []; q.on('data', d => b.push(d)); q.on('end', () => { writeFileSync(dir + m[1] + '.webp', Buffer.concat(b)); r.end('ok'); }); return; }
  r.setHeader('Cache-Control', 'no-store'); r.setHeader('Content-Type', 'text/html; charset=utf-8'); r.end(readFileSync(dir + 'atelier.html'));
}).listen(4174, '127.0.0.1');
