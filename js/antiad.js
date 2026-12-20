/* ============================================================================
   StreamVault — antiad.js
   Optional Anti-Ad guard (Settings → Anti-Ad). When the switch is on, a
   MutationObserver watches the page for ad-like elements — ad slots, sponsor
   units, pop-ups and iframes pointing at known ad networks — removes them and
   counts every hit. The floating badge and the Settings status line update live.

   Detection is deliberately conservative so playback is never touched:
   the cinema player's own embed frames (#player-frame / #watch-frame), the TMDB
   key banner and this feature's own UI are allow-listed. Cross-origin provider
   frames are never inspected directly; only their URL host is checked.
   ============================================================================ */

import { t } from './i18n.js';

let enabled = false;
let observer = null;
let blocked = 0;
let badge = null;
let lastNotice = 0;

/** class / id / attribute tokens that mark an element as an ad unit. */
const AD_TOKEN = /(^|[^a-z0-9])(ad|ads|adbox|ad-box|adslot|ad-slot|adunit|ad-unit|adserver|ad-server|adsense|ad-sense|advert|adverts|advertisement|advertising|sponsor|sponsored|popup|popunder|pop-up|interstitial|taboola|outbrain|doubleclick|googlesyndication|pubmatic|rubiconproject|criteo|adsystem|adservice)([^a-z0-9]|$)/i;

/** Hosts that exist only to serve ads. */
const AD_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adsrvr.org',
  'adnxs.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'criteo.com',
  'taboola.com', 'outbrain.com', 'amazon-adsystem.com', 'ads.yahoo.com',
  'ads.twitter.com', 'ads.linkedin.com', 'ads.reddit.com', '33across.com',
  'casalemedia.com', 'yieldmo.com', 'advertising.com', 'adform.net',
  'smartadserver.com', 'adsafeprotected.com', 'moatads.com', 'scorecardresearch.com',
];

/** StreamVault's own playback frames / banners — never touched. */
const ALLOW = '#player-frame, #watch-frame, #key-banner, #antiad-badge, #settings-modal, .watch-settings-wrap';

function haystack(el) {
  const cls = typeof el.className === 'string' ? el.className : '';
  return [
    el.id, cls, el.getAttribute('role'),
    el.getAttribute('data-ad'), el.getAttribute('data-ad-unit'),
    el.getAttribute('aria-label'),
  ].filter(Boolean).join(' ');
}

function adHost(url) {
  try {
    const { hostname, pathname } = new URL(url, location.href);
    const host = hostname.toLowerCase();
    if (AD_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return true;
    // Ad paths on an otherwise-neutral host (e.g. /ads/…, /advert/…).
    return /(^|\/)(ads?|advert|advertisement|popunder|popup|interstitial)(\/|$)/i.test(pathname);
  } catch {
    return false;
  }
}

function isAd(el) {
  if (!el || el.nodeType !== 1 || !(el instanceof window.Element)) return false;
  if (el.closest(ALLOW)) return false;
  if (AD_TOKEN.test(haystack(el))) return true;
  const src = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('data-src') || '';
  return src ? adHost(src) : false;
}

function updateStatus() {
  document.querySelectorAll('[data-antiad-status]').forEach((el) => {
    if (!enabled) el.textContent = t('antiad.off');
    else if (blocked > 0) el.textContent = t('antiad.status').replace('{n}', blocked);
    else el.textContent = t('antiad.none');
  });
}

function ensureBadge() {
  if (badge && badge.isConnected) return badge;
  badge = document.createElement('button');
  badge.type = 'button';
  badge.id = 'antiad-badge';
  badge.className = 'antiad-badge';
  badge.setAttribute('aria-label', t('settings.antiAd'));
  badge.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M9.5 12l2 2 3.5-4"/></svg><b>0</b>';
  badge.addEventListener('click', () => window.dispatchEvent(new CustomEvent('sv:antiad:opensettings')));
  document.body.appendChild(badge);
  return badge;
}

function refreshBadge() {
  if (!enabled || blocked === 0) { badge?.classList.remove('show'); return; }
  const b = ensureBadge();
  b.querySelector('b').textContent = blocked;
  b.classList.add('show');
}

function block(el) {
  blocked += 1;
  try { el.remove(); } catch { /* already detached */ }
  refreshBadge();
  updateStatus();
  const now = Date.now();
  if (now - lastNotice > 3500) {
    lastNotice = now;
    window.dispatchEvent(new CustomEvent('sv:antiad', { detail: { count: blocked } }));
  }
}

function scanTree(root) {
  if (!enabled) return;
  if (!root || (root !== document && !(root instanceof window.Element))) return;
  if (isAd(root)) { block(root); return; }
  // Document order: removing an ad ancestor detaches its ad descendants, so
  // skip anything no longer connected to avoid double-counting nested units.
  root.querySelectorAll?.('*').forEach((el) => { if (el.isConnected && isAd(el)) block(el); });
}

/** Scan a subtree (or the whole page) for ad units. */
export function scanAds(root = document.body) { scanTree(root); }

/** Turn the guard on/off. On enable it scans the current DOM immediately. */
export function setAntiAdEnabled(value) {
  enabled = !!value;
  if (enabled) {
    scanAds(document.body);
    if (observer) observer.disconnect();
    observer = new window.MutationObserver((records) => {
      records.forEach((r) => r.addedNodes.forEach((n) => scanTree(n)));
    });
    observer.observe(document.body, { childList: true, subtree: true });
  } else if (observer) {
    observer.disconnect();
    observer = null;
  }
  refreshBadge();
  updateStatus();
}

export function isAntiAdEnabled() { return enabled; }
export function adsBlocked() { return blocked; }

// Keep any open Settings panel honest about the persisted preference.
if (typeof document !== 'undefined') updateStatus();
