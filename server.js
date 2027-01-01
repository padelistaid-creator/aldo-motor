/* Penghubung aplikasi ke data, tanpa akun Claude.
   Dua mode: server (Supabase, semua HP tersambung) dan coba (data contoh, hanya di HP ini). */
{
const mem = {}, ls = {
  get(k) { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch {} },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch {} }
};
const err = (code, message = '') => Object.assign(new Error(message || code), {code});
const nat = window.AldoNative;
let cfg = null; try { cfg = JSON.parse(ls.get('aldo.srv')); } catch {}
const dev = ls.get('aldo.dev') || (() => { const v = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, 0)).join(''); ls.set('aldo.dev', v); return v; })();

/* ---------- server Supabase ---------- */
async function remote(fn, args, c = cfg) {
  const ab = new AbortController(), t = setTimeout(() => ab.abort(), 15000); let r, j;
  try { r = await fetch(c.u + '/rest/v1/rpc/aldo_' + fn, {method: 'POST', headers: {apikey: c.k, 'Content-Type': 'application/json'}, body: JSON.stringify(args), signal: ab.signal}); j = await r.text(); } catch { throw err('unavailable'); } finally { clearTimeout(t); }
  try { j = j ? JSON.parse(j) : null; } catch { j = null; }
  if (r.ok) return j;
  const m = /ALDO\|(\w+)\|(.*)/s.exec(j?.message || ''); if (m) throw err(m[1], m[2]);
  if (r.status === 404 || j?.code === 'PGRST202') throw err('belum', 'Script database belum dijalankan di Supabase.');
  if (r.status === 401 || r.status === 403) throw err('kunci', 'Kunci tidak cocok. Salin ulang publishable key dari Supabase.');
  throw err(r.status >= 500 || r.status === 429 ? 'unavailable' : 'data', '');
}

/* ---------- mode coba: aturan yang sama dengan server, disimpan di HP ini ---------- */
let db = null;
const load = () => db ||= JSON.parse(ls.get('aldo.coba') || 'null') || {ver: 0, docs: {}, pins: {}, sess: {}};
const save = () => ls.set('aldo.coba', JSON.stringify(db));
const put = (p, d) => { db.docs[p] = {d, v: ++db.ver}; };
const merge = (a, b) => { const o = {...a}; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && o[k] && typeof o[k] === 'object' ? merge(o[k], b[k]) : b[k]; return o; };
const doc = p => db.docs[p]?.d;
const under = p => Object.keys(db.docs).filter(k => k.startsWith(p) && doc(k));
function stockAt(l, me) { const all = {}, oth = {}; for (const k of [...under('log/'), ...under('sales/')]) for (const x of Object.values(doc(k).items || {})) { if (x.void) continue; const own = k.startsWith('sales/' + me + '/') && x.loc === l; for (const n of x.lines) { let q = 0; if (x.t === 'masuk' || x.t === 'opname') q = x.loc === l ? n.q : 0; else q = (x.loc === l ? -n.q : 0) + (x.t === 'pindah' && x.to === l ? n.q : 0); if (x.loc !== l && x.to !== l) continue; all[n.p] = (all[n.p] || 0) + q; if (!own) oth[n.p] = (oth[n.p] || 0) + q; else oth[n.p] ||= 0; } } return {all, oth}; }
function viewOf(me) { const s = doc('staff/' + me), l = s && doc('locations/' + s.loc); if (!l) return null; const {oth} = stockAt(s.loc, me);
  const prods = Object.keys(oth).map(id => [id, doc('products/' + id)]).filter(([, p]) => p && !p.off).map(([id, p]) => ({id, name: p.name, code: p.code || '', cat: p.cat, brand: p.brand || '', nm: p.nm ?? p.name, type: p.type || '', color: p.color || '', price: p.price, q: oth[id]}));
  return {ph: 'ok', name: s.name, disc: s.disc ? 1 : 0, loc: {id: s.loc, name: l.name, addr: l.addr || ''}, prods}; }
async function local(fn, a) {
  load(); await new Promise(r => setTimeout(r, 60)); const who = () => { const id = db.sess[a.token]; if (!id || id !== 'owner' && !doc('staff/' + id)?.on) throw err('sesi'); return id; }, own = () => { if (who() !== 'owner') throw err('izin'); };
  const mint = id => { const t = crypto.getRandomValues(new Uint32Array(4)).join('-'); db.sess = {...db.sess, [t]: id}; save(); return {token: t, role: id === 'owner' ? 'own' : 'staff', id}; };
  if (fn === 'status') return {siap: !!db.pins.owner};
  if (fn === 'init') { db.pins.owner = a.pin; return mint('owner'); }
  if (fn === 'login') { const id = Object.keys(db.pins).find(k => db.pins[k] === a.pin && (k === 'owner' || doc('staff/' + k)?.on)); return id ? mint(id) : {err: 'salah'}; }
  if (fn === 'logout') { delete db.sess[a.token]; return save(); }
  if (fn === 'set_pin') { own(); if (Object.entries(db.pins).some(([k, v]) => k !== a.id && v === a.pin)) throw err('dipakai', 'PIN ini sudah dipakai. Pilih angka lain.'); db.pins[a.id] = a.pin; for (const t in db.sess) if (db.sess[t] === a.id && t !== a.token) delete db.sess[t]; return save(); }
  if (fn === 'write') { own(); if (a.op === 'update' && !doc(a.path)) throw err('data', 'Data tidak ditemukan.'); if (a.op === 'delete') put(a.path, null); else put(a.path, a.op === 'update' ? merge(doc(a.path) || {}, a.data) : a.data); return save(); }
  if (fn === 'sync') { const id = who(); if (db.ver <= a.since) return {ver: db.ver, docs: []}; const ds = Object.entries(db.docs).filter(([p, o]) => o.v > a.since && (id === 'owner' || p.startsWith('sales/' + id + '/'))).map(([p, o]) => ({p, d: o.d})); if (id !== 'owner') ds.push({p: 'view/' + id, d: viewOf(id)}); return JSON.parse(JSON.stringify({ver: db.ver, docs: ds})); }
  if (fn === 'sell') { const id = who(), s = doc('staff/' + id), {all} = stockAt(s.loc, id); const b = 'sales/' + id + '/log/coba', x = a.x, old = doc(b)?.items?.[x.id]; if (old) return old;
    const lines = x.lines.map(l => { const p = doc('products/' + l.p); if (!p || p.off) throw err('data', 'Barang sudah tidak dijual.'); if (l.q > (all[l.p] || 0)) throw err('stok', `Stok ${p.name} tinggal ${all[l.p] || 0} unit.`); return {p: l.p, n: p.name, q: l.q, pr: p.price, c: null, sn: l.sn || ''}; });
    const r = {...x, at: Date.now(), loc: s.loc, by: s.name, lines, disc: s.disc ? x.disc : 0}; put(b, merge(doc(b) || {items: {}}, {items: {[x.id]: r}})); save(); return r; }
  if (fn === 'undo') { const id = who(), b = 'sales/' + id + '/log/coba', x = doc(b)?.items?.[a.id]; if (x && !x.void) put(b, merge(doc(b), {items: {[a.id]: {void: Date.now(), vby: x.by, vwhy: 'Diurungkan'}}})); return save(); }
}

/* ---------- sesi, sinkronisasi, langganan ---------- */
let token = '', who = '', since = 0, store = {}, subs = [], first = false, busy = null, timer = 0;
const dec = v => JSON.parse(atob(v.trim().replace(/^.*#/s, '').replace(/^ALDO-/i, '').replace(/-/g, '+').replace(/_/g, '/')));
const SA = window.ALDO = {
  trialOnly: !!window.ALDO_COBA, ready: null, onOut: null,
  get cfg() { return cfg; }, get trial() { return !!cfg?.coba; },
  rpc: (fn, a = {}) => cfg?.coba ? local(fn, a) : remote(fn, a),
  async status() { SA.ready = null; const s = await SA.rpc('status'); SA.ready = !!s.siap; return SA.ready; },
  async enter(fn, pin) { const r = await SA.rpc(fn, fn === 'login' ? {pin, dev} : {pin}); if (r.err) return r; const k = r.role + r.id; if (token) SA.rpc('logout', {token}).catch(() => {}); token = r.token; SA.ready = true; if (k !== who) { who = k; since = 0; store = {}; subs = []; first = false; } clearInterval(timer); timer = setInterval(() => document.hidden || sync(), 8000); return r; },
  // cadangan: salinan lengkap semua dokumen, hanya berhasil jika data terbaru sudah diambil
  async dump() { await busy; await pull(); const o = {}; for (const p in store) if (/^(locations|products|staff|log|sales)\//.test(p) && store[p]) o[p] = store[p]; return JSON.parse(JSON.stringify(o)); },
  get ver() { return since; }, get src() { return cfg?.coba ? 'coba' : cfg?.u || ''; },
  write: (op, path, data = null) => SA.rpc('write', {token, op, path, data}), refresh: () => fresh(),
  setPin: (id, pin) => SA.rpc('set_pin', {token, id, pin}),
  out() { clearInterval(timer); token = who = ''; store = {}; subs = []; since = 0; first = false; },
  code: () => 'ALDO-' + btoa(JSON.stringify([cfg.u, cfg.k])).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'),
  link: () => nat ? SA.code() : location.origin + location.pathname + '#' + SA.code(),
  same(code) { try { const [u, k] = dec(code); return !!cfg && cfg.u === u && cfg.k === k; } catch { return false; } },
  async connect(v) {
    let c; if (typeof v === 'string') { try { const [u, k] = dec(v); c = {u, k}; } catch { throw err('kode', 'Kode sambung tidak lengkap. Salin ulang seluruh kodenya.'); } } else c = v;
    let u = c.u.trim().replace(/\/+$/, ''); if (/^[a-z]{15,30}$/.test(u)) u = `https://${u}.supabase.co`; const m = /^(https:\/\/[a-z0-9-]+\.supabase\.(?:co|in))/i.exec(u); if (m) u = m[1]; else if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) throw err('alamat', 'Project URL harus seperti https://abcd.supabase.co');
    const k = c.k.trim(); let role = ''; try { role = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch {} if (/^sb_secret_/.test(k) || role === 'service_role') throw err('rahasia', 'Itu kunci rahasia. Pakai yang bernama publishable atau anon.'); if (k.length < 20) throw err('kunci', 'Kunci belum lengkap.');
    const n = {u, k}; const s = await remote('status', {}, n); SA.out(); cfg = n; ls.set('aldo.srv', JSON.stringify(cfg)); SA.ready = !!s.siap;
  },
  tryOut(d, pins) { SA.out(); cfg = {coba: 1}; ls.set('aldo.srv', JSON.stringify(cfg)); load(); if (!db.pins.owner) { for (const p in d) put(p, d[p]); db.pins = pins; save(); } SA.ready = true; },
  resetTrial() { ls.del('aldo.coba'); db = null; }, forget() { SA.out(); cfg = null; ls.del('aldo.srv'); SA.ready = null; }
};
const fire = ps => { for (const s of [...subs]) if (!ps || ps.some(p => s.doc ? p === s.p : p.slice(0, p.lastIndexOf('/')) === s.p)) give(s); };
const snap = (p, v) => ({id: p.slice(p.lastIndexOf('/') + 1), exists: v != null, data: () => v ?? undefined, metadata: {fromCache: false}});
const give = s => s.f(s.doc ? snap(s.p, store[s.p]) : {docs: Object.keys(store).filter(p => store[p] != null && p.slice(0, p.lastIndexOf('/')) === s.p).map(p => snap(p, store[p])), metadata: {fromCache: false}});
async function pull() {
  if (!token) return; const me = who, tk = token; let r;
  try { r = await SA.rpc('sync', {token, since}); } catch (e) { if (e.code === 'sesi' && tk === token) { SA.out(); SA.onOut?.(); } else if (e.code !== 'sesi') SA.onNet?.(false); throw e; }
  if (me !== who) return; SA.onNet?.(true); const ps = []; for (const {p, d} of r.docs) { if (d == null) delete store[p]; else store[p] = d; ps.push(p); } since = r.ver; if (!first) { first = true; fire(); } else if (ps.length) fire(ps);
}
const sync = () => busy ||= pull().catch(() => {}).finally(() => busy = null);
const fresh = async () => { await busy; await sync(); };
for (const e of ['online', 'focus']) addEventListener(e, () => token && sync()); document.addEventListener('visibilitychange', () => document.hidden || token && sync());
const wr = async (op, path, data) => {
  if (who.startsWith('staff')) { for (const x of Object.values(data?.items || {})) x.void ? await SA.rpc('undo', {token, id: x.id}) : await SA.rpc('sell', {token, x}); } else await SA.rpc('write', {token, op, path, data: data ? JSON.parse(JSON.stringify(data)) : null});
  await fresh();
};
const on = (p, d) => f => { const s = {p, f, doc: d}; subs.push(s); first ? setTimeout(() => subs.includes(s) && give(s)) : sync(); return () => subs = subs.filter(x => x !== s); };
const DB = {doc: p => ({get: async () => snap(p, store[p]), set: v => wr('set', p, v), update: v => wr('update', p, v), delete: () => wr('delete', p), onSnapshot: on(p, true)}), collection: p => ({onSnapshot: on(p, false)})};
const DL = {save: async ({filename, data}) => { const b = new Blob([data]);
  if (nat) { const s = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(b); }); return new Promise((ok, no) => { window.__saved = v => v ? ok() : no({code: 'declined'}); nat.save(filename, s); }); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }};
SA.api = {use: async n => n === 'db' ? DB : n === 'downloads' ? SA.trialOnly ? null : DL : null};
SA.copy = async t => { if (nat) return nat.copy(t); await navigator.clipboard.writeText(t); };
}
