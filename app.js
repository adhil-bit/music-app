/* RadioHub — live Indian radio directory
   Browse by language, then by category tier (mainstream / public / local / web / overseas). */
(() => {
'use strict';

const ALL = (window.STATIONS || []).map((s, i) => ({ ...s, i }));

/* ---------- Taxonomy ---------- */
const TIERS = [
  { id: 'all',        label: 'All',             color: '#A2957D', blurb: '' },
  { id: 'mainstream', label: 'Mainstream',      color: '#F2A93B', blurb: 'National commercial networks — Mirchi, Red FM, Big FM, Radio City' },
  { id: 'public',     label: 'All India Radio', color: '#79C465', blurb: 'Public broadcaster — Akashvani, Vividh Bharati, FM Rainbow & FM Gold' },
  { id: 'local',      label: 'Local FM',        color: '#5FA8E0', blurb: 'City FM stations and community radio' },
  { id: 'web',        label: 'Web & Indie',     color: '#A98CE0', blurb: 'Internet-only stations and independent streams' },
  { id: 'overseas',   label: 'Overseas',        color: '#E4574F', blurb: 'Indian-language stations broadcasting from abroad' },
];
const TIER = Object.fromEntries(TIERS.map(x => [x.id, x]));

// Broadcast band: a real on-air dial frequency vs an internet-only stream.
const BANDS = [
  { id: '',      label: 'All bands', hint: '' },
  { id: 'onair', label: 'FM & AM',   hint: 'Terrestrial channels with a real dial frequency' },
  { id: 'FM',    label: 'FM',        hint: '87.5 – 108 MHz' },
  { id: 'AM',    label: 'AM / MW',   hint: '531 – 1602 kHz' },
  { id: 'Web',   label: 'Online only', hint: 'Internet streams with no on-air frequency' },
];
const inBand = (s, b) => !b || (b === 'onair' ? s.band !== 'Web' : s.band === b);
const dialHTML = s => s.freq
  ? `<span class="dial${s.band === 'AM' ? ' am' : ''}">${esc(s.freq)}<small>${esc(s.band)}</small></span>` : '';
const TIER_ORDER = ['mainstream', 'public', 'local', 'web', 'overseas'];

const NATIVE = {
  Hindi: 'हिन्दी', Tamil: 'தமிழ்', Malayalam: 'മലയാളം', Telugu: 'తెలుగు', Kannada: 'ಕನ್ನಡ',
  Punjabi: 'ਪੰਜਾਬੀ', Marathi: 'मराठी', Bengali: 'বাংলা', Gujarati: 'ગુજરાતી', Odia: 'ଓଡ଼ିଆ',
  Urdu: 'اردو', Assamese: 'অসমীয়া', Sanskrit: 'संस्कृतम्', Bhojpuri: 'भोजपुरी',
  Konkani: 'कोंकणी', Kashmiri: 'کٲشُر', Haryanvi: 'हरियाणवी', Sindhi: 'سنڌي', Nepali: 'नेपाली',
  Bodo: 'बड़ो', Dogri: 'डोगरी', Maithili: 'मैथिली', Manipuri: 'ꯃꯤꯇꯩꯂꯣꯟ', Santali: 'ᱥᱟᱱᱛᱟᱲᱤ',
  Tulu: 'ತುಳು', Rajasthani: 'राजस्थानी', Awadhi: 'अवधी', Magahi: 'मगही',
  Chhattisgarhi: 'छत्तीसगढ़ी', Garhwali: 'गढ़वळि', Kumaoni: 'कुमाऊँनी', Mizo: 'Mizo ṭawng',
  Khasi: 'Khasi', Ladakhi: 'ལ་དྭགས་སྐད་',
};

// The 22 scheduled languages of the Indian Constitution, then widely-spoken
// regional ones. The dropdown lists them all, whether or not the directory
// currently has a stream for each.
const INDIAN_LANGUAGES = [
  'Assamese', 'Bengali', 'Bodo', 'Dogri', 'Gujarati', 'Hindi', 'Kannada', 'Kashmiri',
  'Konkani', 'Maithili', 'Malayalam', 'Manipuri', 'Marathi', 'Nepali', 'Odia', 'Punjabi',
  'Sanskrit', 'Santali', 'Sindhi', 'Tamil', 'Telugu', 'Urdu',
  'English', 'Bhojpuri', 'Awadhi', 'Chhattisgarhi', 'Magahi', 'Rajasthani', 'Haryanvi',
  'Garhwali', 'Kumaoni', 'Tulu', 'Mizo', 'Khasi', 'Ladakhi',
];
const OTHER = 'Other';

/* ---------- Interface language ----------
   The header dropdown switches this; the sidebar still filters stations. */
const DICT = window.I18N || { en: {} };
let UI = 'en';
try { const v = JSON.parse(localStorage.getItem('ri.ui') || '""'); if (DICT[v]) UI = v; } catch {}

function t(key, vars) {
  let str = (DICT[UI] && DICT[UI][key]) || (DICT.en && DICT.en[key]) || key;
  if (vars) for (const k in vars) str = str.split('{' + k + '}').join(vars[k]);
  return str;
}
const tierLabel = id => t('t_' + id);
const bandLabel = id => t('b_' + (id || 'all').toLowerCase());

function setUI(code) {
  if (!DICT[code]) return;
  UI = code;
  try { localStorage.setItem('ri.ui', JSON.stringify(code)); } catch {}
  document.documentElement.lang = code;
  document.documentElement.dir = DICT[code]._rtl ? 'rtl' : 'ltr';
  applyStatic();
}
function applyStatic() {
  document.querySelectorAll('[data-i18n]').forEach(n => n.textContent = t(n.dataset.i18n));
  document.querySelectorAll('[data-i18n-ph]').forEach(n => n.placeholder = t(n.dataset.i18nPh));
  document.querySelectorAll('[data-i18n-title]').forEach(n => n.title = t(n.dataset.i18nTitle));
  const f1 = document.getElementById('foot1'), f2 = document.getElementById('foot2');
  if (f1) f1.innerHTML = t('foot_1', { n: '<b>' + ALL.length + '</b>' });
  if (f2) f2.textContent = t('foot_2');
  if (!(cur && playing)) document.title = 'RadioHub — ' + t('tagline');
}

// Served over HTTPS (Vercel, GitHub Pages...), the browser blocks every plain
// http:// stream as mixed content. Flag those so we can hide them by default.
const HTTPS = location.protocol === 'https:';
const isBlocked = s => HTTPS && s.url.startsWith('http://');
// Health from the last catalogue sweep. Streams come and go, so this is a hint,
// not a verdict - the station stays playable in case it has come back.
const isDown = s => s.status && s.status !== 'ok';
const langsOf = s => (s.langs && s.langs.length ? s.langs : [OTHER]);

/* ---------- Persisted state ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('ri.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ri.' + k, JSON.stringify(v)); } catch {} },
};
let favs = new Set(store.get('favs', []));
let recents = store.get('recents', []);

const state = {
  lang: 'All', tier: 'all', band: '', genre: '', st: '', sort: 'pop', q: '',
  favsOnly: false, page: 1, hideBlocked: HTTPS, autoplay: false, hideDead: false,
};
const PAGE = 60;

/* ---------- Elements ---------- */
const $ = id => document.getElementById(id);
const el = {
  rail: $('langRail'), tierBar: $('tierBar'), results: $('results'), count: $('count'),
  q: $('q'), qWrap: $('searchWrap'), qClear: $('qClear'),
  genre: $('genreSel'), state: $('stateSel'), sort: $('sortSel'),
  bandBar: $('bandBar'), bandHint: $('bandHint'),
  langSel: $('langSel'), langBtn: $('langBtn'), langMenu: $('langMenu'), langCur: $('langCur'),
  tuner: $('tuner'), dialBox: $('dialBox'), dialCount: $('dialCount'), dialSub: $('dialSub'),
  eq: $('eq'),
  favBtn: $('favBtn'), themeBtn: $('themeBtn'), toast: $('toast'),
  player: $('player'), pArt: $('pArt'), pName: $('pName'), pMeta: $('pMeta'), pLive: $('pLive'),
  playBtn: $('playBtn'), playIcon: $('playIcon'), prevBtn: $('prevBtn'), nextBtn: $('nextBtn'),
  pFav: $('pFav'), shareBtn: $('shareBtn'), sleepBtn: $('sleepBtn'),
  muteBtn: $('muteBtn'), volIcon: $('volIcon'), vol: $('vol'),
};

/* ---------- Helpers ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const initials = n => (n.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('') || 'IN').toUpperCase();

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2400);
}

/* ---------- Search index ---------- */
ALL.forEach(s => {
  s._hay = [s.name, ...(s.langs || []), s.state, ...(s.genres || []), ...(s.tags || []),
            s.brand || '', TIER[s.tier].label, s.country,
            s.freq || '', s.freq ? s.band : ''].join(' ').toLowerCase();
});

/* ---------- Filtering ---------- */
function base() {
  let out = ALL;
  if (state.hideBlocked) out = out.filter(s => !isBlocked(s));
  if (state.hideDead) out = out.filter(s => !isDown(s));
  if (state.favsOnly) out = out.filter(s => favs.has(s.id));
  if (state.lang !== 'All') out = out.filter(s => langsOf(s).includes(state.lang));
  if (state.band) out = out.filter(s => inBand(s, state.band));
  if (state.genre) out = out.filter(s => (s.genres || []).includes(state.genre));
  if (state.st) out = out.filter(s => s.state === state.st);
  if (state.q) {
    const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    out = out.filter(s => terms.every(t => s._hay.includes(t)));
  }
  return out;
}
function applyTier(list) {
  return state.tier === 'all' ? list : list.filter(s => s.tier === state.tier);
}
function sortList(list) {
  const l = list.slice();
  const down = (a, b) => (isDown(a) ? 1 : 0) - (isDown(b) ? 1 : 0);
  if (state.sort === 'az') l.sort((a, b) => down(a, b) || a.name.localeCompare(b.name));
  else if (state.sort === 'za') l.sort((a, b) => down(a, b) || b.name.localeCompare(a.name));
  else if (state.sort === 'quality') l.sort((a, b) => down(a, b) || (b.bitrate - a.bitrate) || (a.rank - b.rank));
  else if (state.sort === 'freq') l.sort((a, b) => {
    // On-air channels first, ordered up the dial; internet streams after.
    const av = a.freq ? (a.band === 'AM' ? +a.freq / 1000 : +a.freq) : Infinity;
    const bv = b.freq ? (b.band === 'AM' ? +b.freq / 1000 : +b.freq) : Infinity;
    return down(a, b) || av - bv || a.rank - b.rank;
  });
  else l.sort((a, b) => down(a, b) || a.rank - b.rank);
  return l;
}

/* ---------- Language rail ---------- */
function buildRail() {
  const counts = new Map();
  ALL.forEach(s => langsOf(s).forEach(l => counts.set(l, (counts.get(l) || 0) + 1)));
  const langs = [...counts.entries()]
    .filter(([l]) => l !== OTHER)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (counts.has(OTHER)) langs.push([OTHER, counts.get(OTHER)]);

  const items = [['All', ALL.length], ...langs];
  el.rail.innerHTML = items.map(([l, n]) => `
    <button class="lang" role="tab" data-lang="${esc(l)}" aria-selected="${l === state.lang}">
      <span class="nm">${esc(l === 'All' ? t('all_languages') : l)}</span>
      ${NATIVE[l] ? `<span class="nat">${NATIVE[l]}</span>` : ''}
      <span class="n">${n}</span>
    </button>`).join('');

  el.rail.querySelectorAll('.lang').forEach(b => b.onclick = () => {
    state.lang = b.dataset.lang;
    state.page = 1;
    syncRail(); buildTierBar(); buildBandBar(); buildDropdowns(); buildDial(); render(); pushURL();
    b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  });
}
function buildLangSelect() {
  // A native <select> renders its list with the OS, which cannot be styled to
  // match the rest of the page - hence a listbox built from real elements.
  const codes = Object.keys(DICT);
  el.langMenu.innerHTML = codes.map(code => {
    const d = DICT[code];
    const sameName = d._native === d._name;
    return `<li class="langopt" role="option" data-code="${esc(code)}" tabindex="-1"
        aria-selected="${code === UI}">
        <span class="nat">${esc(d._native)}</span>
        ${sameName ? '<span class="eng"></span>' : `<span class="eng">${esc(d._name)}</span>`}
        <svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>
      </li>`;
  }).join('');
  el.langCur.textContent = DICT[UI]._native;
  el.langBtn.setAttribute('aria-label', `${t('ui_lang')}: ${DICT[UI]._name}`);

  el.langMenu.querySelectorAll('.langopt').forEach(li =>
    li.onclick = () => pickLang(li.dataset.code));
}

function langOpen(on) {
  el.langMenu.hidden = !on;
  el.langBtn.setAttribute('aria-expanded', String(on));
  if (on) {
    const sel = el.langMenu.querySelector('[aria-selected="true"]') || el.langMenu.firstElementChild;
    if (sel) { sel.classList.add('cursor'); sel.scrollIntoView({ block: 'nearest' }); }
  } else {
    el.langMenu.querySelectorAll('.cursor').forEach(x => x.classList.remove('cursor'));
  }
}
function pickLang(code) {
  langOpen(false);
  if (code === UI) return;
  setUI(code);
  buildLangSelect();
  buildRail(); syncRail(); buildTierBar(); buildBandBar(); buildDropdowns(); buildDial(); render();
  if (cur) el.pName.textContent = cur.name;
  el.langBtn.focus();
}
function moveCursor(step) {
  const opts = [...el.langMenu.querySelectorAll('.langopt')];
  const i = opts.findIndex(o => o.classList.contains('cursor'));
  const next = opts[Math.max(0, Math.min(opts.length - 1, (i < 0 ? 0 : i + step)))];
  opts.forEach(o => o.classList.remove('cursor'));
  if (next) { next.classList.add('cursor'); next.scrollIntoView({ block: 'nearest' }); }
}

function buildStationLangSelect_unused() {
  const counts = new Map();
  ALL.forEach(s => langsOf(s).forEach(l => counts.set(l, (counts.get(l) || 0) + 1)));

  const label = l => `${l}${NATIVE[l] ? '  ' + NATIVE[l] : ''}`;
  const opt = (val, text, n, dis) =>
    `<option value="${esc(val)}"${dis ? ' disabled' : ''}${val === state.lang ? ' selected' : ''}>`
    + `${esc(text)}${n != null ? `  (${n})` : ''}</option>`;

  // Languages we actually have streams for, busiest first.
  const stocked = INDIAN_LANGUAGES.filter(l => counts.get(l))
    .sort((a, b) => counts.get(b) - counts.get(a));
  const empty = INDIAN_LANGUAGES.filter(l => !counts.get(l)).sort();
  // Anything in the data that isn't on the canonical list (incl. "Other").
  const extra = [...counts.keys()]
    .filter(l => !INDIAN_LANGUAGES.includes(l))
    .sort((a, b) => counts.get(b) - counts.get(a));

  el.langSel.innerHTML =
    opt('All', 'All languages', ALL.length) +
    `<optgroup label="Available now">${stocked.map(l => opt(l, label(l), counts.get(l))).join('')}</optgroup>` +
    (extra.length ? `<optgroup label="Other">${extra.map(l => opt(l, label(l), counts.get(l))).join('')}</optgroup>` : '') +
    (empty.length ? `<optgroup label="No stations yet">${empty.map(l => opt(l, label(l), 0, true)).join('')}</optgroup>` : '');
  el.langSel.value = state.lang;
}

function syncRail() {
  el.rail.querySelectorAll('.lang').forEach(b =>
    b.setAttribute('aria-selected', String(b.dataset.lang === state.lang)));
}

/* ---------- Tier bar (categories within the chosen language) ---------- */
function buildTierBar() {
  const scope = base();
  const counts = Object.fromEntries(TIER_ORDER.map(t => [t, 0]));
  scope.forEach(s => counts[s.tier]++);

  el.tierBar.innerHTML = TIERS
    .filter(x => x.id === 'all' || counts[x.id] > 0)
    .map(x => `
      <button class="chip" role="tab" data-tier="${x.id}" aria-selected="${x.id === state.tier}"
        title="${esc(x.blurb)}">
        ${x.id === 'all' ? '' : `<span class="dot" style="background:${x.color}"></span>`}
        ${esc(tierLabel(x.id))}<span class="n">${x.id === 'all' ? scope.length : counts[x.id]}</span>
      </button>`).join('');

  el.tierBar.querySelectorAll('.chip').forEach(b => b.onclick = () => {
    state.tier = b.dataset.tier; state.page = 1;
    el.tierBar.querySelectorAll('.chip').forEach(x =>
      x.setAttribute('aria-selected', String(x.dataset.tier === state.tier)));
    buildBandBar(); buildDial(); render(); pushURL();
  });
  if (!TIER_ORDER.includes(state.tier) && state.tier !== 'all') state.tier = 'all';
}

/* ---------- Band bar (FM / AM / online) ---------- */
function buildBandBar() {
  // Count against everything except the band filter itself.
  const keep = state.band; state.band = '';
  const scope = applyTier(base());
  state.band = keep;

  const n = b => scope.filter(s => inBand(s, b)).length;
  el.bandBar.innerHTML = BANDS.map(b => `
    <button class="chip" role="tab" data-band="${b.id}" aria-selected="${b.id === state.band}"
      title="${esc(b.hint)}">${esc(bandLabel(b.id))}<span class="n">${n(b.id)}</span></button>`).join('');

  el.bandBar.querySelectorAll('.chip').forEach(x => x.onclick = () => {
    state.band = x.dataset.band; state.page = 1;
    el.bandBar.querySelectorAll('.chip').forEach(y =>
      y.setAttribute('aria-selected', String(y.dataset.band === state.band)));
    buildTierBar(); buildBandBar(); buildDial(); render(); pushURL();
  });
  const b = BANDS.find(x => x.id === state.band);
  el.bandHint.textContent = b && b.hint ? b.hint : '';

  const downCount = ALL.filter(isDown).length;
  if (downCount) {
    const d = document.createElement('button');
    d.className = 'chip warn off';
    d.setAttribute('aria-selected', String(state.hideDead));
    d.title = t('unavailable_tip');
    d.innerHTML = `<span class="offdot"></span>${esc(t('hide_dead'))}<span class="n">${downCount}</span>`;
    d.onclick = () => {
      state.hideDead = !state.hideDead; state.page = 1;
      buildRail(); syncRail(); buildTierBar(); buildBandBar(); buildDropdowns(); buildDial(); render();
    };
    el.bandBar.appendChild(d);
  }

  // On HTTPS, offer a way back to the streams the browser will refuse to play.
  const blocked = ALL.filter(isBlocked).length;
  if (HTTPS && blocked) {
    const btn = document.createElement('button');
    btn.className = 'chip warn';
    btn.setAttribute('aria-selected', String(!state.hideBlocked));
    btn.title = 'These stations stream over plain HTTP and are blocked on a secure page';
    btn.innerHTML = esc(t(state.hideBlocked ? 'show_http' : 'hiding_http', { n: blocked }))
      + '<span class="n">⚠</span>';
    btn.onclick = () => {
      state.hideBlocked = !state.hideBlocked; state.page = 1;
      buildRail(); syncRail(); buildTierBar(); buildBandBar(); buildDropdowns(); render();
    };
    el.bandBar.appendChild(btn);
  }
}

/* ---------- Genre / state dropdowns ---------- */
function buildDropdowns() {
  const scope = state.lang === 'All' ? ALL : ALL.filter(s => langsOf(s).includes(state.lang));
  const g = new Map(), st = new Map();
  scope.forEach(s => {
    (s.genres || []).forEach(x => g.set(x, (g.get(x) || 0) + 1));
    if (s.state) st.set(s.state, (st.get(s.state) || 0) + 1);
  });
  const opts = (m, sel, label) => `<option value="">${label}</option>` +
    [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k, n]) => `<option value="${esc(k)}"${k === sel ? ' selected' : ''}>${esc(k)} (${n})</option>`).join('');

  if (!g.has(state.genre)) state.genre = '';
  if (!st.has(state.st)) state.st = '';
  el.genre.innerHTML = opts(g, state.genre, t('all_genres'));
  el.state.innerHTML = opts(st, state.st, t('all_states'));
}

/* ---------- Cards ---------- */
function artHTML(s, cls = 'art') {
  return s.favicon
    ? `<span class="${cls}"><img src="${esc(s.favicon)}" alt="" loading="lazy" decoding="async"
         onerror="this.parentNode.innerHTML='<span class=\\'ph\\'>${esc(initials(s.name))}</span>'"></span>`
    : `<span class="${cls}"><span class="ph">${esc(initials(s.name))}</span></span>`;
}
function cardHTML(s) {
  const tr = TIER[s.tier];
  const on = cur && cur.id === s.id;
  const bits = [
    (s.langs || [])[0] || '',
    s.state,
    s.bitrate ? s.bitrate + 'k' : '',
  ].filter(Boolean);
  return `
  <div class="row${on ? ' live' : ''}${isDown(s) ? ' down' : ''}" data-id="${esc(s.id)}"
       tabindex="0" role="button" aria-label="Play ${esc(s.name)}">
    ${artHTML(s)}
    <div class="meta">
      <p class="nm">${esc(s.name)}</p>
      <div class="sub">
        ${s.freq ? `<span class="freq">${esc(s.freq)}<small>${esc(s.band)}</small></span>
                    <span class="sep">·</span>` : ''}
        <span class="tag" style="color:${tr.color};border-color:${tr.color}44;background:${tr.color}14">${esc(tierLabel(s.tier))}</span>
        ${bits.length ? `<span class="sep">·</span><span>${esc(bits.join(' · '))}</span>` : ''}
        ${isDown(s) ? `<span class="offdot" title="${esc(t('unavailable_tip'))}" aria-label="${esc(t('unavailable'))}"></span>` : ''}
        ${isBlocked(s) ? '<span class="httpwarn" title="Plain HTTP stream — the browser blocks it on a secure page">HTTP</span>' : ''}
      </div>
    </div>
    <div class="rowact">
      <button class="mini fav${favs.has(s.id) ? ' on' : ''}" data-act="fav"
              aria-label="Favourite ${esc(s.name)}">
        <svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.8-9.6-9A5.4 5.4 0 0 1 12 6.5 5.4 5.4 0 0 1 21.6 12c-2.1 4.2-9.6 9-9.6 9Z"/></svg>
      </button>
      <button class="mini play" data-act="play" aria-label="Play ${esc(s.name)}">
        ${on && playing
          ? '<div class="bars"><i></i><i></i><i></i><i></i></div>'
          : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'}
      </button>
    </div>
  </div>`;
}
function sectionHTML(title, blurb, color, list, n) {
  return `<div class="sec">
      <h2>${color ? `<span class="dot" style="background:${color}"></span>` : ''}${esc(title)}</h2>
      ${blurb ? `<p>${esc(blurb)}</p>` : ''}
      <span class="n">${n}</span>
    </div>
    <div class="rows">${list.map(cardHTML).join('')}</div>`;
}

/* ---------- The dial ----------
   Lays the FM band out to scale and drops every on-air station at its real
   frequency, so the picture doubles as the navigation. */
const FM_LO = 87.5, FM_HI = 108;
const fmPos = f => ((f - FM_LO) / (FM_HI - FM_LO)) * 100;

function buildDial() {
  // Only FM: AM spans 531-1602 kHz and would squash the scale to nothing.
  const scope = base().filter(s => s.band === 'FM' && s.freq);
  const byFreq = new Map();
  scope.forEach(s => {
    const k = (+s.freq).toFixed(1);
    if (!byFreq.has(k)) byFreq.set(k, []);
    byFreq.get(k).push(s);
  });

  if (!byFreq.size) { el.dialBox.hidden = true; return; }
  el.dialBox.hidden = false;
  el.dialCount.textContent = t('on_air', { n: scope.length });
  el.dialSub.textContent = state.lang === 'All'
    ? t('dial_sub') : t('dial_sub_x', { lang: state.lang });

  let ticks = '';
  for (let f = 88; f <= 108; f += 0.5) {
    const maj = Number.isInteger(f) && f % 2 === 0;
    ticks += `<span class="tick ${maj ? 'maj' : 'min'}" style="left:${fmPos(f)}%"></span>`;
    if (maj) ticks += `<span class="tlab" style="left:${fmPos(f)}%">${f}</span>`;
  }

  // Labels are ~46px wide on a 1760px band. Anything closer than that would
  // collide, so push it up a level instead of letting the dial turn to mush.
  const BAND_PX = 1760, MIN_GAP = 48, LEVELS = 3;
  const lastX = new Array(LEVELS).fill(-Infinity);

  const pins = [...byFreq.entries()].sort((a, b) => +a[0] - +b[0]).map(([f, list]) => {
    list.sort((a, b) => a.rank - b.rank);
    const top = list[0];
    const x = (fmPos(+f) / 100) * BAND_PX;
    let lvl = lastX.findIndex(v => x - v >= MIN_GAP);
    if (lvl === -1) lvl = lastX.indexOf(Math.min(...lastX));   // busiest spot wins the lowest level
    lastX[lvl] = x;
    const label = (+f).toFixed(1).replace(/\.0$/, '');
    return `<button class="pin${isDown(top) ? ' down' : ''}" data-id="${esc(top.id)}" style="left:${fmPos(+f)}%;--stem:${14 + lvl * 24}px"
        title="${esc(list.map(x => x.name).join(' · '))}">
        ${list.length > 1 ? `<span class="n">${list.length}</span>` : ''}
        <span class="cap">${esc(label)}</span>
        <span class="stem"></span>
      </button>`;
  }).join('');

  el.tuner.innerHTML = `<div class="band">
      <span class="baseline"></span>
      <span class="ticks">${ticks}</span>
      ${pins}
    </div>`;

  el.tuner.querySelectorAll('.pin').forEach(p => p.onclick = () => {
    const s = ALL.find(x => x.id === p.dataset.id);
    if (s) toggle(s);
  });
  markDial();
}

function markDial() {
  if (!el.tuner) return;
  el.tuner.querySelectorAll('.pin').forEach(p => {
    const s = ALL.find(x => x.id === p.dataset.id);
    const on = !!cur && !!s && s.freq && cur.freq === s.freq && cur.band === 'FM';
    p.classList.toggle('live', !!on);
    if (on) p.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  });
}

/* ---------- Render ---------- */
let visible = [];
function render() {
  const scope = base();
  const list = sortList(applyTier(scope));
  visible = list;

  el.count.innerHTML = (state.lang === 'All'
      ? t('stations_all', { n: `<b>${list.length}</b>` })
      : t('stations_in', { n: `<b>${list.length}</b>`, lang: esc(state.lang) }))
    + (state.favsOnly ? ' · ' + esc(t('favourites')) : '')
    + (state.q ? ' · ' + esc(t('matching', { q: state.q })) : '');

  if (!list.length) {
    el.results.innerHTML = `<div class="empty">
      <div class="big">📻</div><h3>${esc(t('empty_title'))}</h3>
      <p>${esc(state.favsOnly ? t('empty_favs') : t('empty_sub'))}</p>
      <button class="btn" id="resetBtn">${esc(t('reset'))}</button></div>`;
    $('resetBtn').onclick = resetAll;
    return;
  }

  let html = '';
  // Grouped view: when browsing "All" categories, split by tier so the
  // mainstream / public / local / web split is visible at a glance.
  if (state.tier === 'all' && !state.q && !state.favsOnly) {
    const shown = state.page * PAGE;
    let used = 0;
    // Real FM/AM channels are what most people came for - lead with them.
    // AM has no place on an FM dial, so it still needs a list of its own.
    if (!state.band) {
      const am = list.filter(s => s.band === 'AM');
      if (am.length) {
        html += sectionHTML(t('sec_am'), t('sec_am_sub'),
                            '#5FA8E0', am.slice(0, 12), am.length);
      }
    }
    // The lead section is a highlight reel; each category below stays complete,
    // so an on-air channel can appear in both.
    for (const id of TIER_ORDER) {
      const g = list.filter(s => s.tier === id);
      if (!g.length) continue;
      const room = Math.max(0, shown - used);
      if (!room) break;
      const slice = g.slice(0, room);
      used += slice.length;
      html += sectionHTML(tierLabel(id), TIER[id].blurb, TIER[id].color, slice, g.length);
    }
    el.results.innerHTML = html;
    if (used < list.length) addMore(list.length - used);
  } else {
    const slice = list.slice(0, state.page * PAGE);
    el.results.innerHTML = `<div class="rows">${slice.map(cardHTML).join('')}</div>`;
    if (slice.length < list.length) addMore(list.length - slice.length);
  }
  wireCards();
  renderShelf();
}
function addMore(remaining) {
  const b = document.createElement('button');
  b.className = 'more';
  b.textContent = t('show_more', { n: Math.min(PAGE, remaining) }) + ` (${remaining})`;
  b.onclick = () => { state.page++; render(); };
  el.results.appendChild(b);
}
function wireCards() {
  el.results.querySelectorAll('.row').forEach(c => {
    const s = ALL.find(x => x.id === c.dataset.id);
    if (!s) return;
    c.querySelector('[data-act="play"]').onclick = e => { e.stopPropagation(); toggle(s); };
    c.querySelector('[data-act="fav"]').onclick = e => { e.stopPropagation(); toggleFav(s); };
    c.onclick = () => toggle(s);
    c.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(s); }
    };
  });
}

/* ---------- Favourites ---------- */
function toggleFav(s) {
  favs.has(s.id) ? favs.delete(s.id) : favs.add(s.id);
  store.set('favs', [...favs]);
  toast(favs.has(s.id) ? `Saved ${s.name}` : `Removed ${s.name}`);
  syncFavUI();
  if (state.favsOnly) render(); else refreshCard(s);
}
function refreshCard(s) {
  el.results.querySelectorAll(`.row[data-id="${CSS.escape(s.id)}"] .fav`)
    .forEach(b => b.classList.toggle('on', favs.has(s.id)));
}
function syncFavUI() {
  el.pFav.classList.toggle('on', !!cur && favs.has(cur.id));
  el.pFav.style.color = (cur && favs.has(cur.id)) ? 'var(--accent-2)' : '';
}

/* ---------- Audio engine ---------- */
const audio = new Audio();
audio.preload = 'none';
audio.volume = store.get('vol', 0.8);
let cur = null, playing = false, hls = null, failTimer = null;

el.vol.value = Math.round(audio.volume * 100);

function setLive(text, kind) {
  el.pLive.textContent = text;
  el.pLive.className = 'live' + (kind ? ' ' + kind : '');
}
function stopHls() { if (hls) { hls.destroy(); hls = null; } }

function play(s, { silent = false } = {}) {
  if (!s) return;
  if (isBlocked(s)) {
    cur = s; el.player.classList.add('up');
    el.pName.textContent = s.name;
    setLive(t('st_blocked'), 'err');
    toast(`${s.name} streams over plain HTTP — browsers block that on a secure page`);
    return;
  }
  cur = s;
  stopHls();
  clearTimeout(failTimer);

  el.player.classList.add('up', 'loading');
  el.pArt.outerHTML = artHTML(s).replace('class="art"', 'class="art" id="pArt"');
  el.pArt = $('pArt');
  el.pName.textContent = s.name;
  const bits = [tierLabel(s.tier), ...(s.langs || []).slice(0, 2), s.state, s.bitrate ? s.bitrate + 'k ' + s.codec : s.codec]
    .filter(Boolean);
  el.pMeta.innerHTML = `<span class="live buf" id="pLive">${esc(t('st_buffering'))}</span>` + dialHTML(s) +
    bits.map(b => `<span>${esc(b)}</span>`).join('<span>·</span>');
  el.pLive = $('pLive');
  document.title = `▶ ${s.name} — RadioHub`;

  const useHls = s.hls === 1 || /\.m3u8(\?|$)/i.test(s.url);
  if (useHls && window.Hls && Hls.isSupported()) {
    hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
    hls.loadSource(s.url);
    hls.attachMedia(audio);
    hls.on(Hls.Events.MANIFEST_PARSED, () => start());
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) fail(); });
  } else {
    audio.src = s.url;
  }
  if (!hls) start();

  function start() {
    audio.play().then(() => { playing = true; syncPlayUI(); }).catch(err => {
      // A blocked autoplay is not a dead stream - just wait for a tap.
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        playing = false;
        el.player.classList.remove('loading');
        setLive(t('st_tap'));
        syncPlayUI();
      } else fail();
    });
  }

  // A stream that never produces audio should not spin forever.
  failTimer = setTimeout(() => { if (audio.readyState < 2 && !audio.paused) setLive(t('st_slow'), 'buf'); }, 6000);

  pushRecent(s);
  pushURL();
  syncFavUI();
  markPlaying();
  if (!silent) mediaSession(s);
}
function fail() {
  el.player.classList.remove('loading');
  playing = false; syncPlayUI(); markPlaying();
  setLive(t('st_offline'), 'err');
  const why = cur && cur.url.startsWith('http://') && location.protocol === 'https:'
    ? 'Blocked: insecure HTTP stream on an HTTPS page'
    : 'Stream is unavailable right now';
  toast(`${cur ? cur.name : 'Station'} — ${why}`);
}
// Toggle the playing state on existing cards instead of re-rendering the grid,
// which would drop and re-request every station logo.
function markPlaying() {
  el.player.classList.toggle('playing', playing);
  markDial();
  el.results.querySelectorAll('.row').forEach(c => {
    const on = !!cur && c.dataset.id === cur.id;
    c.classList.toggle('live', on);
    const btn = c.querySelector('.mini.play');
    if (!btn) return;
    const wantBars = on && playing;
    const hasBars = !!btn.querySelector('.bars');
    if (wantBars !== hasBars) {
      btn.innerHTML = wantBars
        ? '<div class="bars"><i></i><i></i><i></i><i></i></div>'
        : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
    }
  });
}

function syncPlayUI() {
  el.playIcon.innerHTML = playing
    ? '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>'
    : '<path d="M8 5v14l11-7z"/>';
  el.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}
function toggle(s) {
  if (cur && cur.id === s.id) {
    if (playing) { audio.pause(); }
    else { audio.play().catch(fail); }
  } else play(s);
}
function step(dir) {
  if (!visible.length) return;
  const i = cur ? visible.findIndex(s => s.id === cur.id) : -1;
  play(visible[((i + dir) % visible.length + visible.length) % visible.length]);
}

// A live stream has no end, so duration is Infinity. A finite duration means the
// URL is a file (a jingle or promo mis-filed as a station), not a broadcast.
audio.addEventListener('loadedmetadata', () => {
  if (cur && Number.isFinite(audio.duration) && audio.duration < 900) {
    audio.pause();
    setLive(t('st_offline'), 'err');
    toast(t('not_live', { name: cur.name }));
  }
});
audio.addEventListener('ended', () => {
  if (cur) { setLive(t('st_offline'), 'err'); toast(t('not_live', { name: cur.name })); }
});

audio.addEventListener('playing', () => {
  playing = true; el.player.classList.remove('loading'); setLive(t('st_live')); syncPlayUI(); markPlaying();
});
audio.addEventListener('pause', () => {
  if (!audio.paused) return;            // src swap between stations, not a real pause
  playing = false; setLive(t('st_paused')); syncPlayUI(); markPlaying();
  document.title = 'RadioHub — Where Every Frequency Holds a Memory';
});
audio.addEventListener('waiting', () => { el.player.classList.add('loading'); setLive(t('st_buffering'), 'buf'); });
audio.addEventListener('error', fail);
audio.addEventListener('stalled', () => setLive(t('st_buffering'), 'buf'));
audio.addEventListener('volumechange', () => {
  store.set('vol', audio.volume);
  el.vol.value = Math.round(audio.volume * 100);
  el.volIcon.innerHTML = (audio.muted || audio.volume === 0)
    ? '<path d="M4 9v6h4l5 5V4L8 9H4Zm15 3-2-2-1.4 1.4L17.2 13l-1.6 1.6L17 16l2-2 2 2 1.4-1.4L20.8 13l1.6-1.6L21 10Z"/>'
    : '<path d="M4 9v6h4l5 5V4L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4Z"/>';
});

function mediaSession(s) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s.name,
    artist: [TIER[s.tier].label, ...(s.langs || [])].filter(Boolean).join(' · '),
    album: 'RadioHub',
    artwork: s.favicon ? [{ src: s.favicon, sizes: '512x512' }] : [],
  });
  navigator.mediaSession.setActionHandler('play', () => audio.play().catch(fail));
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
  navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
}

/* ---------- Recents ---------- */
function pushRecent(s) {
  recents = [s.id, ...recents.filter(x => x !== s.id)].slice(0, 24);
  store.set('recents', recents);
}

/* ---------- Sleep timer ---------- */
let sleepAt = 0, sleepTick = null;
const SLEEPS = [0, 15, 30, 45, 60, 90];
function cycleSleep() {
  const now = sleepAt ? Math.round((sleepAt - Date.now()) / 60000) : 0;
  const idx = SLEEPS.findIndex(m => m >= now);
  const next = SLEEPS[(idx + 1) % SLEEPS.length];
  clearInterval(sleepTick); sleepTick = null;
  if (!next) {
    sleepAt = 0; el.sleepBtn.classList.remove('on');
    el.sleepBtn.title = 'Sleep timer'; toast('Sleep timer off');
    return;
  }
  sleepAt = Date.now() + next * 60000;
  el.sleepBtn.classList.add('on');
  toast(`Sleep timer: ${next} min`);
  sleepTick = setInterval(() => {
    const left = Math.max(0, Math.ceil((sleepAt - Date.now()) / 60000));
    el.sleepBtn.title = `Sleep in ${left} min`;
    if (Date.now() >= sleepAt) {
      audio.pause(); clearInterval(sleepTick); sleepTick = null; sleepAt = 0;
      el.sleepBtn.classList.remove('on'); toast('Sleep timer — stopped playback');
    }
  }, 1000);
}

/* ---------- URL state (?station=… like the reference site) ---------- */
function pushURL() {
  const p = new URLSearchParams();
  if (cur) p.set('station', cur.name);
  if (state.lang !== 'All') p.set('lang', state.lang);
  if (state.tier !== 'all') p.set('category', state.tier);
  if (state.band) p.set('band', state.band);
  const url = p.toString() ? '?' + p.toString() : location.pathname;
  history.replaceState(null, '', url);
}
function readURL() {
  const p = new URLSearchParams(location.search);
  const lang = p.get('lang');
  if (lang && (lang === 'All' || ALL.some(s => langsOf(s).includes(lang)))) state.lang = lang;
  const cat = p.get('category') || p.get('tier');
  if (cat && (cat === 'all' || TIER_ORDER.includes(cat))) state.tier = cat;
  const bd = p.get('band'); if (bd && BANDS.some(b => b.id === bd)) state.band = bd;
  const q = p.get('q'); if (q) { state.q = q; el.q.value = q; el.qWrap.classList.add('has'); }
  const name = p.get('station');
  if (!name) return null;
  if (p.get('autoplay') === '1') state.autoplay = true;
  const want = slug(name);
  return ALL.find(s => slug(s.name) === want) || ALL.find(s => slug(s.name).includes(want)) || null;
}

/* ---------- Controls ---------- */
let qTimer;
el.q.oninput = () => {
  el.qWrap.classList.toggle('has', !!el.q.value);
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    state.q = el.q.value.trim(); state.page = 1;
    buildTierBar(); buildBandBar(); buildDial(); render();
  }, 140);
};
el.qClear.onclick = () => { el.q.value = ''; el.q.dispatchEvent(new Event('input')); el.q.focus(); };
el.genre.onchange = () => { state.genre = el.genre.value; state.page = 1; buildTierBar(); buildBandBar(); buildDial(); render(); };
el.state.onchange = () => { state.st = el.state.value; state.page = 1; buildTierBar(); buildBandBar(); buildDial(); render(); };
el.sort.onchange = () => { state.sort = el.sort.value; render(); };
el.langBtn.onclick = e => { e.stopPropagation(); langOpen(el.langMenu.hidden); };
document.addEventListener('click', e => {
  if (!el.langMenu.hidden && !el.langSel.contains(e.target)) langOpen(false);
});
el.langSel.addEventListener('keydown', e => {
  if (el.langMenu.hidden) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); langOpen(true); }
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); langOpen(false); el.langBtn.focus(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
  else if (e.key === 'Home') { e.preventDefault(); moveCursor(-99); }
  else if (e.key === 'End') { e.preventDefault(); moveCursor(99); }
  else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const c = el.langMenu.querySelector('.cursor');
    if (c) pickLang(c.dataset.code);
  }
});
el.favBtn.onclick = () => {
  state.favsOnly = !state.favsOnly; state.page = 1;
  el.favBtn.classList.toggle('on', state.favsOnly);
  el.favBtn.title = state.favsOnly ? 'Show all stations' : 'Favourites';
  buildTierBar(); buildBandBar(); buildDial(); render();
};
el.playBtn.onclick = () => {
  if (!cur) { const first = visible[0]; if (first) play(first); return; }
  playing ? audio.pause() : audio.play().catch(fail);
};
el.prevBtn.onclick = () => step(-1);
el.nextBtn.onclick = () => step(1);
el.pFav.onclick = () => cur && toggleFav(cur);
el.sleepBtn.onclick = cycleSleep;
el.shareBtn.onclick = async () => {
  if (!cur) return toast('Play a station first');
  const url = location.origin + location.pathname + '?station=' + encodeURIComponent(cur.name);
  try {
    if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: cur.name, url });
    else { await navigator.clipboard.writeText(url); toast(t('link_copied')); }
  } catch { toast('Could not copy link'); }
};
el.vol.oninput = () => { audio.muted = false; audio.volume = el.vol.value / 100; };
el.muteBtn.onclick = () => { audio.muted = !audio.muted; audio.dispatchEvent(new Event('volumechange')); };

/* Theme */
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  store.set('theme', t);
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#0b0d12' : '#f6f7fb';
}
el.themeBtn.onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* Keyboard */
addEventListener('keydown', e => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); el.q.focus(); el.q.select(); return; }
  if (e.key === 'Escape' && typing) { e.target.blur(); return; }
  if (typing) return;
  switch (e.key.toLowerCase()) {
    case ' ': e.preventDefault(); el.playBtn.click(); break;
    case 'n': step(1); break;
    case 'p': step(-1); break;
    case 'f': cur && toggleFav(cur); break;
    case 'm': el.muteBtn.click(); break;
    case 'arrowup': e.preventDefault(); audio.volume = Math.min(1, audio.volume + .05); break;
    case 'arrowdown': e.preventDefault(); audio.volume = Math.max(0, audio.volume - .05); break;
  }
});

function resetAll() {
  Object.assign(state, { lang: 'All', tier: 'all', band: '', genre: '', st: '', q: '', favsOnly: false, page: 1 });
  el.q.value = ''; el.qWrap.classList.remove('has');
  el.favBtn.classList.remove('on');
  syncRail(); buildTierBar(); buildBandBar(); buildDropdowns(); buildDial(); render(); pushURL();
}


/* ---------- Tune Assistant ----------
   A mood maps to stations whose format fits it. Live radio exposes no song-level
   control, so this finds the right station, never a specific track. */
const MOODS = [
  { id: 'motivation', ico: '🔥',
    re: /\b(hits|top ?40|chartbusters|pop|dance|dj|remix|edm|club|rock|metal|energy|masti|dhamaal|workout)\b/i,
    genres: ['Pop & Hits', 'Rock & Indie'],
    words: ['motivation','motivate','motivational','energy','energetic','pump','workout','gym','upbeat','happy','cheer','josh','positive','feel good','feelgood'] },
  { id: 'sad', ico: '😔',
    re: /\b(ghazal|sufi|sad|dard|soulful|unplugged|slow|melody|qawwali|jagjit|mehdi|talat)\b/i,
    genres: ['Ghazal & Sufi', 'Retro & Oldies'],
    words: ['sad','sad song','sad songs','low','feeling low','heartbreak','broken','breakup','cry','crying','alone','lonely','dukh','gham','emotional','dard','ghazal'] },
  { id: 'devotional', ico: '🙏',
    re: /\b(bhakti|devotional|bhajan|kirtan|spiritual|temple|krishna|shiva|hanuman|mantra|gurbani|sikh|jain|christian|gospel|islamic|quran|naat|ayyappa|dharma|vedic|shloka|aarti|katha|guru|sai|durga|ganesh|ram|balaji)\b/i,
    genres: ['Devotional'],
    words: ['devotional','bhakti','bhajan','god','pray','prayer','temple','spiritual','aarti','kirtan','gurbani','religious','mantra','puja','pooja'] },
  { id: 'romantic', ico: '❤️',
    re: /\b(love|romantic|romance|ishq|pyaar|pyar|dil|mohabbat)\b/i, genres: [],
    words: ['romantic','romance','love','love song','love songs','pyar','pyaar','ishq'] },
  { id: 'party', ico: '🎉',
    re: /\b(dj|remix|dance|club|edm|party|mashup|masti|bhangra|dhol|garba|dandiya)\b/i,
    genres: ['Pop & Hits'],
    words: ['party','dance','dj','club','dancing','night out'] },
  { id: 'chill', ico: '🌙',
    re: /\b(chill|lounge|jazz|blues|smooth|relax|meditat|sleep|instrumental|soft|acoustic|flute|sitar|veena|santoor)\b/i,
    genres: ['Chill & Lounge'],
    words: ['chill','relax','relaxing','calm','sleep','sleepy','study','focus','peaceful','soothing','meditation'] },
  { id: 'retro', ico: '📻',
    re: /\b(retro|oldies|old is gold|golden|nostalgi|vintage|90s|80s|70s|60s|yesteryear|purane|sadabahar|evergreen|rafi|lata|kishore|mukesh|asha)\b/i,
    genres: ['Retro & Oldies'],
    words: ['retro','old','oldies','old songs','nostalgia','nostalgic','purane','90s','80s','golden','classic songs'] },
  { id: 'classical', ico: '🎻',
    re: /\b(classical|carnatic|hindustani|raga|raag|semi.?classical|sangeet|tabla|raagam)\b/i,
    genres: ['Classical'], words: ['classical','carnatic','hindustani','raga','raag'] },
  { id: 'folk', ico: '🪕',
    re: /\b(folk|lok geet|bihu|lavani|baul|village|traditional)\b/i,
    genres: ['Folk'], words: ['folk','traditional'] },
  { id: 'news', ico: '📰',
    re: /\b(news|talk|samachar|current affairs|bulletin)\b/i,
    genres: ['News & Talk'], words: ['news','headlines','current affairs'] },
  { id: 'kids', ico: '🧸',
    re: /\b(kids|children|nursery|rhymes|baby)\b/i,
    genres: ['Kids & Family'], words: ['kids','children','rhymes','nursery'] },
];
const FILLER = /\b(play|please|some|me|i|want|need|feeling|feel|am|is|song|songs|music|radio|station|stations|the|a|of|for|mood|something|put|on)\b/g;

function searchStations(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const ql = q.toLowerCase().trim();
  return ALL.filter(s => terms.every(term => s._hay.includes(term)))
    .sort((a, b) =>
      (a.name.toLowerCase() === ql ? 0 : a.name.toLowerCase().startsWith(ql) ? 1 : 2) -
      (b.name.toLowerCase() === ql ? 0 : b.name.toLowerCase().startsWith(ql) ? 1 : 2) ||
      a.rank - b.rank);
}

function moodMatch(text) {
  let q = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q || q.length > 40) return null;
  q = q.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return null;
  for (const m of MOODS)
    for (const w of m.words)
      if (q === w || new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(q))
        return m;
  return null;
}
function moodStations(m) {
  const out = [];
  for (const s of ALL) {
    if (state.hideBlocked && isBlocked(s)) continue;
    const hay = s.name + ' ' + (s.tags || []).join(' ') + ' ' + (s.genres || []).join(' ');
    let score = (hay.match(new RegExp(m.re.source, 'gi')) || []).length * 3;
    score += (s.genres || []).reduce((a, g) => a + (m.genres.includes(g) ? 4 : 0), 0);
    if (!score) continue;
    score += Math.min(s.clicks, 200) / 100;
    if (s.tier === 'mainstream' || s.tier === 'public') score += 1.5;
    out.push([score, s]);
  }
  out.sort((a, b) => b[0] - a[0] || a[1].rank - b[1].rank);
  return out.map(x => x[1]);
}

const chat = {
  log: $('chatLog'), panel: $('chatPanel'), fab: $('chatFab'),
  chips: $('chatChips'), form: $('chatForm'), q: $('chatQ'), close: $('chatClose'),
  started: false,
};

function chatBubble(html, who) {
  const d = document.createElement('div');
  d.className = 'bub ' + who;
  d.innerHTML = html;
  chat.log.appendChild(d);
  chat.log.scrollTop = chat.log.scrollHeight;
  return d;
}
function chatResults(list) {
  const wrap = document.createElement('div');
  wrap.className = 'chatres';
  wrap.innerHTML = list.map(s => {
    const bits = [s.freq ? s.freq + ' ' + s.band : '', (s.langs || [])[0] || '', tierLabel(s.tier)]
      .filter(Boolean).join(' · ');
    return `<button class="chatst${cur && cur.id === s.id ? ' live' : ''}" data-id="${esc(s.id)}">
        ${artHTML(s)}
        <span class="cs"><p class="cn">${esc(s.name)}</p><span class="cm">${esc(bits)}</span></span>
        <span class="cp"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
      </button>`;
  }).join('');
  chat.log.appendChild(wrap);
  wrap.querySelectorAll('.chatst').forEach(b => b.onclick = () => {
    const s = ALL.find(x => x.id === b.dataset.id);
    if (!s) return;
    toggle(s);
    wrap.querySelectorAll('.chatst').forEach(x => x.classList.toggle('live', x === b));
  });
  chat.log.scrollTop = chat.log.scrollHeight;
}
function chatChips() {
  chat.chips.innerHTML = MOODS.slice(0, 6)
    .map(m => `<button class="cchip" data-mood="${m.id}">${m.ico} ${esc(t('m_' + m.id))}</button>`).join('');
  chat.chips.querySelectorAll('.cchip').forEach(b =>
    b.onclick = () => chatAsk(t('m_' + b.dataset.mood), b.dataset.mood));
}
function chatAsk(shown, forcedMood) {
  chatBubble(esc(shown), 'me');
  const m = forcedMood ? MOODS.find(x => x.id === forcedMood) : moodMatch(shown);
  let hits;
  if (m) {
    hits = moodStations(m);
    if (hits.length) {
      chatBubble(`${m.ico} <b>${esc(t('m_' + m.id))}</b> — ` + esc(t('chat_found', { n: hits.length })), 'bot');
      chatResults(hits.slice(0, 5));
      const b = document.createElement('button');
      b.className = 'cchip';
      b.style.alignSelf = 'flex-start';
      b.textContent = '🎲 ' + t('chat_surprise');
      b.onclick = () => { const p = hits.slice(0, 25); toggle(p[Math.floor(Math.random() * p.length)]); };
      chat.log.appendChild(b);
      chat.log.scrollTop = chat.log.scrollHeight;
      return;
    }
  }
  hits = searchStations(shown).filter(s => !(state.hideBlocked && isBlocked(s)));
  if (hits.length) {
    chatBubble(esc(t('chat_found', { n: hits.length })), 'bot');
    chatResults(hits.slice(0, 5));
  } else {
    chatBubble(esc(t('chat_none')), 'bot');
  }
}
function chatOpen(on) {
  chat.panel.hidden = !on;
  chat.fab.classList.toggle('open', on);
  chat.fab.setAttribute('aria-expanded', String(on));
  if (on && !chat.started) {
    chat.started = true;
    chatBubble(t('chat_greet'), 'bot');
  }
  if (on) { chatChips(); setTimeout(() => chat.q.focus(), 60); }
}
chat.fab.onclick = () => chatOpen(true);
chat.close.onclick = () => chatOpen(false);
chat.form.onsubmit = e => {
  e.preventDefault();
  const v = chat.q.value.trim();
  if (!v) return;
  chat.q.value = '';
  chatAsk(v);
};


/* ---------- Playlists (Neon) ----------
   Username-only identity: whoever types the name gets that account. It is a
   label, not authentication, so nothing private belongs in here. Favourites
   deliberately stay in localStorage - they are per-device and need no account. */
const PL = {
  panel: $('plPanel'), body: $('plBody'), user: $('plUser'),
  title: $('plTitle'), close: $('plClose'), save: $('pSave'),
  me: null, lists: [], open: null, busy: false,
};
try { PL.me = JSON.parse(localStorage.getItem('ri.user') || 'null'); } catch {}

async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || 'Request failed');
  return d;
}
const searchLinks = tr => {
  const q = encodeURIComponent([tr.artist, tr.title].filter(Boolean).join(' '));
  return `<span class="tlinks">
    <a class="tlink sp" target="_blank" rel="noopener" title="Find on Spotify"
       href="https://open.spotify.com/search/${q}">
      <svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-9-1a.6.6 0 1 1-.3-1.2c3.9-.9 7.3-.5 10 1.1.3.2.4.6.2.9Zm1.2-2.7a.8.8 0 0 1-1 .3c-2.7-1.7-6.9-2.2-10.1-1.2a.8.8 0 1 1-.4-1.5c3.7-1.1 8.3-.6 11.4 1.4.3.2.4.7.1 1Zm.1-2.8C14.7 8.9 9.5 8.7 6.4 9.7a.9.9 0 1 1-.5-1.8c3.6-1.1 9.3-.9 13 1.3a.9.9 0 1 1-1 1.6Z"/></svg></a>
    <a class="tlink yt" target="_blank" rel="noopener" title="Find on YouTube"
       href="https://www.youtube.com/results?search_query=${q}">
      <svg viewBox="0 0 24 24"><path d="M23 12s0-3.6-.5-5.3a2.7 2.7 0 0 0-1.9-1.9C18.9 4.3 12 4.3 12 4.3s-6.9 0-8.6.5a2.7 2.7 0 0 0-1.9 1.9C1 8.4 1 12 1 12s0 3.6.5 5.3c.3 1 1 1.7 1.9 1.9 1.7.5 8.6.5 8.6.5s6.9 0 8.6-.5a2.7 2.7 0 0 0 1.9-1.9C23 15.6 23 12 23 12ZM9.8 15.3V8.7l5.7 3.3-5.7 3.3Z"/></svg></a>
  </span>`;
};

function plOpen(on) {
  PL.panel.hidden = !on;
  if (on) plRender();
}
function plSetUser(u) {
  PL.me = u;
  try { u ? localStorage.setItem('ri.user', JSON.stringify(u))
          : localStorage.removeItem('ri.user'); } catch {}
  PL.user.textContent = u ? u.username : '';
}

async function plRender(err) {
  const b = PL.body;
  if (!PL.me) {
    PL.title.textContent = t('pl_signin');
    b.innerHTML = `<p class="plintro">${esc(t('pl_intro'))}</p>
      <form class="plform" id="plLogin">
        <input id="plName" maxlength="24" autocomplete="nickname" spellcheck="false"
               placeholder="${esc(t('pl_username'))}" aria-label="${esc(t('pl_username'))}">
        <button type="submit">${esc(t('pl_go'))}</button>
      </form>
      <p class="plnote">${esc(t('pl_rule'))}</p>
      ${err ? `<p class="plerr">${esc(err)}</p>` : ''}
      <p class="plnote">${esc(t('pl_warn'))}</p>`;
    $('plLogin').onsubmit = async e => {
      e.preventDefault();
      const v = $('plName').value.trim();
      if (!v) return;
      try {
        const d = await api('login', { method: 'POST', body: JSON.stringify({ username: v }) });
        plSetUser(d.user); PL.lists = d.playlists; PL.open = null; plRender();
      } catch (ex) { plRender(ex.message); }
    };
    return;
  }

  if (PL.open) {                                    // one playlist's tracks
    const p = PL.lists.find(x => String(x.id) === String(PL.open));
    PL.title.textContent = p ? p.name : t('pl_title');
    b.innerHTML = `<button class="plback" id="plBack">← ${esc(t('pl_all'))}</button>
                   <div class="pllist" id="plTracks"><p class="plempty">…</p></div>`;
    $('plBack').onclick = () => { PL.open = null; plRender(); };
    try {
      const d = await api(`tracks?username=${encodeURIComponent(PL.me.username)}&playlist=${PL.open}`);
      $('plTracks').innerHTML = d.tracks.length ? d.tracks.map(tr => `
        <div class="pltrack">
          <span class="tt">
            <p class="tn">${esc(tr.title)}</p>
            ${tr.artist ? `<div class="ta">${esc(tr.artist)}</div>` : ''}
            <div class="tv">📻 ${esc(tr.station_name || '—')}${tr.station_freq ? ' · ' + esc(tr.station_freq) + ' ' + esc(tr.station_band) : ''}</div>
          </span>
          ${searchLinks(tr)}
          <button class="pldel" data-track="${tr.id}" aria-label="Remove">&times;</button>
        </div>`).join('') : `<p class="plempty">${esc(t('pl_no_tracks'))}</p>`;
      $('plTracks').querySelectorAll('[data-track]').forEach(btn => btn.onclick = async () => {
        try {
          await api(`tracks?username=${encodeURIComponent(PL.me.username)}&id=${btn.dataset.track}`,
                    { method: 'DELETE' });
          plRefreshLists(); plRender();
        } catch (ex) { toast(ex.message); }
      });
    } catch (ex) { $('plTracks').innerHTML = `<p class="plerr">${esc(ex.message)}</p>`; }
    return;
  }

  PL.title.textContent = t('pl_title');
  b.innerHTML = `
    <form class="plform" id="plNew">
      <input id="plNewName" maxlength="60" placeholder="${esc(t('pl_new'))}" aria-label="${esc(t('pl_new'))}">
      <button type="submit">${esc(t('pl_create'))}</button>
    </form>
    ${err ? `<p class="plerr">${esc(err)}</p>` : ''}
    <div class="pllist">
      ${PL.lists.length ? PL.lists.map(p => `
        <div class="plitem">
          <button class="pn" data-open="${p.id}" style="background:none;border:0;padding:0;color:inherit;font:inherit;text-align:left">${esc(p.name)}</button>
          <span class="pc">${p.tracks}</span>
          <button class="pldel" data-del="${p.id}" aria-label="Delete">&times;</button>
        </div>`).join('') : `<p class="plempty">${esc(t('pl_none'))}</p>`}
    </div>
    <p class="plnote">${esc(t('pl_warn'))} · <a href="#" id="plOut">${esc(t('pl_signout'))}</a></p>`;

  $('plNew').onsubmit = async e => {
    e.preventDefault();
    const v = $('plNewName').value.trim();
    if (!v) return;
    try {
      await api('playlists', { method: 'POST',
        body: JSON.stringify({ username: PL.me.username, name: v }) });
      await plRefreshLists(); plRender();
    } catch (ex) { plRender(ex.message); }
  };
  b.querySelectorAll('[data-open]').forEach(x => x.onclick = () => { PL.open = x.dataset.open; plRender(); });
  b.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => {
    try {
      await api(`playlists?username=${encodeURIComponent(PL.me.username)}&id=${x.dataset.del}`,
                { method: 'DELETE' });
      await plRefreshLists(); plRender();
    } catch (ex) { toast(ex.message); }
  });
  $('plOut').onclick = e => { e.preventDefault(); plSetUser(null); PL.lists = []; plRender(); };
}

async function plRefreshLists() {
  if (!PL.me) return;
  try {
    const d = await api('playlists?username=' + encodeURIComponent(PL.me.username));
    PL.lists = d.playlists;
  } catch {}
}

/* Capture whatever the current station is playing right now. */
async function saveCurrentTrack() {
  if (!cur) return toast(t('pl_nothing'));
  if (!PL.me) { plOpen(true); return; }
  if (!PL.lists.length) { plOpen(true); return toast(t('pl_need_list')); }
  if (PL.busy) return;
  PL.busy = true;
  toast(t('pl_reading'));
  try {
    let np = await api('nowplaying?url=' + encodeURIComponent(cur.url)
      + '&station=' + encodeURIComponent(cur.name));

    // The station publishes nothing usable - listen to the audio instead.
    let triedId = false;
    if (!np.title) {
      triedId = true;
      toast(t('pl_listening'));
      try {
        const id = await api('identify?url=' + encodeURIComponent(cur.url));
        if (id.title) np = { title: [id.artist, id.title].filter(Boolean).join(' - ') };
      } catch (ex) {
        // Say which thing failed - "no track info" is misleading when it was
        // the recognition service that fell over.
        toast(/not set up|not_configured/i.test(ex.message)
          ? ex.message
          : t('pl_id_failed', { why: ex.message }));
        return;
      }
    }
    if (!np.title) { toast(t(triedId ? 'pl_no_id' : 'pl_no_meta', { name: cur.name })); return; }
    const target = PL.lists[0];
    const d = await api('tracks', { method: 'POST', body: JSON.stringify({
      username: PL.me.username, playlist: target.id, raw_title: np.title,
      station_id: cur.id, station_name: cur.name,
      station_freq: cur.freq || null, station_band: cur.band || null }) });
    if (d.duplicate) toast(t('pl_dupe'));
    else toast(t('pl_saved', { title: d.track.title, list: target.name }));
    await plRefreshLists();
    if (!PL.panel.hidden) plRender();
  } catch (ex) {
    toast(ex.message);
  } finally { PL.busy = false; }
}

PL.btn = $('plBtn');
PL.btn.onclick = () => plOpen(PL.panel.hidden);
PL.save.onclick = saveCurrentTrack;
PL.close.onclick = () => plOpen(false);
if (PL.me) { PL.user.textContent = PL.me.username; plRefreshLists(); }


/* ---------- Recorder ----------
   Records the raw stream bytes in the browser and saves them straight to the
   device. Nothing touches the server. Most stations send an
   Access-Control-Allow-Origin header, which is what makes this possible at all;
   the few that do not simply cannot be read by a web page. */
const REC = {
  btn: $('pRec'), bar: $('recBar'), time: $('recTime'), size: $('recSize'),
  on: false, chunks: [], bytes: 0, started: 0, ctrl: null, timer: null, station: null, reconnects: 0,
};
const MAX_REC_BYTES = 220 * 1024 * 1024;      // ~3h at 160kbps; guards the tab's memory
const fmtClock = ms => {
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0');
};
const fmtMB = b => b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB';

function recTick() {
  REC.time.textContent = fmtClock(Date.now() - REC.started);
  REC.size.textContent = '· ' + fmtMB(REC.bytes)
    + (REC.reconnects ? ' · ' + REC.reconnects + '↻' : '');
}

async function recStart() {
  if (!cur) return toast(t('pl_nothing'));
  if (/\.m3u8(\?|$)/i.test(cur.url)) return toast(t('rec_hls'));

  REC.station = cur;
  REC.chunks = []; REC.bytes = 0; REC.reconnects = 0; REC.started = Date.now();
  REC.ctrl = new AbortController();
  REC.on = true;
  REC.btn.classList.add('rec');
  REC.bar.classList.add('on');
  recTick();
  REC.timer = setInterval(recTick, 500);
  toast(t('rec_started', { name: cur.name }));

  // Many stations drop the connection every few seconds. Reconnect and keep
  // appending, so a long recording survives a flaky server.
  const url = cur.url;
  let emptyRuns = 0, reconnects = 0;
  while (REC.on && REC.bytes < MAX_REC_BYTES) {
    let gotThisRound = 0;
    try {
      const r = await fetch(url, { signal: REC.ctrl.signal, cache: 'no-store' });
      if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
      const reader = r.body.getReader();
      while (REC.on) {
        const { done, value } = await reader.read();
        if (done) break;                      // server closed - we reconnect below
        REC.chunks.push(value);
        REC.bytes += value.length;
        gotThisRound += value.length;
        if (REC.bytes >= MAX_REC_BYTES) { toast(t('rec_full')); break; }
      }
      try { await reader.cancel(); } catch {}
    } catch (err) {
      if (err.name === 'AbortError') break;   // the user pressed stop
      if (REC.bytes === 0) {                  // never got anything: CORS or dead
        recReset();
        return toast(t('rec_blocked', { name: (REC.station || cur).name }));
      }
    }
    if (!REC.on) break;
    emptyRuns = gotThisRound > 0 ? 0 : emptyRuns + 1;
    if (emptyRuns >= 3) { toast(t('rec_dropped')); break; }
    reconnects++;
    REC.reconnects = reconnects;
    await new Promise(r => setTimeout(r, 400));
  }
  if (REC.on) recStop();
}

function recReset() {
  REC.on = false;
  clearInterval(REC.timer);
  REC.btn.classList.remove('rec');
  REC.bar.classList.remove('on');
  REC.chunks = []; REC.bytes = 0;
}

function recStop() {
  if (!REC.on) return;
  const chunks = REC.chunks, bytes = REC.bytes, station = REC.station || cur;
  const secs = Math.round((Date.now() - REC.started) / 1000);
  REC.on = false;
  try { REC.ctrl && REC.ctrl.abort(); } catch {}
  clearInterval(REC.timer);
  REC.btn.classList.remove('rec');
  REC.bar.classList.remove('on');

  if (bytes < 8000) { recReset(); return toast(t('rec_empty')); }

  // Raw stream bytes are already MP3/AAC frames, so they save as a playable file.
  const isAac = /aac/i.test(station.codec || '');
  const blob = new Blob(chunks, { type: isAac ? 'audio/aac' : 'audio/mpeg' });
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-');
  const safe = station.name.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safe} ${stamp}.${isAac ? 'aac' : 'mp3'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  REC.chunks = []; REC.bytes = 0;
  toast(t('rec_saved', { size: fmtMB(bytes), time: fmtClock(secs * 1000) }));
}

REC.btn.onclick = () => (REC.on ? recStop() : recStart());
// Leaving mid-recording would silently bin it.
addEventListener('beforeunload', e => {
  if (REC.on) { e.preventDefault(); e.returnValue = ''; }
});

/* ---------- New music shelf ----------
   Songs come from /api/browse (filled daily from label uploads + iTunes).
   The language rail filters new releases too; the chart is all-India. */
const shelf = { tab: 'new', data: { new: null, top: null }, busy: {}, key: '' };
const shelfEl = { box: $('shelf'), row: $('shelfRow'), sub: $('shelfSub'), tabs: $('shelfTabs') };

async function loadShelf(tab) {
  if (shelf.data[tab] || shelf.busy[tab]) return;
  shelf.busy[tab] = true;
  try {
    const r = await fetch('/api/browse?section=' + tab);
    shelf.data[tab] = r.ok ? ((await r.json()).songs || []) : [];
  } catch { shelf.data[tab] = []; }
  shelf.busy[tab] = false;
  shelf.key = '';
  renderShelf();
}

function shelfList() {
  const all = shelf.data[shelf.tab] || [];
  return shelf.tab === 'new' && state.lang !== 'All' ? all.filter(s => s.language === state.lang) : all;
}

function ago(date) {
  const d = Math.round((Date.now() - new Date(date + 'T00:00:00')) / 864e5);
  return d <= 0 ? t('rel_today') : t('rel_days', { n: d });
}

function songCardHTML(s, i) {
  const badge = shelf.tab === 'top' ? `#${s.rank}` : (s.release_date ? ago(s.release_date) : '');
  const art = s.cover_url
    ? `<img src="${esc(s.cover_url.replace('600x600bb', '300x300bb'))}" alt="" loading="lazy" decoding="async">`
    : `<span class="ph">${esc(initials(s.title))}</span>`;
  return `<button class="song${song && song.id === s.id ? ' on' : ''}" data-i="${i}"
      title="${esc(s.title)} — ${esc(s.artists || '')}">
    <span class="cover">${art}<span class="cplay"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span></span>
    <b class="sn">${esc(s.title)}</b>
    <span class="sa">${esc(s.artists || '')}</span>
    <span class="sb">${esc(badge)}${s.youtube_id ? '' : ` · ${esc(t('song_preview_short'))}`}</span>
  </button>`;
}

function renderShelf() {
  const key = shelf.tab + '|' + state.lang + '|' + UI;
  if (shelf.data[shelf.tab] == null) { loadShelf(shelf.tab); return; }
  if (key === shelf.key) return;              // nothing changed - keep images in place
  shelf.key = key;
  // No songs at all means the API is unreachable (e.g. the plain static dev server).
  if (!shelf.data.new?.length && !shelf.data.top?.length) { shelfEl.box.hidden = true; return; }
  shelfEl.box.hidden = false;
  const list = shelfList();
  const langOn = shelf.tab === 'new' && state.lang !== 'All';
  shelfEl.sub.textContent = shelf.tab === 'top' ? t('shelf_sub_top')
    : langOn ? t('shelf_sub_new_x', { lang: state.lang }) : t('shelf_sub_new');
  shelfEl.row.innerHTML = list.length
    ? list.map(songCardHTML).join('')
    : `<p class="shelf-empty">${esc(t('shelf_none', { lang: state.lang }))}</p>`;
  shelfEl.row.scrollLeft = 0;
  shelfEl.row.querySelectorAll('.song').forEach(b =>
    b.onclick = () => playSong(list, Number(b.dataset.i)));
}

shelfEl.tabs.querySelectorAll('.chip').forEach(b => b.onclick = () => {
  shelf.tab = b.dataset.tab;
  shelfEl.tabs.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  renderShelf();
});

/* ---------- Song player ----------
   Full songs play in YouTube's embedded player (the label's own upload);
   songs without one fall back to the 30-second iTunes preview.
   Radio and songs never play at once: starting a song pauses the station and
   remembers it, so "Back to <station>" (or the end of the queue) returns there. */
const dock = {
  box: $('songDock'), media: $('dockMedia'), cover: $('dockCover'), title: $('dockTitle'),
  sub: $('dockSub'), next: $('dockNext'), back: $('dockBack'), open: $('dockOpen'), close: $('dockClose'),
};
const preview = new Audio();
let song = null, queue = [], qi = -1, resumeStation = null, yt = null, ytReady = null;

function loadYouTube() {
  return ytReady ??= new Promise(resolve => {
    window.onYouTubeIframeAPIReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
}

async function playSong(list, i) {
  if (!list[i]) return;
  queue = list; qi = i; song = list[i];
  if (cur && playing) { resumeStation = cur; audio.pause(); }

  dock.box.hidden = false;
  dock.title.textContent = song.title;
  dock.sub.textContent = [song.artists, song.album].filter(Boolean).join(' · ');
  dock.next.hidden = qi >= queue.length - 1;
  dock.back.hidden = !resumeStation;
  if (resumeStation) dock.back.textContent = t('back_radio', { name: resumeStation.name });
  const shown = shelfList();
  shelfEl.row.querySelectorAll('.song').forEach(b => b.classList.toggle('on', shown[+b.dataset.i]?.id === song.id));
  document.title = `▶ ${song.title} — RadioHub`;
  songSession();

  if (song.youtube_id) {
    preview.pause();
    dock.cover.hidden = true;
    dock.media.classList.remove('still');
    dock.open.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(song.youtube_id);
    dock.open.textContent = t('song_on_youtube');
    await loadYouTube();
    if (yt) yt.loadVideoById(song.youtube_id);
    else {
      yt = new YT.Player('ytPlayer', {
        videoId: song.youtube_id,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: { onStateChange: e => { if (e.data === YT.PlayerState.ENDED) nextSong(); } },
      });
    }
  } else {
    if (yt) yt.stopVideo();
    dock.media.classList.add('still');
    dock.cover.hidden = !song.cover_url;
    dock.cover.src = song.cover_url || '';
    dock.open.href = 'https://www.youtube.com/results?search_query=' +
      encodeURIComponent(`${song.title} ${song.artists || ''}`);
    dock.open.textContent = t('song_find_full');
    if (song.preview_url) {
      preview.src = song.preview_url;
      preview.volume = audio.volume;
      preview.play().catch(() => toast(t('song_tap')));
      toast(t('song_preview'));
    }
  }
}

function nextSong() {
  if (qi < queue.length - 1) return playSong(queue, qi + 1);
  // End of the list: back to the station that was on before, if any.
  const back = resumeStation;
  closeSong();
  if (back) { play(back); toast(t('back_radio', { name: back.name })); }
}

function closeSong() {
  if (!song) return;
  if (yt) yt.stopVideo();
  preview.pause();
  song = null; queue = []; qi = -1; resumeStation = null;
  dock.box.hidden = true;
  shelfEl.row.querySelectorAll('.song.on').forEach(b => b.classList.remove('on'));
  if (!(cur && playing)) document.title = 'RadioHub — ' + t('tagline');
}

function songSession() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title, artist: song.artists || '', album: song.album || 'RadioHub',
    artwork: song.cover_url ? [{ src: song.cover_url, sizes: '600x600' }] : [],
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => nextSong());
  navigator.mediaSession.setActionHandler('play', () => song?.youtube_id ? yt?.playVideo() : preview.play());
  navigator.mediaSession.setActionHandler('pause', () => song?.youtube_id ? yt?.pauseVideo() : preview.pause());
}

preview.addEventListener('ended', nextSong);
dock.next.onclick = nextSong;
dock.close.onclick = closeSong;
dock.back.onclick = () => { const back = resumeStation; closeSong(); if (back) play(back); };
// Tuning a station while a song plays hands the speakers back to the radio.
audio.addEventListener('play', () => { if (song) closeSong(); });
// Fetch YouTube's player script as soon as someone reaches for a song, so the
// tap that follows still counts as the user gesture autoplay needs.
['pointerover', 'focusin', 'touchstart'].forEach(ev =>
  shelfEl.box.addEventListener(ev, loadYouTube, { once: true, passive: true }));

/* ---------- Boot ---------- */
setTheme(store.get('theme', 'dark'));
setUI(UI);
buildRail();
buildLangSelect();
buildTierBar();
buildBandBar();
buildDropdowns();
buildDial();
render();
audio.dispatchEvent(new Event('volumechange'));

const deep = readURL();
if (state.q || state.band || state.tier !== 'all') {
  // ?q= / ?band= / ?category= arrive after the first paint - re-render for them.
  buildTierBar(); buildBandBar(); buildDropdowns(); buildDial(); render();
}
if (deep) {
  syncRail(); buildTierBar(); buildDropdowns(); render();
  // Autoplay is blocked until the user interacts, so cue the station and wait.
  cur = deep;
  el.player.classList.add('up');
  el.pArt.outerHTML = artHTML(deep).replace('class="art"', 'class="art" id="pArt"');
  el.pArt = $('pArt');
  el.pName.textContent = deep.name;
  syncFavUI();
  play(deep);
} else if (recents.length) {
  const last = ALL.find(s => s.id === recents[0]);
  if (last) {
    cur = last;
    el.player.classList.add('up');
    el.pArt.outerHTML = artHTML(last).replace('class="art"', 'class="art" id="pArt"');
    el.pArt = $('pArt');
    el.pName.textContent = last.name;
    setLive(t('st_ready'));
    syncFavUI();
  }
}
})();
