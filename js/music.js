/* ============================================================================
   StreamVault Music — standalone music page (music.html)
   Full-length CC/public-domain audio from Internet Archive, plus optional
   30-second iTunes previews. Native <audio> player with queue, shuffle,
   repeat, Media Session integration and a slide-in "Up next" drawer.
   ============================================================================ */

const $ = (id) => document.getElementById(id);

/** Curated moods / genres — each one is just a search term. */
const GENRES = [
  { id: 'top',     label: 'Open Music', term: 'music' },
  { id: 'pop',     label: 'Pop',      term: 'pop hits' },
  { id: 'hiphop',  label: 'Hip-Hop',  term: 'hip hop' },
  { id: 'rock',    label: 'Rock',     term: 'rock classics' },
  { id: 'jazz',    label: 'Jazz',     term: 'jazz' },
  { id: 'lofi',    label: 'Lo-Fi',    term: 'lofi beats' },
  { id: 'workout', label: 'Workout',  term: 'workout' },
  { id: 'focus',   label: 'Focus',    term: 'focus' },
];
const DEFAULT_GENRE = GENRES[0];
const VOL_KEY = 'sv:music:volume';
const PREF_KEY = 'sv:music';
const LIBRARY_KEY = 'sv:music:library:v1';
const JAMENDO_KEY = 'sv:music:jamendoClientId';
// Heart vector paths ported from LevyraIonicons.kt (MIT; see licenses/LEVYRA-NOTICE.md).
const LEVYRA_HEART_FILLED = 'M256,448a32,32,0,0,1-18-5.57c-78.59-53.35-112.62-89.93-131.39-112.8-40-48.75-59.15-98.8-58.61-153C48.63,114.52,98.46,64,159.08,64c44.08,0,74.61,24.83,92.39,45.51a6,6,0,0,0,9.06,0C278.31,88.81,308.84,64,352.92,64,413.54,64,463.37,114.52,464,176.64c.54,54.21-18.63,104.26-58.61,153-18.77,22.87-52.8,59.45-131.39,112.8A32,32,0,0,1,256,448Z';
const LEVYRA_HEART_OUTLINE = 'M352.92,80C288,80,256,144,256,144s-32-64-96.92-64C106.32,80,64.54,124.14,64,176.81c-1.1,109.33,86.73,187.08,183,252.42a16,16,0,0,0,18,0c96.26-65.34,184.09-143.09,183-252.42C447.46,124.14,405.68,80,352.92,80Z';

const state = {
  tracks: [],        // current result list
  queue: [],         // playable queue (mirrors tracks until the user jumps)
  index: -1,         // current position in queue
  playing: false,
  shuffle: false,
  repeat: false,
  loading: false,
  genreId: DEFAULT_GENRE.id,
  source: 'archive',
  term: DEFAULT_GENRE.term,
  request: 0,
  playbackRequest: 0,
  ctrl: null,
  view: 'discover',
  library: [],
  visibleTracks: [],
  collection: null,
  lyricsCache: new Map(),
  lyricsRequest: 0,
  lyricsOpen: false,
  lyricsRequestedKey: null,
};

const audio = $('music-audio');
const els = {
  search: $('music-search'), clear: $('music-clear'), chips: $('music-chips'),
  heading: $('music-heading'), sub: $('music-sub'), count: $('music-count'),
  grid: $('music-grid'), empty: $('music-empty'), emptyTitle: $('music-empty-title'),
  emptyText: $('music-empty-text'), retry: $('music-retry'),
  player: $('music-player'), play: $('mp-play'), prev: $('mp-prev'), next: $('mp-next'),
  viewTabs: $('music-view-tabs'), viewBack: $('music-view-back'), lyricsToggle: $('mp-lyrics-toggle'),
  lyrics: $('music-lyrics'), lyricsClose: $('ml-close'), lyricsTrack: $('ml-track'), lyricsBody: $('ml-body'),
  shuffle: $('mp-shuffle'), repeat: $('mp-repeat'),
  title: $('mp-title'), artist: $('mp-artist'), cover: $('mp-cover'),
  time: $('mp-time'), dur: $('mp-dur'), seek: $('mp-seek'), volume: $('mp-volume'),
  queue: $('music-queue'), queueList: $('mq-list'), queueEmpty: $('mq-empty'),
  queueToggle: $('mp-queue-toggle'), queueCount: $('mp-queue-count'),
  queueClose: $('mq-close'), scrim: $('mq-scrim'), heroStats: $('music-hero-stats'),
  jamendoModal: $('jamendo-modal'), jamendoForm: $('jamendo-form'),
  jamendoInput: $('jamendo-client-id'), jamendoError: $('jamendo-error'),
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const art = (url, size = 300) => String(url || '').replace(/([/.])\d+x\d+bb\.(jpg|png)/, `$1${size}x${size}bb.$2`);

function savePreferences() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ shuffle: state.shuffle, repeat: state.repeat })); }
  catch { /* private mode or storage unavailable */ }
}

function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    state.shuffle = saved.shuffle === true;
    state.repeat = saved.repeat === true;
  } catch { /* use defaults */ }
  try {
    const savedLibrary = JSON.parse(localStorage.getItem(LIBRARY_KEY) || '[]');
    state.library = Array.isArray(savedLibrary) ? savedLibrary.slice(0, 250) : [];
  } catch { state.library = []; }
}

function trackKey(track) {
  const source = track?.sourceKey || (track?.archiveId ? 'archive' : 'itunes');
  const id = track?.trackId || track?.archiveId || `${track?.trackName || ''}|${track?.artistName || ''}`;
  return `${source}:${id}`;
}

function isFavorite(track) {
  const key = trackKey(track);
  return state.library.some((saved) => trackKey(saved) === key);
}

function saveLibrary() {
  try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(state.library.slice(0, 250))); }
  catch { /* browser storage may be disabled or full */ }
}

function toggleFavorite(track) {
  if (isFavorite(track)) state.library = state.library.filter((saved) => trackKey(saved) !== trackKey(track));
  else state.library = [track, ...state.library].slice(0, 250);
  saveLibrary();
  renderTracks();
}

function fmt(ms) {
  if (!ms || !Number.isFinite(ms)) return '0:00';
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function itunesUrl(term, limit = 40) {
  const p = new URLSearchParams({ media: 'music', entity: 'song', limit: String(limit), term });
  return `https://itunes.apple.com/search?${p.toString()}`;
}

function jamendoClientId() {
  try { return localStorage.getItem(JAMENDO_KEY)?.trim() || ''; }
  catch { return ''; }
}

function jamendoJsonp(term, limit = 40) {
  const clientId = jamendoClientId();
  if (!clientId) return Promise.reject(new Error('Jamendo Client ID is not configured'));
  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    callback: `svJamendoCallback${Date.now()}${Math.floor(Math.random() * 1e6)}`,
    limit: String(limit),
    audioformat: 'mp32',
    imagesize: '300',
    type: 'albumtrack single',
    include: 'licenses,musicinfo',
    ccnc: 'false',
    ccnd: 'false',
  });
  if (term) params.set('search', term);
  else params.set('order', 'popularity_month');
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://api.jamendo.com/v3.0/tracks/?${params.toString()}`;
  const callback = params.get('callback');

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => finish(new Error('Jamendo request timed out')), 15000);
    const cleanup = () => {
      window.clearTimeout(timer);
      try { delete window[callback]; } catch { window[callback] = undefined; }
      script.remove();
    };
    const finish = (error, data) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(data);
    };
    window[callback] = (data) => finish(null, data);
    script.onerror = () => finish(new Error('Jamendo could not be reached'));
    document.head.appendChild(script);
  });
}

function isJamendoLicenseAllowed(url) {
  // The site can show CC BY / BY-SA music with attribution. Exclude NC/ND and
  // any provider-only license unless the site's owner has separate permission.
  return /creativecommons\.org\/licenses\/by(?:-sa)?\//i.test(String(url || ''));
}

function normalizeJamendoTrack(item) {
  if (!item?.id || !item.audio || !isJamendoLicenseAllowed(item.license_ccurl)) return null;
  return {
    trackId: item.id,
    trackName: item.name || 'Untitled',
    artistName: item.artist_name || 'Unknown artist',
    collectionName: item.album_name || 'Single',
    artworkUrl100: item.album_image || item.image || '',
    previewUrl: item.audio,
    trackViewUrl: item.shareurl || item.shorturl || '',
    licenseUrl: item.license_ccurl,
    trackTimeMillis: Number(item.duration || 0) * 1000,
    primaryGenreName: 'Jamendo',
    isFull: true,
    sourceKey: 'jamendo',
  };
}

function licenseLabel(url) {
  const match = String(url || '').match(/creativecommons\.org\/licenses\/([^/]+)/i);
  return match ? `CC ${match[1].toUpperCase()}` : '';
}

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function openJamendoSetup() {
  els.jamendoInput.value = jamendoClientId();
  els.jamendoError.textContent = '';
  els.jamendoError.hidden = true;
  els.jamendoModal.hidden = false;
  els.jamendoInput.focus();
}

function closeJamendoSetup() {
  els.jamendoModal.hidden = true;
}

function setMusicSourceButtons(source) {
  document.querySelectorAll('.music-source').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.source === source));
  });
}

function archiveSearchUrl(term, limit = 30) {
  // Restrict results to audio items whose declared rights are Creative Commons
  // (including CC0/public-domain dedication). Rights are checked again on play.
  const words = String(term || '').trim().split(/\s+/).filter(Boolean)
    .map((word) => {
      const safe = word.replace(/[():"\\]/g, '');
      return `(title:${safe} OR creator:${safe})`;
    })
    .join(' AND ');
  const query = `mediatype:audio AND licenseurl:*creativecommons.org*${words ? ` AND (${words})` : ''}`;
  const p = new URLSearchParams({ q: query, rows: String(limit), output: 'json', page: '1' });
  ['identifier', 'title', 'creator', 'collection', 'licenseurl', 'year'].forEach((field) => p.append('fl[]', field));
  p.append('sort[]', 'downloads desc');
  return `https://archive.org/advancedsearch.php?${p.toString()}`;
}

function isOpenLicense(url) {
  return /creativecommons\.org\/(licenses|publicdomain)\//i.test(String(url || ''));
}

function normalizeArchiveDoc(doc) {
  const id = doc.identifier;
  if (!id) return null;
  const licenseUrl = Array.isArray(doc.licenseurl) ? doc.licenseurl[0] : doc.licenseurl;
  if (!isOpenLicense(licenseUrl)) return null;
  const creator = Array.isArray(doc.creator) ? doc.creator.join(', ') : (doc.creator || 'Internet Archive contributor');
  const collection = Array.isArray(doc.collection) ? doc.collection[0] : (doc.collection || 'Internet Archive');
  return {
    archiveId: id,
    trackName: Array.isArray(doc.title) ? doc.title[0] : (doc.title || id),
    artistName: creator,
    collectionName: collection,
    artworkUrl100: `https://archive.org/services/img/${encodeURIComponent(id)}`,
    licenseUrl,
    year: doc.year || '',
    trackTimeMillis: 0,
    primaryGenreName: 'Full track',
    isFull: true,
  };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderChips() {
  els.chips.innerHTML = '';
  GENRES.forEach((g) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `music-chip${g.id === state.genreId ? ' active' : ''}`;
    b.textContent = g.label;
    b.addEventListener('click', () => load(g.term, g.id, g.label));
    els.chips.appendChild(b);
  });
}

function renderLoading() {
  els.grid.innerHTML = '';
  for (let i = 0; i < 10; i++) {
    const sk = document.createElement('div');
    sk.className = 'music-skel';
    sk.innerHTML = '<span class="sk-art"></span><span class="sk-line"></span><span class="sk-line short"></span>';
    els.grid.appendChild(sk);
  }
  els.count.textContent = 'Searching…';
}

function trackCard(track, i) {
  const card = document.createElement('article');
  card.className = 'music-card' + (i === state.index ? ' playing' : '');

  const hit = document.createElement('button');
  hit.type = 'button';
  hit.className = 'mc-hit';
  hit.setAttribute('aria-label', `Play ${track.trackName} by ${track.artistName}`);
  const cover = document.createElement('span');
  cover.className = 'mc-art';
  const img = document.createElement('img');
  img.src = art(track.artworkUrl100, 300);
  img.alt = '';
  img.loading = 'lazy';
  cover.appendChild(img);
  const play = document.createElement('span');
  play.className = 'mc-play';
  play.innerHTML = '<svg class="ic-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
    + '<svg class="ic-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
  cover.appendChild(play);
  const eq = document.createElement('span');
  eq.className = 'mc-eq';
  eq.innerHTML = '<i></i><i></i><i></i>';
  cover.appendChild(eq);

  const meta = document.createElement('span');
  meta.className = 'mc-meta';
  const title = document.createElement('b'); title.textContent = track.trackName || 'Untitled';
  const artist = document.createElement('small'); artist.textContent = track.artistName || 'Unknown artist';
  const sub = document.createElement('em');
  const license = track.sourceKey === 'jamendo' ? licenseLabel(track.licenseUrl) : (track.isFull ? 'CC / public domain' : '30-second preview');
  sub.textContent = [track.collectionName || '', track.isFull ? `Full track · ${license}` : license, track.trackTimeMillis ? fmt(track.trackTimeMillis) : '']
    .filter(Boolean).join(' · ');
  meta.append(title, artist, sub);
  hit.append(cover, meta);
  hit.addEventListener('click', () => {
    state.queue = state.visibleTracks.slice();
    state.index = -1;
    renderQueue();
    playAt(i);
  });
  card.appendChild(hit);

  const favorite = document.createElement('button');
  favorite.type = 'button';
  favorite.className = `mc-favorite${isFavorite(track) ? ' active' : ''}`;
  const saved = isFavorite(track);
  favorite.setAttribute('aria-label', saved ? 'Remove from My Library' : 'Save to My Library');
  favorite.setAttribute('aria-pressed', String(saved));
  favorite.innerHTML = `<svg viewBox="0 0 512 512" aria-hidden="true" focusable="false"><path d="${saved ? LEVYRA_HEART_FILLED : LEVYRA_HEART_OUTLINE}"${saved ? '' : ' fill="none" stroke="currentColor" stroke-width="32"'}/></svg>`;
  favorite.addEventListener('click', () => toggleFavorite(track));
  card.appendChild(favorite);

  const linkUrl = safeExternalUrl(track.trackViewUrl);
  const licenseUrl = safeExternalUrl(track.licenseUrl);
  if (linkUrl || (track.sourceKey === 'jamendo' && licenseUrl)) {
    const links = document.createElement('span');
    links.className = 'mc-links';
    if (linkUrl) {
      const source = document.createElement('a');
      source.className = 'mc-source';
      source.href = linkUrl;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      source.textContent = track.sourceKey === 'jamendo' ? 'Jamendo · track page'
        : track.sourceKey === 'archive' ? 'Internet Archive · item' : 'Open in Apple Music';
      links.appendChild(source);
    }
    if (track.sourceKey === 'jamendo' && licenseUrl) {
      const licenseLink = document.createElement('a');
      licenseLink.className = 'mc-source mc-license';
      licenseLink.href = licenseUrl;
      licenseLink.target = '_blank';
      licenseLink.rel = 'noopener noreferrer';
      licenseLink.textContent = license;
      licenseLink.setAttribute('aria-label', `License: ${license}`);
      links.appendChild(licenseLink);
    }
    card.appendChild(links);
  }
  return card;
}

function renderCollectionCards(type, tracks) {
  const keyFor = (track) => type === 'albums'
    ? (track.collectionName || 'Singles and unknown albums')
    : (track.artistName || 'Unknown artist');
  const groups = new Map();
  tracks.forEach((track) => {
    const key = keyFor(track);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(track);
  });
  [...groups.entries()].forEach(([name, items]) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'music-collection-card';
    card.dataset.kind = type;
    const image = document.createElement('img');
    image.src = art(items[0]?.artworkUrl100, 300);
    image.alt = '';
    image.loading = 'lazy';
    const title = document.createElement('b');
    title.textContent = name;
    const subtitle = document.createElement('small');
    subtitle.textContent = type === 'albums'
      ? `${items[0]?.artistName || 'Various artists'} · ${items.length} track${items.length === 1 ? '' : 's'}`
      : `${items.length} track${items.length === 1 ? '' : 's'} in these results`;
    card.append(image, title, subtitle);
    card.addEventListener('click', () => {
      state.collection = { type, name, tracks: items };
      state.view = 'collection';
      syncViewTabs();
      renderTracks();
    });
    els.grid.appendChild(card);
  });
}

function syncViewTabs() {
  els.viewTabs.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === state.view ||
      (state.view === 'collection' && button.dataset.view === state.collection?.type)));
  });
  els.viewBack.hidden = state.view !== 'collection';
}

function setView(view) {
  state.view = view;
  state.collection = null;
  syncViewTabs();
  const headings = {
    discover: ['Discover', 'Browse the current source and explore by mood or search.'],
    library: ['My Library', 'Favorites are saved on this device only.'],
    albums: ['Albums', 'Album groups are built from the music currently loaded.'],
    artists: ['Artists', 'Artist groups are built from the music currently loaded.'],
  };
  const [heading, subtitle] = headings[view] || headings.discover;
  els.heading.textContent = heading;
  els.sub.textContent = subtitle;
  renderTracks();
}

function renderTracks() {
  els.grid.innerHTML = '';
  els.empty.hidden = true;
  let tracks = state.tracks;
  if (state.view === 'library') tracks = state.library;
  else if (state.view === 'collection') {
    tracks = state.collection?.tracks || [];
    els.heading.textContent = state.collection?.name || 'Collection';
    els.sub.textContent = state.collection?.type === 'albums' ? 'Album tracks from the current results.' : 'Tracks by this artist in the current results.';
  }
  state.visibleTracks = tracks.slice();

  if (state.view === 'albums' || state.view === 'artists') {
    const sourceTracks = state.tracks.length ? state.tracks : state.library;
    state.visibleTracks = sourceTracks.slice();
    renderCollectionCards(state.view, sourceTracks);
    const noun = state.view === 'albums' ? 'albums' : 'artists';
    els.count.textContent = `${new Set(sourceTracks.map((t) => state.view === 'albums' ? t.collectionName : t.artistName).filter(Boolean)).size} ${noun} · current results`;
    if (!sourceTracks.length) showViewEmpty(`No ${noun} to browse yet`, 'Discover some tracks first, or save tracks to My Library.');
    return;
  }

  tracks.forEach((track, i) => els.grid.appendChild(trackCard(track, i)));
  const noun = state.view === 'library' ? 'saved track' : state.source === 'itunes' ? 'preview' : 'full track';
  els.count.textContent = tracks.length
    ? `${tracks.length} ${noun}${tracks.length === 1 ? '' : 's'}`
    : '';
  if (!tracks.length && state.view !== 'discover') {
    showViewEmpty('Your library is ready for favorites', 'Save tracks with the heart button and they will stay in this browser.');
  }
}

function showViewEmpty(title, message) {
  els.grid.innerHTML = '';
  els.count.textContent = '';
  els.emptyTitle.textContent = title;
  els.emptyText.textContent = message;
  els.empty.hidden = false;
}

function renderQueue() {
  els.queueList.innerHTML = '';
  state.queue.forEach((track, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mq-item' + (i === state.index ? ' active' : '');
    const img = document.createElement('img');
    img.src = art(track.artworkUrl100, 100); img.alt = '';
    const wrap = document.createElement('span');
    const t = document.createElement('b'); t.textContent = track.trackName || 'Untitled';
    const a = document.createElement('small'); a.textContent = track.artistName || 'Unknown artist';
    wrap.append(t, a);
    b.append(img, wrap);
    b.addEventListener('click', () => { playAt(i); closeQueue(); });
    li.appendChild(b);
    els.queueList.appendChild(li);
  });
  els.queueEmpty.hidden = state.queue.length > 0;
  els.queueCount.textContent = String(state.queue.length);
}

function updatePlayer() {
  const track = state.queue[state.index];
  els.title.textContent = track ? (track.trackName || 'Untitled') : 'Nothing playing';
  els.artist.textContent = track ? (track.artistName || 'Unknown artist') : 'Pick a track above';
  els.cover.style.backgroundImage = track?.artworkUrl100 ? `url("${art(track.artworkUrl100, 300)}")` : '';
  els.player.classList.toggle('playing', state.playing);
  els.play.setAttribute('aria-label', state.play ? 'Pause' : 'Play');
  els.shuffle.setAttribute('aria-pressed', String(state.shuffle));
  els.repeat.setAttribute('aria-pressed', String(state.repeat));
  els.lyricsToggle.disabled = !track;
  if (track && state.lyricsOpen && state.lyricsRequestedKey !== trackKey(track)) loadLyrics(track);
  // keep the visible card / queue row in sync
  els.grid.querySelectorAll('.music-card').forEach((c, i) => c.classList.toggle('playing', i === state.index));
  els.queueList.querySelectorAll('.mq-item').forEach((q, i) => q.classList.toggle('active', i === state.index));
  updateMediaSession(track);
}

function updateProgress() {
  const d = Number(audio.duration) || 0;
  const c = Number(audio.currentTime) || 0;
  els.time.textContent = fmt(c * 1000);
  els.dur.textContent = fmt(d * 1000);
  if (d > 0 && document.activeElement !== els.seek) els.seek.value = String(Math.round((c / d) * 1000));
}

function parseLyrics(record) {
  const synced = String(record?.syncedLyrics || '');
  if (synced) {
    return synced.split(/\r?\n/).flatMap((line) => {
      const matches = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
      const text = line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
      return matches.map((match) => ({
        time: Number(match[1]) * 60 + Number(match[2]) + Number(`0.${match[3] || 0}`),
        text,
      }));
    }).filter((line) => line.text);
  }
  return String(record?.plainLyrics || '').split(/\r?\n/).map((text) => ({ time: null, text: text.trim() })).filter((line) => line.text);
}

function updateLyricsHighlight() {
  if (!state.lyricsOpen) return;
  const current = Number(audio.currentTime) || 0;
  els.lyricsBody.querySelectorAll('.ml-line[data-time]').forEach((line) => {
    const time = Number(line.dataset.time);
    const isActive = Number.isFinite(time) && time <= current;
    line.classList.toggle('active', isActive);
  });
}

async function loadLyrics(track) {
  const key = trackKey(track);
  state.lyricsRequestedKey = key;
  els.lyricsTrack.textContent = `${track.trackName || 'Unknown title'} · ${track.artistName || 'Unknown artist'}`;
  els.lyricsBody.innerHTML = '<p class="muted">Looking for synced lyrics…</p>';
  if (state.lyricsCache.has(key)) {
    renderLyrics(state.lyricsCache.get(key));
    return;
  }
  const request = ++state.lyricsRequest;
  try {
    const params = new URLSearchParams({
      track_name: track.trackName || '',
      artist_name: track.artistName || '',
    });
    if (track.collectionName) params.set('album_name', track.collectionName);
    const duration = Math.round((Number(track.trackTimeMillis) || Number(audio.duration) * 1000 || 0) / 1000);
    if (duration > 0 && duration <= 3600) params.set('duration', String(duration));
    const response = await fetch(`https://lrclib.net/api/get?${params}`, {
      headers: { 'X-User-Agent': 'StreamVault Music/1.0 (https://github.com/Dev-zwoz/StreamVault2)' },
    });
    if (request !== state.lyricsRequest || !state.lyricsOpen) return;
    if (response.status === 404) {
      state.lyricsCache.set(key, null);
      renderLyrics(null);
      return;
    }
    if (!response.ok) throw new Error(`Lyrics service returned ${response.status}`);
    const record = await response.json();
    if (request !== state.lyricsRequest || !state.lyricsOpen) return;
    const lines = parseLyrics(record);
    state.lyricsCache.set(key, lines);
    renderLyrics(lines);
  } catch {
    if (request !== state.lyricsRequest || !state.lyricsOpen) return;
    els.lyricsBody.innerHTML = '<p class="muted">Lyrics are unavailable right now. Playback still works; try again later.</p>';
  }
}

function renderLyrics(lines) {
  if (!lines) {
    els.lyricsBody.innerHTML = '<p class="muted">No matching lyrics found. Try another track; availability depends on LRCLIB.</p>';
    return;
  }
  if (!lines.length) {
    els.lyricsBody.innerHTML = '<p class="muted">This track has no published lyrics.</p>';
    return;
  }
  const fragment = document.createDocumentFragment();
  lines.forEach((line) => {
    const row = document.createElement('p');
    row.className = 'ml-line';
    row.textContent = line.text;
    if (line.time !== null) row.dataset.time = String(line.time);
    fragment.appendChild(row);
  });
  els.lyricsBody.replaceChildren(fragment);
  updateLyricsHighlight();
}

function openLyrics() {
  closeQueue();
  const track = state.queue[state.index];
  state.lyricsOpen = true;
  els.lyrics.classList.add('open');
  els.lyrics.setAttribute('aria-hidden', 'false');
  els.lyricsToggle.setAttribute('aria-expanded', 'true');
  els.scrim.hidden = false;
  if (track) loadLyrics(track);
  else els.lyricsBody.innerHTML = '<p class="muted">Play a track first to search for its lyrics.</p>';
}

function closeLyrics() {
  state.lyricsOpen = false;
  state.lyricsRequest++;
  els.lyrics.classList.remove('open');
  els.lyrics.setAttribute('aria-hidden', 'true');
  els.lyricsToggle.setAttribute('aria-expanded', 'false');
  if (!els.queue.classList.contains('open')) els.scrim.hidden = true;
}

function updateMediaSession(track) {
  try {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track?.trackName || '',
      artist: track?.artistName || '',
      album: track?.collectionName || '',
      artwork: track?.artworkUrl100 ? [{ src: art(track.artworkUrl100, 600), sizes: '600x600', type: 'image/jpeg' }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => togglePlay());
    navigator.mediaSession.setActionHandler('pause', () => togglePlay());
    navigator.mediaSession.setActionHandler('previoustrack', () => prev());
    navigator.mediaSession.setActionHandler('nexttrack', () => next());
  } catch { /* Media Session unsupported — controls still work */ }
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------
async function load(term, genreId = DEFAULT_GENRE.id, heading = null) {
  const id = ++state.request;
  state.view = 'discover';
  state.collection = null;
  syncViewTabs();
  if (state.ctrl) state.ctrl.abort();
  const ctrl = new AbortController();
  state.ctrl = ctrl;

  if (state.source === 'jamendo' && !jamendoClientId()) { openJamendoSetup(); return; }
  state.loading = true;
  state.genreId = genreId;
  state.term = term;
  els.heading.textContent = heading || (GENRES.find((g) => g.id === genreId)?.label ?? 'Results');
  els.sub.textContent = state.source === 'jamendo'
    ? 'Full-length Jamendo streams; cards show artist credit and the track’s CC license.'
    : state.source === 'archive'
      ? 'Full-length audio with declared Creative Commons or public-domain rights.'
      : 'Licensed 30-second previews from the commercial music catalog.';
  els.empty.hidden = true;
  renderChips();
  renderLoading();

  try {
    let data;
    if (state.source === 'jamendo') {
      data = await jamendoJsonp(term);
      if (id !== state.request) return;
      if (data.headers?.status !== 'success') throw new Error('Jamendo rejected the Client ID or request');
    } else {
      const url = state.source === 'archive' ? archiveSearchUrl(term) : itunesUrl(term);
      const res = await fetch(url, { signal: ctrl.signal });
      if (id !== state.request) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }
    const tracks = state.source === 'jamendo'
      ? (data.results || []).map(normalizeJamendoTrack).filter(Boolean)
      : state.source === 'archive'
        ? (data.response?.docs || []).map(normalizeArchiveDoc).filter(Boolean)
        : (data.results || []).filter((t) => t.previewUrl && (t.trackName || t.artistName))
          .map((t) => ({ ...t, isFull: false }));
    stopPlayback();
    state.tracks = tracks;
    state.queue = tracks;
    state.index = -1;
    renderTracks();
    renderQueue();
    updatePlayer();
    if (!tracks.length) {
      showEmpty(
        state.source === 'itunes' ? 'No previews found' : 'No eligible full tracks found',
        state.source === 'jamendo'
          ? 'Try another search. Jamendo results are filtered to CC BY / BY-SA tracks that allow reuse with attribution.'
          : state.source === 'archive'
            ? 'Try a broader search. Only Archive uploads with public-domain or Creative Commons rights metadata are listed here.'
            : 'That search has no playable song previews. Try another song, artist or mood.',
      );
    }
  } catch (err) {
    if (id !== state.request) return;
    if (err?.name === 'AbortError') return;
    if (state.source === 'jamendo') {
      showEmpty('Jamendo could not load', 'Check the Client ID in Jamendo setup, then retry. Jamendo errors can also be caused by rate limits or a temporary outage.');
    } else {
      showEmpty('Could not reach the music service', 'Check your connection and try again.');
    }
  } finally {
    if (id === state.request) state.loading = false;
  }
}

function stopPlayback() {
  state.playbackRequest++;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  state.playing = false;
}

function showEmpty(title, text) {
  stopPlayback();
  state.tracks = [];
  state.queue = [];
  state.index = -1;
  els.grid.innerHTML = '';
  els.count.textContent = '';
  els.emptyTitle.textContent = title;
  els.emptyText.textContent = text;
  els.empty.hidden = false;
  renderQueue();
  updatePlayer();
}

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------
function archivePlayableFile(files = []) {
  const preferred = ['.mp3', '.m4a', '.ogg', '.oga', '.wav', '.flac'];
  return files
    .filter((file) => {
      const name = String(file.name || '');
      const ext = name.match(/\.(mp3|m4a|ogg|oga|wav|flac)$/i)?.[0]?.toLowerCase();
      const size = Number(file.size || 0);
      return ext && !name.split('/').includes('..') && (!size || size < 200 * 1024 * 1024);
    })
    .sort((a, b) => {
      const rank = (file) => preferred.indexOf(String(file.name).match(/\.(mp3|m4a|ogg|oga|wav|flac)$/i)?.[0]?.toLowerCase());
      const sourceRank = (file) => file.source === 'original' ? 0 : 1;
      return rank(a) - rank(b) || sourceRank(a) - sourceRank(b);
    })[0] || null;
}

function archiveFileUrl(identifier, name) {
  const path = String(name).split('/').map(encodeURIComponent).join('/');
  return `https://archive.org/download/${encodeURIComponent(identifier)}/${path}`;
}

async function playAt(i) {
  const track = state.queue[i];
  if (!track) return;
  const token = ++state.playbackRequest;
  audio.pause();
  state.index = i;
  state.playing = false;
  updatePlayer();

  let src = track.previewUrl;
  if (track.archiveId) {
    els.sub.textContent = 'Checking the upload license and preparing the full track…';
    try {
      const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(track.archiveId)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const meta = await res.json();
      if (token !== state.playbackRequest) return;
      const license = meta.metadata?.licenseurl || track.licenseUrl || '';
      if (!isOpenLicense(license)) throw new Error('No eligible license metadata');
      const file = archivePlayableFile(meta.files || []);
      if (!file) throw new Error('No supported audio file found');
      src = archiveFileUrl(track.archiveId, file.name);
      track.fullUrl = src;
      track.licenseUrl = license;
      const seconds = Number(file.length || meta.metadata?.runtime || meta.metadata?.length || 0);
      if (seconds > 0) track.trackTimeMillis = seconds * 1000;
    } catch {
      if (token !== state.playbackRequest) return;
      state.playing = false;
      els.sub.textContent = 'This upload has no eligible license or playable audio file. Try another full track.';
      updatePlayer();
      return;
    }
  }
  if (!src) return;
  audio.src = src;
  startAudioPlayback();
  updateProgress();
}

async function startAudioPlayback() {
  try {
    // Invoke play immediately in the click handler when possible; browser user
    // activation can expire while Archive metadata is being checked.
    const pending = audio.play?.();
    if (pending && typeof pending.then === 'function') await pending;
    state.playing = true;
    updatePlayer();
    return true;
  } catch (error) {
    state.playing = false;
    els.sub.textContent = error?.name === 'NotAllowedError'
      ? 'The browser blocked auto-play after checking this full track. Press Play to start it.'
      : 'This audio stream could not start. Try another track or source.';
    updatePlayer();
    return false;
  }
}

function togglePlay() {
  const track = state.queue[state.index];
  if (!track) return;
  if (audio.paused) {
    if (track.archiveId && !track.fullUrl) { playAt(state.index); return; }
    const src = track.fullUrl || track.previewUrl;
    if (!audio.src && src) audio.src = src;
    startAudioPlayback();
  } else {
    audio.pause();
    state.playing = false;
    updatePlayer();
  }
}

function next(auto = false) {
  if (!state.queue.length) return;
  let i;
  if (state.shuffle && state.queue.length > 1) {
    do { i = Math.floor(Math.random() * state.queue.length); } while (i === state.index);
  } else {
    i = state.index + 1;
    if (i >= state.queue.length) {
      if (state.repeat) i = 0;
      else if (auto) { state.playing = false; updatePlayer(); return; }
      else i = 0;
    }
  }
  playAt(i);
}

function prev() {
  if (!state.queue.length) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  playAt((state.index - 1 + state.queue.length) % state.queue.length);
}

// ---------------------------------------------------------------------------
// Queue drawer
// ---------------------------------------------------------------------------
function openQueue() {
  closeLyrics();
  els.queue.classList.add('open');
  els.queue.setAttribute('aria-hidden', 'false');
  els.queueToggle.setAttribute('aria-expanded', 'true');
  els.scrim.hidden = false;
}
function closeQueue() {
  els.queue.classList.remove('open');
  els.queue.setAttribute('aria-hidden', 'true');
  els.queueToggle.setAttribute('aria-expanded', 'false');
  if (!state.lyricsOpen) els.scrim.hidden = true;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function bind() {
  els.viewTabs.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });
  els.viewBack.addEventListener('click', () => setView(state.collection?.type || 'albums'));
  els.lyricsToggle.addEventListener('click', () => (state.lyricsOpen ? closeLyrics() : openLyrics()));
  els.lyricsClose.addEventListener('click', closeLyrics);
  document.querySelectorAll('.music-source').forEach((button) => {
    button.addEventListener('click', () => {
      const nextSource = button.dataset.source;
      if (!['archive', 'itunes', 'jamendo'].includes(nextSource) || state.source === nextSource) return;
      if (nextSource === 'jamendo' && !jamendoClientId()) { openJamendoSetup(); return; }
      state.source = nextSource;
      setMusicSourceButtons(nextSource);
      const label = GENRES.find((g) => g.id === state.genreId)?.label || 'Results';
      const heading = state.genreId === 'search' ? `Results for “${state.term}”` : label;
      load(state.term || DEFAULT_GENRE.term, state.genreId, heading);
    });
  });

  els.jamendoForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const clientId = els.jamendoInput.value.trim();
    if (!clientId || clientId.length > 200 || /\s/.test(clientId)) {
      els.jamendoError.textContent = 'Enter the Client ID from your Jamendo developer app.';
      els.jamendoError.hidden = false;
      return;
    }
    try { localStorage.setItem(JAMENDO_KEY, clientId); }
    catch {
      els.jamendoError.textContent = 'This browser could not save the Client ID. Check storage settings.';
      els.jamendoError.hidden = false;
      return;
    }
    closeJamendoSetup();
    state.source = 'jamendo';
    setMusicSourceButtons('jamendo');
    const label = GENRES.find((g) => g.id === state.genreId)?.label || 'Results';
    const heading = state.genreId === 'search' ? `Results for “${state.term}”` : label;
    load(state.term || DEFAULT_GENRE.term, state.genreId, heading);
  });
  document.querySelectorAll('[data-jamendo-close]').forEach((button) => button.addEventListener('click', closeJamendoSetup));

  els.play.addEventListener('click', togglePlay);
  els.prev.addEventListener('click', prev);
  els.next.addEventListener('click', () => next(false));
  els.shuffle.addEventListener('click', () => { state.shuffle = !state.shuffle; savePreferences(); updatePlayer(); });
  els.repeat.addEventListener('click', () => { state.repeat = !state.repeat; savePreferences(); updatePlayer(); });
  els.queueToggle.addEventListener('click', () => (els.queue.classList.contains('open') ? closeQueue() : openQueue()));
  els.queueClose.addEventListener('click', closeQueue);
  els.scrim.addEventListener('click', () => { closeQueue(); closeLyrics(); });

  els.retry.addEventListener('click', () => load(
    GENRES.find((g) => g.id === state.genreId)?.term || els.search.value.trim() || DEFAULT_GENRE.term,
    state.genreId,
  ));

  // search — debounced, Enter goes immediately
  let timer = null;
  const runSearch = () => {
    const term = els.search.value.trim();
    if (!term) return;
    load(term, 'search', `Results for “${term}”`);
  };
  els.search.addEventListener('input', () => {
    els.clear.hidden = !els.search.value.trim();
    clearTimeout(timer);
    timer = setTimeout(runSearch, 350);
  });
  els.search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); runSearch(); } });
  els.clear.addEventListener('click', () => {
    els.search.value = '';
    els.clear.hidden = true;
    load(DEFAULT_GENRE.term, DEFAULT_GENRE.id, DEFAULT_GENRE.label);
    els.search.focus();
  });

  // audio element
  audio.addEventListener('timeupdate', () => { updateProgress(); updateLyricsHighlight(); });
  audio.addEventListener('loadedmetadata', updateProgress);
  audio.addEventListener('play', () => { state.playing = true; updatePlayer(); });
  audio.addEventListener('pause', () => { state.playing = false; updatePlayer(); });
  audio.addEventListener('ended', () => next(true));
  audio.addEventListener('error', () => { state.playing = false; updatePlayer(); });

  // seek + volume
  els.seek.addEventListener('input', () => {
    const d = Number(audio.duration) || 0;
    if (d > 0) audio.currentTime = (Number(els.seek.value) / 1000) * d;
  });
  let vol = 0.9;
  try {
    const rawVolume = localStorage.getItem(VOL_KEY);
    if (rawVolume !== null && rawVolume !== '') {
      const savedVol = Number(rawVolume);
      if (Number.isFinite(savedVol)) vol = Math.min(1, Math.max(0, savedVol));
    }
  } catch { /* use the audible default in private mode */ }
  audio.volume = vol;
  els.volume.value = String(vol);
  els.volume.addEventListener('input', () => {
    audio.volume = Number(els.volume.value);
    try { localStorage.setItem(VOL_KEY, els.volume.value); } catch { /* private mode */ }
  });

  // keyboard shortcuts (ignored while typing)
  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight' && state.index >= 0) { e.preventDefault(); audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
    else if (e.key === 'ArrowLeft' && state.index >= 0) { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (e.key === 'Escape' && !els.jamendoModal.hidden) closeJamendoSetup();
    else if (e.key === 'Escape' && state.lyricsOpen) closeLyrics();
    else if (e.key === 'Escape' && els.queue.classList.contains('open')) closeQueue();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function paintHeroStats() {
  const stats = [
    { b: 'Full', s: 'licensed Jamendo streams' },
    { b: 'CC', s: 'artist credit included' },
    { b: '30s', s: 'commercial previews' },
  ];
  els.heroStats.innerHTML = stats.map((x) => `<div class="music-stat"><b>${x.b}</b><span>${x.s}</span></div>`).join('');
}

(function boot() {
  loadPreferences();
  paintHeroStats();
  renderChips();
  bind();
  load(DEFAULT_GENRE.term, DEFAULT_GENRE.id, DEFAULT_GENRE.label);
})();
