// Local test stand-in for Supabase: serves the static app and a small PostgREST-compatible
// subset (RPC calls and simple table reads) backed by the local replica, applying the same
// anon/authenticated roles and RLS. The bearer token is treated as the auth user id (test only).
const http = require('http'), fs = require('fs'), path = require('path');
const { Pool } = require('pg');
const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.PORT || 4173);
const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1', user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || 'localonly', database: process.env.CUEGO_DB || 'cuego'
});
// A rebuilt replica drops pooled connections; recover instead of crashing.
pool.on('error', () => {});
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const ident = s => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Object.assign(new Error('bad identifier'), { code: 'PGRST' }); return `"${s}"`; };

let sigs = null;
async function signatures() {
  if (sigs) return sigs;
  const r = await pool.query(`select proname, proargnames, array(select format_type(t,null) from unnest(proargtypes) t) types from pg_proc where pronamespace='public'::regnamespace`);
  sigs = Object.fromEntries(r.rows.map(x => [x.proname, x]));
  return sigs;
}

async function asRole(auth, sql, vals) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${auth ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claim.sub',$1,true)`, [auth || '']);
    const r = await c.query(sql, vals);
    await c.query('commit');
    return [200, r.rows[0].r];
  } catch (e) {
    await c.query('rollback').catch(() => {});
    return [e.code === '42501' ? (auth ? 403 : 401) : 400, { message: e.message, code: e.code }];
  } finally { c.release(); }
}

async function rpc(fn, body, auth) {
  const sig = (await signatures())[fn];
  if (!sig) return [404, { message: 'function not found' }];
  const args = [], vals = [];
  (sig.proargnames || []).forEach((n, i) => {
    if (!(n in body)) return;
    const v = body[n];
    vals.push(v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
    args.push(`${n} => $${vals.length}::${sig.types[i]}`);
  });
  return asRole(auth, `select to_jsonb(public.${ident(fn)}(${args.join(',')})) as r`, vals);
}

// Supports eq, neq, in, select=col,list and order=col.asc|desc — enough for the guest pages.
async function read(table, params, auth) {
  const where = [], vals = [];
  let cols = '*', order = '';
  for (const [k, v] of params) {
    if (k === 'select') { cols = v === '*' ? '*' : v.split(',').map(ident).join(','); continue; }
    if (k === 'order') { order = ' order by ' + v.split(',').map(o => { const [c, d] = o.split('.'); return `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }).join(','); continue; }
    const m = v.match(/^(eq|neq|in)\.(.*)$/);
    if (!m) continue;
    if (m[1] === 'in') { const list = m[2].replace(/^\(|\)$/g, '').split(','); vals.push(list); where.push(`${ident(k)}::text = any($${vals.length})`); }
    else { vals.push(m[2]); where.push(`${ident(k)}::text ${m[1] === 'eq' ? '=' : '<>'} $${vals.length}`); }
  }
  return asRole(auth, `select coalesce(json_agg(t),'[]'::json) as r from (select ${cols} from public.${ident(table)}${where.length ? ' where ' + where.join(' and ') : ''}${order}) t`, vals);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const auth = (req.headers.authorization || '').replace('Bearer ', '') || null;
  const reply = (status, out) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(out === null ? '' : JSON.stringify(out)); };
  try {
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      let data = ''; for await (const ch of req) data += ch;
      return reply(...await rpc(url.pathname.slice(13), data ? JSON.parse(data) : {}, auth));
    }
    if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') return reply(...await read(url.pathname.slice(9), url.searchParams, auth));
  } catch (e) { return reply(400, { message: e.message }); }
  let file = path.join(ROOT, path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT) || file.includes(`${path.sep}.git`) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Cuego local test server on http://localhost:${PORT}`));
