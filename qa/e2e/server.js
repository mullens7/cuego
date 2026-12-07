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

// Supports eq, neq, in, limit, order, select with one level of embedded relations, and PATCH.
let fks = null;
async function foreignKeys() {
  if (fks) return fks;
  const r = await pool.query(`select c.conrelid::regclass::text src, a.attname col, c.confrelid::regclass::text dst, b.attname ref
    from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    join pg_attribute b on b.attrelid=c.confrelid and b.attnum=c.confkey[1]
    where c.contype='f' and array_length(c.conkey,1)=1 and c.connamespace='public'::regnamespace`);
  fks = r.rows.map(x => ({ ...x, src: x.src.replace(/^public\./, ''), dst: x.dst.replace(/^public\./, '') }));
  return fks;
}
function splitTop(v) {
  const out = []; let depth = 0, cur = '';
  for (const ch of v) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch; }
  if (cur) out.push(cur);
  return out;
}
async function selectList(table, v) {
  if (!v || v === '*') return '*';
  const keys = await foreignKeys();
  return (await Promise.all(splitTop(v).map(async item => {
    const m = item.match(/^(\w+)\((.*)\)$/);
    if (!m) return `t0.${ident(item)}`;
    const rel = m[1], cols = await selectList(rel, m[2]);
    const inner = cols === '*' ? 'r.*' : cols.replaceAll('t0.', 'r.');
    const one = keys.find(k => k.src === table && k.dst === rel);
    if (one) return `(select to_json(x) from (select ${inner} from public.${ident(rel)} r where r.${ident(one.ref)}=t0.${ident(one.col)}) x) as ${ident(rel)}`;
    const many = keys.find(k => k.src === rel && k.dst === table);
    if (!many) throw new Error(`no relation ${table}->${rel}`);
    return `(select coalesce(json_agg(x),'[]'::json) from (select ${inner} from public.${ident(rel)} r where r.${ident(many.col)}=t0.${ident(many.ref)}) x) as ${ident(rel)}`;
  }))).join(',');
}
function filters(params, vals) {
  const where = [];
  let order = '', limit = '';
  for (const [k, v] of params) {
    if (k === 'select') continue;
    if (k === 'limit') { limit = ` limit ${Math.min(1000, parseInt(v, 10) || 100)}`; continue; }
    if (k === 'order') { order = ' order by ' + v.split(',').map(o => { const [c, d] = o.split('.'); return `t0.${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }).join(','); continue; }
    const m = v.match(/^(eq|neq|in)\.(.*)$/);
    if (!m) continue;
    if (m[1] === 'in') { vals.push(m[2].replace(/^\(|\)$/g, '').split(',')); where.push(`t0.${ident(k)}::text = any($${vals.length})`); }
    else { vals.push(m[2]); where.push(`t0.${ident(k)}::text ${m[1] === 'eq' ? '=' : '<>'} $${vals.length}`); }
  }
  return { where: where.length ? ' where ' + where.join(' and ') : '', order, limit };
}
async function read(table, params, auth) {
  const vals = [], f = filters(params, vals);
  const cols = await selectList(table, params.get('select'));
  return asRole(auth, `select coalesce(json_agg(t),'[]'::json) as r from (select ${cols === '*' ? 't0.*' : cols} from public.${ident(table)} t0${f.where}${f.order}${f.limit}) t`, vals);
}
async function patch(table, params, body, auth) {
  const vals = [], f = filters(params, vals);
  const sets = Object.entries(body).map(([k, v]) => { vals.push(v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v)); return `${ident(k)} = $${vals.length}`; });
  // Cast by assigning text literals; Postgres coerces unknown-typed parameters to the column type.
  return asRole(auth, `with t as (update public.${ident(table)} t0 set ${sets.join(',')}${f.where} returning t0.*) select coalesce(json_agg(t),'[]'::json) as r from t`, vals);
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
    if (url.pathname.startsWith('/rest/v1/') && req.method === 'PATCH') {
      let data = ''; for await (const ch of req) data += ch;
      return reply(...await patch(url.pathname.slice(9), url.searchParams, JSON.parse(data || '{}'), auth));
    }
  } catch (e) { return reply(400, { message: e.message }); }
  let file = path.join(ROOT, path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT) || file.includes(`${path.sep}.git`) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Cuego local test server on http://localhost:${PORT}`));
