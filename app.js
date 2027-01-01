/* Aldo Motor: stok, keluar masuk barang, penjualan, riwayat, performa.
   Database:
   locations/{id} {name,type:'toko'|'gudang',target,addr,off,at}
   products/{id}  {name,brand,nm,type,color,code,cat,cost,price,min,off,at}  name = gabungan merek, nama, warna; type hanya ada di produk lama dan dibaca sebagai bagian nama
   log/{bulan-perangkat-bagian} {items:{[txId]:tx}}  setiap perangkat menulis dokumennya sendiri, jadi tidak saling menimpa
   staff/{id} {name,loc,disc,on,ph,uid,old}        karyawan dan hash PIN-nya, hanya pemilik; uid = akun yang terhubung, old = akun lama
   cfg/pin {h}                                     hash PIN pemilik, hanya pemilik
   join/{uid} {h,at,res}                           PIN pertama kali dari akun karyawan; dicocokkan oleh aplikasi pemilik
   view/{uid} {h,ph,name,disc,loc,prods}           salinan stok cabang tanpa harga modal; karyawan hanya bisa membaca miliknya
   sales/{uid}/log/{bulan-perangkat-bagian}        penjualan yang ditulis karyawan; bentuknya sama dengan log
   Selain view, sales, join milik sendiri, semua jalur dikunci untuk pemilik lewat rules database.
   Stok tidak pernah disimpan sebagai angka: selalu dihitung dari seluruh catatan. */
{
const SA = window.ALDO, cl = SA ? SA.api : window.claude; // SA: versi mandiri (web/APK) tanpa akun Claude
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const nf = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 0});
const n0 = v => nf.format(v || 0);
const rp = v => (v < 0 ? '-' : '') + 'Rp\u00a0' + nf.format(Math.abs(v || 0));
const d1 = v => v.toLocaleString('id-ID', {maximumFractionDigits: 1});
const cp = v => { const a = Math.abs(v); return a >= 1e9 ? d1(v / 1e9) + ' M' : a >= 1e6 ? d1(v / 1e6) + ' jt' : a >= 1e3 ? d1(v / 1e3) + ' rb' : n0(v); };
const big = v => Math.abs(v) >= 1e9 ? 'Rp\u00a0' + (v / 1e9).toLocaleString('id-ID', {maximumFractionDigits: 2}) + ' M' : rp(v);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dig = s => +String(s).replace(/\D/g, '') || 0;
const day0 = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmt = (t, o) => new Date(t).toLocaleDateString('id-ID', o);
const dm = t => fmt(t, {day: 'numeric', month: 'short'});
const full = t => fmt(t, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
const jam = t => { const d = new Date(t); return String(d.getHours()).padStart(2, 0) + '.' + String(d.getMinutes()).padStart(2, 0); };
const iso = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, 0) + '-' + String(d.getDate()).padStart(2, 0); };
const unIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

const CATS = ['Sepeda listrik', 'Motor listrik', 'Baterai & charger', 'Suku cadang', 'Aksesoris'];
/* Pengelompokan barang: kunci, label, cara membacanya dari produk */
const nmOf = p => [p.nm ?? p.name, p.type].filter(Boolean).join(' ');
const FIELDS = [['cat', 'Jenis', p => p.cat], ['brand', 'Merek', p => p.brand], ['nm', 'Nama', p => nmOf(p)], ['color', 'Warna', p => p.color]];
const F = Object.fromEntries(FIELDS.map(([k, n, f]) => [k, {n, get: p => p && f(p) || ''}]));
const fullName = f => [f.brand, f.nm, f.type, f.color].map(x => (x || '').trim()).filter(Boolean).join(' ');
const hit = (p, q) => { const t = (p.name + ' ' + (p.code || '') + ' ' + (p.cat || '')).toLowerCase(); return q.toLowerCase().split(/\s+/).every(w => t.includes(w)); };
const SW = {hitam: '#1b1b1b', putih: '#ffffff', merah: '#d0282b', biru: '#2463c5', hijau: '#2d8f4e', kuning: '#f2c318', oranye: '#ee7a22', orange: '#ee7a22', abu: '#8d9294', silver: '#c3c8ca', perak: '#c3c8ca', coklat: '#7a4b2a', cokelat: '#7a4b2a', pink: '#ee82ab', ungu: '#7a4fb5', emas: '#c9a03a', gold: '#c9a03a', krem: '#e8dcbc', cream: '#e8dcbc', tosca: '#2fb3a6', navy: '#1c2f57'};
const dot = p => { const c = (p.color || '').toLowerCase().split(/[^a-z]+/).map(w => SW[w]).filter(Boolean); return c.length ? `<i class="sw" style="background:${c.length > 1 ? `linear-gradient(135deg,${c[0]} 50%,${c[1]} 50%)` : c[0]}"></i>` : ''; };
const PAYS = ['Tunai', 'Transfer', 'QRIS', 'Kartu', 'Kredit / leasing'];
const WHY = ['Rusak', 'Hilang', 'Retur ke supplier', 'Unit pajangan / test ride', 'Klaim garansi', 'Lainnya'];
const dot0 = p => dot(p) || '<i class="sw kos"></i>'; // menjaga nama barang tetap sejajar
const T = {
  jual: {n: 'Penjualan', d: 'Barang terjual ke pembeli'},
  masuk: {n: 'Barang masuk', d: 'Kiriman dari supplier atau stok awal'},
  keluar: {n: 'Barang keluar', d: 'Rusak, hilang, retur, bukan penjualan'},
  pindah: {n: 'Pindah lokasi', d: 'Dari gudang ke toko, atau antar toko'},
  opname: {n: 'Hitung stok', d: 'Samakan catatan dengan hitungan fisik'}
};
const PAGES = [['beranda', 'Beranda', 'home'], ['stok', 'Stok', 'box'], ['riwayat', 'Riwayat', 'log'], ['laporan', 'Laporan', 'rep'], ['peringkat', 'Peringkat', 'rank'], ['performa', 'Performa toko', 'chart'], ['kelola', 'Kelola', 'gear']];
const PER = [['hari', 'Hari ini'], ['7', '7 hari'], ['30', '30 hari'], ['bulan', 'Bulan ini'], ['lalu', 'Bulan lalu'], ['tahun', 'Tahun ini'], ['custom', 'Pilih tanggal']];

/* ---------- keadaan ---------- */
let S = {loc: '', per: '30', by: '', dev: '', toko: '', from: '', to: ''};
try { Object.assign(S, JSON.parse(localStorage.getItem('aldo.s') || '{}')); } catch {}
S.dev ||= Math.random().toString(36).slice(2, 8);
/* tampilan, disimpan per HP. Awalnya dipasang di index.html supaya tidak berkedip */
const LK = window.__look || {t: 'terang', r: false};
const look = () => { const e = document.documentElement; e.dataset.t = LK.t; LK.r ? e.dataset.r = '1' : delete e.dataset.r; document.querySelector('meta[name=theme-color]')?.setAttribute('content', LK.t === 'malam' ? '#080808' : '#dcebf6'); };
const setLook = () => { try { localStorage.setItem('aldo.l', JSON.stringify(LK)); } catch {} look(); };
const lookUi = () => `<div class="seg">${[['terang', 'Terang'], ['malam', 'Malam']].map(([k, n]) => `<button data-a="theme" data-v="${k}" aria-pressed="${LK.t === k}">${n}</button>`).join('')}</div><label class="tg"><span>Tampilan ringan<span class="sub" style="display:block">Nyalakan jika HP terasa lambat</span></span><input type="checkbox" role="switch" id="l-r" ${LK.r ? 'checked' : ''}></label>`;
const keep = () => { try { localStorage.setItem('aldo.s', JSON.stringify(S)); } catch {} };
keep();
const U = {q: '', cat: '', brand: '', nm: '', type: '', color: '', grp: '', st: '', type: '', n: 60, tab: 'produk'};
const RO = false; let mode = 'load', db = null, dl = null, slow = false, G = null, page = 'beranda';
let live = {locs: [], prods: [], staff: [], join: [], views: {}, docs: {}, got: {}, fresh: {}, view: null, disc: 0}, data = {locs: [], prods: [], tx: [], staff: [], join: []};
/* acct: jenis akun Claude (own/staff/none), ditentukan server. role: tampilan yang dibuka oleh PIN. */
let acct = '', role = '', me = '', pv = null, slot = '', need = [], want = {}, pend = null; const subs = {};
const uids = ss => [...new Set(ss.flatMap(s => [s.uid, ...(s.old || [])]).filter(Boolean))];
const isStaff = () => role === 'staff';
let L = {}, P = {}, stock = {}, where = {};

const move = (x, k, M) => { if (x.void) return; for (const l of x.lines) {
  const put = (loc, q) => { const i = l.p + '|' + loc; M[i] = (M[i] || 0) + q * k; };
  if (x.t === 'masuk' || x.t === 'opname') put(x.loc, l.q); else put(x.loc, -l.q);
  if (x.t === 'pindah') put(x.to, l.q);
} };
function index() {
  L = Object.fromEntries(data.locs.map(x => [x.id, x])); P = Object.fromEntries(data.prods.map(x => [x.id, x]));
  data.locs.sort((a, b) => (a.type > b.type ? 1 : a.type < b.type ? -1 : (a.at || 0) - (b.at || 0)));
  data.prods.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  data.tx.sort((a, b) => b.at - a.at || (b.id > a.id ? 1 : -1));
  stock = {}; for (const x of data.tx) move(x, 1, stock);
}
const at = (p, loc) => stock[p + '|' + loc] || 0;
const sumOf = p => data.locs.reduce((s, l) => s + at(p, l.id), 0);
const qty = p => S.loc ? at(p, S.loc) : sumOf(p);
const lname = id => L[id]?.name || 'Lokasi dihapus';
const actL = t => data.locs.filter(l => !l.off && (!t || l.type === t));
const uidOf = x => (where[x.id] || '').startsWith('sales/') ? where[x.id].split('/')[1] : x.u || '';
const costAt = (p, t) => { if (!p) return 0; let c = p.cost || 0; if (p.ch) { c = 0; for (const h of p.ch) if (h.a <= t && h.c) c = h.c; c ||= p.ch.find(h => h.c)?.c || p.cost || 0; } return c; }; // modal yang dulu kosong memakai modal pertama yang diisi
const newCost = (p, c) => ({cost: c, ch: [...(p.ch || [{a: 0, c: p.cost}]), {a: Date.now(), c}]});
const actP = () => data.prods.filter(p => !p.off || sumOf(p.id));
const stat = p => { const q = qty(p.id); return q <= 0 ? 'habis' : sumOf(p.id) <= (p.min || 0) ? 'tipis' : 'aman'; };
const badge = s => s === 'habis' ? `<span class="pill red">${ic('warn')}Habis</span>` : s === 'tipis' ? `<span class="pill amb">${ic('warn')}Menipis</span>` : '';
const units = x => x.lines.reduce((s, l) => s + l.q, 0);
const net = x => x.lines.reduce((s, l) => s + l.q * l.pr, 0) - (x.disc || 0);
const cost = x => x.lines.reduce((s, l) => s + l.q * l.c, 0);
const inLoc = x => !S.loc || x.loc === S.loc || x.to === S.loc;
const nota = x => 'AM-' + iso(x.at).slice(2).replace(/-/g, '') + '-' + x.id.slice(-4).toUpperCase();

/* ---------- penyimpanan ---------- */
const copyT = t => SA ? SA.copy(t) : navigator.clipboard.writeText(t);
const nap = ms => new Promise(r => setTimeout(r, ms));
async function tryW(fn) { for (let i = 0; ; i++) try { return await fn(); } catch (e) {
  if (i > 3 || !['unavailable', 'resource_exhausted'].includes(e?.code)) throw e;
  await nap(600 * 2 ** i + Math.random() * 400);
} }
let chain = Promise.resolve();
const queue = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
const limit = p => Promise.race([p, nap(15000).then(() => { throw {code: 'lambat'}; })]);
const emsg = e => SA && ['stok', 'data', 'dipakai', 'pin', 'lewat'].includes(e?.code) && e.message ? e.message : e?.code === 'sesi' ? 'Sesi berakhir. Masukkan PIN lagi.' : e?.code === 'lambat' ? 'Belum ada jawaban dari server. Cek internet lalu tekan Simpan lagi, tidak akan tercatat dobel.'
  : e?.code === 'quota_exceeded' ? 'Penyimpanan penuh. Unduh data dari menu Kelola, lalu rapikan data lama.'
  : e?.code === 'invalid_argument' ? 'Tidak bisa disimpan. Akun ini mungkin hanya punya akses melihat.'
  : 'Gagal menyimpan. Cek internet lalu coba lagi.';
const KEY = {locations: 'locs', products: 'prods', staff: 'staff', join: 'join'};
function putDoc(col, id, v) {
  if (mode === 'demo') { const a = data[KEY[col]], i = a.findIndex(x => x.id === id); i < 0 ? a.push({id, ...v}) : a[i] = {id, ...v}; index(); return paint(), Promise.resolve(); }
  return limit(queue(() => tryW(() => db.doc(col + '/' + id).set(v))));
}
function delDoc(col, id) {
  if (mode === 'demo') { const k = KEY[col]; data[k] = data[k].filter(x => x.id !== id); index(); paint(); return Promise.resolve(); }
  return limit(queue(() => tryW(() => db.doc(col + '/' + id).delete())));
}
function putTx(x) {
  if (mode === 'demo') { const i = data.tx.findIndex(y => y.id === x.id); i < 0 ? data.tx.push(x) : data.tx[i] = x; index(); paint(); return Promise.resolve(); }
  return limit(queue(() => tryW(async () => {
    let b = where[x.id];
    if (!b) { const pre = (acct === 'staff' ? `sales/${me}/log/` : 'log/') + iso(Date.now()).slice(0, 7) + '-' + S.dev + '-'; let n = 1; while (Object.keys(live.docs[pre + n]?.items || {}).length >= 300) n++; b = pre + n; }
    const own = b.startsWith('sales/'), y = own ? {...x, lines: x.lines.map(l => ({...l, c: null}))} : {...x}; delete y.u; // harga modal tidak pernah ditulis ke catatan karyawan
    const ref = db.doc(b), body = {items: {[x.id]: y}};
    if (SA) { try { await ref.update(body); } catch (e) { if (e?.code !== 'data') throw e; await ref.set(body); } } // gabung dulu: tab lain di HP yang sama mungkin sudah membuat dokumen ini
    else if (live.docs[b] || (await ref.get()).exists) await ref.update(body); else await ref.set(body);
    where[x.id] = b;
  })));
}
function fromLive() {
  where = {};
  if (acct === 'staff') { const mine = []; for (const [b, d] of Object.entries(live.docs)) for (const [id, x] of Object.entries(d.items || {})) { mine.push(x); where[id] = b; } data = staffData(live.view, mine); return index(); }
  data = {locs: [...live.locs], prods: [...live.prods], tx: [], staff: [...live.staff], join: [...live.join]};
  const pm = Object.fromEntries(data.prods.map(p => [p.id, p]));
  for (const [b, d] of Object.entries(live.docs)) for (const [id, x] of Object.entries(d.items || {})) {
    if (!x || !Array.isArray(x.lines) || !T[x.t]) continue;
    const own = b.startsWith('sales/'); if (own && x.t !== 'jual') continue;
    data.tx.push(x.lines.some(l => !l.c) ? {...x, lines: x.lines.map(l => ({...l, c: l.c || costAt(pm[l.p], x.at)}))} : x); where[id] = b;
  }
  index(); want = {};
  for (const s of data.staff) if (s.on && s.uid) want[s.uid] = viewOf(s, x => uidOf(x) === s.uid && x.loc === s.loc);
  if (role === 'staff') { const s = data.staff.find(s => s.id === slot && s.on); if (!s || !L[s.loc]) { live.view = null; role = K.open = ''; shut(); return lock('Akses cabang ini sudah ditutup.'); } const mine = x => x.t === 'jual' && x.loc === s.loc && !x.void, tx = data.tx.filter(mine); live.view = viewOf(s, mine); data = staffData(live.view, tx); index(); }
}
/* Karyawan hanya menerima stok cabangnya. Angka q di view tidak termasuk penjualannya sendiri, jadi stok langsung berkurang begitu ia menjual. */
function staffData(v, mine) {
  if (!v) return {locs: [], prods: [], tx: [], staff: [], join: []};
  const prods = (v.prods || []).map(p => ({...p, cost: 0, min: 0}));
  return {locs: [{type: 'toko', at: 0, ...v.loc}], prods, staff: [], join: [], tx: [{id: 'awal', t: 'masuk', at: 0, loc: v.loc.id, lines: prods.map(p => ({p: p.id, n: p.name, q: p.q || 0, pr: 0, c: 0}))}, ...mine.filter(x => x && x.t === 'jual' && x.loc === v.loc.id && Array.isArray(x.lines))]};
}
function viewOf(s, skip) {
  const l = L[s.loc]; if (!l) return null; const m = {};
  for (const x of data.tx) if (!skip?.(x)) move(x, 1, m);
  const prods = data.prods.filter(p => !p.off && (p.id + '|' + s.loc) in stock).map(p => ({id: p.id, name: p.name, code: p.code || '', cat: p.cat, brand: p.brand || '', nm: p.nm ?? p.name, type: p.type || '', color: p.color || '', price: p.price, q: m[p.id + '|' + s.loc] || 0}));
  const v = {ph: s.ph || '', name: s.name, disc: s.disc ? 1 : 0, loc: {id: l.id, name: l.name, addr: l.addr || ''}, prods}; let h = 5381; for (const c of JSON.stringify(v)) h = (h * 33 ^ c.codePointAt(0)) >>> 0;
  return {h: h + '-' + prods.length, ...v};
}
let pubT; const sent = {};
const publish = () => { if (SA) return; clearTimeout(pubT); pubT = setTimeout(async () => {
  if (acct !== 'own' || mode !== 'live' || !['locations', 'products', 'log', 'staff', 'view', ...uids(live.staff).map(u => 'sales/' + u)].every(k => live.fresh[k])) return;
  for (const u of new Set([...Object.keys(want), ...Object.keys(live.views)])) {
    const v = want[u], now = live.views[u]?.h || '', w = v?.h || ''; if (now === w) { delete sent[u]; continue; } if (sent[u] === w) continue; sent[u] = w;
    try { await limit(queue(() => tryW(() => v ? db.doc('view/' + u).set(v) : db.doc('view/' + u).delete()))); } catch { delete sent[u]; toast('Stok karyawan belum terkirim. Cek internet.'); }
  }
}, 300); };
function listen() {
  need = acct === 'staff' ? ['view', 'sales', 'join'] : ['pin', 'locations', 'products', 'log', 'staff', 'view', 'join'];
  const t = setTimeout(() => { slow = true; paint(); keypad(); }, 10000), arr = ds => ds.map(d => ({name: '', ...d.data(), id: d.id}));
  const on = (key, ref, f) => subs[key] ||= ref.onSnapshot(s => {
    const first = mode === 'load', had = !!live.view; f(s);
    if (!s.metadata.fromCache) live.fresh[key] = 1;
    if (!s.metadata.fromCache || s.docs?.length) live.got[key] = 1;
    if (need.every(k => live.got[k]) && uids(live.staff).every(u => live.got['sales/' + u])) { clearTimeout(t); slow = false; if (mode === 'load') mode = 'live'; }
    if (mode !== 'demo') { fromLive(); paint(first && mode === 'live' || isStaff() && had !== !!live.view); publish(); match(); }
    gate();
  }, () => { clearTimeout(t); if (mode !== 'demo') { mode = 'off'; paint(true); keypad(); } });
  const logs = path => s => { for (const k in live.docs) if (k.startsWith(path + '/')) delete live.docs[k]; for (const d of s.docs) live.docs[path + '/' + d.id] = d.data(); };
  if (acct === 'staff') {
    on('view', db.doc('view/' + me), s => live.view = s.exists ? s.data() : null);
    on('join', db.doc('join/' + me), s => live.ask = s.exists ? s.data() : null);
    on('sales', db.collection(`sales/${me}/log`), logs(`sales/${me}/log`)); return;
  }
  on('pin', db.doc('cfg/pin'), s => live.pin = s.exists ? s.data().h : '');
  on('locations', db.collection('locations'), s => live.locs = arr(s.docs)); on('products', db.collection('products'), s => live.prods = arr(s.docs)); on('log', db.collection('log'), logs('log'));
  on('join', db.collection('join'), s => live.join = arr(s.docs)); on('view', db.collection('view'), s => live.views = Object.fromEntries(s.docs.map(d => [d.id, d.data()])));
  on('staff', db.collection('staff'), s => { live.staff = arr(s.docs); for (const u of uids(live.staff)) on('sales/' + u, db.collection(`sales/${u}/log`), logs(`sales/${u}/log`)); });
}

/* ---------- PIN ---------- */
const hash = async pin => { const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(pin), 'PBKDF2', false, ['deriveBits']); return [...new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('aldo-motor-pin'), iterations: 150000}, k, 160))].map(b => b.toString(16).padStart(2, 0)).join(''); };
const K = {on: false, v: '', msg: '', bad: 0, first: '', mk: false, h: '', busy: false, wait: false, open: ''}; let seen = Date.now(), badN = 0, until = 0;
try { [badN, until] = JSON.parse(localStorage.getItem('aldo.k') || '[0,0]'); } catch {}
const miss = m => { badN++; if (badN >= 5) until = Date.now() + 30000 * 2 ** Math.min(5, badN - 5); try { localStorage.setItem('aldo.k', JSON.stringify([badN, until])); } catch {} K.msg = m; K.bad = 1; };
/* match: aplikasi pemilik menghubungkan akun karyawan ke PIN yang cocok */
const seenJ = {}, triesJ = {};
function match() {
  if (SA || acct !== 'own' || mode !== 'live' || !live.fresh.staff || !live.fresh.join) return;
  for (const j of live.join) {
    if (j.res || !j.h || seenJ[j.id] === j.at) continue; seenJ[j.id] = j.at;
    const s = live.staff.find(s => s.on && s.ph === j.h), n = triesJ[j.id] = (triesJ[j.id] || 0) + 1, no = res => queue(() => tryW(() => db.doc('join/' + j.id).set({h: '', at: j.at, res}))).catch(() => delete seenJ[j.id]);
    if (n > 8) no('kunci'); else if (!s) no('salah'); else if (s.uid && s.uid !== j.id) no('dipakai'); else { const {id, ...v} = s;
      queue(async () => { await tryW(() => db.doc('staff/' + id).set({...v, uid: j.id})); await tryW(() => db.doc('join/' + j.id).delete()); }).then(() => { triesJ[j.id] = 0; toast(s.name + ' sudah terhubung'); }, () => delete seenJ[j.id]); }
  }
}
function enter(r, id, h) { const same = K.open === r + id; badN = 0; try { localStorage.removeItem('aldo.k'); } catch {} if (!same) { if (pv) { pv = null; } shut(); if (mode === 'demo') mode = 'live'; S.loc = ''; U.q = U.st = ''; for (const k of FK) U[k] = ''; }
  role = r; slot = id; Object.assign(K, {on: false, v: '', msg: '', first: '', mk: false, h, wait: false, open: r + id, bad: 0}); seen = Date.now(); $('lock').close();
  if (!same) { if (mode === 'live') fromLive(); route(); if (pend?.demo && r === 'own') actions.demo(); else if (pend?.G) open(pend.G); pend = null; } }
function lock(msg = '') { if (acct === 'none' || !acct && !SA) return; Object.assign(K, {on: true, v: '', msg, first: '', mk: false, wait: false, bad: 0}); if (!$('lock').open) $('lock').showModal(); keypad(); }
/* gate: dijalankan tiap data berubah, untuk membuka atau mengunci sesuai keadaan terbaru */
function gate() {
  if (acct === 'staff' && live.got.view) {
    if (!K.on && live.view?.ph !== K.h) { role = ''; K.open = ''; shut(); paint(true); return lock(live.view ? 'PIN Anda sudah diganti pemilik.' : 'Akses cabang Anda sudah ditutup pemilik.'); }
    if (K.on && K.wait) { if (live.view && live.view.ph === K.h) return enter('staff', '', K.h); const e = live.ask?.res; if (e) { K.wait = false; K.v = ''; miss(e === 'dipakai' ? 'PIN ini sudah terhubung ke akun lain. Minta pemilik melepas akun lama.' : e === 'kunci' ? 'Terlalu banyak percobaan. Hubungi pemilik.' : 'PIN salah. Coba lagi.'); } }
  }
  if (K.on) keypad();
}
async function pinSA() {
  const pin = K.v, mk = making(), bad = m => { K.busy = false; K.v = ''; K.msg = m; keypad(); };
  if (mk && !K.first) { if (/^(\d)\1+$|^123456$|^654321$/.test(pin)) return bad('PIN terlalu mudah ditebak. Pilih angka lain.'); K.first = pin; return bad(''); }
  if (mk && K.first !== pin) { K.first = ''; K.bad = 1; return bad('Kedua PIN tidak sama. Ulangi dari awal.'); }
  K.busy = true; keypad();
  try {
    if (K.mk) { await SA.setPin('owner', pin); K.busy = false; enter('own', 'owner', 'ok'); return toast('PIN pemilik diganti'); }
    const res = await SA.enter(mk ? 'init' : 'login', pin);
    if (res.err === 'tunggu') { until = Date.now() + res.s * 1000; return bad(''); } if (res.err) { K.bad = 1; return bad('PIN salah. Coba lagi.'); }
    K.busy = false; if (K.open === res.role + res.id) return enter(res.role, res.id, 'ok');
    for (const k in subs) { subs[k](); delete subs[k]; } Object.assign(live, {locs: [], prods: [], staff: [], join: [], views: {}, docs: {}, got: {}, fresh: {}, view: null}); data = {locs: [], prods: [], tx: [], staff: [], join: []}; index();
    db = await cl.use('db'); acct = res.role; me = res.id; mode = 'load'; enter(res.role, res.id, 'ok'); listen(); if (acct === 'own') bload().then(() => { paint(); setTimeout(bauto, 4000); });
  } catch (e) { K.first = ''; bad(e?.code === 'unavailable' ? 'Belum tersambung. Cek internet lalu coba lagi.' : e?.message || 'Belum berhasil. Coba lagi.'); if (e?.code === 'sudah') { SA.ready = true; keypad(); } }
}
/* layar pertama versi mandiri */
function connect() {
  acct = role = ''; K.on = false; if ($('lock').open) $('lock').close(); mode = 'off'; data = {locs: [], prods: [], tx: [], staff: [], join: []}; index(); route();
  const d = $('conn'); d.innerHTML = `<div class="lk"><h1 id="cnt">Aldo Motor</h1><p>Catat penjualan dan pantau stok semua cabang.</p><button class="btn a" data-c="try">Coba sekarang</button><p style="min-height:0">Berisi data contoh dan hanya tersimpan di HP ini.</p>${SA.trialOnly ? '' : `<label class="f">Tautan atau kode sambung<textarea id="k-code" rows="3" placeholder="Tempel yang dikirim pemilik"></textarea></label><button class="btn" data-c="code">Sambungkan</button><details><summary>Saya pemilik, baru memasang server</summary><div class="stack0"><label class="f">Project URL<input id="k-url" placeholder="https://abcd.supabase.co" autocapitalize="off" autocomplete="off"></label><label class="f">Publishable key<input id="k-key" placeholder="sb_publishable_…" autocapitalize="off" autocomplete="off"></label><button class="btn" data-c="own">Sambungkan server</button></div></details>`}<div id="k-err" class="err" role="alert" hidden></div></div>`;
  if (!d.open) d.showModal();
}
const askPin = async () => { $('conn').close(); K.open = ''; role = acct = ''; mode = 'load'; paint(true); lock(); try { await SA.status(); } catch (e) { K.msg = e.message && e.code !== 'unavailable' ? e.message : ''; slow = true; } keypad(); };
$('conn').addEventListener('click', async e => {
  const b = e.target.closest('[data-c]'); if (!b) return; const t = b.textContent, er = $('k-err'); b.disabled = true; b.textContent = 'Menyambungkan…'; er.hidden = true;
  try {
    if (b.dataset.c === 'try') { const d = sample(), o = {}; for (const {id, ...v} of d.locs) o['locations/' + id] = v; for (const {id, ...v} of d.prods) o['products/' + id] = v; for (const {id, ...v} of d.staff) o['staff/' + id] = {...v, ph: '1', uid: id, old: []}; for (const x of d.tx) ((o['log/contoh'] ||= {items: {}}).items)[x.id] = x; SA.tryOut(o, {owner: '246810', u1: '112233', u2: '223344', u3: '334455'}); }
    else await SA.connect(b.dataset.c === 'code' ? $('k-code').value : {u: $('k-url').value, k: $('k-key').value});
    await askPin();
  } catch (x) { er.textContent = x.code === 'unavailable' ? 'Server tidak menjawab. Cek internet dan alamatnya.' : x.message; er.hidden = false; }
  if (b.isConnected) { b.disabled = false; b.textContent = t; }
});
$('conn').addEventListener('cancel', e => e.preventDefault());
$('conn').addEventListener('close', () => { if (SA && !SA.cfg) $('conn').showModal(); });
function startSA() {
  cl.use('downloads').then(d => dl = d);
  SA.onOut = () => { role = acct = K.open = ''; shut(); pv = null; mode = 'load'; paint(true); lock('PIN atau akses Anda sudah diubah. Masukkan PIN lagi.'); };
  SA.onNet = ok => { if (slow === ok) { slow = !ok; if (role) paint(); } };
  setInterval(bauto, 20000);
  let hari = iso(Date.now()); setInterval(() => { if (hari !== iso(Date.now()) && role && !G && mode !== 'load') { hari = iso(Date.now()); paint(); } }, 30000); // ganti hari saat aplikasi terbuka
  setInterval(() => { if (K.on && SA.cfg && SA.ready === null) SA.status().then(() => { slow = false; keypad(); }, () => {}); }, 5000);
  window.__back = () => { if (K.on || $('conn').open) return false; if (cfm.open) { cfm.close(); return true; } if (dlg.open) { shut(); return true; } if (role === 'own' && page !== 'beranda') { location.hash = 'beranda'; return true; } return false; };
  // tautan khusus: alamat aplikasi + #ALDO-kode
  const viaLink = async () => {
    const c = location.hash.slice(1); if (!/^ALDO-/i.test(c)) return false; history.replaceState(null, '', location.pathname + location.search);
    if (SA.same(c)) return false;
    if (SA.cfg && !SA.trial) { connect(); $('k-code').value = c; $('k-err').textContent = 'HP ini sudah tersambung ke server lain. Tekan Sambungkan hanya jika tautan ini dari pemilik.'; $('k-err').hidden = false; return true; }
    connect(); $('k-code').value = c; $('conn').querySelector('[data-c=code]').click(); return true;
  };
  addEventListener('hashchange', viaLink);
  viaLink().then(done => done || (SA.cfg ? askPin() : connect()));
}
async function pinDone() {
  if (SA) return pinSA();
  const pin = K.v; K.busy = true; keypad(); let h; try { h = await hash(pin); } catch { K.busy = false; K.v = ''; K.msg = 'Browser ini tidak mendukung PIN. Perbarui browser atau aplikasi Claude.'; return keypad(); } K.busy = false; K.v = '';
  if (acct === 'own') {
    if (K.mk || !live.pin) {
      if (!K.first) { if (/^(\d)\1+$|^123456$|^654321$/.test(pin)) K.msg = 'PIN terlalu mudah ditebak. Pilih angka lain.'; else if (live.staff.some(s => s.ph === h)) K.msg = 'PIN ini dipakai karyawan. Pilih angka lain.'; else { K.first = h; K.msg = ''; } return keypad(); }
      if (K.first !== h) { K.first = ''; K.msg = 'Kedua PIN tidak sama. Ulangi dari awal.'; K.bad = 1; return keypad(); }
      try { K.busy = true; keypad(); await limit(queue(() => tryW(() => db.doc('cfg/pin').set({h, at: Date.now()})))); live.pin = h; K.busy = false; enter('own', '', h); toast('PIN pemilik disimpan'); } catch (e) { K.busy = false; K.first = ''; K.msg = 'PIN belum tersimpan. Cek internet lalu ulangi.'; keypad(); } return;
    }
    if (h === live.pin) return enter('own', '', h);
    const s = live.staff.find(s => s.on && s.ph === h); if (s && L[s.loc]) return enter('staff', s.id, h);
    miss('PIN salah. Coba lagi.'); return keypad();
  }
  if (live.view) { if (live.view.ph === h) return enter('staff', '', h); miss('PIN salah. Coba lagi.'); return keypad(); }
  K.h = h; K.wait = true; live.ask = null; keypad();
  try { await limit(queue(() => tryW(() => db.doc('join/' + me).set({h, at: Date.now(), res: ''})))); } catch (e) { K.wait = false; K.msg = e?.code === 'invalid_argument' ? 'Akun ini belum diberi akses mencatat. Minta pemilik memilih akses Editor di menu Share.' : 'PIN belum terkirim. Cek internet lalu coba lagi.'; keypad(); }
}
const padReady = () => SA ? SA.ready !== null : acct === 'own' ? live.got.pin && live.got.staff && live.got.locations : live.got.view;
const making = () => SA ? K.mk || SA.ready === false : acct === 'own' && padReady() && (K.mk || !live.pin);
function keypad() {
  const d = $('lock'); if (!K.on || mode === 'off') { if (d.open) { K.on = mode !== 'off' && K.on; d.close(); } return; }
  const ready = padReady(), mk = making(), left = Math.ceil((until - Date.now()) / 1000);
  const t = !ready ? 'Memuat…' : K.wait ? 'PIN terkirim' : mk ? K.first ? 'Ulangi PIN baru' : 'Buat PIN pemilik' : 'Masukkan PIN';
  const m = !ready ? slow ? 'Belum tersambung. Cek koneksi internet.' : '' : K.wait ? 'Pertama kali masuk, PIN dicocokkan oleh aplikasi pemilik. Minta pemilik membuka aplikasinya, lalu halaman ini terbuka sendiri.' : left > 0 && !mk ? `Terlalu banyak percobaan. Coba lagi dalam ${left} detik.` : K.busy ? 'Memeriksa…' : K.msg || (mk ? 'Pilih 6 angka. PIN ini membuka semua fitur.' : SA?.trial ? 'Mode coba. PIN pemilik 246810, PIN karyawan 112233, 223344, atau 334455.' : '');
  if (!d.firstElementChild) d.innerHTML = `<div class="lk"><div class="wm">Aldo Motor</div><h1 id="lt" aria-live="polite"></h1><div class="dots" role="img">${'<i></i>'.repeat(6)}</div><p id="lm" role="status"></p><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}<button id="lx" class="t"></button><button data-n="0">0</button><button class="t" data-n="x" aria-label="Hapus angka terakhir">Hapus</button></div></div>`;
  $('lt').textContent = t; $('lm').textContent = m; d.querySelector('.dots').setAttribute('aria-label', K.v.length + ' dari 6 angka terisi'); d.querySelectorAll('.dots i').forEach((e, i) => e.className = i < (K.busy || K.wait ? 6 : K.v.length) ? 'on' : '');
  d.querySelector('.lk').classList.toggle('bad', !!K.bad); const tr = SA?.trial && !K.mk; $('lx').textContent = K.mk || K.wait ? 'Batal' : tr ? 'Keluar' : ''; $('lx').disabled = !(K.mk || K.wait || tr); d.querySelectorAll('[data-n]').forEach(b => b.disabled = !ready || K.busy || K.wait || left > 0 && !mk);
}
function key(n) { if (!K.on || K.busy || K.wait || until > Date.now() && !making() || !padReady()) return; K.bad = 0; if (n === 'x') K.v = K.v.slice(0, -1); else if (K.v.length < 6) { K.v += n; K.msg = ''; } keypad(); if (K.v.length === 6) pinDone(); }
$('lock').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; if (b.id === 'lx') { if (SA?.trial && !K.mk) return actions.forget(); if (K.mk) { K.on = false; K.mk = false; $('lock').close(); } else { K.wait = false; K.msg = ''; keypad(); } return; } key(b.dataset.n); });
$('lock').addEventListener('cancel', e => e.preventDefault());
$('lock').addEventListener('close', () => { if (K.on && mode !== 'off') $('lock').showModal(); });
addEventListener('keydown', e => { if (!K.on || !$('lock').open) return; if (/^\d$/.test(e.key)) { e.preventDefault(); key(e.key); } else if (e.key === 'Backspace') key('x'); });
setInterval(() => { if (K.on) { if (until > Date.now() - 1500) keypad(); } else if (role && K.open && Date.now() - seen > 6e5) lock('Terkunci karena 10 menit tidak dipakai.'); }, 1000);
for (const x of ['pointerdown', 'keydown', 'input']) addEventListener(x, () => { if (!K.on && Date.now() - seen < 6e5) seen = Date.now(); }, true);

/* ---------- periode & hitungan ---------- */
function range() {
  const t = day0(), one = add(t, 1), y = t.getFullYear(), m = t.getMonth(); let a, b = one, pa, pb;
  if (S.per === 'hari') a = t; else if (S.per === '7') a = add(t, -6); else if (S.per === 'bulan') { a = new Date(y, m, 1); pa = new Date(y, m - 1, 1); pb = new Date(Math.min(+add(pa, Math.round((b - a) / 864e5)), +a)); }
  else if (S.per === 'lalu') { a = new Date(y, m - 1, 1); b = new Date(y, m, 1); pa = new Date(y, m - 2, 1); pb = a; }
  else if (S.per === 'tahun') a = new Date(y, 0, 1);
  else if (S.per === 'custom' && S.from) { a = unIso(S.from); b = add(S.to ? unIso(S.to) : t, 1); if (b <= a) b = add(a, 1); }
  else a = add(t, -29);
  const n = Math.max(1, Math.round((b - a) / 864e5));
  if (S.per === 'tahun') { pa = new Date(y - 1, 0, 1); pb = add(pa, n); }
  pa ||= add(a, -n); pb ||= a;
  const last = add(b, -1);
  return {a, b, pa, pb, n, txt: n === 1 ? full(a) : `${fmt(a, {day: 'numeric', month: 'short', year: 'numeric'})} sampai ${fmt(last, {day: 'numeric', month: 'short', year: 'numeric'})}`};
}
const sales = (a, b, loc = S.loc) => data.tx.filter(x => x.t === 'jual' && !x.void && x.at >= +a && x.at < +b && (!loc || x.loc === loc));
/* toko aktif, ditambah gudang atau lokasi nonaktif yang punya penjualan di periode itu */
const sellers = (a, b) => { const has = new Set(sales(a, b, '').map(x => x.loc)); return data.locs.filter(l => (l.type === 'toko' && !l.off || has.has(l.id)) && (!S.loc || l.id === S.loc)); };
const sum = xs => xs.reduce((s, x) => { const r = net(x); s.omzet += r; s.laba += r - cost(x); s.unit += units(x); s.n++; return s; }, {omzet: 0, laba: 0, unit: 0, n: 0});
function group(xs, key) { const m = new Map(); for (const x of xs) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
function byProd(xs) {
  const m = {};
  for (const x of xs) { const g = x.lines.reduce((s, l) => s + l.q * l.pr, 0) || 1; for (const l of x.lines) {
    const r = l.q * l.pr * (1 - (x.disc || 0) / g), o = m[l.p] ||= {p: l.p, name: P[l.p]?.name || l.n, unit: 0, omzet: 0, laba: 0};
    o.unit += l.q; o.omzet += r; o.laba += r - l.q * l.c;
  } }
  return Object.values(m).sort((a, b) => b.omzet - a.omzet);
}
function series(xs, a, b) {
  const n = Math.round((b - a) / 864e5), out = [];
  let step = n <= 45 ? 'd' : n <= 190 ? 'w' : 'm', c = new Date(a);
  while (c < b) {
    const e = step === 'd' ? add(c, 1) : step === 'w' ? add(c, 7) : new Date(c.getFullYear(), c.getMonth() + 1, 1);
    out.push({a: +c, b: Math.min(+e, +b), v: 0, u: 0, l: step === 'm' ? fmt(c, {month: 'short'}) : dm(c), f: step === 'd' ? full(c) : step === 'w' ? `${dm(c)} sampai ${dm(add(e, -1))}` : fmt(c, {month: 'long', year: 'numeric'})}); c = e;
  }
  for (const x of xs) { const o = out.find(o => x.at >= o.a && x.at < o.b); if (o) { o.v += net(x); o.u += units(x); } }
  return out;
}
const delta = (now, was, vs) => !was ? '' : `<span class="dl ${now >= was ? 'up' : 'dn'}">${now >= was ? '▲' : '▼'} ${d1(Math.abs(now / was - 1) * 100)}%</span> <span class="sub">${vs}</span>`;

/* ---------- grafik ---------- */
const charts = new Map(); let cid = 0;
const chart = (d, o = {}) => { const id = 'c' + ++cid; charts.set(id, {d, o}); return `<div class="ch" id="${id}" style="height:${o.h || 220}px" role="img" aria-label="${esc(o.al || 'Grafik omzet')}"></div>`; };
const ro = new ResizeObserver(es => es.forEach(e => plot(e.target)));
function plot(el) {
  const c = charts.get(el.id); if (!c) return;
  const {d, o} = c, W = el.clientWidth, H = o.h || 220; if (!W) return;
  const raw = Math.max(o.max || 0, ...d.map(x => x.v), 1), mag = 10 ** Math.floor(Math.log10(raw)), top = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(k => k * mag).find(k => k >= raw);
  const x0 = o.mini ? 0 : 56, y1 = H - 24, y0 = 8, w = (W - x0) / d.length, bw = Math.max(2, Math.min(24, w - 2 - w * .2)), y = v => y1 - (y1 - y0) * v / top;
  const every = Math.max(1, Math.ceil(d.length / Math.max(2, Math.floor((W - x0) / (o.mini ? 90 : 62)))));
  let s = '';
  if (!o.mini) for (const k of [0, .5, 1]) s += `<line x1="${x0}" x2="${W}" y1="${y(top * k)}" y2="${y(top * k)}" stroke="${o.grid || 'var(--line)'}"/><text x="${x0 - 10}" y="${y(top * k) + 4}" text-anchor="end">${cp(top * k)}</text>`;
  else s += `<line x1="0" x2="${W}" y1="${y1}" y2="${y1}" stroke="var(--line)"/>`;
  d.forEach((p, i) => {
    const cx = x0 + w * i + w / 2, h = Math.max(0, y1 - y(Math.max(0, p.v))), r = Math.min(4, bw / 2, h);
    if (h > 0) s += `<path d="M${cx - bw / 2} ${y1}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z" fill="${o.hl && i === d.length - 1 ? 'var(--acc)' : o.fill || 'var(--mark)'}"/>`;
    if ((d.length - 1 - i) % every === 0) { const e = i === d.length - 1 && w < 44, b = i === 0 && w < 44; s += `<text x="${e ? W : b ? x0 : cx}" y="${H - 5}" text-anchor="${e ? 'end' : b ? 'start' : 'middle'}">${esc(p.l)}</text>`; }
    s += `<rect x="${x0 + w * i}" y="0" width="${w}" height="${y1}" fill="transparent" data-tip="${esc(p.f + '\n' + rp(p.v) + '\n' + n0(p.u) + ' unit')}"/>`;
  });
  el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${s}</svg>`;
}
const bars = (rows, f = v => rp(v)) => { const m = Math.max(1, ...rows.map(r => r.v)); return `<div class="bars">${rows.map(r => `<div class="bar1"><div><span>${esc(r.n)}</span><b>${f(r.v)}</b></div><div class="trk"><i style="width:${Math.max(0, r.v / m * 100)}%"></i></div>${r.s ? `<div class="sub">${esc(r.s)}</div>` : ''}</div>`).join('')}</div>`; };
const tipAt = e => { const t = e.target.closest?.('[data-tip]'), b = $('tip'); if (!t) return b.hidden = true; b.textContent = t.dataset.tip; b.hidden = false;
  b.style.left = Math.max(8, Math.min(innerWidth - b.offsetWidth - 8, e.clientX - b.offsetWidth / 2)) + 'px'; b.style.top = Math.max(8, e.clientY - b.offsetHeight - 16) + 'px'; };
addEventListener('pointermove', tipAt); addEventListener('pointerdown', tipAt); addEventListener('scroll', () => $('tip').hidden = true, true);

/* ---------- potongan tampilan ---------- */
const row = x => {
  const f = x.lines[0], nm = P[f?.p]?.name || f?.n || '', u = units(x), sg = x.t === 'masuk' ? '+' : x.t === 'keluar' ? '-' : x.t === 'opname' && u > 0 ? '+' : '';
  return `<button class="row ${x.void ? 'void' : ''}" data-a="tx" data-id="${esc(x.id)}"><span class="ic ${x.t}">${ic(x.t)}</span><span class="m"><span class="t">${esc(nm)}${x.lines.length > 1 ? ` dan ${x.lines.length - 1} lainnya` : ''}</span><span class="sub" style="display:block">${x.t === 'jual' ? '' : T[x.t].n + ' · '}${esc(lname(x.loc))}${x.t === 'pindah' ? ' ke ' + esc(lname(x.to)) : ''}, ${jam(x.at)}</span></span><span class="e">${x.void ? '<span class="pill gr">Dibatalkan</span>' : x.t === 'jual' ? rp(net(x)) + `<span class="sub" style="display:block">${n0(u)} unit</span>` : sg + n0(u) + ' unit'}</span></button>`;
};
const chips = (key, opts, cur) => `<div class="chips" role="group">${opts.map(([v, n]) => `<button data-a="chip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${cur === v}">${esc(n)}</button>`).join('')}</div>`;
const perBar = () => chips('per', PER, S.per) + (S.per === 'custom' ? `<div class="dates"><label class="f">Dari<input type="date" id="from" value="${esc(S.from)}"></label><label class="f">Sampai<input type="date" id="to" value="${esc(S.to)}"></label></div>` : '');
const repTabs = () => `<div class="seg" style="margin-bottom:12px;max-width:560px">${[['laporan', 'Penjualan'], ['peringkat', 'Peringkat'], ['performa', 'Performa']].map(([k, n]) => `<button data-a="go" data-v="${k}" aria-pressed="${page === k}">${n}</button>`).join('')}</div>`;
/* Peringkat penjualan: dikelompokkan per merek, warna, nama/tipe, jenis, atau barang, dengan saringan silang */
const RK = [['brand', 'Merek'], ['color', 'Warna'], ['nm', 'Nama / tipe'], ['cat', 'Jenis'], ['item', 'Barang']], RM = [['unit', 'Unit'], ['omzet', 'Omzet'], ['laba', 'Laba']], RF = ['cat', 'brand', 'nm', 'color'];
const U2 = {by: 'brand', m: 'unit', cat: '', brand: '', nm: '', color: ''};
const rpass = (p, but) => RF.every(k => k === but || !U2[k] || F[k].get(p) === U2[k]);
function ranking(a, b) {
  const m = {}, t = {unit: 0, omzet: 0, laba: 0};
  for (const x of sales(a, b)) { const g = x.lines.reduce((s, l) => s + l.q * l.pr, 0) || 1; for (const l of x.lines) {
    const p = P[l.p] || {name: l.n}; if (!rpass(p)) continue; const k = U2.by === 'item' ? p.name : F[U2.by].get(p), v = l.q * l.pr * (1 - (x.disc || 0) / g), o = m[k] ||= {k, p: l.p, unit: 0, omzet: 0, laba: 0}, lb = v - l.q * (l.c || 0);
    o.unit += l.q; o.omzet += v; o.laba += lb; t.unit += l.q; t.omzet += v; t.laba += lb; } }
  return {t, rows: Object.values(m).sort((x, y) => !x.k - !y.k || y[U2.m] - x[U2.m] || y.omzet - x.omzet)};
}
const rval = (v, m = U2.m) => m === 'unit' ? n0(v) + ' unit' : 'Rp\u00a0' + cp(v);
const rfil = () => { const act = RF.some(k => U2[k]), ps = data.prods; return `<div class="fl fr">${RF.filter(k => k !== U2.by).map(k => { const n = F[k].n, o = [...new Set(ps.filter(p => rpass(p, k)).map(F[k].get).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id', {numeric: true})); if (U2[k] && !o.includes(U2[k])) o.unshift(U2[k]); return `<select id="r-${k}" data-r="${k}" aria-label="Saring menurut ${n.toLowerCase()}" class="${U2[k] ? 'on' : ''}" ${o.length ? '' : 'disabled'}><option value="">${n}</option>${o.map(v => `<option ${U2[k] === v ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`; }).join('')}</div>${act ? '<button class="lnk" style="margin:-8px 0 8px" data-a="rclr">Hapus semua filter</button>' : ''}`; };
const FK = FIELDS.map(f => f[0]), pass = (p, but) => FK.every(k => k === but || !U[k] || F[k].get(p) === U[k]);
const finder = (ph, n, lab) => `<div class="fr0"><div class="find">${ic('find')}<input id="q" type="search" placeholder="${ph}" aria-label="${lab}" value="${esc(U.q)}"></div><button class="fbt ${n ? 'on' : ''}" data-a="filt" aria-expanded="${!!U.fo}" aria-controls="fb">${ic('filt')}Saring${n ? `<b>${n}</b>` : ''}</button></div>`;
const filters = (ps, st, more = '') => { const act = [...FK, ...(st ? ['st'] : [])].some(k => U[k]); if (!U.fo) return '';
  return `<div class="fb" id="fb"><div class="fl">${FIELDS.map(([k, n]) => { const o = [...new Set(ps.filter(p => pass(p, k)).map(F[k].get).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id', {numeric: true})); if (U[k] && !o.includes(U[k])) o.unshift(U[k]); return `<select id="u-${k}" data-u="${k}" aria-label="Saring menurut ${n.toLowerCase()}" class="${U[k] ? 'on' : ''}" ${o.length ? '' : 'disabled'}><option value="">${n}</option>${o.map(v => `<option ${U[k] === v ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`; }).join('')}${st ? `<select id="u-st" data-u="st" aria-label="Saring menurut stok" class="${U.st ? 'on' : ''}"><option value="">Stok</option>${st.map(([v, n]) => `<option ${U.st === v ? 'selected' : ''} value="${v}">${n}</option>`).join('')}</select>` : ''}</div>${more}${act ? '<button class="lnk" data-a="clr">Hapus semua filter</button>' : ''}</div>`; };
const none = (b, t, btn = '') => `<div class="empty"><b>${b}</b>${t}${btn && !RO ? `<br>${btn}` : ''}</div>`;
/* barang yang menipis: pindahkan kalau gudang masih punya dan ada toko yang kosong atau tinggal satu, selain itu catat barang masuk */
const need1 = (p, st) => { const g = actL('gudang')[0], mv = g && !S.loc && at(p.id, g.id) > 0 && actL('toko').some(l => at(p.id, l.id) < 2);
  return `<div class="need"><button class="m" data-a="prod" data-id="${esc(p.id)}"><span class="t">${esc(p.name)}</span><span class="s ${st === 'habis' ? 'h' : ''}">${st === 'habis' ? 'Habis' + (S.loc ? ' di sini' : '') : `Sisa ${n0(qty(p.id))} unit${mv ? `, ${n0(at(p.id, g.id))} di ${esc(g.name)}` : ''}`}</span></button><button class="btn" data-a="new" data-v="${mv ? 'pindah' : 'masuk'}" data-p="${esc(p.id)}">${mv ? 'Pindahkan' : 'Catat masuk'}</button></div>`; };
/* baris stok: ketuk untuk membuka sisa tiap lokasi dan tombol catatnya */
const srow = p => { const o = U.open === p.id, ls = data.locs.filter(l => !l.off || at(p.id, l.id)), b = badge(stat(p));
  return `<div class="rw"><button class="row" data-a="exp" data-id="${esc(p.id)}" aria-expanded="${o}">${dot0(p)}<span class="m"><span class="t">${esc(p.name)}</span><span class="pr">${rp(p.price)}${b}</span></span><span class="e"><span>${n0(qty(p.id))}</span></span></button>${o ? `<div class="xp"><div class="lq">${ls.map(l => { const n = at(p.id, l.id); return `<div><span>${esc(l.name)}</span><b class="${n ? '' : 'z'}">${n0(n)}</b></div>`; }).join('')}</div><div class="b3"><button class="btn p" data-a="new" data-v="jual" data-p="${esc(p.id)}">Jual</button><button class="btn" data-a="new" data-v="pindah" data-p="${esc(p.id)}">Pindah</button><button class="btn" data-a="new" data-v="masuk" data-p="${esc(p.id)}">Masuk</button></div><button class="lnk" data-a="prod" data-id="${esc(p.id)}">Kartu stok dan rincian</button></div>` : ''}</div>`; };
const H = (t, x = '') => `<div class="hd"><h1>${t}</h1>${x}</div>`;
const xl = k => dl ? `<button class="btn" data-a="xls" data-v="${k}">${ic('down')}Unduh Excel</button>` : '';

const V = {
  cabang: {
    head: () => live.view ? H('Stok ' + esc(live.view.loc.name), `<button class="btn a" data-a="new" data-v="jual">${ic('jual')}Catat penjualan</button>`) + finder('Cari barang', [...FK, 'st'].filter(k => U[k]).length, 'Cari barang') + filters(data.prods, [['ada', 'Tersedia'], ['habis', 'Habis']]) : '',
    body() {
      if (!live.view) return '';
      const ps = data.prods.filter(p => pass(p) && hit(p, U.q) && (!U.st || (U.st === 'ada') === qty(p.id) > 0)).sort((a, b) => (qty(b.id) > 0) - (qty(a.id) > 0));
      return `<section class="card list">${ps.slice(0, U.n).map(p => { const n = qty(p.id); return `<div class="row">${dot0(p)}<span class="m"><span class="t">${esc(p.name)}</span><span class="pr">${rp(p.price)}</span></span><span class="e">${n > 0 ? `<span>${n0(n)}</span><span class="sub">unit</span>` : badge('habis')}</span>${n > 0 ? `<button class="btn" data-a="new" data-v="jual" data-p="${esc(p.id)}" aria-label="Jual ${esc(p.name)}">Jual</button>` : ''}</div>`; }).join('') || none(data.prods.length ? 'Tidak ditemukan' : 'Belum ada stok di cabang ini', data.prods.length ? 'Coba kata lain atau ubah filter.' : 'Stok muncul setelah pemilik mencatat barang masuk.')}${ps.length > U.n ? '<button class="btn" style="width:100%;margin-top:16px" data-a="more">Tampilkan lagi</button>' : ''}</section>`;
    }
  },
  beranda: {
    head: () => '',
    body() {
      if (!data.locs.length || !data.prods.length) return setup();
      const t = day0(), now = sum(sales(t, add(t, 1))), yest = sum(sales(add(t, -1), t)), a = add(t, -13), s14 = series(sales(a, add(t, 1)), a, add(t, 1));
      const m0 = new Date(t.getFullYear(), t.getMonth(), 1), mon = sum(sales(m0, add(t, 1)));
      const low = actP().map(p => [p, stat(p)]).filter(x => x[1] !== 'aman').sort((a, b) => qty(a[0].id) - qty(b[0].id));
      const shops = sellers(m0, add(t, 1)).map(l => ({l, s: sum(sales(m0, add(t, 1), l.id))})).sort((a, b) => b.s.omzet - a.s.omzet), mx = Math.max(1, ...shops.map(x => x.s.omzet));
      const recent = data.tx.filter(inLoc).slice(0, 5);
      return `<div class="stack0"><section class="hero"><h2>Omzet hari ini</h2><div class="big">${rp(now.omzet)}</div><p>${now.n ? `${n0(now.unit)} unit dari ${n0(now.n)} transaksi` : 'Belum ada penjualan'}${yest.omzet ? `, kemarin Rp\u00a0${cp(yest.omzet)}` : ''}</p></section>
      ${RO ? '' : `<section class="quick" aria-label="Catat barang">${[['masuk', 'Masuk'], ['pindah', 'Pindah'], ['keluar', 'Keluar']].map(([k, n]) => `<button data-a="new" data-v="${k}">${ic(k)}${n}</button>`).join('')}</section>`}
      <div class="g2">${low.length ? `<section class="card"><div class="hd"><h2>${n0(low.length)} barang perlu diisi</h2>${low.length > 3 ? '<button class="lnk" data-a="low">Lihat semua</button>' : ''}</div>${low.slice(0, 3).map(([p, st]) => need1(p, st)).join('')}</section>` : ''}
      <section class="card"><div class="hd"><h2>Bulan ini Rp\u00a0${cp(mon.omzet)}</h2><a href="#performa">Lihat performa</a></div>${shops.length ? `<div class="bars">${shops.map(({l, s}) => target(l, s.omzet, mx)).join('')}</div>` : none('Belum ada toko', 'Tambahkan cabang di menu Kelola.')}</section>
      <section class="card"><div class="hd"><h2>Omzet 14 hari</h2><a href="#laporan">Lihat laporan</a></div>${chart(s14, {h: 168, hl: 1, fill: 'var(--dim)', grid: 'var(--hair)', al: 'Grafik omzet 14 hari terakhir'})}</section></div>
      <section class="card"><div class="hd"><h2>Baru dicatat</h2><a href="#riwayat">Semua riwayat</a></div>${recent.length ? recent.map(row).join('') : none('Belum ada transaksi', 'Catat barang masuk atau penjualan pertama.')}</section></div>`;
    }
  },
  stok: {
    head: () => H('Stok', RO ? '' : `<button class="btn" data-a="new" data-v="opname">${ic('opname')}Hitung stok</button>`) + finder('Cari barang', FK.filter(k => U[k]).length + (U.grp ? 1 : 0), 'Cari barang') + filters(actP(), null, `<label class="gb">Kelompokkan<select id="u-grp" data-u="grp"><option value="">Tidak dikelompokkan</option>${FIELDS.map(([k, n]) => `<option value="${k}" ${U.grp === k ? 'selected' : ''}>Per ${n.toLowerCase()}</option>`).join('')}</select></label>`),
    body() {
      const all = actP(), fs = all.filter(p => pass(p) && hit(p, U.q)), ct = v => fs.filter(p => stat(p) === v).length, ps = fs.filter(p => !U.st || stat(p) === U.st), gk = U.grp && F[U.grp].get, gn = p => gk(p) || 'Belum diisi', sums = {};
      if (gk) { for (const p of ps) { const o = sums[gn(p)] ||= {q: 0, n: 0}; o.q += qty(p.id); o.n++; } ps.sort((a, b) => !gk(a) - !gk(b) || gn(a).localeCompare(gn(b), 'id', {numeric: true}) || a.name.localeCompare(b.name, 'id')); }
      if (!all.length) return `<section class="card">${none('Belum ada barang', 'Tambahkan produk yang dijual Aldo Motor.', '<button class="btn a" data-a="pform">Tambah produk</button>')}</section>`;
      const u = ps.reduce((s, p) => s + qty(p.id), 0), v = ps.reduce((s, p) => s + qty(p.id) * p.cost, 0), v2 = ps.reduce((s, p) => s + qty(p.id) * p.price, 0), ls = data.locs.filter(l => !S.loc || l.id === S.loc), wide = innerWidth >= 1100 && ls.length > 1 && ls.length < 9, sh = ps.slice(0, U.n), head = (i, f) => gk && (!i || gn(sh[i]) !== gn(sh[i - 1])) ? f(gn(sh[i]), sums[gn(sh[i])]) : '';
      const list = !ps.length ? U.st && !U.q && !FK.some(k => U[k]) ? none(U.st === 'habis' ? 'Tidak ada yang habis' : 'Tidak ada yang menipis', 'Semua barang masih cukup.') : none('Tidak ditemukan', 'Coba kata lain atau ubah filter.') : wide ? `<div class="scroll"><table><thead><tr><th>Barang</th>${ls.map(l => `<th class="r">${esc(l.name)}</th>`).join('')}<th class="r">Total</th><th class="r">Harga jual</th><th></th></tr></thead><tbody>${sh.map((p, i) => `${head(i, (n, o) => `<tr class="gr"><td colspan="${ls.length + 1}">${esc(n)} <span class="sub">${n0(o.n)} barang</span></td><td class="r num">${n0(o.q)}</td><td colspan="2"></td></tr>`)}<tr data-a="prod" data-id="${esc(p.id)}"><td><button class="lnk" style="color:inherit;font-size:16px;text-align:left;padding:0">${dot(p)}${esc(p.name)}</button><div class="sub">${esc([p.code, p.cat].filter(Boolean).join(' · '))}</div></td>${ls.map(l => { const n = at(p.id, l.id); return `<td class="r num"${n ? '' : ' style="color:var(--sub)"'}>${n0(n)}</td>`; }).join('')}<td class="r num"><b>${n0(qty(p.id))}</b></td><td class="r num">${rp(p.price)}</td><td class="r">${badge(stat(p))}</td></tr>`).join('')}</tbody></table></div>`
        : sh.map((p, i) => `${head(i, (n, o) => `<div class="gr"><span>${esc(n)} <span class="sub">${n0(o.n)} barang</span></span><span>${n0(o.q)} unit</span></div>`)}${srow(p)}`).join('');
      return `<div class="stack0" style="gap:12px"><div class="seg tabs" role="group" aria-label="Tampilkan">${[['', 'Semua', fs.length], ['tipis', 'Menipis', ct('tipis')], ['habis', 'Habis', ct('habis')]].map(([v, n, c]) => `<button data-a="st" data-v="${v}" aria-pressed="${U.st === v}">${n} ${n0(c)}</button>`).join('')}</div><div class="sum"><p class="sub"><b style="color:var(--ink)">${n0(u)} unit</b>, modal Rp\u00a0${cp(v)}, nilai jual Rp\u00a0${cp(v2)}</p>${xl('stok')}</div><section class="card ${wide && ps.length ? '' : 'list'}">${list}</section>${ps.length > U.n ? '<button class="btn" data-a="more">Tampilkan lagi</button>' : ''}</div>`;
    }
  },
  riwayat: {
    head: () => H('Riwayat', xl('riwayat')) + `<div class="find">${ic('find')}<input id="q" type="search" placeholder="Cari barang, pembeli, atau nomor nota" aria-label="Cari riwayat" value="${esc(U.q)}"></div>` + chips('type', [['', 'Semua'], ...Object.entries(T).map(([k, v]) => [k, v.n])], U.type) + perBar(),
    body() {
      const xs = histo(), ok = xs.filter(x => !x.void), c = {i: 0, o: 0, j: 0};
      for (const x of ok) { const u = units(x); if (x.t === 'masuk') c.i += u; else if (x.t === 'opname') u > 0 ? c.i += u : c.o -= u; else if (x.t === 'pindah') { if (S.loc) x.to === S.loc ? c.i += u : c.o += u; } else c.o += u; if (x.t === 'jual') c.j += u; }
      const sh = xs.slice(0, U.n), g = group(sh, x => iso(x.at));
      return `<div class="stack0"><section class="card kpi" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><span class="sub">Masuk</span><b>+${n0(c.i)}</b></div><div><span class="sub">Keluar</span><b>-${n0(c.o)}</b></div><div><span class="sub">Terjual</span><b>${n0(c.j)}</b></div></section>${xs.length ? [...g].map(([k, v]) => `<section class="card" style="padding-block:16px 8px"><h2 style="font-size:14px;color:var(--sub)">${k === iso(Date.now()) ? 'Hari ini' : full(unIso(k))}</h2>${v.map(row).join('')}</section>`).join('') : `<section class="card">${none('Belum ada catatan', 'Tidak ada transaksi pada filter ini.')}</section>`}${xs.length > U.n ? '<button class="btn" data-a="more">Tampilkan lagi</button>' : ''}</div>`;
    }
  },
  laporan: {
    head: () => H('Laporan', xl('laporan')) + repTabs() + perBar(),
    body() {
      const r = range(), xs = sales(r.a, r.b), k = sum(xs), w = sum(sales(r.pa, r.pb)), ps = byProd(xs), vs = 'dari sebelumnya';
      const pays = [...group(xs, x => x.pay || 'Lainnya')].map(([n, v]) => ({n, v: sum(v).omzet, s: v.length + ' transaksi'})).sort((a, b) => b.v - a.v);
      const shops = [...group(xs, x => x.loc)].map(([l, v]) => ({l, ...sum(v)})).sort((a, b) => b.omzet - a.omzet);
      return `<div class="stack0"><section class="card"><p class="sub" style="margin-bottom:16px">${esc(r.txt)}${S.loc ? ', ' + esc(lname(S.loc)) : ', semua toko'}</p><div class="kpi"><div><span class="sub">Omzet</span><b>${big(k.omzet)}</b>${delta(k.omzet, w.omzet, vs)}</div><div><span class="sub">Laba kotor</span><b>${big(k.laba)}</b>${k.omzet ? `<span class="sub">Margin ${d1(k.laba / k.omzet * 100)}%</span>` : ''}</div><div><span class="sub">Unit terjual</span><b>${n0(k.unit)}</b>${delta(k.unit, w.unit, vs)}</div><div><span class="sub">Transaksi</span><b>${n0(k.n)}</b>${k.n ? `<span class="sub">Rata-rata Rp ${cp(k.omzet / k.n)}</span>` : ''}</div></div></section>
      ${!xs.length ? `<section class="card">${none('Belum ada penjualan', 'Tidak ada penjualan pada periode ini.', '<button class="btn a" data-a="new" data-v="jual">Catat penjualan</button>')}</section>` : `<section class="card"><div class="hd"><h2>Omzet per ${r.n <= 45 ? 'hari' : r.n <= 190 ? 'minggu' : 'bulan'}</h2></div>${chart(series(xs, r.a, r.b), {h: 240})}</section>
      <section class="card"><div class="hd"><h2>Per barang</h2><a href="#peringkat">Lihat peringkat</a></div><div class="scroll"><table><thead><tr><th>Barang</th><th class="r">Unit</th><th class="r">Omzet</th><th class="r">Laba</th></tr></thead><tbody>${ps.slice(0, 30).map(o => `<tr><td>${esc(o.name)}</td><td class="r num">${n0(o.unit)}</td><td class="r num">${cp(o.omzet)}</td><td class="r num">${cp(o.laba)}</td></tr>`).join('')}</tbody></table></div>${ps.length > 30 ? '<p class="sub" style="margin-top:8px">Menampilkan 30 teratas. Daftar lengkap ada di file Excel.</p>' : ''}</section>
      ${S.loc ? '' : `<section class="card"><div class="hd"><h2>Per toko</h2></div><div class="scroll"><table><thead><tr><th>Toko</th><th class="r">Unit</th><th class="r">Omzet</th><th class="r">Laba</th></tr></thead><tbody>${shops.map(o => `<tr><td>${esc(lname(o.l))}</td><td class="r num">${n0(o.unit)}</td><td class="r num">${cp(o.omzet)}</td><td class="r num">${cp(o.laba)}</td></tr>`).join('')}</tbody></table></div></section>`}
      <section class="card"><div class="hd"><h2>Cara bayar</h2></div>${bars(pays)}</section>`}</div>`;
    }
  },
  peringkat: {
    head: () => H('Peringkat', xl('peringkat')) + repTabs() + perBar() + `<p class="sub" style="margin-bottom:8px">Peringkat berdasarkan</p><div class="chips" role="group">${RK.map(([k, n]) => `<button data-a="rby" data-v="${k}" aria-pressed="${U2.by === k}">${n}</button>`).join('')}</div>` + rfil(),
    body() {
      const r = range(), now = ranking(r.a, r.b), was = ranking(r.pa, r.pb), T0 = now.t[U2.m], named = now.rows.filter(o => o.k), mx = Math.max(1, ...now.rows.map(o => o[U2.m])), old = new Map(was.rows.filter(o => o.k).map((o, i) => [o.k, i + 1])), lab = RK.find(x => x[0] === U2.by)[1], sel = RF.filter(k => U2[k]).map(k => U2[k]).join(', '), top = named[0];
      const empty = now.rows.find(o => !o.k), mv = (k, i) => { const w = old.get(k); return !was.rows.length ? '' : !w ? '<span class="dl up">Baru</span>' : w === i ? '<span class="sub">Tetap</span>' : `<span class="dl ${w > i ? 'up' : 'dn'}">${w > i ? '▲' : '▼'} ${Math.abs(w - i)}</span>`; };
      return `<div class="stack0"><section class="card"><p class="sub">${esc(r.txt)}${S.loc ? ', ' + esc(lname(S.loc)) : ', semua toko'}${sel ? '. Saringan: ' + esc(sel) : ''}</p><h2 class="lead">${top && T0 > 0 ? `${esc(top.k)} teratas dengan ${d1(top[U2.m] / T0 * 100)}% dari ${{unit: 'unit terjual', omzet: 'omzet', laba: 'laba'}[U2.m]}` : now.rows.length ? `${esc(lab)} belum diisi di produk` : 'Belum ada penjualan'}</h2>
      <div class="seg" style="max-width:360px;margin-bottom:8px">${RM.map(([k, n]) => `<button data-a="rm" data-v="${k}" aria-pressed="${U2.m === k}">${n}</button>`).join('')}</div>
      ${now.rows.length ? `<div class="rk">${now.rows.slice(0, U.n).map((o, i) => { const c = o.k ? 'button' : 'div'; return `<${c} class="rr ${i < 3 && o.k ? 'hi' : ''}" ${o.k ? `data-a="rgo" data-v="${esc(o.k)}" data-id="${esc(o.p)}"` : ''} style="--i:${Math.min(i, 12)}"><span class="no">${o.k ? i + 1 : ''}</span><span class="rb"><span class="rt"><span>${U2.by === 'color' ? dot({color: o.k}) : U2.by === 'item' ? dot(P[o.p] || {}) : ''}${o.k ? esc(o.k) : 'Belum diisi'}</span><span>${rval(o[U2.m])}</span></span><span class="trk"><i style="width:${Math.max(0, o[U2.m] / mx * 100)}%"></i></span><span class="rs"><span class="sub">${RM.filter(x => x[0] !== U2.m).map(x => x[0] === 'laba' ? 'Laba ' + rval(o.laba, 'laba') : rval(o[x[0]], x[0])).join(', ')}</span>${o.k ? mv(o.k, i + 1) : ''}</span></span></${c}>`; }).join('')}</div>${now.rows.length > U.n ? '<button class="btn" style="width:100%;margin-top:16px" data-a="more">Tampilkan lagi</button>' : ''}` : none('Belum ada penjualan', sel ? 'Tidak ada penjualan dengan saringan ini. Coba hapus filter atau ganti periode.' : 'Tidak ada penjualan pada periode ini.')}</section>
      ${now.rows.length ? `<p class="sub">${U2.by === 'item' ? 'Ketuk barang untuk melihat kartu stoknya.' : `Ketuk salah satu untuk melihat rinciannya.`}${was.rows.length ? ' Panah menunjukkan naik atau turun peringkat dari periode sebelumnya.' : ''}${empty ? ` "Belum diisi" berarti ${lab.toLowerCase()} produknya kosong. Lengkapi di Kelola, bagian Produk.` : ''}</p>` : ''}</div>`;
    }
  },
  performa: {
    head: () => H('Performa toko', xl('laporan')) + repTabs() + perBar(),
    body() {
      const r = range(), ls = sellers(r.a, r.b), D = ls.map(l => { const xs = sales(r.a, r.b, l.id); return {l, xs, s: sum(xs), w: sum(sales(r.pa, r.pb, l.id)), z: series(xs, r.a, r.b)}; }).sort((a, b) => b.s.omzet - a.s.omzet);
      if (!ls.length) return `<section class="card">${none('Belum ada toko', 'Pilih toko lain di atas, atau tambahkan cabang di menu Kelola.')}</section>`;
      const mx = Math.max(1, ...D.flatMap(d => d.z.map(p => p.v))), all = D.flatMap(d => d.xs), tot = sum(all), t = day0(), m0 = new Date(t.getFullYear(), t.getMonth(), 1), tg = ls.filter(l => l.target);
      const best = byProd(all).slice(0, 6).map(o => ({n: o.name, v: o.unit, s: 'Rp ' + cp(o.omzet)})).sort((a, b) => b.v - a.v), team = [...group(all.filter(x => x.by), x => x.by)].map(([n, v]) => ({n, v: sum(v).omzet, s: n0(sum(v).unit) + ' unit'})).sort((a, b) => b.v - a.v).slice(0, 6);
      const lastSale = {}, firstIn = {}; for (const x of data.tx) if (!x.void) for (const l of x.lines) { if (x.t === 'jual' && !lastSale[l.p] && (!S.loc || x.loc === S.loc)) lastSale[l.p] = x.at; if (x.t === 'masuk') firstIn[l.p] = x.at; }
      const old = actP().map(p => ({p, q: qty(p.id), d: Math.floor((Date.now() - (lastSale[p.id] || firstIn[p.id] || Date.now())) / 864e5)})).filter(o => o.q > 0 && o.d >= 30).sort((a, b) => b.q * b.p.cost - a.q * a.p.cost).slice(0, 6);
      const ld = D[0];
      return `<div class="stack0"><section class="card"><p class="sub">${esc(r.txt)}</p><h2 class="lead">${!tot.omzet ? 'Belum ada penjualan pada periode ini' : D.length > 1 ? `${esc(ld.l.name)} memimpin dengan ${d1(ld.s.omzet / tot.omzet * 100)}% dari omzet` : `${esc(ld.l.name)}: ${rp(ld.s.omzet)}`}</h2>${bars(D.map(d => ({n: d.l.name, v: d.s.omzet, s: `${n0(d.s.unit)} unit, laba Rp ${cp(d.s.laba)}`})))}</section>
      <div class="gs">${D.map(d => `<section class="card"><h2>${esc(d.l.name)}</h2><p class="bigv">Rp ${cp(d.s.omzet)}</p><p style="min-height:24px">${delta(d.s.omzet, d.w.omzet, 'dari periode sebelumnya')}</p>${chart(d.z, {h: 110, mini: 1, max: mx, al: 'Tren omzet ' + d.l.name})}</section>`).join('')}</div>
      ${D.length > 1 ? '<p class="sub">Skala grafik setiap toko sama, jadi tingginya bisa langsung dibandingkan.</p>' : ''}
      <section class="card"><div class="hd"><h2>Target ${fmt(t, {month: 'long'})}</h2></div>${tg.length ? `<div class="bars">${tg.map(l => target(l, sum(sales(m0, add(t, 1), l.id)).omzet, 1)).join('')}</div>` : none('Target belum diisi', 'Isi target omzet bulanan tiap toko di Kelola, bagian Lokasi.')}</section>
      <div class="g2"><section class="card"><div class="hd"><h2>Barang terlaris</h2></div>${best.length ? bars(best, v => n0(v) + ' unit') : none('Belum ada data', '')}</section><section class="card"><div class="hd"><h2>Penjualan per petugas</h2></div>${team.length ? bars(team) : none('Belum ada data', 'Isi nama petugas saat mencatat penjualan.')}</section></div>
      <section class="card"><div class="hd"><h2>Stok mengendap 30 hari lebih</h2></div>${old.length ? old.map(o => `<button class="row" data-a="prod" data-id="${esc(o.p.id)}"><span class="m"><span class="t">${esc(o.p.name)}</span><span class="sub" style="display:block">${n0(o.q)} unit, ${lastSale[o.p.id] ? 'terakhir terjual' : 'belum terjual sejak masuk'} ${o.d} hari lalu</span></span><span class="e">Rp ${cp(o.q * o.p.cost)}</span></button>`).join('') : none('Tidak ada', 'Semua barang masih bergerak.')}</section></div>`;
    }
  },
  kelola: {
    head: () => H('Kelola', K.open ? `<button class="btn" data-a="lock">${ic('lock')}Kunci</button>` : '') + `<div class="seg" style="margin-bottom:12px;max-width:560px">${[['produk', 'Produk'], ['lokasi', 'Lokasi'], ['staf', 'Karyawan'], ['data', 'Lainnya']].map(([k, n]) => `<button data-a="chip" data-k="tab" data-v="${k}" aria-pressed="${U.tab === k}">${n}</button>`).join('')}</div>` + (U.tab === 'produk' ? `<div class="find">${ic('find')}<input id="q" type="search" placeholder="Cari produk" aria-label="Cari produk" value="${esc(U.q)}"></div>` : ''),
    body() {
      if (U.tab === 'lokasi') return `<section class="card"><div class="hd"><h2>${data.locs.length} lokasi</h2>${RO ? '' : `<button class="btn p" data-a="lform">${ic('plus')}Tambah lokasi</button>`}</div>${data.locs.map(l => `<button class="row" data-a="lform" data-id="${esc(l.id)}"><span class="ic">${ic(l.type === 'toko' ? 'shop' : 'box')}</span><span class="m"><span class="t">${esc(l.name)}</span><span class="sub" style="display:block">${l.type === 'toko' ? 'Toko' + (l.target ? ', target Rp ' + cp(l.target) + ' per bulan' : ', target belum diisi') : 'Gudang'}</span></span>${l.off ? '<span class="pill gr">Nonaktif</span>' : ic('go')}</button>`).join('') || none('Belum ada lokasi', 'Tambahkan gudang dan cabang toko.')}</section>`;
      if (U.tab === 'staf') { const on = data.staff.filter(s => s.on), off = data.staff.filter(s => !s.on);
        return `<div class="stack0"><section class="card"><div class="hd"><h2>${on.length ? on.length + ' karyawan aktif' : 'Karyawan'}</h2><button class="btn p" data-a="sform">${ic('plus')}Tambah karyawan</button></div>${on.map(s => `<div class="row"><span class="m"><span class="t">${esc(s.name)}</span><span class="sub" style="display:block">${esc(lname(s.loc))}</span>${!s.ph ? '<span class="pill amb">PIN belum dibuat</span>' : SA ? '' : s.uid ? '<span class="pill ok">Terhubung</span>' : '<span class="pill gr">Belum pernah masuk</span>'}</span><button class="btn" data-a="pview" data-id="${esc(s.id)}">Lihat</button><button class="btn" data-a="sform" data-id="${esc(s.id)}">Atur</button></div>`).join('') || none('Belum ada karyawan', 'Tambahkan nama, cabang, dan PIN tiap karyawan.')}</section>
        ${off.length ? `<section class="card"><div class="hd"><h2>Akses ditutup</h2></div>${off.map(s => `<div class="row"><span class="m"><span class="t">${esc(s.name)}</span><span class="sub" style="display:block">Terakhir di ${esc(lname(s.loc))}</span></span><button class="btn" data-a="sform" data-id="${esc(s.id)}">Buka lagi</button></div>`).join('')}</section>` : ''}
        <section class="card"><div class="hd" style="margin:0"><div><h2>PIN pemilik</h2><p class="sub">Membuka semua fitur</p></div><button class="btn" data-a="mypin">Ganti PIN</button></div></section>
        ${SA ? `<section class="card stack0" style="gap:8px"><h2>Cara karyawan masuk</h2>${SA.trial ? '<p>Ini mode coba, datanya hanya ada di HP ini. Supaya HP karyawan tersambung, aplikasi perlu dihubungkan ke server.</p>' : '<p>Kirim tautan khusus ini ke HP karyawan atau HP Anda yang lain. Cukup dibuka sekali, lalu masuk dengan PIN.</p><div><button class="btn p" data-a="scode">Salin tautan untuk HP lain</button></div>'}<p class="sub">Aplikasi terkunci sendiri setelah 10 menit tidak dipakai.</p></section>` : `<section class="card stack0" style="gap:8px"><h2>Cara karyawan masuk</h2><p>Undang emailnya lewat menu Share di Claude dengan akses Editor, lalu beri tahu PIN-nya.</p><p>Saat ia memasukkan PIN pertama kali, aplikasi Anda harus sedang terbuka supaya akunnya terhubung. Setelah itu ia bisa masuk kapan saja.</p><p class="sub">Aplikasi terkunci sendiri setelah 10 menit tidak dipakai. Lupa PIN pemilik? Minta Claude mengatur ulang lewat chat tempat aplikasi ini dibuat.</p></section>`}</div>`; }
      if (U.tab === 'data') return `<div class="stack0"><section class="card stack0"><div><h2>Tampilan</h2><p class="sub">Hanya untuk HP ini</p></div>${lookUi()}</section>${SA && mode === 'live' ? bcard() : ''}<section class="card stack0"><h2>${SA ? 'Data untuk dibaca' : 'Cadangan data'}</h2><p>${SA ? 'Semua produk, stok, dan riwayat dalam satu file Excel. File Excel tidak bisa dipulihkan ke aplikasi.' : 'Unduh semua produk, stok, dan riwayat ke satu file Excel. Lakukan sebulan sekali sebagai cadangan.'}</p>${dl ? `<div>${xl('semua')}</div>` : '<p class="sub">Unduhan Excel tidak tersedia di tampilan ini.</p>'}<p class="sub">${n0(data.prods.length)} produk, ${n0(data.locs.length)} lokasi, ${n0(data.tx.length)} catatan.</p>${SA ? `<div><button class="btn" data-a="forget">${SA.trial ? 'Keluar dari mode coba' : 'Putuskan HP ini dari server'}</button></div>` : mode === 'demo' ? '' : '<div><button class="btn" data-a="demo">Lihat data contoh</button></div>'}</section></div>`;
      const q = U.q.trim(), ps = data.prods.filter(p => hit(p, q)), raw = data.prods.filter(p => !p.off && !p.brand && p.nm == null).length;
      return `<section class="card"><div class="hd"><h2>${n0(ps.length)} produk</h2>${RO ? '' : `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-a="import">Tempel dari Excel</button><button class="btn p" data-a="pform">${ic('plus')}Tambah</button></div>`}</div>${raw ? `<p class="sub" style="margin-bottom:8px">${n0(raw)} produk belum punya merek dan warna. Ketuk produknya untuk melengkapi.</p>` : ''}${ps.slice(0, U.n).map(p => `<button class="row" data-a="pform" data-id="${esc(p.id)}"><span class="m"><span class="t">${dot(p)}${esc(p.name)}</span><span class="sub" style="display:block">${esc([p.code, p.cat].filter(Boolean).join(' · '))}</span></span>${p.off ? '<span class="pill gr">Nonaktif</span>' : `<span class="e">${rp(p.price)}<span class="sub" style="display:block">Modal ${rp(p.cost)}</span></span>`}</button>`).join('') || none('Belum ada produk', q ? 'Coba kata lain.' : 'Tambahkan satu per satu atau tempel dari Excel.')}${ps.length > U.n ? '<button class="btn" style="width:100%;margin-top:16px" data-a="more">Tampilkan lagi</button>' : ''}</section>`;
    }
  }
};
function target(l, v, mx) {
  const p = l.target ? v / l.target * 100 : v / mx * 100;
  return `<div class="bar1"><div><span>${esc(l.name)}</span><b>${rp(v)}</b></div><div class="trk"><i style="width:${Math.min(100, p)}%"></i></div><div class="sub">${l.target ? `${d1(p)}% dari target Rp ${cp(l.target)}` : 'Target belum diisi'}</div></div>`;
}
function histo() {
  const r = range(), q = U.q.toLowerCase();
  return data.tx.filter(x => inLoc(x) && x.at >= +r.a && x.at < +r.b && (!U.type || x.t === U.type) && (!q || [nota(x), x.cust, x.phone, x.ref, x.note, x.by, ...x.lines.flatMap(l => [P[l.p]?.name || l.n, l.sn])].join(' ').toLowerCase().includes(q)));
}
function setup() {
  const st = [['Tambah gudang dan cabang toko', 'Contoh: Gudang Pusat, Toko Aldo Motor cabang pertama', data.locs.length, 'lform', 'Tambah lokasi'], ['Masukkan produk dan stok awal', 'Satu per satu, atau tempel sekaligus dari Excel', data.prods.length, 'pform', 'Tambah produk']];
  return `<div class="setup"><section class="art"><h1>Siapkan stok Aldo Motor</h1><p>Dua langkah, lalu penjualan pertama bisa dicatat.</p></section><section class="card">${st.map(([a, b, n, act, bt], i) => `<div class="step"><div><h2>${a}</h2><p class="sub">${n ? n0(n) + ' sudah ditambahkan' : b}</p></div>${RO || i && !data.locs.length ? '' : `<button class="btn ${n ? '' : 'a'}" data-a="${act}">${n ? 'Tambah lagi' : bt}</button>`}</div>`).join('')}</section>${data.locs.length && !RO ? '<button class="btn" data-a="import">Tempel produk dari Excel</button>' : ''}${mode === 'demo' || SA ? '' : '<button class="btn" data-a="demo">Coba dulu dengan data contoh</button>'}</div>`;
}

/* ---------- penanda pilihan yang meluncur ---------- */
const DP = new Map(), calm = matchMedia('(prefers-reduced-motion: reduce)');
function drops() {
  for (const g of document.querySelectorAll('.bar,.seg,.pays')) {
    const c = g.querySelector('[aria-pressed=true],[aria-current]'), k = (g.closest('dialog') ? 'd' : '') + g.className + [...g.children].map(b => b.dataset.v || b.hash || '').join(); if (!c || !c.offsetWidth) continue;
    const n = {left: c.offsetLeft, top: c.offsetTop, width: c.offsetWidth}, o = DP.get(k); DP.set(k, n);
    if (o && !LK.r && !calm.matches && (o.left !== n.left || o.top !== n.top)) c.animate([{left: o.left - n.left + 'px', top: o.top - n.top + 'px', width: o.width + 'px'}, {left: 0, top: 0, width: n.width + 'px'}], {duration: 460, easing: 'cubic-bezier(.34,1.45,.5,1)', pseudoElement: '::before'});
  }
}

/* ---------- melukis halaman ---------- */
function paint(all) {
  const st = isStaff(), v0 = st ? live.view : 0; document.body.classList.toggle('staff', st || role === 'none');
  const N = p => PAGES.filter(p).map(([k, n, i]) => `<a href="#${k}" ${page === k || k === 'laporan' && ['performa', 'peringkat'].includes(page) && innerWidth < 960 ? 'aria-current="page"' : ''}>${ic(i)}${n}</a>`);
  if (st || role === 'none') { $('nav').innerHTML = v0 ? `<button class="cb" data-a="catat">${ic('jual')}Catat penjualan</button>` : ''; $('nav').hidden = !v0; $('side').innerHTML = v0 ? `<a href="#" aria-current="page">${ic('box')}Stok cabang</a>${pv ? '' : `<button data-a="lock">${ic('lock')}Kunci</button>`}` : ''; }
  else if (all) { $('nav').hidden = false; const a = N(x => ['beranda', 'stok', 'riwayat', 'laporan'].includes(x[0])); $('nav').innerHTML = `<div class="bar">${a.join('')}</div><button class="jb" data-a="new" data-v="jual">${ic('jual')}Jual</button>`; $('side').innerHTML = N(() => 1).join('') + (K.open ? `<button data-a="lock">${ic('lock')}Kunci</button>` : ''); }
  $('klk').hidden = !st || !!pv; $('klt').hidden = !st; $('kll').hidden = st || !role && mode !== 'demo' || role === 'none';
  if (S.loc && mode !== 'load' && !L[S.loc]) S.loc = '';
  $('loc').disabled = st; if (acct && !role && mode !== 'demo') $('loc').parentNode.hidden = true; else $('loc').parentNode.hidden = st && !v0 || role === 'none';
  const op = st ? `<option value="">${esc(v0?.loc.name)}</option>` : `<option value="">Semua lokasi</option>` + ['toko', 'gudang'].map(t => { const a = actL(t); return a.length ? `<optgroup label="${t === 'toko' ? 'Toko' : 'Gudang'}">${a.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</optgroup>` : ''; }).join('');
  if ($('loc').dataset.h !== op) { $('loc').innerHTML = op; $('loc').dataset.h = op; } $('loc').value = S.loc;
  const nt = pv ? `Pratinjau tampilan ${esc(live.view?.name)}, tidak disimpan. <button data-a="back">Kembali</button>` : mode === 'demo' ? 'Data contoh, tidak disimpan. <button data-a="real">Pakai data saya</button>' : mode === 'off' ? 'Penyimpanan tidak bisa diakses. Buka lewat akun Claude yang diundang, lalu muat ulang.' : slow ? 'Data belum bisa dimuat penuh. Cek koneksi internet.' : SA?.trial && role ? 'Mode coba. Data hanya tersimpan di HP ini.' : bdue() ? 'Sudah lebih dari 7 hari tanpa file cadangan. <button data-a="bfile">Simpan sekarang</button>' : '';
  $('note').innerHTML = nt; $('note').hidden = !nt;
  for (const b of document.querySelectorAll('[data-a=catat],.jb')) { b.style.visibility = !role && mode !== 'demo' || mode === 'load' || mode === 'off' || st && !v0 || role === 'none' ? 'hidden' : ''; if (b.closest('aside')) b.lastChild.textContent = st ? 'Catat penjualan' : 'Catat transaksi'; }
  const v = st ? V.cabang : V[page]; charts.clear(); ro.disconnect();
  if (role === 'none') { $('head').innerHTML = ''; $('body').innerHTML = `<section class="card">${none('Akun belum dikenali', 'Pastikan Anda masuk dengan akun Claude yang diundang, lalu buka ulang tautannya. Jika tetap muncul, hubungi pemilik Aldo Motor.')}</section>`; return; }
  if (!role && mode === 'live') { $('head').innerHTML = $('body').innerHTML = ''; return; }
  if (mode === 'load') { $('head').innerHTML = ''; $('body').innerHTML = '<p class="empty">Memuat data toko…</p>'; return; }
  if (mode === 'off' && !data.prods.length) { if (st) { $('head').innerHTML = ''; $('body').innerHTML = `<section class="card">${none('Data belum bisa dibuka', 'Cek internet, lalu buka ulang aplikasi ini.')}</section>`; return; } $('head').innerHTML = ''; $('body').innerHTML = `<section class="card">${'<div class="empty"><b>Data belum bisa dibuka</b>Anda tetap bisa melihat cara kerjanya.<br><button class="btn a" data-a="demo">Lihat data contoh</button></div>'}</section>`; return; }
  if (all) $('head').innerHTML = v.head();
  const h = v.body(); $('body').innerHTML = h; $('body').querySelectorAll('.ch').forEach(e => { plot(e); ro.observe(e); });
  if (all) document.querySelectorAll('.chips [aria-pressed=true]').forEach(b => { const c = b.parentNode; if (b.offsetLeft + b.offsetWidth > c.clientWidth) c.scrollLeft = b.offsetLeft - c.offsetLeft - 40; });
  if (G && ['tx', 'prod'].includes(G.k)) draw();
  drops();
}
const repaint = () => { const sc = [...document.querySelectorAll('.chips')].map(c => c.scrollLeft); paint(true); document.querySelectorAll('.chips').forEach((c, i) => c.scrollLeft = sc[i] ?? 0); };
function route() { if (SA && /^#ALDO-/i.test(location.hash)) return; if (acct && !role && mode !== 'demo') return paint(true); const h = location.hash.slice(1), p = V[h] && h !== 'cabang' ? h : 'beranda'; if (p !== page) { U.q = ''; U.n = 60; } page = p; if (isStaff()) page = 'beranda'; paint(true); scrollTo(0, 0); }

/* ---------- dialog ---------- */
const dlg = $('dlg'), cfm = $('cfm');
const open = g => { G = g; draw(); if (!dlg.open) { for (const k of DP.keys()) if (k[0] === 'd') DP.delete(k); dlg.showModal(); drops(); } dlg.querySelector('.db')?.scrollTo(0, 0); };
const shut = () => { G = null; if (dlg.open) dlg.close(); };
dlg.addEventListener('close', () => { if (!G || dlg.open) return; // dlg.open: jendela baru sudah dibuka sebelum kabar tutup yang lama tiba
  const g = G; G = null; if (g.k === 'form' && g.f.lines.length) toast('Catatan belum disimpan', () => open(g)); });
const shell = (t, b, f = '') => `<div class="dh"><h2 id="dt">${t}</h2><button class="x" data-a="shut" aria-label="Tutup">${ic('x')}</button></div><div class="db">${b}</div>${f ? `<div class="df"><div id="err" class="err" role="alert" hidden></div>${f}</div>` : ''}`;
const fail = m => { const e = $('err'); if (!e) return toast(m); e.textContent = m; e.hidden = false; };
const inp = (m, l, o = {}) => `<label class="f">${l}<input id="f-${m}" data-m="${m}" ${o.money ? 'inputmode="numeric" data-money' : ''} type="${o.type || 'text'}" value="${esc(o.money ? (G.f[m] ? n0(G.f[m]) : '') : G.f[m])}" placeholder="${esc(o.ph || (o.money ? '0' : ''))}" autocomplete="off" ${o.x || ''}>${o.s ? `<small>${o.s}</small>` : ''}</label>`;
const sug = (m, l, ph) => inp(m, l, {ph, x: `list="d-${m}"`}) + `<datalist id="d-${m}">${[...new Set([...data.prods.map(F[m].get), ...(m === 'color' ? ['Hitam', 'Putih', 'Merah', 'Biru', 'Abu-abu', 'Silver', 'Hijau', 'Kuning', 'Pink'] : [])].filter(Boolean))].slice(0, 80).map(v => `<option value="${esc(v)}"></option>`).join('')}</datalist>`;
const fnTxt = () => { const n = fullName(G.f); return n ? 'Akan tampil sebagai: ' + esc(n) : 'Merek dan warna boleh dikosongkan, misalnya untuk suku cadang.'; };
const sel = (m, l, opts) => `<label class="f">${l}<select id="f-${m}" data-m="${m}">${opts.map(([v, n]) => `<option value="${esc(v)}" ${G.f[m] === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
const locOpts = (not) => data.locs.filter(l => !l.off && l.id !== not).map(l => [l.id, l.name]);

function newTx(t, p) {
  if (isStaff() && t !== 'jual') return;
  if (isStaff() && !data.prods.some(p => qty(p.id) > 0)) return toast('Belum ada stok di cabang ini.');
  if (!actL().length) return open({k: 'loc', f: {type: 'toko', name: '', target: 0, addr: ''}, id: ''}), fail('Tambahkan minimal satu lokasi dulu.');
  if (!data.prods.length) return open({k: 'pf', f: blankP(), id: ''}), fail('Tambahkan minimal satu produk dulu.');
  if (t === 'pindah' && actL().length < 2) return toast('Pindah lokasi butuh minimal dua lokasi. Tambahkan di Kelola.');
  const g = actL('gudang')[0]?.id, s = actL().some(l => l.id === S.toko) ? S.toko : actL('toko')[0]?.id;
  const loc = (S.loc && !L[S.loc]?.off ? S.loc : t === 'jual' ? s : t === 'masuk' || t === 'pindah' ? g : s) || actL()[0].id;
  open({k: 'form', id: uid(), f: {t, loc, to: [...actL('toko')].filter(l => l.id !== loc).sort((a, b) => p ? at(p, a.id) - at(p, b.id) : 0)[0]?.id || actL().find(l => l.id !== loc)?.id || '', lines: p ? [line(p, t, loc)] : [], disc: 0, pay: 'Tunai', why: 'Rusak', cust: '', phone: '', ref: '', note: '', by: S.by, date: ''}, q: ''});
}
const line = (p, t, loc) => ({p, q: t === 'opname' ? at(p, loc) : 1, pr: P[p].price, c: P[p].cost, sn: ''});
/* stok tersedia tanpa menghitung transaksi yang sedang diubah */
const free = (p, loc) => { const x = data.tx.find(y => y.id === G.id); if (!x) return at(p, loc); const m = {}; move(x, -1, m); return at(p, loc) + (m[p + '|' + loc] || 0); };
const formTot = () => G.f.lines.reduce((s, l) => s + l.q * (G.f.t === 'masuk' ? l.c : l.pr), 0) - (G.f.t === 'jual' ? G.f.disc : 0);
function fLines() {
  const f = G.f;
  return f.lines.map((l, i) => { const a = free(l.p, f.loc), o = f.t === 'opname', df = l.q - a;
    return `<div class="ln"><div class="h"><div>${esc(P[l.p]?.name || l.n)}<div class="sub" style="font-weight:500">${o ? `Catatan sistem ${n0(a)} unit` : `Stok di ${esc(lname(f.loc))}: ${n0(a)} unit`}</div></div><button class="x" data-a="ldel" data-i="${i}" aria-label="Hapus barang">${ic('x')}</button></div>
    <div class="q"><label class="f">${o ? 'Hitungan fisik' : 'Jumlah'}<span class="stp"><button type="button" data-a="lq" data-i="${i}" data-v="-1" aria-label="Kurangi">${ic('min')}</button><input id="l-q-${i}" data-i="${i}" data-m="q" inputmode="numeric" value="${l.q}"><button type="button" data-a="lq" data-i="${i}" data-v="1" aria-label="Tambah">${ic('plus')}</button></span></label>${isStaff() ? `<p><span class="sub">Harga </span><b>${rp(l.pr)}</b></p>` : f.t === 'jual' ? `<label class="f">Harga jual<input id="l-pr-${i}" data-i="${i}" data-m="pr" data-money inputmode="numeric" value="${n0(l.pr)}"></label>` : f.t === 'masuk' ? `<label class="f">Harga modal<input id="l-c-${i}" data-i="${i}" data-m="c" data-money inputmode="numeric" value="${n0(l.c)}"></label>` : o ? `<p id="df-${i}">${dfTxt(df)}</p>` : ''}</div>
    ${f.t === 'jual' && ['Sepeda listrik', 'Motor listrik'].includes(P[l.p]?.cat) ? `<label class="f">Nomor rangka<input id="l-sn-${i}" data-i="${i}" data-m="sn" value="${esc(l.sn)}" placeholder="Boleh dikosongkan" autocomplete="off"></label>` : ''}</div>`; }).join('');
}
const dfTxt = d => d ? `Selisih ${d > 0 ? '+' : ''}${n0(d)}` : 'Cocok';
function fFind() {
  const q = G.q.toLowerCase(), f = G.f, need = !['masuk', 'opname'].includes(f.t);
  const ps = data.prods.filter(p => !p.off && !f.lines.some(l => l.p === p.id) && hit(p, q));
  if (need) ps.sort((a, b) => (at(b.id, f.loc) > 0) - (at(a.id, f.loc) > 0));
  if (!q && f.lines.length) return '';
  return `<div class="res">${ps.slice(0, q ? 8 : 5).map(p => `<button type="button" data-a="lnew" data-id="${esc(p.id)}"><span>${dot0(p)}${esc(p.name)}</span><span class="sub" style="white-space:nowrap">${free(p.id, f.loc) > 0 || !need ? n0(free(p.id, f.loc)) + ' unit' : 'Habis'}</span></button>`).join('') || '<p class="sub">Barang tidak ditemukan.</p>'}</div>`;
}
const fTot = () => { const f = G.f, u = f.lines.reduce((s, l) => s + (+l.q || 0), 0); return f.t === 'jual' || f.t === 'masuk' ? `<div class="tot"><span>${f.t === 'jual' ? 'Total bayar' : 'Total modal'}</span><b>${rp(formTot())}</b></div>${f.t === 'jual' && f.disc ? `<p class="sub pot">Sudah dikurangi potongan ${rp(f.disc)}</p>` : ''}` : f.t === 'opname' ? '' : `<div class="tot"><span>Jumlah barang</span><b>${n0(u)} unit</b></div>`; };

const PI = {Tunai: 'cash', Transfer: 'bank', QRIS: 'qr', Kartu: 'card', 'Kredit / leasing': 'cal'};
function draw() {
  const g = G, f = g.f; dlg.classList.toggle('full', g.k === 'form'); let h = '';
  if (g.k === 'pick') h = shell('Catat apa?', `<div class="pick">${Object.entries(T).map(([k, v]) => `<button data-a="new" data-v="${k}"><span class="ic ${k}">${ic(k)}</span><span>${v.n}<span class="sub">${v.d}</span></span></button>`).join('')}</div>`);
  if (g.k === 'look') h = shell('Tampilan', lookUi());
  if (g.k === 'form') { const j = f.t === 'jual', dc = j && !(isStaff() && !live.view.disc), lab = [dc && 'potongan', j && 'pembeli', !isStaff() && 'petugas', 'catatan'].filter(Boolean); if (g.od == null) g.od = !!(g.edit && (f.disc || f.cust || f.phone || f.note));
    h = shell((g.edit ? 'Ubah ' : j ? 'Catat ' : '') + (g.edit || j ? T[f.t].n.toLowerCase() : T[f.t].n), `
    <section class="pn" ${isStaff() ? 'hidden' : ''}><div class="${f.t === 'pindah' ? 'two s' : ''}">${sel('loc', f.t === 'pindah' ? 'Dari' : j ? 'Terjual di' : 'Lokasi', locOpts())}${f.t === 'pindah' ? sel('to', 'Ke', locOpts(f.loc)) : ''}</div></section>
    <section class="pn"><h2>Barang</h2><div id="f-lines" class="stack0">${fLines()}</div><div class="find" style="margin:0">${ic('find')}<input id="f-q" type="search" placeholder="${f.lines.length ? 'Tambah barang lain' : 'Cari barang'}" aria-label="Cari barang untuk ditambahkan" value="${esc(g.q)}" autocomplete="off"></div><div id="f-res">${fFind()}</div></section>
    ${j ? `<section class="pn"><h2>Cara bayar</h2><div class="pays" role="group" aria-label="Cara bayar">${PAYS.map(x => `<button type="button" data-a="pay" data-v="${esc(x)}" aria-pressed="${f.pay === x}"><span>${ic(PI[x])}${esc(x)}</span></button>`).join('')}</div></section>` : ''}
    ${f.t === 'masuk' ? `<section class="pn">${inp('ref', 'Supplier atau nomor surat jalan', {ph: 'Boleh dikosongkan'})}</section>` : ''}${f.t === 'keluar' ? `<section class="pn">${sel('why', 'Alasan', WHY.map(x => [x, x]))}</section>` : ''}
    <section class="pn"><details id="f-od" ${g.od ? 'open' : ''}><summary><span>${lab.slice(0, 3).join(', ').replace(/^./, c => c.toUpperCase())}</span><span class="sub">Opsional</span></summary><div>${dc ? inp('disc', 'Potongan harga', {money: 1}) : ''}${j ? `<div class="two s">${inp('cust', 'Nama pembeli')}${inp('phone', 'Nomor HP', {type: 'tel'})}</div>` : ''}
    ${isStaff() ? '' : `<div class="two s">${inp('by', j ? 'Petugas / sales' : 'Petugas', {ph: 'Nama Anda', s: 'Diingat di perangkat ini'})}${inp('date', 'Tanggal', {type: 'date', s: g.edit ? '' : 'Kosongkan untuk hari ini', x: `max="${iso(Date.now())}"`})}</div>`}${inp('note', 'Catatan')}</div></details></section>`,
    `<div id="f-tot">${fTot()}</div><div class="bt"><button class="btn p" data-a="save">${g.edit ? 'Simpan perubahan' : j ? 'Simpan penjualan' : 'Simpan'}</button></div>`); }
  if (g.k === 'done') { const x = g.x; h = shell('Penjualan tersimpan', `<div class="tot"><span>${esc(nota(x))}</span><b>${rp(net(x))}</b></div><div>${x.lines.map(l => `<div class="row"><span class="m t">${esc(l.n)}</span><span class="e">${n0(l.q)} unit</span></div>`).join('')}</div><p class="sub">Salah catat? Urungkan sekarang. Setelah jendela ini ditutup, perubahan hanya bisa dilakukan pemilik.</p>`, `<div class="bt"><button class="btn d" data-a="undo">Urungkan</button><button class="btn" data-a="copy">Salin nota</button></div><div class="bt"><button class="btn p" data-a="shut">Selesai</button></div>`); }
  if (g.k === 'staff') { const s = data.staff.find(x => x.id === g.id), busyL = data.staff.filter(x => x.on && x.id !== g.id).map(x => x.loc), ls = data.locs.filter(l => !l.off && !busyL.includes(l.id)); if (!ls.some(l => l.id === f.loc)) f.loc = ls[0]?.id || '';
    h = shell(s ? 'Atur karyawan' : 'Tambah karyawan', `${inp('name', 'Nama', {s: 'Tercatat sebagai petugas di setiap penjualannya'})}${ls.length ? sel('loc', 'Cabang yang dipegang', ls.map(l => [l.id, l.name])) : '<div class="err">Semua lokasi sudah dipegang karyawan lain. Tambahkan lokasi dulu di bagian Lokasi.</div>'}<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end">${inp('pin', s?.ph ? 'PIN baru' : 'PIN 6 angka', {ph: s?.ph ? 'Kosongkan jika tetap' : '6 angka', x: 'inputmode="numeric" maxlength="6"'})}<button class="btn" style="min-height:52px" data-a="rnd">Buat acak</button></div><div class="f" style="font-size:14px"><p style="margin-bottom:8px">Boleh memberi potongan harga?</p><div class="seg"><button data-a="sdisc" data-v="" aria-pressed="${!f.disc}">Tidak</button><button data-a="sdisc" data-v="1" aria-pressed="${!!f.disc}">Boleh</button></div></div>${s?.uid && !SA ? '<div><p class="sub" style="margin-bottom:8px">PIN ini terhubung ke satu akun Claude. Lepas jika karyawannya berganti atau memakai akun baru.</p><button class="btn" data-a="unlink">Lepas akun</button></div>' : ''}`, `<div class="bt">${s?.on ? '<button class="btn d" data-a="soff">Tutup akses</button>' : ''}${ls.length ? `<button class="btn p" data-a="ssave">${s && !s.on ? 'Buka akses' : 'Simpan'}</button>` : ''}</div>`); }
  if (g.k === 'pin') h = shell('PIN ' + esc(g.name), `<p style="font-size:44px;line-height:56px;font-weight:800;letter-spacing:.08em;color:var(--acc);text-align:center">${esc(g.pin)}</p><p class="sub" style="text-align:center">Catat atau kirim sekarang. PIN tidak bisa dilihat lagi setelah jendela ini ditutup, hanya bisa diganti.</p>`, `<div class="bt"><button class="btn" data-a="cpin">Salin pesan</button><button class="btn p" data-a="shut">Selesai</button></div>`);
  if (g.k === 'bak') { const x = B.list.find(y => y.id === g.id); if (!x) return shut(); h = shell('Cadangan', `<dl><dt>Waktu</dt><dd>${full(x.at)} ${jam(x.at)}</dd><dt>Produk</dt><dd>${n0(x.n.p)}</dd><dt>Lokasi</dt><dd>${n0(x.n.l)}</dd><dt>Catatan</dt><dd>${n0(x.n.t)}</dd><dt>Ukuran</dt><dd>${bsize(x.size)}</dd></dl>`, `<div class="bt"><button class="btn d" data-a="bdel">Hapus</button><button class="btn" data-a="bfile1">Simpan file</button></div><div class="bt"><button class="btn p" data-a="brest">Pulihkan</button></div>`); }
  if (g.k === 'rest') { const n = bcount(BR.j.docs), {ops, s} = g.x ? BR.b : BR.a, q = [s.add && `<dt>Ditambahkan</dt><dd>${n0(s.add)}</dd>`, s.chg && `<dt>Diubah</dt><dd>${n0(s.chg)}</dd>`, s.del && `<dt>Dihapus</dt><dd style="color:var(--red)">${n0(s.del)}</dd>`].filter(Boolean).join('');
    h = shell('Pulihkan data', `<p>Cadangan ${esc(full(BR.j.at))} ${jam(BR.j.at)}<span class="sub" style="display:block">${n0(n.p)} produk, ${n0(n.l)} lokasi, ${n0(n.t)} catatan</span></p><div class="seg"><button data-a="rx" data-v="" aria-pressed="${!g.x}">Isi yang hilang</button><button data-a="rx" data-v="1" aria-pressed="${!!g.x}">Samakan persis</button></div><p class="sub">${g.x ? 'Semua produk, lokasi, dan catatan dikembalikan seperti saat cadangan dibuat. Transaksi setelah waktu itu akan hilang, di semua HP.' : 'Menambahkan kembali data yang hilang. Data yang sekarang ada tidak diubah dan tidak dihapus.'}</p>${ops.length ? `<dl>${q}</dl>` : '<p>Tidak ada yang perlu dipulihkan. Data di server sudah lengkap.</p>'}<p class="sub">PIN tidak ikut dicadangkan. Akses karyawan yang sekarang tidak berubah.</p>`, ops.length ? `<div class="bt"><button class="btn p" data-a="bgo">Pulihkan</button></div>` : `<div class="bt"><button class="btn" data-a="shut">Tutup</button></div>`); }
  if (g.k === 'pf') h = shell(g.id ? 'Ubah produk' : 'Tambah produk', `<div class="two">${sel('cat', 'Jenis barang', CATS.map(c => [c, c]))}${sug('brand', 'Merek', 'Contoh: Goda')}</div><div class="two">${sug('nm', 'Nama / tipe', 'Contoh: 005')}${sug('color', 'Warna', 'Contoh: Hitam')}</div><p class="sub" id="fn">${fnTxt()}</p><div class="two">${inp('cost', 'Harga modal', {money: 1})}${inp('price', 'Harga jual', {money: 1})}</div><p class="sub" id="mg">${margin()}</p>${inp('min', 'Batas stok menipis', {money: 1, s: 'Diberi tanda jika total semua lokasi sama atau di bawah angka ini'})}${inp('code', 'Kode barang', {ph: 'Boleh dikosongkan'})}${g.id ? '' : `<div class="two">${inp('init', 'Stok awal', {money: 1})}${sel('iloc', 'Disimpan di', locOpts())}</div>`}`,
    RO ? '' : `<div class="bt">${g.id ? `<button class="btn d" data-a="poff">${P[g.id]?.off ? 'Aktifkan lagi' : used('p', g.id) ? 'Nonaktifkan' : 'Hapus'}</button>` : '<button class="btn" data-a="psave" data-v="1">Simpan, tambah lagi</button>'}<button class="btn p" data-a="psave">Simpan</button></div>`);
  if (g.k === 'loc') h = shell(g.id ? 'Ubah lokasi' : 'Tambah lokasi', `<div class="seg"><button data-a="ltype" data-v="toko" aria-pressed="${f.type === 'toko'}">Toko</button><button data-a="ltype" data-v="gudang" aria-pressed="${f.type === 'gudang'}">Gudang</button></div>${inp('name', 'Nama lokasi', {ph: f.type === 'toko' ? 'Contoh: Aldo Motor Cabang 1' : 'Contoh: Gudang Pusat'})}${inp('addr', 'Alamat', {ph: 'Boleh dikosongkan'})}${f.type === 'toko' ? inp('target', 'Target omzet per bulan', {money: 1, s: 'Dipakai di grafik performa toko'}) : ''}`,
    RO ? '' : `<div class="bt">${g.id ? `<button class="btn d" data-a="loff">${L[g.id]?.off ? 'Aktifkan lagi' : used('l', g.id) ? 'Nonaktifkan' : 'Hapus'}</button>` : '<button class="btn" data-a="lsave" data-v="1">Simpan, tambah lagi</button>'}<button class="btn p" data-a="lsave">Simpan</button></div>`);
  if (g.k === 'imp') h = shell('Tempel dari Excel', `<p>Salin baris dari Excel dengan urutan kolom ini, lalu tempel di bawah:</p><p style="font-weight:500">Merek, Nama, Warna, Jenis, Harga modal, Harga jual, Stok awal, Kode</p><p class="sub">Kolom yang tidak ada isinya dibiarkan kosong, jangan dihapus. Nama dan harga jual wajib diisi.</p><label class="f">Data<textarea id="f-txt" data-m="txt" rows="8" placeholder="Tempel di sini">${esc(f.txt)}</textarea></label>${sel('iloc', 'Stok awal disimpan di', locOpts())}<p id="imp" class="sub">${impTxt()}</p>`, `<div class="bt"><button class="btn p" data-a="impsave">Simpan semua</button></div>`);
  if (g.k === 'tx') { const x = data.tx.find(y => y.id === g.id); if (!x) return shut(); const m = [['Nomor', nota(x)], ['Waktu', full(x.at) + ' ' + jam(x.at)], [x.t === 'pindah' ? 'Dari' : 'Lokasi', lname(x.loc)], x.t === 'pindah' && ['Ke', lname(x.to)], x.pay && ['Cara bayar', x.pay], x.cust && ['Pembeli', x.cust], x.phone && ['Nomor HP', x.phone], x.ref && ['Supplier / surat jalan', x.ref], x.why && ['Alasan', x.why], x.by && ['Petugas', x.by], x.note && ['Catatan', x.note], x.ed && ['Terakhir diubah', dm(x.ed) + ' ' + jam(x.ed) + (x.edBy ? ' oleh ' + x.edBy : '')], x.void && ['Dibatalkan', dm(x.void) + ' ' + jam(x.void) + (x.vby ? ' oleh ' + x.vby : '')], x.vwhy && ['Alasan batal', x.vwhy]].filter(Boolean), money = x.t === 'jual' || x.t === 'masuk';
    h = shell(T[x.t].n, `${x.void ? '<div><span class="pill gr">Dibatalkan, tidak dihitung</span></div>' : ''}<table><thead><tr><th>Barang</th><th class="r">Unit</th>${money ? '<th class="r">Jumlah</th>' : ''}</tr></thead><tbody>${x.lines.map(l => `<tr><td>${esc(P[l.p]?.name || l.n)}${l.sn ? `<div class="sub">Rangka ${esc(l.sn)}</div>` : ''}${money ? `<div class="sub">@ ${rp(x.t === 'jual' ? l.pr : l.c)}</div>` : ''}</td><td class="r num">${x.t === 'opname' && l.q > 0 ? '+' : ''}${n0(l.q)}</td>${money ? `<td class="r num">${rp(l.q * (x.t === 'jual' ? l.pr : l.c))}</td>` : ''}</tr>`).join('')}</tbody></table>${x.t === 'jual' ? `${x.disc ? `<div class="tot" style="font-size:14px"><span>Potongan</span><span>-${rp(x.disc)}</span></div>` : ''}<div class="tot"><span>Total</span><b>${rp(net(x))}</b></div>` : ''}<dl>${m.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`,
      `<div class="bt">${x.t === 'jual' && !x.void ? '<button class="btn" data-a="copy">Salin nota</button>' : ''}${RO || x.void ? '' : `${x.t === 'opname' ? '' : '<button class="btn" data-a="edit">Ubah</button>'}<button class="btn d" data-a="void">Batalkan</button>`}</div>`); }
  if (g.k === 'prod') { const p = P[g.id]; if (!p) return shut(); const lc = S.loc; let bal = qty(p.id); const mv = [];
    for (const x of data.tx) { if (x.void || !inLoc(x)) continue; const m = {}; move(x, 1, m); const ch = lc ? m[p.id + '|' + lc] || 0 : data.locs.reduce((s, l) => s + (m[p.id + '|' + l.id] || 0), 0); if (!ch) continue; mv.push([x, ch, bal]); bal -= ch; if (mv.length > 29) break; }
    h = shell(esc(p.name), `<div>${badge(stat(p))}</div><dl>${[...FIELDS.map(([k, n]) => [n, F[k].get(p)]), ['Kode', p.code]].filter(x => x[1]).map(([n, v]) => `<dt>${n}</dt><dd>${n === 'Warna' ? dot(p) : ''}${esc(v)}</dd>`).join('')}</dl><div class="kpi" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><span class="sub">Stok</span><b>${n0(sumOf(p.id))}</b></div><div><span class="sub">Harga jual</span><b>${cp(p.price)}</b></div><div><span class="sub">Modal</span><b>${cp(p.cost)}</b></div></div>${bars(data.locs.filter(l => !l.off || at(p.id, l.id)).map(l => ({n: l.name, v: at(p.id, l.id)})), v => n0(v) + ' unit')}
      ${RO ? '' : `<div class="quick">${['jual', 'masuk', 'pindah', 'opname'].map(k => `<button data-a="new" data-v="${k}" data-p="${esc(p.id)}"><span class="ic ${k}">${ic(k)}</span>${{jual: 'Jual', masuk: 'Masuk', pindah: 'Pindah', opname: 'Hitung'}[k]}</button>`).join('')}</div>`}
      <div><h2 style="margin-bottom:8px">Kartu stok${lc ? ' ' + esc(lname(lc)) : ''}</h2>${mv.length ? `<table><thead><tr><th>Tanggal</th><th>Kegiatan</th><th class="r">Unit</th><th class="r">Sisa</th></tr></thead><tbody>${mv.map(([x, c, b]) => `<tr data-a="tx" data-id="${esc(x.id)}"><td class="num">${dm(x.at)}</td><td>${T[x.t].n}</td><td class="r num">${c > 0 ? '+' : ''}${n0(c)}</td><td class="r num">${n0(b)}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">Belum ada pergerakan.</p>'}</div>`, RO ? '' : `<div class="bt"><button class="btn" data-a="pform" data-id="${esc(p.id)}">Ubah produk</button></div>`); }
  dlg.innerHTML = h; drops();
}
const used = (k, id) => data.tx.some(x => k === 'l' ? x.loc === id || x.to === id : x.lines.some(l => l.p === id));
const margin = () => { const {cost: c, price: p} = G.f; return p && c ? `Laba kotor ${rp(p - c)} per unit (${d1((p - c) / p * 100)}%)` : 'Isi harga modal dan jual untuk melihat laba per unit.'; };
const blankP = () => ({brand: '', nm: '', type: '', color: '', code: '', cat: CATS[0], cost: 0, price: 0, min: 2, init: 0, iloc: actL('gudang')[0]?.id || actL()[0]?.id || ''});
const parseImp = () => { const have = new Set(data.prods.map(p => p.name.toLowerCase().trim())), ok = []; let skip = 0, old = false;
  for (const r of G.f.txt.split(/\r?\n/)) { if (!r.trim()) continue; const c = r.split(r.includes('\t') ? '\t' : ';').map(s => s.trim()); if (/^(merek|merk|brand)$/i.test(c[0])) { old = /^tipe$/i.test(c[2]); continue; } if (old) c.splice(1, 2, [c[1], c[2]].filter(Boolean).join(' ')); const money = s => dig(String(s || '').replace(/[.,]\d{1,2}$/, '')), g = {brand: c[0] || '', nm: c[1] || '', color: c[2] || ''}, nm = fullName(g); if (!nm) continue; if (!g.nm || have.has(nm.toLowerCase()) || !money(c[5])) { skip++; continue; } have.add(nm.toLowerCase());
    const w = (c[3] || '') + ' ' + nm; ok.push({name: nm, ...g, code: c[7] || '', cat: CATS.find(k => c[3] && k.toLowerCase().includes(c[3].toLowerCase())) || (/motor/i.test(w) ? CATS[1] : /bater|aki|charger/i.test(w) ? CATS[2] : /sepeda/i.test(w) ? CATS[0] : /helm|jas|aksesor/i.test(w) ? CATS[4] : CATS[3]), cost: money(c[4]), price: money(c[5]), min: 2, q: dig(c[6])}); }
  return {ok, skip}; };
const impTxt = () => { if (!G.f.txt.trim()) return 'Barang yang sudah ada akan dilewati.'; const r = parseImp(); return `${r.ok.length} produk siap disimpan${r.skip ? `, ${r.skip} baris dilewati karena barangnya sudah ada, atau nama atau harga jualnya kosong` : ''}.`; };

let toT; function toast(m, act) { const t = $('toast'); t.innerHTML = `<span></span>${act ? '<button>Urungkan</button>' : ''}`; t.firstChild.textContent = m; if (act) t.lastChild.onclick = () => { t.hidePopover(); act(); }; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); clearTimeout(toT); toT = setTimeout(() => t.matches(':popover-open') && t.hidePopover(), act ? 7000 : 4000); }
function ask(t, m, bt, fn, why) { cfm.innerHTML = `<div class="dh"><h2 id="ct">${t}</h2></div><div class="db"><p>${m}</p>${why ? '<label class="f">Alasan<input id="c-why" autocomplete="off" placeholder="Boleh dikosongkan"></label>' : ''}<div id="cer" class="err" role="alert" hidden></div></div><div class="df"><div class="bt"><button class="btn" id="c-no">Kembali</button><button class="btn d" id="c-ok">${bt}</button></div></div>`; $('c-no').onclick = () => cfm.close(); $('c-ok').onclick = async e => { e.target.disabled = true; try { await fn($('c-why')?.value.trim() || ''); cfm.close(); } catch (x) { $('cer').textContent = emsg(x); $('cer').hidden = false; e.target.disabled = false; } }; cfm.showModal(); }

/* ---------- simpan ---------- */
async function busy(b, fn) { if (b.disabled) return; const t = b.textContent; b.disabled = true; b.textContent = 'Menyimpan…'; try { await fn(); } catch (e) { fail(emsg(e)); } finally { if (b.isConnected) { b.disabled = false; b.textContent = t; } } }
function txErr() {
  const f = G.f, ed = G.edit, old = data.tx.find(x => x.id === G.id);
  if (!f.lines.length) return ('Pilih minimal satu barang.');
  if (f.t === 'pindah' && (!f.to || f.to === f.loc)) return ('Lokasi tujuan harus berbeda dari lokasi asal.');
  for (const l of f.lines) { const nm = P[l.p]?.name || l.n; if (f.t !== 'opname' && !(l.q > 0)) return (`Jumlah ${nm} belum diisi.`);
    if (['jual', 'keluar', 'pindah'].includes(f.t) && l.q > free(l.p, f.loc)) return (`Stok ${nm} di ${lname(f.loc)} hanya ${n0(free(l.p, f.loc))} unit. ${isStaff() ? 'Hubungi pemilik' : 'Catat barang masuk dulu'} jika stoknya memang ada.`);
    if (f.t === 'jual' && !l.pr) return (`Harga jual ${nm} belum diisi.`); }
  if (f.t === 'jual' && formTot() < 0) return ('Potongan harga lebih besar dari total.');
  if (ed && old) { const m = {}; move(old, -1, m); move({...f, lines: f.lines}, 1, m); for (const k in m) { const [p, l] = k.split('|'); if (m[k] < 0 && at(p, l) + m[k] < 0) return (`Perubahan ini membuat stok ${P[p]?.name || ''} di ${lname(l)} menjadi minus.`); } }
  return '';
}
function saveTx(b) {
  const f = G.f, id = G.id, ed = G.edit, old = data.tx.find(x => x.id === id), bad = txErr(); if (bad) return fail(bad);
  let when = ed && old ? old.at : Date.now(); if (f.date && f.date !== iso(when)) { const n = new Date(when), d = unIso(f.date); d.setHours(n.getHours(), n.getMinutes(), n.getSeconds()); when = +d; }
  if (when > Date.now() + 6e4) return fail('Tanggal tidak boleh di masa depan.');
  const build = () => f.lines.map(l => ({p: l.p, n: P[l.p]?.name || l.n || '', q: f.t === 'opname' ? l.q - free(l.p, f.loc) : l.q, pr: f.t === 'jual' ? isStaff() ? P[l.p]?.price || l.pr : l.pr : 0, c: isStaff() ? null : l.c || 0, sn: l.sn || ''})).filter(l => l.q), lines = build();
  if (!lines.length) return shut(), toast('Hitungan cocok, tidak ada yang perlu diubah.');
  const j = f.t === 'jual', x = {id, t: f.t, at: when, loc: f.loc, to: f.t === 'pindah' ? f.to : '', lines, disc: j && !(isStaff() && !live.view.disc) ? f.disc : 0, pay: j ? f.pay : '', cust: j ? f.cust.trim() : '', phone: j ? f.phone.trim() : '', ref: f.t === 'masuk' ? f.ref.trim() : '', why: f.t === 'keluar' ? f.why : '', note: f.note.trim(), by: isStaff() ? live.view.name : ed ? old?.by || f.by.trim() : f.by.trim(), ed: ed ? Date.now() : 0, edBy: ed ? f.by.trim() : '', void: 0, vby: '', vwhy: ''};
  busy(b, async () => {
    if (SA && mode === 'live' && !isStaff()) { await SA.refresh(); if (G?.id !== id) return; const e = txErr(); if (e) return fail(e); if (f.t === 'opname') { x.lines = build(); if (!x.lines.length) return shut(), toast('Hitungan cocok, tidak ada yang perlu diubah.'); } } // stok bisa berubah dari HP lain
    await putTx(x);
    if (x.t === 'masuk') for (const l of lines) { const p = P[l.p]; if (p && l.c && l.c !== p.cost) { const {id: pid, ...v} = p; await putDoc('products', pid, {...v, ...newCost(p, l.c)}); } }
    if (isStaff()) return open({k: 'done', id, x});
    S.by = f.by.trim(); if (j) S.toko = f.loc; keep(); shut();
    toast(ed ? 'Perubahan disimpan' : T[x.t].n + ' tercatat', ed ? null : () => putTx({...x, void: Date.now(), vby: S.by, vwhy: 'Diurungkan'}).then(() => toast('Diurungkan'), e => toast(emsg(e))));
  });
}
const actions = {
  catat: () => isStaff() ? newTx('jual') : open({k: 'pick'}), shut,
  lock: () => lock(), mypin: () => { if (SA?.trial) return toast('PIN pemilik tetap di mode coba.'); if (mode === 'demo') return toast('Tidak tersedia di data contoh.'); lock(); K.mk = true; K.bad = 0; keypad(); },
  bfile: async b => { if (b.disabled) return; b.disabled = true; try { const docs = await SA.dump(), at = Date.now(); await dl.save({filename: bname(at), data: JSON.stringify({app: 'aldo-motor', v: 1, at, src: SA.src, docs})}); B.file = at; bset(); toast('File cadangan disimpan di folder Download'); } catch (e) { if (e?.code !== 'declined') toast(e?.code === 'unavailable' ? 'Belum tersambung. Cek internet lalu coba lagi.' : 'File cadangan belum bisa dibuat. Coba lagi.'); } b.disabled = false; paint(); },
  bpick: () => $('b-file').click(), bsee: e => open({k: 'bak', id: e.dataset.id}), rx: e => { G.x = !!e.dataset.v; draw(); },
  bfile1: async () => { const x = B.list.find(y => y.id === G.id); try { await dl.save({filename: bname(x.at), data: await idbDo('readonly', (m, d) => d.get(x.id))}); toast('File cadangan disimpan di folder Download'); } catch { toast('File belum bisa disimpan. Coba lagi.'); } },
  bdel: () => { const id = G.id; ask('Hapus cadangan ini?', 'Hanya salinan di HP ini yang dihapus. Data di server tidak berubah.', 'Hapus', async () => { await idbDo('readwrite', (m, d) => { m.delete(id); d.delete(id); }); await bload(); shut(); paint(); }); },
  brest: async b => { b.disabled = true; try { await bopen(await idbDo('readonly', (m, d) => d.get(G.id))); } catch (e) { b.disabled = false; fail(e?.code === 'unavailable' ? 'Belum tersambung. Cek internet lalu coba lagi.' : e.message); } },
  bgo: b => { if (!G.x) return brun(b); ask('Samakan persis dengan cadangan?', `${BR.b.s.del ? n0(BR.b.s.del) + ' data yang dibuat setelah cadangan ini akan hilang di semua HP. ' : ''}Keadaan sekarang disimpan dulu sebagai cadangan di HP ini.`, 'Ya, samakan', async () => { brun(b); }); },
  scode: async () => { try { await copyT(SA.link()); toast('Tautan disalin. Kirim hanya ke orang Anda.'); } catch { toast('Tidak bisa menyalin di perangkat ini.'); } },
  forget: () => ask(SA.trial ? 'Keluar dari mode coba?' : 'Putuskan HP ini?', SA.trial ? 'Data contoh dan semua percobaan di HP ini dihapus.' : 'HP ini berhenti tersambung. Data di server tetap aman, dan bisa disambungkan lagi dengan kode sambung.', SA.trial ? 'Hapus dan keluar' : 'Putuskan', async () => { if (SA.trial) SA.resetTrial(); SA.forget(); for (const k in subs) delete subs[k]; shut(); setTimeout(connect); }),
  rnd: () => { const a = crypto.getRandomValues(new Uint32Array(1))[0]; G.f.pin = String(a % 9e5 + 1e5); $('f-pin').value = G.f.pin; },
  cpin: async () => { try { await copyT(SA ? `Halo ${G.name}, ini akses Anda untuk aplikasi Aldo Motor (${G.loc}).\nPIN: ${G.pin}${SA.trial ? '' : `\nBuka tautan ini sekali di HP Anda, lalu masukkan PIN: ${SA.link()}`}\nJangan bagikan ke orang lain.` : `Halo ${G.name}, ini PIN Anda untuk aplikasi Aldo Motor (${G.loc}): ${G.pin}\nBuka undangan yang dikirim ke email Anda, masuk dengan akun Claude, lalu masukkan PIN ini. Jangan bagikan PIN ke orang lain.`); toast('Pesan disalin'); } catch { toast('Tidak bisa menyalin di perangkat ini.'); } },
  unlink: () => { const {id, ...v} = data.staff.find(x => x.id === G.id); ask('Lepas akun ini?', 'Akun Claude yang lama langsung kehilangan akses. Penjualan yang sudah dicatat tetap ada. Akun baru bisa terhubung dengan PIN yang sama, jadi ganti juga PIN-nya jika karyawannya berganti.', 'Lepas akun', async () => { await putDoc('staff', id, {...v, uid: '', old: [...new Set([...(v.old || []), v.uid])]}); shut(); toast('Akun dilepas'); }); },
  undo: b => { const x = G.x; busy(b, async () => { await putTx({...x, void: Date.now(), vby: x.by, vwhy: 'Diurungkan'}); shut(); toast('Penjualan diurungkan'); }); },
  sform: e => { if (!actL().length) return toast('Tambahkan lokasi dulu di bagian Lokasi.'); const s = data.staff.find(x => x.id === e.dataset.id); open({k: 'staff', id: s?.id || '', f: {name: s?.name || '', loc: s?.loc || '', disc: s?.disc || 0, pin: ''}}); },
  pay: e => { G.f.pay = e.dataset.v; for (const b of e.parentNode.children) b.setAttribute('aria-pressed', b === e); drops(); },
  sdisc: e => { G.f.disc = e.dataset.v ? 1 : 0; draw(); },
  ssave: b => { const f = G.f, id = G.id || (G.nid ||= uid()), nm = f.name.trim(), {id: _, ...o} = data.staff.find(s => s.id === id) || {}; if (!nm) return fail('Nama belum diisi.'); if (!f.loc) return fail('Pilih cabangnya dulu.'); if (data.staff.some(s => s.on && s.id !== id && s.loc === f.loc)) return fail('Cabang ini sudah dipegang karyawan lain.');
    if (f.pin ? !/^\d{6}$/.test(f.pin) : !o.ph) return fail('PIN harus 6 angka.'); if (f.pin && /^(\d)\1+$|^123456$|^654321$/.test(f.pin)) return fail('PIN terlalu mudah ditebak. Pilih angka lain.');
    busy(b, async () => { let ph; if (SA) { ph = '1'; if (f.pin && mode !== 'demo') await SA.setPin(id, f.pin); } else { ph = f.pin ? await hash(f.pin) : o.ph; if (ph === live.pin || data.staff.some(s => s.id !== id && s.ph === ph)) return fail('PIN ini sudah dipakai. Pilih angka lain.'); }
      await putDoc('staff', id, {uid: SA ? id : '', old: [], ...o, name: nm, loc: f.loc, disc: f.disc ? 1 : 0, on: 1, ph}); f.pin ? open({k: 'pin', name: nm, loc: lname(f.loc), pin: f.pin}) : (shut(), toast('Perubahan disimpan')); }); },
  soff: () => { const {id, ...v} = data.staff.find(x => x.id === G.id); ask(`Tutup akses ${esc(v.name)}?`, 'PIN-nya langsung tidak berlaku dan stok cabang hilang dari akunnya. Penjualan yang sudah dicatat tetap ada. Cabut juga undangannya di menu Share.', 'Tutup akses', async () => { await putDoc('staff', id, {...v, on: 0}); shut(); toast('Akses ditutup'); }); },
  pview: e => { const s = data.staff.find(x => x.id === e.dataset.id), mine0 = x => x.t === 'jual' && x.loc === s.loc && !x.void, v = s && viewOf(s, mine0); if (!v) return toast('Cabangnya sudah tidak ada.'); const mine = data.tx.filter(mine0).map(x => ({...x})); pv = {mode, data, loc: S.loc}; S.loc = ''; U.q = U.st = ''; for (const k of FK) U[k] = ''; mode = 'demo'; role = 'staff'; live.view = v; data = staffData(v, mine); index(); paint(true); scrollTo(0, 0); },
  back: () => { shut(); role = 'own'; slot = ''; live.view = null; mode = pv.mode; S.loc = pv.loc; data = pv.data; U.q = U.st = ''; for (const k of FK) U[k] = ''; pv = null; if (mode === 'demo') index(); else { fromLive(); publish(); } paint(true); }, new: e => newTx(e.dataset.v, e.dataset.p),
  tx: e => open({k: 'tx', id: e.dataset.id}), prod: e => open({k: 'prod', id: e.dataset.id}),
  st: e => { U.st = e.dataset.v; U.n = 60; paint(); }, filt: () => { U.fo = !U.fo; const q = $('q')?.value; paint(true); if (q) $('q').value = q; },
  exp: e => { U.open = U.open === e.dataset.id ? '' : e.dataset.id; paint(); const b = document.querySelector(`[data-a=exp][data-id="${CSS.escape(e.dataset.id)}"]`); b?.focus({preventScroll: true}); if (U.open) b?.parentNode.scrollIntoView({block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth'}); },
  theme: e => { LK.t = e.dataset.v; setLook(); for (const b of e.parentNode.children) b.setAttribute('aria-pressed', b === e); drops(); document.querySelectorAll('.ch').forEach(plot); }, look: () => open({k: 'look'}),
  go: e => location.hash = e.dataset.v, low: () => { U.st = 'tipis'; if (!actP().some(p => stat(p) === 'tipis')) U.st = 'habis'; location.hash = 'stok'; },
  rby: e => { U2.by = e.dataset.v; if (U2[U2.by]) U2[U2.by] = ''; U.n = 60; repaint(); }, rm: e => { U2.m = e.dataset.v; paint(); }, rclr: () => { for (const k of RF) U2[k] = ''; U.n = 60; repaint(); },
  rgo: e => { if (U2.by === 'item') return open({k: 'prod', id: e.dataset.id}); U2[U2.by] = e.dataset.v; U2.by = ['brand', 'nm', 'color'].find(k => !U2[k]) || 'item'; U.n = 60; repaint(); },
  clr: () => { for (const k of [...FK, 'st']) U[k] = ''; U.n = 60; paint(true); },
  more: () => { U.n += 60; paint(); },
  chip: e => { const {k, v} = e.dataset; if (k === 'per') { S.per = v; if (v === 'custom' && !S.from) { S.from = iso(add(day0(), -29)); S.to = iso(Date.now()); } keep(); } else U[k] = v; if (k === 'tab') U.q = ''; U.n = 60; repaint(); },
  lnew: e => { G.f.lines.push(line(e.dataset.id, G.f.t, G.f.loc)); G.q = ''; $('f-q').value = ''; $('f-q').placeholder = 'Tambah barang lain'; reLines(); },
  ldel: e => { G.f.lines.splice(+e.dataset.i, 1); reLines(); }, lq: e => { const l = G.f.lines[+e.dataset.i]; l.q = Math.max(G.f.t === 'opname' ? 0 : 1, (+l.q || 0) + +e.dataset.v); $('l-q-' + e.dataset.i).value = l.q; reTot(+e.dataset.i); },
  save: saveTx,
  edit: () => { const x = data.tx.find(y => y.id === G.id); open({k: 'form', id: x.id, edit: 1, q: '', f: {t: x.t, loc: x.loc, to: x.to, lines: x.lines.map(l => ({...l, pr: l.pr || P[l.p]?.price || 0})), disc: x.disc || 0, pay: x.pay || 'Tunai', why: x.why || 'Rusak', cust: x.cust || '', phone: x.phone || '', ref: x.ref || '', note: x.note || '', by: S.by, date: iso(x.at)}}); },
  void: () => { const x = data.tx.find(y => y.id === G.id), m = {}; move(x, -1, m); const bad = Object.keys(m).find(k => m[k] < 0 && (stock[k] || 0) + m[k] < 0); if (bad) { const [p, l] = bad.split('|'); return toast(`Tidak bisa dibatalkan: stok ${P[p]?.name || ''} di ${lname(l)} akan minus.`); }
    ask('Batalkan catatan ini?', 'Stok akan kembali seperti sebelumnya. Catatan tetap terlihat di riwayat dengan tanda dibatalkan.', 'Batalkan catatan', async w => { if (SA && mode === 'live') { await SA.refresh(); const m = {}; move(x, -1, m); const k = Object.keys(m).find(k => m[k] < 0 && (stock[k] || 0) + m[k] < 0); if (k) throw {code: 'data', message: 'Stoknya baru saja berubah. Pembatalan ini akan membuat stok minus.'}; } await putTx({...x, void: Date.now(), vby: S.by, vwhy: w}); toast('Catatan dibatalkan'); }, 1); },
  copy: async () => { const x = data.tx.find(y => y.id === G.id) || G.x, l = L[x.loc]; const s = ['ALDO MOTOR', l?.name, l?.addr, '', `Nota ${nota(x)}`, `${fmt(x.at, {day: 'numeric', month: 'long', year: 'numeric'})} ${jam(x.at)}`, x.cust && 'Pembeli: ' + x.cust, '', ...x.lines.flatMap(i => [i.n, `  ${i.q} x ${rp(i.pr)} = ${rp(i.q * i.pr)}`, i.sn && '  No. rangka: ' + i.sn]), '', x.disc && 'Potongan: ' + rp(x.disc), 'Total: ' + rp(net(x)), 'Bayar: ' + x.pay, '', 'Terima kasih.'].filter(v => v || v === '').filter((v, i, a) => v || a[i - 1]).join('\n'); try { await copyT(s); toast('Nota disalin. Tempel di WhatsApp.'); } catch { toast('Tidak bisa menyalin di perangkat ini.'); } },
  pform: e => { if (!actL().length) return open({k: 'loc', f: {type: 'gudang', name: '', target: 0, addr: ''}, id: ''}), fail('Tambahkan lokasi dulu, supaya stok awal punya tempat.'); const p = P[e.dataset.id]; open({k: 'pf', id: p?.id || '', f: p ? {brand: p.brand || '', nm: nmOf(p), color: p.color || '', code: p.code || '', cat: p.cat, cost: p.cost, price: p.price, min: p.min || 0} : blankP()}); },
  psave: b => { const f = G.f, id = G.id || (G.nid ||= uid()), nm = fullName(f); if (!f.nm.trim()) return fail('Nama barang belum diisi.'); if (!f.price) return fail('Harga jual belum diisi.'); if (data.prods.some(p => p.id !== id && p.name.toLowerCase() === nm.toLowerCase())) return fail('Barang dengan merek, nama, dan warna ini sudah ada.'); const o = P[id], nw = !G.id;
    busy(b, async () => { await putDoc('products', id, {name: nm, brand: f.brand.trim(), nm: f.nm.trim(), color: f.color.trim(), code: f.code.trim(), cat: f.cat, cost: f.cost, ...(o && o.cost !== f.cost ? newCost(o, f.cost) : o?.ch ? {ch: o.ch} : {}), price: f.price, min: f.min, off: o?.off || 0, at: o?.at || Date.now()});
      if (nw && f.init && !data.tx.some(x => x.id === 's' + id)) await putTx({id: 's' + id, t: 'masuk', at: Date.now(), loc: f.iloc, to: '', lines: [{p: id, n: nm, q: f.init, pr: 0, c: f.cost, sn: ''}], disc: 0, pay: '', cust: '', phone: '', ref: '', why: '', note: 'Stok awal', by: S.by, ed: 0, edBy: '', void: 0, vby: '', vwhy: ''});
      if (b.dataset.v) { open({k: 'pf', id: '', f: {...f, color: '', code: '', init: 0}}); toast('Disimpan. Ganti warnanya untuk varian berikutnya.'); } else { shut(); toast(nm + ' disimpan'); } }); },
  poff: () => { const p = P[G.id], {id, ...v} = p; if (p.off) return putDoc('products', id, {...v, off: 0}).then(() => { shut(); toast('Produk aktif lagi'); }, e => fail(emsg(e))); if (sumOf(id)) return fail(`Masih ada ${n0(sumOf(id))} unit. Kosongkan stoknya dulu.`); const u = used('p', id); ask(u ? 'Nonaktifkan produk?' : 'Hapus produk?', u ? 'Produk tidak muncul lagi di pilihan. Riwayatnya tetap tersimpan.' : 'Produk ini belum pernah dipakai dan akan dihapus permanen.', u ? 'Nonaktifkan' : 'Hapus', async () => { u ? await putDoc('products', id, {...v, off: 1}) : await delDoc('products', id); shut(); toast(u ? 'Produk dinonaktifkan' : 'Produk dihapus'); }); },
  lform: e => { const l = L[e.dataset.id]; open({k: 'loc', id: l?.id || '', f: l ? {type: l.type, name: l.name, target: l.target || 0, addr: l.addr || ''} : {type: data.locs.length ? 'toko' : 'gudang', name: '', target: 0, addr: ''}}); },
  ltype: e => { G.f.type = e.dataset.v; draw(); },
  lsave: b => { const f = G.f, id = G.id || (G.nid ||= uid()), nm = f.name.trim(), o = L[id]; if (!nm) return fail('Nama lokasi belum diisi.'); if (data.locs.some(l => l.id !== id && l.name.toLowerCase() === nm.toLowerCase())) return fail('Lokasi dengan nama ini sudah ada.');
    busy(b, async () => { await putDoc('locations', id, {name: nm, type: f.type, target: f.type === 'toko' ? f.target : 0, addr: f.addr.trim(), off: o?.off || 0, at: o?.at || Date.now()}); toast(nm + ' disimpan'); b.dataset.v ? open({k: 'loc', id: '', f: {type: 'toko', name: '', target: 0, addr: ''}}) : shut(); }); },
  loff: () => { const l = L[G.id], {id, ...v} = l, n = data.prods.reduce((s, p) => s + at(p.id, id), 0); if (l.off) return putDoc('locations', id, {...v, off: 0}).then(() => { shut(); toast('Lokasi aktif lagi'); }, e => fail(emsg(e))); const sf = data.staff.find(s => s.on && s.loc === id); if (sf) return fail(`Masih dipegang ${sf.name}. Pindahkan karyawannya dulu.`); if (n) return fail(`Masih ada ${n0(n)} unit di lokasi ini. Pindahkan dulu.`); const u = used('l', id); ask(u ? 'Nonaktifkan lokasi?' : 'Hapus lokasi?', u ? 'Lokasi tidak muncul lagi di pilihan. Riwayatnya tetap tersimpan.' : 'Lokasi ini belum pernah dipakai dan akan dihapus permanen.', u ? 'Nonaktifkan' : 'Hapus', async () => { u ? await putDoc('locations', id, {...v, off: 1}) : await delDoc('locations', id); shut(); toast(u ? 'Lokasi dinonaktifkan' : 'Lokasi dihapus'); }); },
  import: () => open({k: 'imp', id: uid(), f: {txt: '', iloc: blankP().iloc}}),
  impsave: b => { const {ok} = parseImp(), iloc = G.f.iloc; if (!ok.length) return fail('Belum ada baris yang bisa disimpan. Periksa urutan kolomnya.');
    busy(b, async () => { const ls = []; let i = 0; for (const {q, ...p} of ok) { const id = uid() + i; b.textContent = `Menyimpan ${++i} dari ${ok.length}`; await putDoc('products', id, {...p, off: 0, at: Date.now()}); const tx = q && {id: 's' + id, t: 'masuk', at: Date.now(), loc: iloc, to: '', lines: [{p: id, n: p.name, q, pr: 0, c: p.cost, sn: ''}], disc: 0, pay: '', cust: '', phone: '', ref: '', why: '', note: 'Stok awal', by: S.by, ed: 0, edBy: '', void: 0, vby: '', vwhy: ''}; if (tx) await putTx(tx); ls.push(id); } shut(); toast(ls.length + ' produk disimpan'); }); },
  demo: () => { mode = 'demo'; S.loc = ''; for (const k of [...FK, 'st']) U[k] = ''; data = sample(); index(); shut(); location.hash === '#beranda' || !location.hash ? route() : location.hash = 'beranda'; },
  real: () => { S.loc = ''; for (const k of [...FK, 'st']) U[k] = ''; mode = !db ? 'off' : need.every(k => live.got[k]) ? 'live' : 'load'; fromLive(); route(); publish(); },
  xls: e => xls(e.dataset.v, e)
};
function reLines() { $('f-lines').innerHTML = fLines(); $('f-res').innerHTML = fFind(); $('f-tot').innerHTML = fTot(); $('err').hidden = true; }
function reTot(i) { $('f-tot').innerHTML = fTot(); $('err').hidden = true; const d = $('df-' + i); if (d) { const l = G.f.lines[i]; d.textContent = dfTxt(l.q - free(l.p, G.f.loc)); } }

/* ---------- cadangan di HP pemilik ----------
   Otomatis: satu salinan per hari di penyimpanan browser HP ini, 14 hari terakhir, hanya jika dinyalakan di HP tersebut.
   File    : .json yang diunduh, bisa dipulihkan di HP mana pun dengan PIN pemilik.
   PIN tidak ikut dicadangkan. */
const B = {list: [], on: false, file: 0, err: '', busy: false, ver: -1};
const bkey = () => 'aldo.cad.' + SA.src;
const bset = () => { try { localStorage.setItem(bkey(), JSON.stringify({on: B.on, file: B.file})); } catch {} };
const idb = (() => { let d; return () => d ||= new Promise((ok, no) => { const q = indexedDB.open('aldo-cadangan', 1); q.onupgradeneeded = () => { q.result.createObjectStore('m', {keyPath: 'id'}); q.result.createObjectStore('d'); }; q.onsuccess = () => ok(q.result); q.onerror = () => { d = null; no(q.error); }; }); })();
const idbDo = async (mode, fn) => { const t = (await idb()).transaction(['m', 'd'], mode); return new Promise((ok, no) => { const q = fn(t.objectStore('m'), t.objectStore('d')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
const bcount = o => { const c = {p: 0, l: 0, t: 0}; for (const p in o) p.startsWith('products/') ? c.p++ : p.startsWith('locations/') ? c.l++ : p.startsWith('staff/') || (c.t += Object.keys(o[p].items || {}).length); return c; };
const bsize = n => n > 1e6 ? d1(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
async function bload() { if (!SA) return; try { Object.assign(B, {on: false, file: 0}, JSON.parse(localStorage.getItem(bkey()) || '{}')); } catch {} try { B.list = (await idbDo('readonly', m => m.getAll())).filter(x => x.src === SA.src).sort((a, b) => b.at - a.at); B.err = ''; } catch { B.list = []; B.err = 'Browser ini tidak mengizinkan penyimpanan cadangan. Gunakan Simpan file cadangan.'; } }
async function bsave(kind) {
  const ver0 = SA.ver, docs = await SA.dump(), at = Date.now(), body = JSON.stringify({app: 'aldo-motor', v: 1, at, src: SA.src, docs}), id = SA.src + '|' + (kind === 'auto' ? iso(at) : kind + at);
  await idbDo('readwrite', (m, d) => { m.put({id, at, kind, src: SA.src, n: bcount(docs), size: body.length}); d.put(body, id); }); B.ver = Math.max(ver0, SA.ver); await bload();
  for (const [k, max] of [['auto', 14], ['aman', 3]]) for (const x of B.list.filter(x => x.kind === k).slice(max)) await idbDo('readwrite', (m, d) => { m.delete(x.id); d.delete(x.id); });
  await bload(); return body;
}
async function bauto() {
  if (!SA || !B.on || B.busy || role !== 'own' || acct !== 'own' || mode !== 'live' || pv || K.on) return;
  const last = B.list.find(x => x.kind === 'auto'); if (last && iso(last.at) === iso(Date.now()) && (B.ver === SA.ver || Date.now() - last.at < 3e5)) return;
  B.busy = true; try { await bsave('auto'); if (page === 'kelola' && U.tab === 'data') paint(); } catch {} B.busy = false;
}
const bdue = () => SA && !SA.trial && role === 'own' && mode === 'live' && !pv && B.on && data.tx.length && Date.now() - B.file > 7 * 864e5;
const bname = at => `Aldo Motor cadangan ${iso(at)} ${jam(at)}.json`;
const canon = v => v && typeof v === 'object' ? Array.isArray(v) ? '[' + v.map(canon) + ']' : '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])) + '}' : JSON.stringify(v ?? null);
/* rencana pemulihan. exact=false: hanya menambah yang hilang. exact=true: disamakan dengan cadangan.
   Akses karyawan tidak pernah dikembalikan ke keadaan lama; karyawan yang hilang ditambahkan tanpa PIN. */
function bplan(cur, bak, exact) {
  const ops = [], s = {add: 0, chg: 0, del: 0}, have = new Set(); for (const p in cur) for (const id in cur[p].items || {}) have.add(id);
  for (const p in bak) { const b = bak[p], c = cur[p];
    if (p.startsWith('staff/')) { if (!c) { ops.push(['set', p, {...b, ph: ''}]); s.add++; } continue; }
    if (!/^(log|sales)\//.test(p)) { if (!c) { ops.push(['set', p, b]); s.add++; } else if (exact && canon(c) !== canon(b)) { ops.push(['set', p, b]); s.chg++; } continue; }
    const bi = b.items || {}, ci = c?.items || {}, miss = Object.keys(bi).filter(i => !(i in ci) && (exact || !have.has(i))), diff = exact ? Object.keys(bi).filter(i => i in ci && canon(bi[i]) !== canon(ci[i])) : [], extra = exact ? Object.keys(ci).filter(i => !(i in bi)) : [];
    s.add += miss.length; s.chg += diff.length; s.del += extra.length;
    if (exact ? miss.length + diff.length + extra.length : miss.length) ops.push(exact ? ['set', p, b] : [c ? 'update' : 'set', p, {items: Object.fromEntries(miss.map(i => [i, bi[i]]))}]);
  }
  if (exact) for (const p in cur) if (!(p in bak) && !p.startsWith('staff/')) { ops.push(['delete', p]); s.del += /^(log|sales)\//.test(p) ? Object.keys(cur[p].items || {}).length : 1; }
  return {ops, s};
}
function bparse(t) {
  let j; try { j = JSON.parse(t); } catch { throw Error('File ini bukan cadangan Aldo Motor.'); }
  if (j?.app !== 'aldo-motor' || !j.docs || typeof j.docs !== 'object') throw Error('File ini bukan cadangan Aldo Motor.');
  if (j.v !== 1) throw Error('Cadangan ini dibuat oleh versi aplikasi yang lebih baru.');
  if (j.src === 'coba' && !SA.trial) throw Error('Ini cadangan dari mode coba, tidak bisa dimasukkan ke data asli.');
  for (const p in j.docs) if (!/^(locations|products|staff|log)\/[\w-]{1,80}$|^sales\/[\w-]{1,60}\/log\/[\w-]{1,80}$/.test(p) || !j.docs[p] || typeof j.docs[p] !== 'object' || Array.isArray(j.docs[p])) throw Error('Isi cadangan rusak, tidak ada yang diubah.');
  return j;
}
async function bopen(body) { const j = bparse(body), cur = await SA.dump(); BR = {j, a: bplan(cur, j.docs, false), b: bplan(cur, j.docs, true)}; open({k: 'rest', x: false}); }
let BR = null;
async function brun(b) {
  const exact = G.x, back = b.textContent; if (b.disabled) return; b.disabled = true; dlg.querySelectorAll('[data-a=rx],[data-a=shut]').forEach(e => e.disabled = true);
  try {
    b.textContent = 'Menyiapkan…'; try { await bsave('aman'); } catch (e) { if (exact || e?.code) throw e; }
    const {ops} = bplan(await SA.dump(), BR.j.docs, exact); let i = 0;
    for (const [op, p, d] of ops) { b.textContent = `Memulihkan ${++i} dari ${ops.length}`; await tryW(() => SA.write(op, p, d)); }
    await SA.refresh(); shut(); toast('Data berhasil dipulihkan'); await bload(); paint(true);
  } catch (e) { if (G?.k === 'rest') { b.disabled = false; b.textContent = back; dlg.querySelectorAll('[data-a=rx],[data-a=shut]').forEach(x => x.disabled = false); fail('Pemulihan belum selesai. Cek internet lalu tekan Pulihkan lagi, aman diulang.'); } }
}
const bcard = () => { const x = B.list[0], k = {auto: 'Otomatis', man: 'Manual', aman: 'Sebelum pemulihan'};
  return `<section class="card stack0"><div><h2>Cadangan di HP ini</h2><p class="sub" style="margin-top:8px">Berisi semua produk, stok, penjualan, dan data pembeli. Simpan hanya di HP Anda sendiri.</p></div>
  <label class="tg"><span>Cadangkan otomatis setiap hari<span class="sub" style="display:block">${B.on ? x ? 'Terakhir ' + dm(x.at) + ' ' + jam(x.at) : 'Menyiapkan cadangan pertama' : 'Nyalakan hanya di HP pemilik'}</span></span><input type="checkbox" role="switch" id="b-auto" ${B.on ? 'checked' : ''} ${B.err ? 'disabled' : ''}></label>${B.err ? `<p class="err">${B.err}</p>` : ''}
  <div class="bb"><button class="btn p" data-a="bfile">${ic('down')}Simpan file cadangan</button><button class="btn" data-a="bpick">Pulihkan dari file</button></div><input type="file" id="b-file" accept=".json,application/json" hidden>
  <p class="sub">${B.file ? 'File terakhir disimpan ' + dm(B.file) + ' ' + jam(B.file) + '.' : 'Belum pernah menyimpan file.'} File masuk ke folder Download dan tetap ada walau aplikasi atau data browser dihapus.</p></section>
  ${B.list.length ? `<section class="card"><div class="hd"><h2>Cadangan tersimpan</h2></div>${B.list.map(x => `<button class="row" data-a="bsee" data-id="${esc(x.id)}"><span class="m"><span class="t">${full(x.at)}</span><span class="sub" style="display:block">${k[x.kind] || ''}, ${jam(x.at)}, ${n0(x.n.t)} catatan, ${bsize(x.size)}</span></span>${ic('go')}</button>`).join('')}</section>` : ''}`; };

/* ---------- Excel ---------- */
const four = p => ['brand', 'nm', 'color'].map(k => F[k].get(p));
async function xls(k, b) {
  const tm = t => fmt(t, {day: '2-digit', month: '2-digit', year: 'numeric'}) + ' ' + jam(t), W = {}, r = range(), t = b.innerHTML; b.disabled = true;
  const hist = xs => [['Nomor', 'Waktu', 'Jenis', 'Lokasi', 'Ke', 'Barang', 'Merek', 'Nama', 'Warna', 'Nomor rangka', 'Unit', 'Harga', 'Modal', 'Potongan nota', 'Cara bayar', 'Pembeli', 'Nomor HP', 'Supplier / alasan', 'Petugas', 'Catatan', 'Status'], ...xs.flatMap(x => x.lines.map((l, i) => [nota(x), tm(x.at), T[x.t].n, lname(x.loc), x.to ? lname(x.to) : '', P[l.p]?.name || l.n, ...four(P[l.p]), l.sn || '', l.q, l.pr, l.c, i ? 0 : x.disc || 0, x.pay || '', x.cust || '', x.phone || '', x.ref || x.why || '', x.by || '', x.note || '', x.void ? 'Dibatalkan' : '']))];
  if (k === 'stok' || k === 'semua') W.Stok = [['Merek', 'Nama', 'Warna', 'Jenis', 'Kode', ...data.locs.map(l => l.name), 'Total', 'Harga modal', 'Harga jual', 'Nilai modal'], ...data.prods.map(p => [...four(p), p.cat, p.code || '', ...data.locs.map(l => at(p.id, l.id)), sumOf(p.id), p.cost, p.price, sumOf(p.id) * p.cost])];
  if (k === 'riwayat') W.Riwayat = hist(histo()); if (k === 'semua') W.Riwayat = hist(data.tx);
  if (k === 'peringkat') { const {t, rows} = ranking(r.a, r.b), lab = RK.find(x => x[0] === U2.by)[1], R = Math.round; W.Peringkat = [['Peringkat penjualan per ' + lab.toLowerCase()], ['Periode', r.txt], ['Lokasi', S.loc ? lname(S.loc) : 'Semua toko'], ['Saringan', RF.filter(k => U2[k]).map(k => F[k].n + ': ' + U2[k]).join(', ') || 'Tidak ada'], [], ['Peringkat', lab, 'Unit', 'Omzet', 'Laba kotor', 'Bagian unit (%)', 'Bagian omzet (%)'], ...rows.map((o, i) => [o.k ? i + 1 : '', o.k || 'Belum diisi', o.unit, R(o.omzet), R(o.laba), R(o.unit / (t.unit || 1) * 1000) / 10, R(o.omzet / (t.omzet || 1) * 1000) / 10])]; }
  if (k === 'laporan') { const xs = sales(r.a, r.b), s = sum(xs), R = Math.round; W.Ringkasan = [['Laporan penjualan Aldo Motor'], ['Periode', r.txt], ['Lokasi', S.loc ? lname(S.loc) : 'Semua toko'], [], ['Omzet', s.omzet], ['Laba kotor', s.laba], ['Unit terjual', s.unit], ['Transaksi', s.n]]; W['Per tanggal'] = [['Periode', 'Unit', 'Omzet'], ...series(xs, r.a, r.b).map(o => [o.f, o.u, o.v])]; W['Per toko'] = [['Toko', 'Transaksi', 'Unit', 'Omzet', 'Laba kotor'], ...[...group(xs, x => x.loc)].map(([l, v]) => { const q = sum(v); return [lname(l), q.n, q.unit, q.omzet, q.laba]; })]; W['Per barang'] = [['Barang', 'Merek', 'Nama', 'Warna', 'Unit', 'Omzet', 'Laba kotor'], ...byProd(xs).map(o => [o.name, ...four(P[o.p]), o.unit, R(o.omzet), R(o.laba)])]; W.Penjualan = hist(xs); }
  try {
    if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = SA && !SA.trialOnly ? 'xlsx.full.min.js' : 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const wb = XLSX.utils.book_new(); for (const [n, a] of Object.entries(W)) { const ws = XLSX.utils.aoa_to_sheet(a); ws['!cols'] = (a.reduce((x, q) => q.length > x.length ? q : x, a[0])).map((_, i) => ({wch: Math.min(38, Math.max(10, ...a.slice(0, 200).map(q => String(q[i] ?? '').length + 2)))})); XLSX.utils.book_append_sheet(wb, ws, n); }
    await dl.save({filename: `Aldo Motor ${k} ${iso(Date.now())}.xlsx`, data: XLSX.write(wb, {bookType: 'xlsx', type: 'array'})}); toast('File Excel disimpan');
  } catch (e) { if (e?.code !== 'declined') toast(e?.code === 'host_unavailable' ? 'Buka aplikasi ini di browser untuk mengunduh file.' : 'File belum bisa dibuat. Coba lagi.'); }
  if (b.isConnected) { b.disabled = false; b.innerHTML = t; }
}

/* ---------- data contoh, hanya di memori ---------- */
function sample() {
  let z = 7; const R = () => (z = z * 16807 % 2147483647) / 2147483647, pick = a => a[Math.floor(R() * a.length)], t0 = day0();
  const locs = [['g', 'Gudang Pusat', 'gudang', 0], ['a', 'Toko Cabang 1', 'toko', 320e6], ['b', 'Toko Cabang 2', 'toko', 260e6], ['c', 'Toko Cabang 3', 'toko', 180e6]].map(([id, name, type, target], i) => ({id, name, type, target, at: i}));
  const prods = [['Merek A', 'Lipat', '48V', 'Hitam', 0, 3.4, 4.5, 6], ['Merek A', 'Lipat', '48V', 'Merah', 0, 3.4, 4.5, 6], ['Merek B', 'Roda Tiga', '60V', 'Biru', 0, 7.6, 9.8, 3], ['Merek B', 'Anak', '36V', 'Pink', 0, 2.1, 2.9, 4], ['Merek A', 'City', '60V', 'Putih', 1, 11.8, 14.9, 3], ['Merek C', 'Retro', '72V', 'Hijau', 1, 15.6, 19.5, 3], ['Merek C', 'Kargo', '72V', 'Hitam', 1, 17.2, 21.9, 2], ['Merek D', 'Baterai', '48V 12Ah', '', 2, .95, 1.35, 8], ['Merek D', 'Baterai', '60V 20Ah', '', 2, 1.75, 2.4, 6], ['Merek D', 'Charger', '48V', '', 2, .14, .225, 8], ['', 'Ban luar', '14 inci', '', 3, .095, .16, 10], ['', 'Kampas rem', '', '', 3, .028, .055, 12], ['', 'Helm', '', 'Hitam', 4, .11, .185, 8], ['', 'Jas hujan', '', 'Biru', 4, .075, .13, 6]].map(([brand, nm, type, color, c, cost, price, min], i) => ({id: 'p' + i, name: fullName({brand, nm, type, color}), brand, nm, type, color, cat: CATS[c], code: ['SL', 'ML', 'BT', 'SP', 'AK'][c] + String(i + 1).padStart(3, 0), cost: Math.round(cost * 1e6), price: Math.round(price * 1e6), min, at: i}));
  const tx = [], st = {}, mk = (t, d, h, o) => { const x = {id: 'd' + tx.length.toString(36).padStart(5, 'x'), t, at: +add(t0, -d) + h * 36e5 + Math.floor(R() * 50) * 6e4, to: '', disc: 0, by: 'Admin gudang', note: '', ...o}; if (x.at > Date.now()) return; tx.push(x); move(x, 1, st); }, ln = (p, q) => ({p: p.id, n: p.name, q, pr: p.price, c: p.cost, sn: ''}), have = (p, l) => st[p.id + '|' + l] || 0;
  const wt = [8, 9, 3, 5, 6, 4, 2, 7, 4, 5, 7, 6, 6, 1], bag = prods.flatMap((p, i) => Array(wt[i]).fill(p)), staff = {a: ['Rina'], b: ['Yoga'], c: ['Putri']}, names = ['Bu Sari', 'Pak Hadi', 'Mas Bayu', 'Bu Wulan', 'Pak Joko', ''];
  mk('masuk', 92, 8, {loc: 'g', ref: 'Stok awal', lines: prods.map(p => ln(p, p.price > 2e6 ? 26 : 40))});
  for (let d = 91; d >= 0; d--) {
    if (d % 7 === 0) for (const l of ['a', 'b', 'c']) { const xs = prods.filter(p => have(p, l) < 5 && have(p, 'g') > 3).map(p => ln(p, Math.min(6, have(p, 'g') - 2))); if (xs.length) mk('pindah', d, 8, {loc: 'g', to: l, lines: xs}); }
    if (d % 21 === 10 && d > 5) { const xs = prods.filter((p, i) => have(p, 'g') < 12 && i !== 13).map(p => ln(p, 24)); if (xs.length) mk('masuk', d, 9, {loc: 'g', ref: 'Supplier contoh', lines: xs}); }
    if (d === 40) mk('keluar', d, 14, {loc: 'g', why: 'Rusak', note: 'Bodi retak saat pengiriman', lines: [ln(prods[3], 1)]});
    const wk = [0, 6].includes(add(t0, -d).getDay()) ? 1.6 : 1;
    for (const [l, m] of [['a', 2.3], ['b', 1.8], ['c', 1.15]]) for (let i = Math.floor(R() * m * 1.7 * wk + (92 - d) / 160); i > 0; i--) { const a = pick(bag), b = R() < .3 ? prods[12] : null, xs = [a, b !== a ? b : null].filter(p => p && have(p, l) > 0 && !(p === prods[13] && d < 45)); if (xs.length) mk('jual', d, 9 + R() * 8, {loc: l, lines: xs.map(p => ln(p, 1)), disc: xs[0].price > 4e6 && R() < .35 ? 1e5 : 0, pay: pick(xs[0].price > 9e6 ? ['Kredit / leasing', 'Transfer', 'Tunai'] : ['Tunai', 'QRIS', 'Transfer']), cust: pick(names), by: pick(staff[l])}); }
  }
  return {locs, prods, tx, join: [], staff: [['u1', 'Rina', 'a', 0], ['u2', 'Yoga', 'b', 1], ['u3', 'Putri', 'c', 0]].map(([id, name, loc, disc]) => ({id, name, loc, disc, on: 1, ph: 'x' + id, uid: id === 'u3' ? '' : id, old: []}))};
}

/* ---------- peristiwa ---------- */
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { actions[b.dataset.a]?.(b); } else if (e.target === dlg && G?.k !== 'form' && !G?.f) shut(); });
let qT; document.addEventListener('input', e => {
  const t = e.target, m = t.dataset.m;
  if (t.id === 'q') { U.q = t.value; U.n = 60; clearTimeout(qT); qT = setTimeout(() => paint(), 160); return; }
  if (t.id === 'f-q') { G.q = t.value; $('f-res').innerHTML = fFind(); return; }
  if (!m || !G?.f) return;
  if ('money' in t.dataset) { const v = dig(t.value); t.value = t.value.replace(/\D/g, '') ? n0(v) : ''; put(v); } else put(m === 'q' ? dig(t.value) : t.value);
  function put(v) { if (t.dataset.i) { G.f.lines[+t.dataset.i][m] = v; reTot(+t.dataset.i); } else { G.f[m] = v; if (m === 'disc') $('f-tot').innerHTML = fTot(); if (G.k === 'pf' && (m === 'cost' || m === 'price')) $('mg').textContent = margin(); if (m === 'txt') $('imp').textContent = impTxt(); if (G.k === 'pf' && $('fn')) $('fn').innerHTML = fnTxt(); } if ($('err')) $('err').hidden = true; }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.r) { U2[t.dataset.r] = t.value; U.n = 60; repaint(); $(t.id)?.focus({preventScroll: true}); return; }
  if (t.dataset.u) { U[t.dataset.u] = t.value; U.n = 60; paint(true); $(t.id)?.focus({preventScroll: true}); return; }
  if (t.id === 'loc') { S.loc = t.value; keep(); U.n = 60; paint(); }
  if (t.id === 'l-r') { LK.r = t.checked; setLook(); return; }
  if (t.id === 'b-auto') { B.on = t.checked; bset(); if (B.on) { navigator.storage?.persist?.().catch(() => {}); B.ver = -1; bauto(); } paint(); return; }
  if (t.id === 'b-file' && t.files[0]) { const f = t.files[0]; t.value = ''; (f.size > 1e8 ? Promise.reject(Error('File terlalu besar.')) : f.text()).then(bopen).catch(e => toast(e?.code === 'unavailable' ? 'Belum tersambung. Cek internet lalu coba lagi.' : e.message)); return; }
  if (t.id === 'from' || t.id === 'to') { S[t.id] = t.value; keep(); paint(); }
  if (G?.k === 'form' && t.id === 'f-loc') { if (G.f.to === G.f.loc) G.f.to = locOpts(G.f.loc)[0]?.[0] || ''; if (G.f.t === 'opname') G.f.lines.forEach(l => l.q = free(l.p, G.f.loc)); draw(); }
});
document.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.target.id === 'f-q') { e.preventDefault(); $('f-res').querySelector('button')?.click(); } else if (e.target.matches('#dlg input')) { e.preventDefault(); e.target.blur(); } });
document.addEventListener('toggle', e => { if (e.target.id === 'f-od' && G) G.od = e.target.open; }, true);
const gulir = () => document.body.classList.toggle('gulir', scrollY > 12); addEventListener('scroll', gulir, {passive: true});
addEventListener('hashchange', route);
let wide = innerWidth >= 1100, mid = innerWidth >= 960; addEventListener('resize', () => { const w = innerWidth >= 1100, m = innerWidth >= 960; if (w !== wide || m !== mid) { wide = w; mid = m; paint(true); } });

/* ---------- menu dropdown ----------
   <select> tetap jadi sumber nilainya (keyboard, pembaca layar, event change), menunya digambar sendiri supaya bisa beranimasi. */
let MN = null, mnD = null;
const selAt = e => { if (e.target.closest?.('.mn')) return null; if (e.target.matches?.('select')) return e.target; for (const q of e.target.querySelectorAll?.(':scope select') || []) { const b = q.getBoundingClientRect(); if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) return q; } return null; };
function menu(q) {
  if (q.disabled) return; if (MN) MN.el.hidePopover(); const el = document.createElement('div'), b = q.getBoundingClientRect(), vh = innerHeight, vw = innerWidth, below = vh - b.bottom - 16, up = below < 240 && b.top > below, mh = Math.min(384, Math.max(120, (up ? b.top : vh - b.bottom) - 24)), w = Math.min(vw - 32, Math.max(b.width, 208));
  let n = 0; const op = o => `<button type="button" role="option" class="mo" data-x="${o.index}" aria-selected="${o.selected}" style="--i:${Math.min(n++, 10)}" tabindex="-1"><span>${esc(!o.value && q.closest('.fl') ? 'Semua ' + o.text.toLowerCase() : o.text)}</span>${o.selected ? '<svg class="i" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>' : ''}</button>`;
  el.className = 'mn' + (up ? ' up' : ''); el.popover = 'auto'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', q.getAttribute('aria-label') || q.closest('label')?.firstChild?.textContent?.trim() || 'Pilihan');
  el.innerHTML = [...q.children].map(c => c.tagName === 'OPTGROUP' ? `<div class="mg">${esc(c.label)}</div>${[...c.children].map(op).join('')}` : op(c)).join('');
  el.style.cssText = `left:${Math.max(16, Math.min(b.left, vw - w - 16))}px;width:${w}px;max-height:${mh}px;${up ? `bottom:${vh - b.top + 8}px` : `top:${b.bottom + 8}px`}`;
  (q.closest('dialog') || document.body).append(el); MN = {el, q}; q.classList.add('open');
  el.addEventListener('toggle', e => { if (e.newState === 'closed') { q.classList.remove('open'); if (MN?.el === el) MN = null; setTimeout(() => el.remove(), 260); } });
  const pick = x => { el.hidePopover(); if (!q.isConnected && q.id) q = $(q.id) || q; q.focus({preventScroll: true}); if (q.selectedIndex !== x) { q.selectedIndex = x; for (const t of ['input', 'change']) q.dispatchEvent(new Event(t, {bubbles: true})); } };
  el.addEventListener('click', e => { const o = e.target.closest('.mo'); if (o) pick(+o.dataset.x); });
  el.addEventListener('keydown', e => { const os = [...el.querySelectorAll('.mo')], i = os.indexOf(document.activeElement), to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: os.length - 1}[e.key];
    if (to !== undefined) { e.preventDefault(); os[Math.max(0, Math.min(os.length - 1, to))].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); el.hidePopover(); q.focus({preventScroll: true}); } else if (e.key.length === 1 && e.key !== ' ') { const k = e.key.toLowerCase(), a = [...os.slice(i + 1), ...os.slice(0, i + 1)].find(o => o.textContent.trim().toLowerCase().startsWith(k)); a?.focus(); } });
  el.showPopover(); const cur = el.querySelector('[aria-selected=true]') || el.querySelector('.mo'); cur?.focus({preventScroll: true}); if (cur) el.scrollTop = cur.offsetTop - mh / 2 + 24;
}
document.addEventListener('click', e => { const q = selAt(e); if (!q) return; e.preventDefault(); if (mnD === q) { mnD = null; MN?.el.hidePopover(); } else menu(q); }, true);
// ketukan pada select yang menunya sedang terbuka berarti menutup
document.addEventListener('pointerdown', e => { mnD = MN && selAt(e) === MN.q ? MN.q : null; }, true);
document.addEventListener('mousedown', e => { if (e.target.matches?.('select')) e.preventDefault(); }, true);
document.addEventListener('keydown', e => { if (e.target.matches?.('select') && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); menu(e.target); } }, true);
addEventListener('resize', () => MN?.el.hidePopover()); addEventListener('scroll', e => { if (MN && !MN.el.contains(e.target)) MN.el.hidePopover(); }, true);

/* ---------- mulai ---------- */
async function start(h) {
  route();
  const hot = window.claude?.hot; hot?.snapshot(() => ({demo: mode === 'demo' && !pv, G: G?.f && G.k !== 'staff' ? G : null}));
  if (SA) return startSA();
  if (!cl?.use) { mode = 'off'; paint(true); return; }
  pend = h;
  cl.use('downloads').then(d => { dl = d; if (d && mode !== 'load') paint(true); });
  const t = setTimeout(() => { slow = true; paint(); }, 10000);
  const [d, u] = await Promise.all([cl.use('db'), cl.use('user')]); db = d; clearTimeout(t); slow = false;
  me = (await u?.id()) || ''; acct = await u?.isOwner() ? 'own' : me ? 'staff' : 'none';
  if (acct === 'none') { role = 'none'; return paint(true); }
  if (!db) { if (mode !== 'demo') { mode = 'off'; paint(true); } return; }
  lock(); listen();
}
const hot = window.claude?.hot;
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
