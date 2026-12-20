/* ============================================================================
   StreamVault Music — standalone music page (music.html)
   Search + 30-second previews through the KEYLESS iTunes Search API:
       https://itunes.apple.com/search?media=music&entity=song&term=…
   No API key, no account. Native <audio> player with queue, shuffle, repeat,
   Media Session integration and a slide-in "Up next" drawer.
   ============================================================================ */

const $ = (id) => document.getElementById(id);

/** Curated moods / genres — each one is just a search term. */
const GENRES = [
  { id: 'top',     label: 'Top Hits', term: 'top hits' },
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

const state = {
  tracks: [],        // current result list
  queue: [],         // playable queue (mirrors tracks until the user jumps)
  index: -1,         // current position in queue
  playing: false,
  shuffle: false,
  repeat: false,
  loading: false,
  genreId: DEFAULT_GENRE.id,
  request: 0,
  ctrl: null,
};

const audio = $('music-audio');
const els = {
  search: $('music-search'), clear: $('music-clear'), chips: $('music-chips'),
  heading: $('music-heading'), sub: $('music-sub'), count: $('music-count'),
  grid: $('music-grid'), empty: $('music-empty'), emptyTitle: $('music-empty-title'),
  emptyText: $('music-empty-text'), retry: $('music-retry'),
  player: $('music-player'), play: $('mp-play'), prev: $('mp-prev'), next: $('mp-next'),
  shuffle: $('mp-shuffle'), repeat: $('mp-repeat'),
  title: $('mp-title'), artist: $('mp-artist'), cover: $('mp-cover'),
  time: $('mp-time'), dur: $('mp-dur'), seek: $('mp-seek'), volume: $('mp-volume'),
  queue: $('music-queue'), queueList: $('mq-list'), queueEmpty: $('mq-empty'),
  queueToggle: $('mp-queue-toggle'), queueCount: $('mp-queue-count'),
  queueClose: $('mq-close'), scrim: $('mq-scrim'), heroStats: $('music-hero-stats'),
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
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'music-card' + (i === state.index ? ' playing' : '');
  card.setAttribute('aria-label', `Play ${track.trackName} by ${track.artistName}`);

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
  sub.textContent = [track.collectionName || '', track.primaryGenreName || '', fmt(track.trackTimeMillis)]
    .filter(Boolean).join(' · ');
  meta.append(title, artist, sub);
  card.append(cover, meta);
  card.addEventListener('click', () => playAt(i));
  return card;
}

function renderTracks() {
  els.grid.innerHTML = '';
  state.tracks.forEach((track, i) => els.grid.appendChild(trackCard(track, i)));
  els.count.textContent = state.tracks.length
    ? `${state.tracks.length} preview${state.tracks.length === 1 ? '' : 's'}`
    : '';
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
  if (state.ctrl) state.ctrl.abort();
  const ctrl = new AbortController();
  state.ctrl = ctrl;

  state.loading = true;
  state.genreId = genreId;
  els.heading.textContent = heading || (GENRES.find((g) => g.id === genreId)?.label ?? 'Results');
  els.sub.textContent = term ? `Results for “${term}”` : 'Pick a track to start the queue.';
  els.empty.hidden = true;
  renderChips();
  renderLoading();

  try {
    const res = await fetch(itunesUrl(term), { signal: ctrl.signal });
    if (id !== state.request) return;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const tracks = (data.results || []).filter((t) => t.previewUrl && (t.trackName || t.artistName));
    stopPlayback();
    state.tracks = tracks;
    state.queue = tracks;
    state.index = -1;
    renderTracks();
    renderQueue();
    updatePlayer();
    if (!tracks.length) {
      showEmpty('No previews found', 'That search has no playable song previews. Try another song, artist or mood.');
    }
  } catch (err) {
    if (id !== state.request) return;
    if (err?.name === 'AbortError') return;
    showEmpty('Could not reach the music service', 'Check your connection and try again.');
  } finally {
    if (id === state.request) state.loading = false;
  }
}

function stopPlayback() {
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
function playAt(i) {
  const track = state.queue[i];
  if (!track?.previewUrl) return;
  state.index = i;
  audio.src = track.previewUrl;
  audio.play?.()?.catch?.(() => { /* autoplay blocked until the next gesture */ });
  state.playing = true;
  updatePlayer();
  updateProgress();
}

function togglePlay() {
  const track = state.queue[state.index];
  if (!track) return;
  if (audio.paused) {
    if (!audio.src) audio.src = track.previewUrl;
    audio.play?.()?.catch?.(() => {});
    state.playing = true;
  } else {
    audio.pause();
    state.playing = false;
  }
  updatePlayer();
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
  els.queue.classList.add('open');
  els.queue.setAttribute('aria-hidden', 'false');
  els.queueToggle.setAttribute('aria-expanded', 'true');
  els.scrim.hidden = false;
}
function closeQueue() {
  els.queue.classList.remove('open');
  els.queue.setAttribute('aria-hidden', 'true');
  els.queueToggle.setAttribute('aria-expanded', 'false');
  els.scrim.hidden = true;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function bind() {
  els.play.addEventListener('click', togglePlay);
  els.prev.addEventListener('click', prev);
  els.next.addEventListener('click', () => next(false));
  els.shuffle.addEventListener('click', () => { state.shuffle = !state.shuffle; savePreferences(); updatePlayer(); });
  els.repeat.addEventListener('click', () => { state.repeat = !state.repeat; savePreferences(); updatePlayer(); });
  els.queueToggle.addEventListener('click', () => (els.queue.classList.contains('open') ? closeQueue() : openQueue()));
  els.queueClose.addEventListener('click', closeQueue);
  els.scrim.addEventListener('click', closeQueue);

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
  audio.addEventListener('timeupdate', updateProgress);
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
  const savedVol = Number(localStorage.getItem(VOL_KEY));
  const vol = Number.isFinite(savedVol) ? Math.min(1, Math.max(0, savedVol)) : 0.9;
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
    else if (e.key === 'Escape' && els.queue.classList.contains('open')) closeQueue();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function paintHeroStats() {
  const stats = [
    { b: 'Millions', s: 'songs indexed' },
    { b: '30s', s: 'licensed previews' },
    { b: '0', s: 'API keys needed' },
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
