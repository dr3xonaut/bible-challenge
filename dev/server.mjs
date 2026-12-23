// Local preview: serves site/ and answers the API from an in-memory database. Data is lost on exit.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { openDb, rpc } from './db.mjs';
const PORT = process.env.PORT || 4173, db = await openDb();
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
await db.exec("update private.settings set invite_code = 'local-preview'");
http.createServer(async (q, s) => {
  const path = new URL(q.url, 'http://x').pathname;
  const send = (code, type, body) => { s.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); s.end(body); };
  try {
    if (path.startsWith('/rest/v1/rpc/')) {
      let raw = ''; for await (const c of q) raw += c;
      try { send(200, 'application/json', JSON.stringify(await rpc(db, path.slice(13), JSON.parse(raw))) ?? 'null'); }
      catch (e) { send(400, 'application/json', JSON.stringify({ message: e.message })); }
    } else if (path === '/config.js') send(200, TYPES.js, "export const SUPABASE_URL='',SUPABASE_KEY='local';");
    else {
      const f = path === '/' ? 'index.html' : path.slice(1);
      if (!/^(vendor\/)?[\w-]+(\.[\w-]+)+$/.test(f)) throw 0;
      send(200, TYPES[f.split('.').pop()] || 'application/octet-stream', await readFile(new URL('../site/' + f, import.meta.url)));
    }
  } catch { send(404, 'text/plain', 'Not found'); }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}/#join=local-preview`));
