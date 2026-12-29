const VERSION = '29.12. · 2';
const USERS = { aurora: 'Aurora', vivica: 'Vivica' };
const RAWG = 'https://api.rawg.io/api';

// Quellen. ids = Shops bei RAWG, by = Erkennung über Entwickler/Publisher (für Launcher ohne eigenen Shop-Eintrag, nur PC)
const SOURCES = {
  steam:    { name: 'Steam', ids: [1] },
  epic:     { name: 'Epic Games', ids: [11] },
  rockstar: { name: 'Rockstar Games', by: /^rockstar/i },
  gog:      { name: 'GOG', ids: [5] },
  ea:       { name: 'EA', by: /^(electronic arts|ea\b)/i },
  xbox:     { name: 'Xbox', ids: [2, 7] },
  ps:       { name: 'PlayStation', ids: [3] },
  nintendo: { name: 'Nintendo', ids: [6] },
  itch:     { name: 'itch.io', ids: [9] },
  bnet:     { name: 'Battle.net', by: /^blizzard/i },
  ubi:      { name: 'Ubisoft', by: /^ubisoft/i },
  riot:     { name: 'Riot Client', by: /^riot games/i }
};
const STORE_IDS = Object.values(SOURCES).flatMap(s => s.ids || []);
const MAKERS = 'rockstar-games,electronic-arts,ubisoft,ubisoft-entertainment,blizzard-entertainment,riot-games';

const TABS = {
  play:   { name: 'Play-List', has: e => e.state === 'play' },
  played: { name: 'Played-List', has: e => e.state === 'played' },
  replay: { name: 'Replayable', has: e => e.state === 'played' && e.replay },
  full:   { name: '100%playable', has: e => e.state === 'played' && e.full }
};

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

/* items/<id> = { title, rawgId, year, dev, genres[], sources[], playtime, image,
     u: { aurora: { state: 'play'|'played', at, rating, replay, full, recBy, seen }, vivica: {…} },
     declined: { vivica: true } } */
let items = {};
let me = localStorage.getItem('gamelist-user');
let who = null;             // wessen Listen gerade zu sehen sind
let tab = 'play';
let db = null, root = null;
let sheet = null;           // { id, draft, edit }
let rawgKey = window.RAWG_KEY || '';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const otherOf = u => u === 'aurora' ? 'vivica' : 'aurora';
const other = () => otherOf(me);
const entry = (it, u) => it?.u?.[u] || null;
const hours = h => h ? `ca. ${h} Std.` : '';
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const safeImg = u => /^https:\/\/media\.rawg\.io\//.test(u || '') ? u : '';
const small = u => safeImg(u).replace('/media/games/', '/media/crop/600/400/games/').replace('/media/screenshots/', '/media/crop/600/400/screenshots/');

/* ---------- Anmeldung ---------- */
const PIN_HASH = '0f2cb44170f42cc966535f392a10dcd4499426df69dc476f1bf36609f7fa8c1e';   // eigene vierstellige PIN
const MOVIE_HASH = '138c0d83ca87eed6437518b1a81ef97e2a74feed4a455f6276b62bb07e240079';   // Gerät ist schon bei Movielist angemeldet
async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const pinOk = () => localStorage.getItem('gamelist-pin') === PIN_HASH || localStorage.getItem('movielist-pin') === MOVIE_HASH;
function showWho() { $('#pinBox').classList.add('hidden'); $('#whoBox').classList.remove('hidden'); }
$('#pin').oninput = async () => {
  const v = $('#pin').value.replace(/\D/g, '');
  $('#pin').value = v; $('#pinErr').textContent = '';
  if (v.length < 4) return;
  if (await sha256(v) === PIN_HASH) { localStorage.setItem('gamelist-pin', PIN_HASH); showWho(); }
  else { $('#pinErr').textContent = 'Falsche PIN'; $('#pin').value = ''; }
};
document.querySelectorAll('#whoBox button').forEach(b => b.onclick = () => setUser(b.dataset.user));
$('#switch').onclick = () => {
  localStorage.removeItem('gamelist-user'); closeSheet();
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  window.scrollTo(0, 0);
};
function setUser(u) {
  me = who = u; tab = 'play';
  localStorage.setItem('gamelist-user', u);
  document.body.classList.toggle('vivica', u === 'vivica');
  $('#switch').textContent = USERS[u] + ' ⇄';
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  render(); window.scrollTo(0, 0);
}

/* ---------- Datenbank ---------- */
const fail = () => toast('Konnte nicht gespeichert werden');
function connect() {
  if (!window.FIREBASE_CONFIG?.databaseURL || !window.firebase) return;
  firebase.initializeApp(FIREBASE_CONFIG);
  root = firebase.database().ref(window.DB_PATH || 'gamelist');
  db = root.child('items');
  db.on('value', snap => {
    items = snap.val() || {};
    render();
    if (sheet && !sheet.edit) {
      if (items[sheet.id]) { sheet.draft = null; drawSheet(); }
      else if (!sheet.draft) closeSheet();
    }
  });
  root.child('meta/rawgKey').on('value', s => { if (s.val()) rawgKey = s.val(); });
}
// Änderung an einem Spiel. Ein neues Spiel aus der Suche wird erst hier wirklich angelegt.
function commit(id, draft, patch) {
  const base = items[id] ? {} : { ...draft, addedBy: me, addedAt: Date.now() };
  return db.child(id).update({ ...base, ...patch }).catch(fail);
}
// Eintrag einer Person löschen. Steht das Spiel danach bei niemandem mehr, verschwindet es ganz.
function dropEntry(id, u) {
  const it = items[id]; if (!it) return;
  const e = entry(it, u);
  if (!entry(it, otherOf(u))) return db.child(id).remove().catch(fail);
  const patch = { ['u/' + u]: null };
  if (e?.recBy && u === me) patch['declined/' + u] = true;
  return db.child(id).update(patch).catch(fail);
}

const toPlay = (id, d) => {
  const e = entry(items[id], me);
  return commit(id, d, { ['u/' + me]: { state: 'play', at: Date.now(), ...(e?.recBy ? { recBy: e.recBy, seen: true } : {}) }, ['declined/' + me]: null });
};
const rate = (id, d, n) => {
  const e = entry(items[id], me) || {}, first = e.state !== 'played';
  commit(id, d, { ['u/' + me]: { ...e, state: 'played', rating: n, at: first ? Date.now() : e.at, ...(e.recBy ? { seen: true } : {}) }, ['declined/' + me]: null });
  if (first) toast('Jetzt in deiner Played-List');
};
const recommend = (id, d) => {
  const o = other(), e = entry(items[id], o);
  if (e?.state === 'played') return;
  commit(id, d, { ['u/' + o]: { state: 'play', at: e?.at || Date.now(), recBy: me, recNew: !e }, ['declined/' + o]: null });
  toast(`An ${USERS[o]} empfohlen`);
};
const unrecommend = id => {
  const o = other(), e = entry(items[id], o);
  if (e?.recBy !== me || e.state !== 'play') return;
  if (e.recNew) dropEntry(id, o); else db.child(id + '/u/' + o).update({ recBy: null, seen: null, recNew: null }).catch(fail);
};
function removeMine(id) {
  const it = items[id], e = entry(it, me); if (!e) return;
  const copy = JSON.parse(JSON.stringify(it));
  closeSheet(); dropEntry(id, me);
  toast(`„${it.title}“ ${e.recBy && e.state === 'play' ? 'abgelehnt' : 'entfernt'}`, () => {
    const cur = items[id];
    (cur ? db.child(id).update({ ['u/' + me]: copy.u[me], ['declined/' + me]: null }) : db.child(id).set(copy)).catch(fail);
  });
}

/* ---------- Liste ---------- */
const all = () => Object.entries(items).map(([id, it]) => ({ id, ...it }));
$('#persons').onclick = e => { const b = e.target.closest('button'); if (!b) return; who = b.dataset.p; render(); };
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.tab; render(); window.scrollTo(0, 0); };
$('#source').onchange = render;
$('#sort').onchange = render;

function render() {
  if (!me) return;
  who = who || me;
  document.querySelectorAll('#persons button').forEach(b => {
    b.classList.toggle('on', b.dataset.p === who);
    b.textContent = b.dataset.p === me ? 'Meine Listen' : USERS[b.dataset.p];
  });
  const list = $('#list');
  if (!db) { list.innerHTML = '<div class="setup">Keine Verbindung zur Datenbank. Prüfe dein Internet und lade die Seite neu.</div>'; return; }

  const mine = all().filter(i => entry(i, who));
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => {
    const got = mine.filter(i => t.has(entry(i, who)));
    const fresh = k === 'play' && who === me ? got.filter(i => entry(i, me).recBy && !entry(i, me).seen).length : 0;
    return `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t.name}${fresh ? `<span class="n new">${fresh}</span>` : `<span class="n">${got.length || ''}</span>`}</button>`;
  }).join('');

  let arr = mine.filter(i => TABS[tab].has(entry(i, who)));
  const have = Object.keys(SOURCES).filter(s => arr.some(i => (i.sources || []).includes(s)));
  const sel = $('#source'), cur = have.includes(sel.value) ? sel.value : '';
  sel.innerHTML = '<option value="">Alle Quellen</option>' + have.map(s => `<option value="${s}"${s === cur ? ' selected' : ''}>${SOURCES[s].name}</option>`).join('');
  if (cur) arr = arr.filter(i => (i.sources || []).includes(cur));

  const mode = $('#sort').value, byName = (a, b) => a.title.localeCompare(b.title, 'de');
  arr.sort({
    new: (a, b) => (entry(b, who).at || 0) - (entry(a, who).at || 0),
    title: byName,
    time: (a, b) => (a.playtime || 9999) - (b.playtime || 9999) || byName(a, b),
    rating: (a, b) => (entry(b, who).rating || 0) - (entry(a, who).rating || 0) || byName(a, b)
  }[mode]);

  if (!arr.length) {
    const self = who === me, n = USERS[who];
    list.innerHTML = `<div class="empty">${{
      play: self ? 'Deine Play-List ist leer. Such oben nach einem Spiel.' : `${n} hat gerade nichts auf der Play-List. Empfiehl ihr was!`,
      played: self ? 'Hier landet alles, was du gespielt und bewertet hast.' : `${n} hat noch nichts bewertet.`,
      replay: self ? 'Hier landet alles, was du nochmal spielen würdest.' : `${n} hat noch nichts als replayable markiert.`,
      full: self ? 'Hier landet alles, was sich auf 100 % spielen lässt.' : `${n} hat noch nichts als 100%playable markiert.`
    }[tab]}</div>`;
    return;
  }
  const sum = arr.reduce((s, i) => s + (i.playtime || 0), 0);
  list.innerHTML = `<div class="sum">${arr.length} ${arr.length === 1 ? 'Spiel' : 'Spiele'}${sum ? ` · ${hours(sum)}` : ''}</div>` + arr.map(row).join('');
}

const thumb = i => small(i.image) ? `<img class="thumb" src="${esc(small(i.image))}" alt="" loading="lazy">` : '<div class="thumb">🎮</div>';
function row(i) {
  const e = entry(i, who), o = entry(i, otherOf(who)), self = who === me;
  const marks = [e.replay ? '↻' : '', e.full ? '100%' : ''].filter(Boolean).join(' ');
  const played = e.state === 'played';
  const rec = e.recBy && !played ? `<div class="rec ${e.recBy}">${self && !e.seen ? '<span class="dot"></span>' : ''}Empfohlen von ${e.recBy === me ? 'dir' : USERS[e.recBy]}</div>` : '';
  const body = `<button class="row" data-id="${esc(i.id)}">
    ${thumb(i)}
    <div class="body">
      <div class="l1"><span class="t">${esc(i.title)}</span><span class="y">${i.year || ''}</span></div>
      <div class="meta"><span>${[hours(i.playtime), (i.sources || []).map(s => SOURCES[s]?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ') || '&nbsp;'}</span>${marks ? `<span class="rw t-${who}">${marks}</span>` : ''}</div>
      ${rec}
    </div>
    ${played ? `<div class="rt ${who}"><div class="me">${e.rating ?? '–'}</div>${o?.rating ? `<div class="ot t-${otherOf(who)}">${o.rating}</div>` : ''}</div>` : ''}
  </button>`;
  if (!self) return `<div class="sw">${body}</div>`;
  const out = !played && e.recBy ? 'Ablehnen' : 'Entfernen';
  return `<div class="sw"><div class="acts"><button class="act act-rw" data-act="rec" data-id="${esc(i.id)}">Empfehlen</button><button class="act act-del" data-act="del" data-id="${esc(i.id)}">${out}</button></div>${body}</div>`;
}

/* ---------- Wischen nach links ---------- */
const OPEN_W = 212;
let swOpen = null, sw = null;
function closeSwipe() { if (swOpen) { swOpen.style.transform = ''; swOpen.classList.remove('open'); swOpen = null; } }
$('#list').addEventListener('touchstart', e => {
  if (e.target.closest('.act')) return;
  const r = e.target.closest('.sw .row');
  if (!r || who !== me) { closeSwipe(); return; }
  if (swOpen && swOpen !== r) closeSwipe();
  const t = e.touches[0];
  sw = { r, x: t.clientX, y: t.clientY, base: r === swOpen ? -OPEN_W : 0, dx: 0, dir: null };
}, { passive: true });
$('#list').addEventListener('touchmove', e => {
  if (!sw) return;
  const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (!sw.dir) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; sw.dir = Math.abs(dx) > Math.abs(dy) * 0.8 ? 'h' : 'v'; }
  if (sw.dir !== 'h') return;
  e.preventDefault();
  sw.dx = dx;
  const x = Math.min(0, Math.max(-OPEN_W - 30, sw.base + dx));
  sw.r.style.transition = 'none';
  sw.r.style.transform = `translateX(${x}px)`;
  sw.r.classList.toggle('open', x < -4);
}, { passive: false });
const swEnd = () => {
  if (!sw) return;
  const { r, base, dx, dir } = sw; sw = null;
  r.style.transition = '';
  if (dir !== 'h') return;
  r.dataset.swiped = '1'; setTimeout(() => delete r.dataset.swiped, 350);
  if (base + dx < -70) { r.style.transform = `translateX(${-OPEN_W}px)`; r.classList.add('open'); swOpen = r; }
  else { r.style.transform = ''; r.classList.remove('open'); if (swOpen === r) swOpen = null; }
};
$('#list').addEventListener('touchend', swEnd);
$('#list').addEventListener('touchcancel', swEnd);
$('#list').onclick = e => {
  const a = e.target.closest('.act');
  if (a) {
    closeSwipe();
    const id = a.dataset.id, o = entry(items[id], other());
    if (a.dataset.act === 'del') return removeMine(id);
    if (o?.state === 'played') return toast(`${USERS[other()]} hat das schon gespielt`);
    if (o?.recBy === me) return toast('Hast du schon empfohlen');
    return recommend(id);
  }
  const r = e.target.closest('.row'); if (!r || r.dataset.swiped) return;
  if (swOpen) return closeSwipe();
  openSheet(r.dataset.id);
};

let toastTimer = null;
function toast(text, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button id="undo">Rückgängig</button>' : ''}`;
  t.classList.remove('hidden');
  if (undo) $('#undo').onclick = () => { undo(); t.classList.add('hidden'); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), undo ? 6000 : 2500);
}

/* ---------- Suche (RAWG) ---------- */
async function rawg(path, params = {}) {
  const url = new URL(RAWG + path);
  url.searchParams.set('key', rawgKey);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const r = await fetch(url);
  if (!r.ok) throw Object.assign(new Error('RAWG ' + r.status), { status: r.status });
  return r.json();
}
function sourcesFrom(g) {
  const ids = (g.stores || []).map(s => s.store?.id), makers = [...(g.publishers || []), ...(g.developers || [])].map(m => m.name || '');
  const pc = (g.platforms || []).some(p => [4, 5].includes(p.platform?.id));   // PC, macOS
  return Object.entries(SOURCES).filter(([, s]) => s.ids ? s.ids.some(i => ids.includes(i)) : pc && makers.some(m => s.by.test(m))).map(([k]) => k);
}
const toItem = g => ({
  rawgId: g.id, title: g.name, year: Number((g.released || '').slice(0, 4)) || null,
  dev: (g.developers || []).slice(0, 2).map(d => d.name).join(', '),
  genres: (g.genres || []).map(x => x.name), sources: sourcesFrom(g),
  playtime: g.playtime || null, image: safeImg(g.background_image), slug: g.slug || ''
});

let timer = null, lastQ = '', found = new Map();
$('#q').oninput = () => {
  clearTimeout(timer);
  const q = $('#q').value.trim(); lastQ = q;
  if (q.length < 2) return hideResults();
  timer = setTimeout(() => search(q), 350);
};
$('#q').onfocus = () => { if ($('#q').value.trim().length > 1 && $('#results').innerHTML) $('#results').classList.remove('hidden'); };
document.addEventListener('click', e => { if (!e.target.closest('.search')) hideResults(); });
function hideResults() { $('#results').classList.add('hidden'); }
function showResults(html) { $('#results').innerHTML = html; $('#results').classList.remove('hidden'); }
const manualBtn = q => `<button class="res" data-new="1"><div class="noimg"></div><div><div>„${esc(q)}“ selbst anlegen</div><div class="y">falls es nicht dabei ist</div></div></button>`;

async function search(q) {
  if (!rawgKey) {
    showResults(`<div class="hint">Für die Suche fehlt noch der kostenlose Schlüssel von <a href="https://rawg.io/apidocs" target="_blank" rel="noopener" style="color:var(--me-text)">rawg.io</a>. Einmal eintragen, dann gilt er für euch beide.
      <div class="fr" style="margin-top:10px"><input id="keyIn" placeholder="RAWG-Schlüssel" autocomplete="off" autocapitalize="off"><button class="btn" id="keySave">Speichern</button></div><div id="keyErr" style="margin-top:6px"></div></div>` + manualBtn(q));
    $('#keySave').onclick = saveKey;
    return;
  }
  try {
    // Shops direkt, dazu die Hersteller mit eigenem Launcher
    const base = { search: q, page_size: 20 };
    const [a, b, c] = await Promise.all([
      rawg('/games', { ...base, stores: STORE_IDS.join(',') }),
      rawg('/games', { ...base, publishers: MAKERS }).catch(() => ({})),
      rawg('/games', { ...base, developers: MAKERS }).catch(() => ({}))
    ]);
    if (q !== lastQ) return;
    found = new Map([...(a.results || []), ...(b.results || []), ...(c.results || [])].map(g => [g.id, g]));
    const nq = norm(q), words = nq.split(' ');
    const score = g => { const n = norm(g.name); return n === nq ? 4 : n.startsWith(nq) ? 3 : n.includes(nq) ? 2 : words.every(w => n.includes(w)) ? 1 : 0; };
    let res = [...found.values()].map(g => ({ g, s: score(g) }));
    if (res.some(r => r.s)) res = res.filter(r => r.s);
    res.sort((x, y) => (y.s >= 2) - (x.s >= 2) || (y.g.added || 0) - (x.g.added || 0));
    showResults(res.slice(0, 15).map(({ g }) => {
      const img = small(g.background_image) ? `<img src="${esc(small(g.background_image))}" alt="" style="height:32px;width:48px">` : '<div class="noimg" style="height:32px;width:48px"></div>';
      return `<button class="res" data-id="${g.id}">${img}<div><div>${esc(g.name)}</div><div class="y">${[(g.released || '').slice(0, 4) || 'ohne Jahr', hours(g.playtime)].filter(Boolean).join(' · ')}</div></div>${items['r' + g.id] ? '<span class="have">schon drin</span>' : ''}</button>`;
    }).join('') + manualBtn(q));
  } catch (err) {
    if (q !== lastQ) return;
    if (err.status === 401) { rawgKey = ''; return search(q); }
    showResults('<div class="hint">Die Suche klappt gerade nicht. Versuch es gleich nochmal.</div>' + manualBtn(q));
  }
}
async function saveKey(e) {
  e.stopPropagation();
  const k = $('#keyIn').value.trim(); if (!k) return;
  rawgKey = k; $('#keyErr').textContent = 'Prüfe …';
  try { await rawg('/games', { page_size: 1 }); }
  catch (err) { rawgKey = ''; $('#keyErr').textContent = err.status === 401 ? 'Dieser Schlüssel stimmt nicht.' : 'RAWG ist gerade nicht erreichbar.'; return; }
  root.child('meta/rawgKey').set(k).catch(fail);
  search($('#q').value.trim());
}

$('#results').onclick = async e => {
  const b = e.target.closest('.res'); if (!b) return;
  const q = $('#q').value.trim();
  hideResults(); $('#q').value = ''; $('#q').blur();
  if (b.dataset.new) {
    openSheet(db.push().key, { title: q, year: null, dev: '', genres: [], sources: [], playtime: null, image: '' }, true);
    return;
  }
  const gid = Number(b.dataset.id), id = 'r' + gid;
  if (items[id]) return openSheet(id);
  openSheet(id, toItem(found.get(gid)));
  try {   // Entwickler und Hersteller stehen nur in den Details
    const full = toItem(await rawg('/games/' + gid));
    if (sheet?.id === id && sheet.draft && !sheet.edit) { sheet.draft = full; drawSheet(); }
    else if (items[id]) db.child(id).update({ dev: full.dev, sources: full.sources, playtime: full.playtime }).catch(() => {});
  } catch (err) {}
};

/* ---------- Detail ---------- */
function openSheet(id, draft = null, edit = false) {
  sheet = { id, draft, edit };
  const e = entry(items[id], me);
  if (e?.recBy && !e.seen) db.child(id + '/u/' + me + '/seen').set(true).catch(() => {});
  drawSheet(); $('#sheet').scrollTop = 0;
}
function closeSheet() { sheet = null; $('#sheet').classList.add('hidden'); $('#sheetBg').classList.add('hidden'); }
$('#sheetBg').onclick = closeSheet;

function drawSheet() {
  const { id, draft, edit } = sheet, it = items[id] || draft;
  if (!it) return closeSheet();
  $('#sheet').classList.remove('hidden'); $('#sheetBg').classList.remove('hidden');
  if (edit) return drawEdit(id, it);

  const m = entry(it, me), oId = other(), o = entry(it, oId), on = USERS[oId];
  const played = m?.state === 'played';
  const oText = !o ? (it.declined?.[oId] ? 'Empfehlung abgelehnt' : 'steht auf keiner Liste')
    : o.state === 'played' ? [`${o.rating} / 10`, o.replay ? 'Replayable' : '', o.full ? '100%playable' : ''].filter(Boolean).join(' · ')
    : 'auf der Play-List' + (o.recBy ? `, empfohlen von ${o.recBy === me ? 'dir' : USERS[o.recBy]}` : '');
  const recd = o?.state === 'play' && o.recBy === me;
  const check = (key, label) => `<button class="check${m?.[key] ? ' on' : ''}" data-flag="${key}"><span class="box">${m?.[key] ? '✓' : ''}</span>${label}</button>`;

  $('#sheet').innerHTML = `
    ${small(it.image) ? `<img class="hero" src="${esc(small(it.image))}" alt="">` : ''}
    <h2>${esc(it.title)}</h2>
    <div class="sub">${[it.year, esc(it.dev || '')].filter(Boolean).join(' · ')}</div>
    <div class="sub">${esc((it.genres || []).join(', '))}</div>
    <div class="sub">Spielzeit: ${it.playtime ? `${hours(it.playtime)} im Schnitt` : 'unbekannt'}</div>
    <div class="chips">${(it.sources || []).filter(s => SOURCES[s]).map(s => `<span class="chip">${SOURCES[s].name}</span>`).join('')}</div>
    <div style="margin-top:10px"><button class="linkish" id="edit">Angaben ändern</button></div>

    ${m?.recBy && !played ? `<div class="note"><span class="t-${m.recBy}">Empfohlen von ${USERS[m.recBy]}</span><button class="danger" data-do="remove">Ablehnen</button></div>` : ''}

    ${!m ? '<div class="two"><button class="btn primary" data-do="play">Auf meine Play-List</button></div>' : ''}

    <div class="lbl">${played ? 'Deine Bewertung' : 'Gespielt? Dann bewerten'}</div>
    <div class="scale">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button data-r="${n}" class="${played && m.rating === n ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${played ? `<div class="lbl">Markieren</div><div class="checks">${check('replay', 'Replayable')}${check('full', '100%playable')}</div>` : ''}

    <div class="lbl">${on}</div>
    <div class="otherline">${oText}</div>
    ${o?.state === 'played' ? '' : `<div class="two"><button class="btn" data-do="${recd ? 'unrec' : 'rec'}">${recd ? 'Empfehlung zurückziehen' : `An ${on} empfehlen`}</button></div>`}

    <div class="actions">
      ${m ? `<button class="danger" data-do="remove">${played ? 'Entfernen' : 'Von Play-List entfernen'}</button>` : '<span></span>'}
      ${played ? '<button class="linkish" data-do="back">Zurück auf Play-List</button>' : ''}
      <button class="btn" data-do="close">Fertig</button>
    </div>`;

  $('#edit').onclick = () => { sheet.edit = true; drawSheet(); };
}
$('#sheet').onclick = e => {
  if (!sheet || sheet.edit) return;
  const b = e.target.closest('button'); if (!b) return;
  const { id, draft } = sheet;
  if (b.dataset.r) return rate(id, draft, Number(b.dataset.r));
  if (b.dataset.flag) return db.child(`${id}/u/${me}/${b.dataset.flag}`).set(entry(items[id], me)?.[b.dataset.flag] ? null : true).catch(fail);
  ({
    play: () => toPlay(id, draft), back: () => toPlay(id, draft), rec: () => recommend(id, draft),
    unrec: () => unrecommend(id), remove: () => removeMine(id), close: closeSheet
  }[b.dataset.do] || (() => {}))();
};

function drawEdit(id, it) {
  const src = new Set(it.sources || []);
  $('#sheet').innerHTML = `
    <h2>${items[id] || it.rawgId ? 'Angaben ändern' : 'Spiel anlegen'}</h2>
    <div class="lbl">Titel</div><input class="field" id="eTitle" maxlength="120" value="${esc(it.title)}">
    <div class="lbl">Jahr</div><input class="field" id="eYear" inputmode="numeric" maxlength="4" value="${it.year || ''}">
    <div class="lbl">Spielzeit in Stunden</div><input class="field" id="eTime" inputmode="numeric" maxlength="4" value="${it.playtime || ''}">
    <div class="lbl">Quellen</div>
    <div class="chips">${Object.entries(SOURCES).map(([k, s]) => `<button class="chip${src.has(k) ? ' on' : ''}" data-s="${k}">${s.name}</button>`).join('')}</div>
    <div class="actions"><button class="btn" id="eCancel">Abbrechen</button><button class="btn primary" id="eSave">${items[id] ? 'Speichern' : 'Weiter'}</button></div>`;
  $('#sheet .chips').onclick = e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    src.has(b.dataset.s) ? src.delete(b.dataset.s) : src.add(b.dataset.s);
    b.classList.toggle('on');
  };
  const isNew = !items[id] && !it.rawgId;
  $('#eCancel').onclick = e => { e.stopPropagation(); if (isNew) return closeSheet(); sheet.edit = false; drawSheet(); };
  $('#eSave').onclick = e => {
    e.stopPropagation();
    const title = $('#eTitle').value.trim(); if (!title) return $('#eTitle').focus();
    const patch = { title, year: parseInt($('#eYear').value) || null, playtime: parseInt($('#eTime').value) || null, sources: Object.keys(SOURCES).filter(k => src.has(k)) };
    sheet.edit = false;
    if (items[id]) db.child(id).update(patch).catch(fail); else { sheet.draft = { ...it, ...patch }; drawSheet(); }
  };
}

/* ---------- Start ---------- */
$('#ver').innerHTML = `Spieldaten von <a href="https://rawg.io" target="_blank" rel="noopener">RAWG</a> · ${VERSION}`;
connect();
if (pinOk()) { showWho(); if (USERS[me]) setUser(me); } else me = null;
