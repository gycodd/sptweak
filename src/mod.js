// sptweak. Alt+M: меню, Esc: закрыть, Alt+H: клавиши, Alt+Z: Zen,
// Alt+←/→: ±10с, Alt+↑/↓: громкость, Alt+Space: пауза, Alt+C: копировать трек,
// Alt+L: лайк, Alt+Q: очередь, Alt+F: найти трек, Alt+S: shuffle, Alt+R: repeat
(() => {
  if (window.__sptweak) return;
  window.__sptweak = true;

  const KEY = 'sptweak';
  try {
    const old = localStorage.getItem('mymod');
    if (old !== null) {
      localStorage.removeItem('mymod');
      if (localStorage.getItem(KEY) === null) {
        try { localStorage.setItem(KEY, old); }
        catch { localStorage.setItem('mymod', old); }
      }
    }
  } catch {}

  const cfg = {
    accent: '#1ed760',
    autoAccent: true,
    bg: '#121212',
    image: '',
    bgUrl: '',
    hasImage: false,
    font: '',
    compact: false,
    left: false,
    right: false,
    top: false,
    muteAds: true,
    coverAnim: 'none',
    osd: true,
    clean: false,
    hideScroll: false,
    zen: false,
    filter: '',
    trimMemory: true,
    osdCorner: 'tr',
    osdSeconds: '3.5',
    osdOpacity: '96',
    discord: false,
    eco: false,
    noShade: false,
    game: false,
    gameOsd: true,
    gamePrio: true,
    gameAnim: true,
    ecoAnim: true,
    trimEvery: '20',
    hkNext: { m: 3, k: 39, t: 'Ctrl+Alt+→' },
    hkPrev: { m: 3, k: 37, t: 'Ctrl+Alt+←' },
    hkPlay: { m: 3, k: 32, t: 'Ctrl+Alt+Space' },
    hkOsd: { m: 3, k: 79, t: 'Ctrl+Alt+O' },
    discordId: '',
    discordText: ''
  };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}

  // ---------- IndexedDB ----------
  const dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open('sptweak_db', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });

  async function idbSet(key, val) {
    const db = await dbPromise;
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      } catch { resolve(); }
    });
  }

  async function idbGet(key) {
    const db = await dbPromise;
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  let bgBlobUrl = '';
  if (!bgBlobUrl && !cfg.bgUrl && cfg.hasImage) {
    idbGet('bg_blob').then(blob => {
      if (blob) {
        bgBlobUrl = URL.createObjectURL(blob);
        updateMenu();
        render();
      }
    });
  }

  let dynamicAccent = cfg.accent;
  let lastArtSrc = '';
  let accentBusy = false;

  // ---------- Сетевая блокировка рекламы (расширенный список) ----------
  const AD_RX = [
    /adeventtracker\.spotify\.com/i,
    /ads-fa\.spotify\.com/i,
    /ads-akp\.spotify\.com/i,
    /ads\.spotify\.com/i,
    /audio-ak-ad\.spotify\.com/i,
    /pixel\.spotify\.com/i,
    /analytics\.spotify\.com/i,
    /doubleclick\.net/i,
    /googlesyndication\.com/i,
    /googleadservices\.com/i,
    /googletagservices\.com/i,
    /pubads\.g\.doubleclick/i,
    /pubmatic\.com/i,
    /serving-sys\.com/i,
    /moatads\.com/i,
    /scorecardresearch\.com/i,
    /adnxs\.com/i,
    /qualtrics\.com/i,
    /\/ad-logic/i,
    /\/ads\//i,
    /\/billboard/i,
    /\/sponsored/i,
    /\/ad-audio/i,
    /\/advertisement/i
  ];
  const isAdUrl = u => !!u && AD_RX.some(r => r.test(String(u)));

  function patchNet() {
    const of = window.fetch;
    if (of) {
      window.fetch = function (input, init) {
        const u = typeof input === 'string' ? input : (input && input.url);
        if (isAdUrl(u)) return Promise.resolve(new Response('', { status: 204 }));
        return of.apply(this, arguments);
      };
    }
    const oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) {
      this._sptAd = isAdUrl(u);
      return oo.apply(this, arguments);
    };
    const os = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      if (this._sptAd) { this.abort(); return; }
      return os.apply(this, arguments);
    };
    const ob = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
    if (ob) {
      navigator.sendBeacon = function (url) {
        if (isAdUrl(url)) return true;
        return ob.apply(navigator, arguments);
      };
    }
  }

  const style = document.head.appendChild(document.createElement('style'));
  let lastCss = '';

  // ---------- Слой фона ----------
  let bgLayer = document.getElementById('sptweak-bg');
  if (!bgLayer) {
    bgLayer = document.createElement('div');
    bgLayer.id = 'sptweak-bg';
    bgLayer.innerHTML = `<img id="sptweak-bg-img" alt=""/>`;
    document.body.appendChild(bgLayer);
  }
  bgLayer.style.cssText = `position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;display:none;background:#000;`;
  const bgImg = bgLayer.querySelector('#sptweak-bg-img');
  bgImg.style.cssText = `width:100%;height:100%;object-fit:cover;object-position:center;display:block;`;
  let overlay = bgLayer.querySelector('.sptweak-bg-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'sptweak-bg-overlay';
    overlay.style.cssText = `position:absolute;inset:0;pointer-events:none;background:linear-gradient(rgba(0,0,0,.22),rgba(0,0,0,.42));`;
    bgLayer.appendChild(overlay);
  }
  let appliedBg = '';

  // Расширенный детектор рекламы (Encore 1.3.x + старые селекторы)
  const isAd = () => !!document.querySelector(
    '[data-testid="context-item-info-ad-subtitle"], ' +
    '[data-testid="ad-link"], ' +
    '[data-testid="ad-player"], ' +
    '[data-testid="now-playing-ad"], ' +
    '[data-testid$="-ad"], ' +
    '[data-testid^="ad-"], ' +
    '[data-testid*="-ad-"], ' +
    '[aria-label*="Реклама" i], ' +
    '[aria-label*="Advertisement" i]'
  );

  // ---------- Адаптивный цвет ----------
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) { h = s = 0; }
    else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4;
      }
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToHex(h, s, l) {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function hashColor(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash) + str.charCodeAt(i);
    const h = Math.abs(hash) % 360 / 360;
    return hslToHex(h, 0.72, 0.55);
  }

  function getNowPlaying() {
    let title = '';
    let artist = '';
    let img = '';

    const np = document.querySelector(
      '[data-testid="now-playing-widget"], [data-testid="now-playing-bar"], .Root__now-playing-bar, footer'
    ) || document;

    const tEl =
      np.querySelector('[data-testid="context-item-link"]') ||
      np.querySelector('[data-testid="context-item-info-title"]') ||
      np.querySelector('a[href*="/track/"]') ||
      document.querySelector('.main-trackInfo-name') ||
      document.querySelector('[data-testid="nowplaying-track-link"]');
    if (tEl) title = (tEl.textContent || '').trim();

    const artistLinks = np.querySelectorAll('a[href*="/artist/"]');
    if (artistLinks.length) {
      const names = [];
      artistLinks.forEach(a => {
        const t = (a.textContent || '').trim().replace(/^E\s*/, '');
        if (t && !names.includes(t)) names.push(t);
      });
      if (names.length) artist = names.join(', ');
    }
    if (!artist) {
      const aEl =
        np.querySelector('[data-testid="context-item-info-subtitles"]') ||
        np.querySelector('[data-testid="context-item-info-artist"]') ||
        document.querySelector('.main-trackInfo-artists');
      if (aEl) artist = (aEl.textContent || '').trim().replace(/^E\s*/, '');
    }

    const imgEl =
      np.querySelector('img[src*="scdn"], [data-testid="cover-art-image"], img') ||
      document.querySelector('[data-testid="cover-art-image"]') ||
      document.querySelector('[data-testid="now-playing-widget"] img');
    if (imgEl && imgEl.src) img = imgEl.src;

    try {
      const m = navigator.mediaSession && navigator.mediaSession.metadata;
      if (m) {
        if (!title && m.title) title = (m.title || '').trim();
        if (!artist && m.artist) artist = (m.artist || '').trim();
        if (!img && m.artwork && m.artwork.length) {
          img = m.artwork[m.artwork.length - 1].src || '';
        }
      }
    } catch {}

    return { title, artist, img };
  }

  async function extractColor(src) {
    try {
      let bitmap;
      if (src.startsWith('data:')) {
        const img = new Image();
        img.src = src;
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
        bitmap = img;
      } else {
        const resp = await fetch(src, { mode: 'cors' });
        if (!resp.ok) throw 0;
        const blob = await resp.blob();
        bitmap = await createImageBitmap(blob);
      }
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let bestScore = -1, bestRGB = null;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 128) continue;
        const [h, s, l] = rgbToHsl(r, g, b);
        if (l < 0.12 || l > 0.9 || s < 0.15) continue;
        const score = s * (1 - Math.abs(l - 0.5) * 1.2);
        if (score > bestScore) { bestScore = score; bestRGB = [r, g, b]; }
      }
      if (bestRGB && bestScore > 0) {
        let [h, s, l] = rgbToHsl(bestRGB[0], bestRGB[1], bestRGB[2]);
        s = Math.max(0.55, Math.min(0.95, s));
        l = 0.55;
        return hslToHex(h, s, l);
      }
    } catch {}
    return hashColor(src);
  }

  let cachedCoverUrl = '';
  let cachedCoverData = '';
  async function getCoverDataUrl(url) {
    if (!url) return '';
    if (url === cachedCoverUrl && cachedCoverData) return cachedCoverData;
    try {
      const resp = await fetch(url, { mode: 'cors' });
      if (!resp.ok) throw 0;
      const blob = await resp.blob();
      const img = new Image();
      const objUrl = URL.createObjectURL(blob);
      img.src = objUrl;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      const s = Math.min(img.width, img.height);
      const sx = (img.width - s) / 2;
      const sy = (img.height - s) / 2;
      ctx.drawImage(img, sx, sy, s, s, 0, 0, 128, 128);
      URL.revokeObjectURL(objUrl);
      const dataUrl = c.toDataURL('image/jpeg', 0.85);
      cachedCoverUrl = url;
      cachedCoverData = dataUrl;
      return dataUrl;
    } catch {
      return '';
    }
  }

  async function updateAutoAccent(force = false) {
    if (!cfg.autoAccent && !force) return;
    if (accentBusy) return;
    const { img } = getNowPlaying();
    if (!cfg.autoAccent) { dynamicAccent = cfg.accent; return; }
    if (!img) { dynamicAccent = cfg.accent; return; }
    if (!force && img === lastArtSrc) return;
    lastArtSrc = img;
    accentBusy = true;
    try {
      const color = await extractColor(img);
      if (cfg.autoAccent) {
        dynamicAccent = color;
        updateMenu();
        render();
      }
    } finally { accentBusy = false; }
  }

  // ---------- Сканирование контейнеров ----------
  function scanBackgrounds() {
    if (!(cfg.bgUrl || bgBlobUrl)) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const els = document.querySelectorAll(
      'div:not([data-sptweak-bg]), main:not([data-sptweak-bg]), section:not([data-sptweak-bg]), ' +
      'aside:not([data-sptweak-bg]), nav:not([data-sptweak-bg]), footer:not([data-sptweak-bg]), ' +
      'header:not([data-sptweak-bg]), ul:not([data-sptweak-bg]), ol:not([data-sptweak-bg])'
    );
    for (const el of els) {
      if (el.id === 'sptweak' || el.id === 'sptweak-bg' || el.closest('#sptweak')) continue;
      if (el.closest('[role="dialog"], [role="menu"], [role="tooltip"], [role="listbox"], [data-testid*="menu"], [data-testid*="popup"], [data-testid*="dialog"], [data-testid*="modal"], [data-testid*="tracklist-row"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < vw * 0.22 || rect.height < vh * 0.08) continue;
      if (rect.width <= 320 && rect.height <= 320) continue;
      const cs = getComputedStyle(el);
      const parseAlpha = c => {
        if (!c || c === 'transparent') return 0;
        const m = c.match(/rgba?\(([^)]+)\)/);
        if (!m) return 0;
        const p = m[1].split(',').map(s => parseFloat(s.trim()));
        return p.length === 4 ? p[3] : 1;
      };
      let hasOpaque = parseAlpha(cs.backgroundColor) > 0.05;
      if (!hasOpaque && cs.backgroundImage && cs.backgroundImage !== 'none') {
        if (!cs.backgroundImage.includes('url(') || /gradient/i.test(cs.backgroundImage)) hasOpaque = true;
      }
      if (!hasOpaque) {
        try {
          for (const pseudo of ['::before', '::after']) {
            const pcs = getComputedStyle(el, pseudo);
            if (pcs && pcs.content && pcs.content !== 'none') {
              const a = parseAlpha(pcs.backgroundColor);
              const bi = pcs.backgroundImage;
              if (a > 0.05 || (bi && bi !== 'none' && (!bi.includes('url(') || /gradient/i.test(bi)))) {
                hasOpaque = true;
                break;
              }
            }
          }
        } catch {}
      }
      if (!hasOpaque) continue;
      const isBottomBar = rect.bottom >= vh - 110 && rect.height <= 115 && rect.width >= vw * 0.4;
      const isLeftSide = rect.left <= 20 && rect.width <= 420 && rect.height >= vh * 0.35;
      const isRightSide = rect.right >= vw - 20 && rect.width <= 460 && rect.height >= vh * 0.35;
      const isHeader = rect.top <= 280 && rect.height <= 360 && rect.width >= vw * 0.35;
      if (isBottomBar) el.setAttribute('data-sptweak-bg', 'player');
      else if (isLeftSide || isRightSide) el.setAttribute('data-sptweak-bg', 'side');
      else if (isHeader) el.setAttribute('data-sptweak-bg', 'header');
      else if (rect.width >= vw * 0.25 && rect.height >= vh * 0.12) el.setAttribute('data-sptweak-bg', 'clear');
    }
  }

  function clearBackgroundAttrs() {
    document.querySelectorAll('[data-sptweak-bg]').forEach(el => el.removeAttribute('data-sptweak-bg'));
  }

  // ---------- OSD + статистика ----------
  const stats = { start: Date.now(), tracks: 0, artists: {} };
  let lastTrackKey = '';
  let osdTimer = null;

  async function showOSD(title, artist, img) {
    if (!title) return;
    const accent = cfg.autoAccent ? dynamicAccent : cfg.accent;
    const coverData = await getCoverDataUrl(img);

    if (!companionAvailable) await checkCompanion();

    try {
      await fetch(`${COMPANION}/osd`, {
        method: 'POST',
        body: JSON.stringify({
          title: title,
          artist: artist || '',
          accent: accent || '#1ed760',
          corner: cfg.osdCorner,
          seconds: String(cfg.osdSeconds),
          opacity: String(cfg.osdOpacity),
          image: coverData || ''
        })
      });
    } catch {}

    if (companionAvailable) return;

    let osd = document.getElementById('sptweak-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.id = 'sptweak-osd';
      osd.style.cssText = `
        position:fixed; top:56px; right:16px; z-index:100005;
        display:flex; align-items:center; gap:12px; max-width:360px;
        padding:10px 14px; border-radius:14px;
        background:rgba(18,18,18,.94); border:1px solid rgba(255,255,255,.14);
        box-shadow:0 12px 32px rgba(0,0,0,.65); color:#fff;
        font-family:system-ui, sans-serif; pointer-events:none;
        opacity:0; transform:translateY(-8px); transition:opacity .2s, transform .2s;
      `;
      osd.innerHTML = `<img id="sptweak-osd-img" style="width:44px;height:44px;border-radius:8px;object-fit:cover;background:#333;flex-shrink:0"/>
        <div style="min-width:0"><div id="sptweak-osd-title" style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
        <div id="sptweak-osd-artist" style="font-size:12px;color:#b3b3b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div></div>`;
      document.body.appendChild(osd);
    }
    const imgEl = osd.querySelector('#sptweak-osd-img');
    if (img) { imgEl.src = img; imgEl.style.display = ''; } else { imgEl.style.display = 'none'; }
    osd.querySelector('#sptweak-osd-title').textContent = title;
    osd.querySelector('#sptweak-osd-artist').textContent = artist || '';
    osd.style.opacity = '1';
    osd.style.transform = 'translateY(0)';
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.style.opacity = '0';
      osd.style.transform = 'translateY(-8px)';
    }, 3500);
  }

  function watchTrack() {
    const { title, artist, img } = getNowPlaying();
    if (!title || isAd()) return;
    const key = title + '|' + artist;
    if (key === lastTrackKey) return;
    lastTrackKey = key;
    stats.tracks++;
    if (artist) stats.artists[artist] = (stats.artists[artist] || 0) + 1;
    if (cfg.osd) showOSD(title, artist, img);
    updateMenu();
  }

  // ---------- Анимация обложки ----------
  function applyCoverAnim() {
    const covers = document.querySelectorAll(
      '[data-testid="cover-art-image"], [data-testid="now-playing-widget"] img, .main-nowPlayingBar-nowPlaying img'
    );
    covers.forEach(el => {
      if (cfg.coverAnim && cfg.coverAnim !== 'none') {
        el.setAttribute('data-sptweak-cover', cfg.coverAnim);
        el.style.animationPlayState = document.hidden ? 'paused' : 'running';
      } else {
        el.removeAttribute('data-sptweak-cover');
        el.style.animationPlayState = '';
      }
    });
  }

  // ---------- Чистый интерфейс ----------
  function cleanUI() {
    if (!cfg.clean) return;
    const hideSel = [
      '[data-testid="home-ads-container"]',
      '[data-testid="dwp-whats-new-feed"]',
      '[data-testid="dwp-feedback-bar"]',
      '[data-testid="upgrade-button"]',
      '[data-testid="premium-upsell"]',
      '[data-testid="ads-container"]',
      'a[href*="/genre/podcasts"]',
      'a[href*="/genre/audiobooks"]',
      'a[href*="/premium"]'
    ];
    hideSel.forEach(s => document.querySelectorAll(s).forEach(el => el.style.display = 'none'));
    document.querySelectorAll('button, a').forEach(el => {
      const t = (el.textContent || '').trim().toLowerCase();
      if (t === 'попробовать premium' || t === 'explore premium' || t === 'подписаться на premium') {
        el.style.display = 'none';
      }
    });
  }

  // ---------- Фильтр треков ----------
  function applyFilter() {
    const query = (cfg.filter || '').toLowerCase().trim();
    document.querySelectorAll('[data-testid="tracklist-row"]').forEach(row => {
      if (!query) { row.style.display = ''; return; }
      const text = (row.textContent || '').toLowerCase();
      row.style.display = text.includes(query) ? '' : 'none';
    });
  }

  // ---------- Рендер ----------
  function render() {
    const ad = isAd();
    const bg = cfg.bg;
    const accent = cfg.autoAccent ? dynamicAccent : cfg.accent;
    const activeBg = cfg.bgUrl || bgBlobUrl;

    if (activeBg) {
      bgLayer.style.display = 'block';
      if (appliedBg !== activeBg) { appliedBg = activeBg; bgImg.src = activeBg; }
      scanBackgrounds();
    } else {
      if (appliedBg) { appliedBg = ''; bgImg.removeAttribute('src'); bgLayer.style.display = 'none'; }
      clearBackgroundAttrs();
    }

    let css = `
      [data-testid="control-button-playpause"], [data-testid="control-button-playpause"] > span,
      [data-testid="play-button"] > span { background-color: ${accent} !important; }
      [data-testid="player-controls"] button:not([data-testid="control-button-playpause"]) { color: color-mix(in srgb, ${accent} 80%, black) !important; }

      @keyframes sptweakPulse { 0%,100%{transform:scale(1)} 50%{transform:scale(1.08)} }
      @keyframes sptweakFloat { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-4px)} }
      @keyframes sptweakGlow {
        0%,100%{filter:drop-shadow(0 0 0 rgba(255,255,255,0))}
        50%{filter:drop-shadow(0 0 14px ${accent})}
      }
      img[data-sptweak-cover="pulse"] { animation: sptweakPulse 2.2s ease-in-out infinite; transform-origin: center; }
      img[data-sptweak-cover="float"] { animation: sptweakFloat 3s ease-in-out infinite; }
      img[data-sptweak-cover="glow"] { animation: sptweakGlow 2.6s ease-in-out infinite; }
    `;

    if (activeBg) {
      css += `
        html, body { background: transparent !important; background-color: transparent !important; background-image: none !important; }
        #main, #main > div, .Root__top-container, .Root__top-container > div {
          position: relative !important; z-index: 1 !important;
          background-color: transparent !important; background-image: none !important;
        }
        .Root__background, .under-main-view,
        .Root__main-view, .Root__main-view > div,
        .Root__globalNav, .Root__globalNav > *,
        .Root__nav-bar, .Root__nav-bar > *, #Desktop_LeftSidebar_Id,
        .Root__right-sidebar, .Root__right-sidebar > *, .Root__right-sidebar aside, .Root__right-sidebar aside > *,
        .Root__now-playing-bar, .Root__now-playing-bar > *, .Root__now-playing-bar footer,
        .main-nowPlayingBar-container,
        .main-view-container, .main-view-container > *,
        .main-view-container__scroll-node, .main-view-container__scroll-node > *,
        .main-view-container__scroll-node-child, .main-view-container__scroll-node-child > *,
        [data-testid="playlist-page"], [data-testid="playlist-page"] > div,
        [data-testid="album-page"], [data-testid="album-page"] > div,
        [data-testid="artist-page"], [data-testid="artist-page"] > div,
        [data-testid="home-page"], [data-testid="search-page"], [data-testid="section-container"] {
          background-color: transparent !important; background-image: none !important;
        }
        :root, html, body, .encore-dark-theme, .encore-base-set, .Root__top-container {
          --background-base: transparent !important;
          --background-elevated-base: rgba(18, 18, 18, 0.55) !important;
          --background-elevated-highlight: rgba(36, 36, 36, 0.75) !important;
          --background-tinted-base: rgba(255, 255, 255, 0.08) !important;
          --background-tinted-highlight: rgba(255, 255, 255, 0.14) !important;
          --background-tinted-press: rgba(255, 255, 255, 0.2) !important;
          --background-noise: none !important;
          --spice-main: transparent !important;
          --spice-sidebar: rgba(0, 0, 0, 0.42) !important;
          --spice-player: rgba(0, 0, 0, 0.55) !important;
        }
        [data-sptweak-bg="clear"] { background-color: transparent !important; background-image: none !important; }
        [data-sptweak-bg="clear"]::before, [data-sptweak-bg="clear"]::after { background-color: transparent !important; background-image: none !important; opacity: 0 !important; }
        [data-sptweak-bg="side"] { background-color: rgba(0, 0, 0, 0.42) !important; background-image: none !important; }
        [data-sptweak-bg="side"]::before, [data-sptweak-bg="side"]::after { background-color: transparent !important; background-image: none !important; opacity: 0 !important; }
        [data-sptweak-bg="player"] { background-color: rgba(0, 0, 0, 0.62) !important; background-image: none !important; }
        [data-sptweak-bg="player"]::before, [data-sptweak-bg="player"]::after { background-color: transparent !important; background-image: none !important; opacity: 0 !important; }
        [data-sptweak-bg="header"] { background-color: transparent !important; background-image: ${cfg.noShade ? 'none' : 'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.42) 100%)'} !important; }
        ${cfg.noShade ? '[data-sptweak-bg="header"] h1, [data-sptweak-bg="header"] span, [data-sptweak-bg="header"] a { text-shadow: 0 1px 8px rgba(0,0,0,0.6); }' : ''}
        [data-sptweak-bg="header"]::before, [data-sptweak-bg="header"]::after { background-color: transparent !important; background-image: none !important; opacity: 0 !important; }
      `;
    } else {
      css += `
        html, body { background-color: ${bg} !important; background-image: none !important; }
        :root, body, .encore-dark-theme, .encore-base-set { --background-base: ${bg} !important; --background-elevated-base: ${bg} !important; }
        .Root__main-view, .Root__nav-bar, .Root__nav-bar > *, .Root__right-sidebar, .Root__right-sidebar aside,
        .Root__now-playing-bar, .Root__now-playing-bar > *, .Root__now-playing-bar footer,
        .main-view-container, .main-view-container__scroll-node-child { background-color: ${bg} !important; }
        .Root__top-container, .Root__globalNav { background-color: ${bg} !important; }
      `;
    }

    if (cfg.font) css += `body, button, input, a, span, div { font-family: "${cfg.font}", sans-serif !important; }`;

    if (cfg.compact) {
      css += `
        [data-testid="tracklist-row"] {
          height: 46px !important;
          min-height: 46px !important;
          margin-bottom: 2px !important;
          align-items: center !important;
        }
        [data-testid="tracklist-row"] img {
          width: 32px !important;
          height: 32px !important;
          min-width: 32px !important;
          min-height: 32px !important;
          object-fit: cover !important;
          border-radius: 4px !important;
        }
        [data-testid="tracklist-row"] [data-testid="cover-art-image"] {
          width: 32px !important;
          height: 32px !important;
        }
      `;
    }

    if (cfg.left && !ad) {
      css += `
        .Root__nav-bar, #Desktop_LeftSidebar_Id, [data-testid="left-sidebar"], .Root__left-sidebar {
          display: none !important;
        }
        .Root__top-container { --left-sidebar-width: 0px !important; column-gap: 0 !important; }
      `;
    }
    if (cfg.right && !ad) {
      css += `
        .Root__right-sidebar, [data-testid="right-sidebar"], aside.Root__right-sidebar {
          display: none !important;
        }
        .Root__top-container { --right-sidebar-width: 0px !important; column-gap: 0 !important; }
      `;
    }
    if (cfg.top) {
      css += `
        .Root__globalNav, [data-testid="global-nav-bar"], [data-testid="top-bar"],
        header[data-encore-id="globalNav"], .main-globalNav {
          display: none !important;
        }
      `;
    }

    if (cfg.hideScroll) {
      css += `
        *::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }
        * { scrollbar-width: none !important; }
        .os-scrollbar, .os-scrollbar-vertical, .os-scrollbar-horizontal, .os-scrollbar-corner { display: none !important; }
      `;
    }

    if (css !== lastCss) { lastCss = css; style.textContent = css; }

    // Улучшенное глушение и автоскип рекламы (повторные попытки, пока кнопка активна)
    if (cfg.muteAds && ad) {
      document.querySelectorAll('audio, video').forEach(m => { try { m.muted = true; m.volume = 0; } catch {} });
      const skip = document.querySelector('[data-testid="control-button-skip-forward"], [data-testid="control-button-next"]');
      if (skip) {
        const off = skip.disabled || skip.getAttribute('aria-disabled') === 'true';
        if (!off) {
          const last = +skip.dataset.sptLastClick || 0;
          if (Date.now() - last > 1500) {
            skip.dataset.sptLastClick = String(Date.now());
            try { skip.click(); } catch {}
          }
        }
      }
    } else {
      document.querySelectorAll('audio, video').forEach(m => { try { if (m.muted) { m.muted = false; m.volume = 1; } } catch {} });
    }

    applyCoverAnim();
    cleanUI();
    applyFilter();
  }

  function save() {
    render();
    updateMenu();
    try { cfg.image = ''; localStorage.setItem(KEY, JSON.stringify(cfg)); }
    catch { showToast('Настройки не сохранились'); }
  }

  function showToast(text) {
    const t = document.createElement('div');
    t.textContent = text;
    t.style.cssText = `position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:999999;padding:8px 16px;border-radius:999px;background:rgba(30,30,30,.95);color:#fff;font-size:13px;border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:none;transition:opacity .2s;max-width:80vw;`;
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; }, 1800);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------- Связь с DLL ----------
  const COMPANION = 'http://127.0.0.1:28766';
  let trimTimer = null;
  let companionAvailable = false;

  async function checkCompanion() {
    try {
      const r = await fetch(COMPANION + '/status', { signal: AbortSignal.timeout(1000) });
      companionAvailable = r.ok;
    } catch {
      companionAvailable = false;
    }
    return companionAvailable;
  }

  function trimNow() {
    if (!cfg.trimMemory) return;
    fetch(COMPANION + '/trim', { method: 'POST' }).catch(() => {});
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (cfg.trimMemory) {
        trimNow();
        clearInterval(trimTimer);
        if (+cfg.trimEvery > 0) trimTimer = setInterval(trimNow, cfg.trimEvery * 1000);
      }
      document.querySelectorAll('[data-sptweak-cover]').forEach(el => el.style.animationPlayState = 'paused');
    } else {
      clearInterval(trimTimer);
      trimTimer = null;
      document.querySelectorAll('[data-sptweak-cover]').forEach(el => el.style.animationPlayState = 'running');
    }
  });

  // ---------- UI ----------
  const ui = document.head.appendChild(document.createElement('style'));
  ui.textContent = `
    #sptweak { --st-accent:#1ed760; position:fixed; right:16px; top:68px; bottom:90px; z-index:99999; box-sizing:border-box;
      width:340px; overflow-y:auto; padding:16px; border-radius:20px;
      background:rgba(22,22,24,.92); backdrop-filter:blur(24px) saturate(1.4); color:#fff;
      border:1px solid rgba(255,255,255,.1); box-shadow:0 24px 64px rgba(0,0,0,.6);
      opacity:0; visibility:hidden; transform:translateY(-8px) scale(.97); transform-origin:top right;
      transition:opacity .18s, transform .18s, visibility .18s; font-family:system-ui, sans-serif; }
    #sptweak.open { opacity:1; visibility:visible; transform:none }
    #sptweak * { box-sizing:border-box }
    #sptweak::-webkit-scrollbar { width:6px }
    #sptweak::-webkit-scrollbar-thumb { background:rgba(255,255,255,.15); border-radius:3px }
    #sptweak .st-head { display:flex; align-items:center; gap:10px; margin-bottom:14px }
    #sptweak .st-name { flex:1; font-size:18px; font-weight:700 }
    #sptweak .st-close { width:32px; height:32px; border:0; border-radius:50%; background:rgba(255,255,255,.08); color:#fff; font-size:18px; line-height:1; cursor:pointer }
    #sptweak .st-close:hover { background:rgba(255,255,255,.16) }
    #sptweak .st-section { margin:14px 4px 6px; font-size:12px; font-weight:600; color:#a7a7a7 }
    #sptweak .st-card { overflow:hidden; border-radius:14px; background:rgba(255,255,255,.06); padding-bottom:6px; }
    #sptweak .st-row { display:flex; justify-content:space-between; align-items:center; gap:12px; min-height:44px; padding:6px 12px; font-size:14px; cursor:pointer }
    #sptweak .st-row + .st-row { border-top:1px solid rgba(255,255,255,.06) }
    #sptweak .st-row:hover { background:rgba(255,255,255,.04) }
    #sptweak input[type=color] { appearance:none; width:30px; height:30px; padding:0; border:2px solid rgba(255,255,255,.25); border-radius:50%; background:none; overflow:hidden; cursor:pointer }
    #sptweak input[type=color]::-webkit-color-swatch-wrapper { padding:0 }
    #sptweak input[type=color]::-webkit-color-swatch { border:0; border-radius:50% }
    #sptweak input[type=text] { width:160px; padding:7px 10px; border:1px solid transparent; border-radius:9px; outline:0; background:rgba(255,255,255,.09); color:#fff; font-size:13px }
    #sptweak input[type=text]:focus { border-color:var(--st-accent) }
    #sptweak input[type=checkbox] { appearance:none; position:relative; flex-shrink:0; width:40px; height:24px; margin:0; border-radius:999px; background:#535353; cursor:pointer; transition:background .18s }
    #sptweak input[type=checkbox]::before { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:#fff; transition:transform .18s }
    #sptweak input[type=checkbox]:checked { background:var(--st-accent) }
    #sptweak input[type=checkbox]:checked::before { transform:translateX(16px) }
    #sptweak select { background:rgba(255,255,255,.09); color:#fff; border:1px solid rgba(255,255,255,.1); border-radius:8px; padding:5px 8px; font-size:13px; outline:0; cursor:pointer }
    #sptweak .st-drop { position:relative; display:flex; align-items:center; justify-content:center; height:92px; border:1px dashed rgba(255,255,255,.25); border-radius:14px; background:rgba(255,255,255,.04) center/cover; font-size:13px; cursor:pointer; overflow:hidden }
    #sptweak .st-drop:hover, #sptweak .st-drop:focus-within { border-color:var(--st-accent) }
    #sptweak .st-drop span { position:relative; z-index:1; padding:5px 12px; border-radius:999px; background:rgba(0,0,0,.55) }
    #sptweak .st-drop input { position:absolute; width:1px; height:1px; opacity:0 }
    #sptweak .st-btn { width:100%; margin-top:8px; padding:9px; border:0; border-radius:12px; background:rgba(255,255,255,.08); color:#fff; font-size:13px; cursor:pointer }
    #sptweak .st-btn:hover { background:rgba(255,255,255,.15) }
    #sptweak .st-btn[hidden] { display:none }
    #sptweak .st-url { width:100%; margin-top:8px; padding:8px 10px; border:1px solid rgba(255,255,255,.12); border-radius:10px; background:rgba(255,255,255,.06); color:#fff; font-size:12px; outline:0 }
    #sptweak .st-url:focus { border-color:var(--st-accent) }
    #sptweak .st-presets { display:flex; gap:6px; padding:10px 12px; flex-wrap:wrap }
    #sptweak .st-preset { flex:1; min-width:60px; padding:7px 8px; border:0; border-radius:9px; background:rgba(255,255,255,.09); color:#fff; font-size:12px; cursor:pointer }
    #sptweak .st-preset:hover { background:rgba(255,255,255,.18) }
    #sptweak .st-hint { margin-top:14px; text-align:center; font-size:11px; color:#a7a7a7; line-height:1.5 }
    #sptweak button:focus-visible, #sptweak input:focus-visible { outline:2px solid #fff; outline-offset:2px }
    #sptweak-btn { display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; width:32px; height:32px; padding:0; border:0; background:none; color:#b3b3b3; cursor:pointer; opacity:.8; transition:opacity .15s, transform .15s }
    #sptweak-btn:hover { color:#fff; opacity:1; transform:scale(1.08) }
    #sptweak-help { position:fixed; inset:0; z-index:1000000; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,.55); }
    #sptweak-help.open { display:flex; }
    #sptweak-help .box { width:360px; max-width:90vw; padding:20px; border-radius:16px; background:#181818; border:1px solid rgba(255,255,255,.12); color:#fff; font-family:system-ui, sans-serif; box-shadow:0 24px 64px rgba(0,0,0,.7); }
    #sptweak-help h3 { margin:0 0 12px; font-size:16px; }
    #sptweak-help .row { display:flex; justify-content:space-between; font-size:13px; padding:5px 0; border-bottom:1px solid rgba(255,255,255,.06); }
    #sptweak-help .row:last-child { border-bottom:0; }
    @media (prefers-reduced-motion:reduce) { #sptweak, #sptweak *, #sptweak-btn { transition:none !important } }
  `;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function makeIcon(size) {
    if (window.__sptweakIcon) {
      const img = el('img');
      img.src = window.__sptweakIcon;
      img.alt = '';
      img.style.cssText = `width:${size}px;height:${size}px;object-fit:contain;border-radius:${Math.round(size / 5)}px`;
      return img;
    }
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const attrs = { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': 'true' };
    for (const [name, value] of Object.entries(attrs)) svg.setAttribute(name, value);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M4 7h8M18 7h2M4 17h2M12 17h8M12 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0');
    svg.append(path);
    return svg;
  }

  const menu = el('div');
  menu.id = 'sptweak';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', 'sptweak');
  menu.addEventListener('keydown', e => e.stopPropagation());

  const toggle = () => menu.classList.toggle('open');
  const close = () => menu.classList.remove('open');

  const head = el('div', 'st-head');
  const closeButton = el('button', 'st-close', '×');
  closeButton.setAttribute('aria-label', 'Закрыть');
  closeButton.onclick = close;
  head.append(makeIcon(28), el('div', 'st-name', 'sptweak'), closeButton);
  menu.append(head);

  function section(name) {
    const card = el('div', 'st-card');
    menu.append(el('div', 'st-section', name), card);
    return card;
  }

  function field(card, label, type, key, onChange) {
    const row = el('label', 'st-row');
    const input = el('input');
    input.type = type;
    input.dataset.key = key;
    if (type === 'checkbox') input.checked = !!cfg[key]; else input.value = cfg[key] || '';
    if (type === 'text') input.placeholder = 'По умолчанию';
    input.onchange = () => {
      cfg[key] = type === 'checkbox' ? input.checked : input.value.trim();
      if (onChange) onChange();
      save();
    };
    if (type === 'color') {
      input.oninput = () => {
        cfg[key] = input.value;
        if (onChange) onChange();
        save();
      };
    }
    row.append(label, input);
    card.append(row);
    return input;
  }

  const look = section('Оформление');
  const accentInput = field(look, 'Цвет кнопок', 'color', 'accent', () => {
    if (cfg.autoAccent) { cfg.autoAccent = false; autoAccentInput.checked = false; }
    dynamicAccent = cfg.accent;
  });
  const autoAccentInput = field(look, 'Цвет из обложки', 'checkbox', 'autoAccent', () => {
    if (cfg.autoAccent) { lastArtSrc = ''; updateAutoAccent(true); }
    else { dynamicAccent = cfg.accent; }
  });
  field(look, 'Цвет фона', 'color', 'bg');
  field(look, 'Убрать затемнение шапки', 'checkbox', 'noShade');
  field(look, 'Шрифт', 'text', 'font');

  const animCard = el('div', 'st-card');
  const animRow = el('label', 'st-row');
  const animLabel = el('span', '', 'Анимация обложки');
  const animSel = el('select');
  [['none', 'Выкл'], ['pulse', 'Пульс'], ['float', 'Парение'], ['glow', 'Свечение']].forEach(([v, t]) => {
    const o = el('option', '', t); o.value = v;
    if (cfg.coverAnim === v) o.selected = true;
    animSel.append(o);
  });
  animSel.onchange = () => { cfg.coverAnim = animSel.value; save(); };
  animRow.append(animLabel, animSel);
  animCard.append(animRow);
  menu.append(el('div', 'st-section', 'Обложка'), animCard);

  const presetsCard = el('div', 'st-card');
  const presetsRow = el('div', 'st-presets');
  const presets = [
    ['OLED', '#1ed760', '#000000'],
    ['Spotify', '#1ed760', '#121212'],
    ['Dark', '#9b59b6', '#18181b'],
    ['Сброс', '#1ed760', '#121212', true]
  ];
  presets.forEach(([name, accent, bg, resetAll]) => {
    const b = el('button', 'st-preset', name);
    b.type = 'button';
    b.onclick = () => {
      cfg.accent = accent; cfg.bg = bg;
      if (resetAll) {
        cfg.autoAccent = false; cfg.bgUrl = ''; cfg.hasImage = false; cfg.font = '';
        cfg.compact = false; cfg.left = false; cfg.right = false; cfg.top = false;
        cfg.muteAds = true; cfg.coverAnim = 'none'; cfg.osd = true; cfg.clean = false;
        cfg.hideScroll = false; cfg.zen = false; cfg.filter = ''; cfg.trimMemory = true;
        if (bgBlobUrl.startsWith('blob:')) URL.revokeObjectURL(bgBlobUrl);
        bgBlobUrl = ''; idbSet('bg_blob', null);
      }
      dynamicAccent = cfg.accent;
      save();
      menu.querySelectorAll('input[data-key]').forEach(inp => {
        if (inp.type === 'checkbox') inp.checked = !!cfg[inp.dataset.key];
        else inp.value = cfg[inp.dataset.key] || '';
      });
      updateMenu();
    };
    presetsRow.appendChild(b);
  });
  presetsCard.appendChild(presetsRow);
  menu.append(el('div', 'st-section', 'Пресеты темы'), presetsCard);

  const layout = section('Интерфейс');
  field(layout, 'Компактный список', 'checkbox', 'compact');
  field(layout, 'Скрыть левую панель', 'checkbox', 'left');
  field(layout, 'Скрыть правую панель', 'checkbox', 'right');
  field(layout, 'Скрыть верхнюю панель', 'checkbox', 'top');
  field(layout, 'Глушить рекламу', 'checkbox', 'muteAds');
  field(layout, 'Чистый интерфейс', 'checkbox', 'clean');
  field(layout, 'Скрыть скроллбары', 'checkbox', 'hideScroll');
  field(layout, 'OSD при смене трека', 'checkbox', 'osd', () => {
    if (cfg.osd) {
      const { title, artist, img } = getNowPlaying();
      if (title) showOSD(title, artist, img);
    }
  });
  field(layout, 'Обрезать ОЗУ в фоне', 'checkbox', 'trimMemory');
  field(layout, 'Экономный твик', 'checkbox', 'eco');
  field(layout, 'Игровой режим', 'checkbox', 'game', () => setTimeout(pollGame, 0));
  field(layout, 'Zen-режим', 'checkbox', 'zen', () => {
    cfg.left = cfg.right = cfg.top = cfg.zen;
    menu.querySelectorAll('input[data-key]').forEach(inp => {
      if (['left', 'right', 'top'].includes(inp.dataset.key)) inp.checked = cfg[inp.dataset.key];
    });
  });

  const osdCard = section('Окно OSD');
  const cornerRow = el('label', 'st-row');
  const corner = el('select');
  [['tl', 'Слева сверху'], ['tr', 'Справа сверху'], ['bl', 'Слева снизу'], ['br', 'Справа снизу']].forEach(([v, t]) => {
    const o = el('option', '', t);
    o.value = v;
    corner.append(o);
  });
  corner.value = cfg.osdCorner;
  corner.onchange = () => { cfg.osdCorner = corner.value; save(); };
  cornerRow.append('Угол экрана', corner);
  osdCard.append(cornerRow);
  field(osdCard, 'Время показа, секунд', 'text', 'osdSeconds');
  field(osdCard, 'Прозрачность: 20–100 (100 = плотное)', 'text', 'osdOpacity');

  const dsCard = section('Статус в Discord');
  field(dsCard, 'Показывать трек', 'checkbox', 'discord', () => setTimeout(sendDiscord, 0));
  field(dsCard, 'Application ID', 'text', 'discordId', () => setTimeout(sendDiscord, 0));
  field(dsCard, 'Ваша подпись', 'text', 'discordText', () => setTimeout(sendDiscord, 0));

  const tools = section('Инструменты');

  const findRow = el('div', 'st-row');
  const findBtn = el('button', 'st-btn', 'Найти играющий трек в списке');
  findBtn.style.marginTop = '0';
  findBtn.onclick = findCurrent;
  findRow.append(findBtn);
  tools.append(findRow);

  const osdRow = el('div', 'st-row');
  const osdBtn = el('button', 'st-btn', 'Показать OSD сейчас');
  osdBtn.style.marginTop = '0';
  osdBtn.onclick = () => {
    const { title, artist, img } = getNowPlaying();
    if (title) showOSD(title, artist, img);
    else showToast('Трек не определён');
  };
  osdRow.append(osdBtn);
  tools.append(osdRow);

  const filterRow = el('div', 'st-row');
  filterRow.style.flexDirection = 'column';
  filterRow.style.alignItems = 'stretch';
  filterRow.style.gap = '6px';
  const filterLabel = el('span', '', 'Фильтр треков в списке');
  const filterInput = el('input', 'st-url');
  filterInput.type = 'text';
  filterInput.placeholder = 'Название или исполнитель...';
  filterInput.value = cfg.filter || '';
  filterInput.oninput = () => { cfg.filter = filterInput.value; save(); applyFilter(); };
  filterRow.append(filterLabel, filterInput);
  tools.append(filterRow);

  const exportRow = el('div', 'st-row');
  exportRow.style.gap = '8px';
  const exportBtn = el('button', 'st-btn', 'Экспорт');
  exportBtn.style.marginTop = '0';
  exportBtn.onclick = () => {
    const data = JSON.stringify(cfg, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sptweak-settings.json';
    a.click();
  };
  const importBtn = el('button', 'st-btn', 'Импорт');
  importBtn.style.marginTop = '0';
  const importFile = el('input');
  importFile.type = 'file';
  importFile.accept = 'application/json';
  importFile.style.display = 'none';
  importFile.onchange = () => {
    const f = importFile.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const parsed = JSON.parse(r.result);
        Object.assign(cfg, parsed);
        cfg.image = '';
        save();
        menu.querySelectorAll('input[data-key]').forEach(inp => {
          if (inp.type === 'checkbox') inp.checked = !!cfg[inp.dataset.key];
          else inp.value = cfg[inp.dataset.key] || '';
        });
        updateMenu();
        showToast('Настройки импортированы');
      } catch { showToast('Некорректный JSON'); }
    };
    r.readAsText(f);
    importFile.value = '';
  };
  importBtn.onclick = () => importFile.click();
  exportRow.append(exportBtn, importBtn, importFile);
  tools.append(exportRow);

  const statsRow = el('div', 'st-row');
  statsRow.style.flexDirection = 'column';
  statsRow.style.alignItems = 'stretch';
  statsRow.style.gap = '4px';
  const statsTitle = el('span', '', 'Статистика сессии');
  const statsText = el('span', '', '');
  statsText.style.cssText = 'font-size:12px;color:#b3b3b3;line-height:1.5;';
  statsRow.append(statsTitle, statsText);
  tools.append(statsRow);

  function setBgBlob(blob) {
    if (bgBlobUrl && bgBlobUrl.startsWith('blob:')) URL.revokeObjectURL(bgBlobUrl);
    bgBlobUrl = URL.createObjectURL(blob);
    cfg.bgUrl = ''; cfg.hasImage = true; cfg.image = '';
    idbSet('bg_blob', blob);
    save();
  }

  const drop = el('label', 'st-drop');
  const dropText = el('span');
  const file = el('input');
  file.type = 'file';
  file.accept = 'image/*,image/gif';
  file.onchange = () => {
    const picked = file.files[0];
    if (!picked) return;
    const isGif = picked.type === 'image/gif' || /\.gif$/i.test(picked.name);
    if (isGif) { setBgBlob(picked); file.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 1920, maxH = 1080;
          const scale = Math.min(1, maxW / img.width, maxH / img.height);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          canvas.toBlob(blob => setBgBlob(blob || picked), 'image/jpeg', 0.85);
        } catch { setBgBlob(picked); }
      };
      img.onerror = () => setBgBlob(picked);
      img.src = reader.result;
    };
    reader.readAsDataURL(picked);
    file.value = '';
  };
  drop.append(dropText, file);

  const urlInput = el('input', 'st-url');
  urlInput.type = 'text';
  urlInput.placeholder = 'Прямая ссылка на GIF / картинку (https://...)';
  urlInput.value = cfg.bgUrl || '';
  urlInput.onchange = () => {
    const v = urlInput.value.trim();
    cfg.bgUrl = v;
    if (v) {
      if (bgBlobUrl && bgBlobUrl.startsWith('blob:')) URL.revokeObjectURL(bgBlobUrl);
      bgBlobUrl = ''; idbSet('bg_blob', null); cfg.hasImage = true;
    } else if (!bgBlobUrl) cfg.hasImage = false;
    save();
  };

  const clear = el('button', 'st-btn', 'Убрать картинку / GIF');
  clear.onclick = () => {
    cfg.bgUrl = ''; cfg.hasImage = false; cfg.image = '';
    if (bgBlobUrl && bgBlobUrl.startsWith('blob:')) URL.revokeObjectURL(bgBlobUrl);
    bgBlobUrl = ''; idbSet('bg_blob', null); urlInput.value = ''; save();
  };

  menu.append(
    el('div', 'st-section', 'Фоновая картинка / GIF'),
    drop, urlInput, clear,
    el('div', 'st-hint', 'Alt+M: меню · Alt+H: клавиши · Alt+Z: Zen · Alt+←/→: ±10с · Alt+↑/↓: громкость · Alt+C: копировать трек')
  );

  const help = el('div');
  help.id = 'sptweak-help';
  help.innerHTML = `<div class="box"><h3>sptweak — горячие клавиши</h3>
    <div class="row"><span>Alt + M</span><span>Меню sptweak</span></div>
    <div class="row"><span>Esc</span><span>Закрыть меню / шпаргалку</span></div>
    <div class="row"><span>Alt + H</span><span>Эта шпаргалка</span></div>
    <div class="row"><span>Alt + Z</span><span>Zen-режим (скрыть панели)</span></div>
    <div class="row"><span>Alt + ← / →</span><span>Перемотка ±10 сек</span></div>
    <div class="row"><span>Alt + ↑ / ↓</span><span>Громкость ±5%</span></div>
    <div class="row"><span>Alt + колесо</span><span>Громкость</span></div>
    <div class="row"><span>Ctrl + колесо</span><span>Перемотка ±5 сек</span></div>
    <div class="row"><span>Alt + Space</span><span>Плей / Пауза</span></div>
    <div class="row"><span>Alt + S / R</span><span>Shuffle / Repeat</span></div>
    <div class="row"><span>Alt + L</span><span>Лайк текущего трека</span></div>
    <div class="row"><span>Alt + Q</span><span>Очередь</span></div>
    <div class="row"><span>Alt + C</span><span>Копировать трек + ссылку</span></div>
    <div class="row"><span>Alt + F</span><span>Найти играющий трек в списке</span></div>
  </div>`;
  help.onclick = e => { if (e.target === help) help.classList.remove('open'); };
  document.body.appendChild(help);
  const toggleHelp = () => help.classList.toggle('open');

  function updateMenu() {
    const accent = cfg.autoAccent ? dynamicAccent : cfg.accent;
    menu.style.setProperty('--st-accent', accent);
    const activeBg = cfg.bgUrl || bgBlobUrl;
    drop.style.backgroundImage = activeBg ? `url("${activeBg}")` : '';
    dropText.textContent = activeBg ? 'Заменить картинку / GIF' : 'Выбрать картинку / GIF';
    clear.hidden = !activeBg;
    if (accentInput && document.activeElement !== accentInput) accentInput.value = accent;
    if (statsText) {
      const mins = Math.floor((Date.now() - stats.start) / 60000);
      const top = Object.entries(stats.artists).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a, n]) => `${a} (${n})`).join(', ');
      statsText.textContent = `${mins} мин · ${stats.tracks} треков` + (top ? ` · Топ: ${top}` : '');
    }
  }
  document.body.append(menu);

  const button = el('button');
  button.id = 'sptweak-btn';
  button.title = 'sptweak (Alt+M)';
  button.setAttribute('aria-label', 'Открыть sptweak');
  button.append(makeIcon(20));
  button.onclick = toggle;

  function placeButton() {
    if (button.isConnected) return;
    const lyrics = document.querySelector('[data-testid="lyrics-button"]');
    const volume = document.querySelector('[data-testid="volume-bar"]');
    if (lyrics) lyrics.before(button);
    else if (volume) volume.parentElement.prepend(button);
  }
  placeButton();
  setInterval(placeButton, 1000);

  function move(selector, change) {
    const input = document.querySelector(selector + ' input[type="range"]');
    if (!input) return;
    const max = Number(input.max) || 1;
    const value = Math.min(max, Math.max(0, change(Number(input.value), max)));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function clickControl(testId) {
    const btn = document.querySelector(`[data-testid="${testId}"]`);
    if (btn) try { btn.click(); } catch {}
  }

  function copyCurrentTrack() {
    const { title, artist } = getNowPlaying();
    const text = [artist, title].filter(Boolean).join(' — ') || 'Трек не найден';
    const full = `${text}\n${location.href}`;
    if (navigator.clipboard) navigator.clipboard.writeText(full).then(() => showToast('Скопировано: ' + text)).catch(() => showToast(text));
    else showToast(text);
  }

  function likeCurrent() {
    const btn = document.querySelector('[data-testid="now-playing-widget"] button[aria-label*="Save"], [data-testid="now-playing-widget"] button[aria-label*="Сохранить"], [data-testid="add-button"]');
    if (btn) btn.click(); else showToast('Кнопка лайка не найдена');
  }

  function findCurrent() {
    const row = document.querySelector('[data-testid="tracklist-row"][aria-current="true"], [data-testid="tracklist-row"].active');
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else showToast('Активный трек не найден в списке');
  }

  function toggleZen() {
    cfg.zen = !cfg.zen;
    cfg.left = cfg.right = cfg.top = cfg.zen;
    menu.querySelectorAll('input[data-key]').forEach(inp => {
      if (['left', 'right', 'top', 'zen'].includes(inp.dataset.key)) inp.checked = cfg[inp.dataset.key];
    });
    save();
    showToast(cfg.zen ? 'Zen-режим включён' : 'Zen-режим выключен');
  }

  window.addEventListener('wheel', e => {
    if (e.altKey) {
      e.preventDefault();
      move('[data-testid="volume-bar"]', (v, max) => v + (e.deltaY < 0 ? 0.05 : -0.05) * max);
    } else if (e.ctrlKey) {
      e.preventDefault();
      move('[data-testid="playback-progressbar"]', (v, max) => v + (e.deltaY < 0 ? 5 : -5) * (max > 5000 ? 1000 : 1));
    }
  }, { passive: false, capture: true });

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (help.classList.contains('open')) { e.preventDefault(); help.classList.remove('open'); return; }
      if (menu.classList.contains('open')) { e.preventDefault(); close(); return; }
    }
    if (!e.altKey) return;
    const seek = sec => move('[data-testid="playback-progressbar"]', (v, max) => v + (max > 5000 ? sec * 1000 : sec));
    const volume = step => move('[data-testid="volume-bar"]', (v, max) => v + step * max);
    const actions = {
      KeyM: toggle,
      KeyH: toggleHelp,
      KeyZ: toggleZen,
      KeyC: copyCurrentTrack,
      KeyL: likeCurrent,
      KeyF: findCurrent,
      KeyQ: () => clickControl('control-button-queue'),
      KeyS: () => clickControl('control-button-shuffle'),
      KeyR: () => clickControl('control-button-repeat'),
      Space: () => clickControl('control-button-playpause'),
      ArrowRight: () => seek(10),
      ArrowLeft: () => seek(-10),
      ArrowUp: () => volume(0.05),
      ArrowDown: () => volume(-0.05)
    };
    if (actions[e.code]) {
      e.preventDefault();
      e.stopPropagation();
      actions[e.code]();
    }
  }, true);

  // ---------- Подразделы «Интерфейса» ----------
  (function groupInterface() {
    const rowOf = key => menu.querySelector(`input[data-key="${key}"]`)?.closest('.st-row');
    const move = (card, keys) => keys.forEach(k => { const r = rowOf(k); if (r) card.append(r); });
    layout.previousElementSibling.textContent = 'Панели и список';

    move(section('Реклама и уведомления'), ['muteAds', 'osd']);
    const perf = section('Производительность');
    move(perf, ['eco']);
    const ecoAnim = field(perf, 'Без анимаций', 'checkbox', 'ecoAnim', () => setTimeout(applyCalm, 0));
    move(perf, ['trimMemory']);
    const trimRow = el('label', 'st-row');
    const every = el('select');
    [['20', 'Каждые 20 секунд'], ['60', 'Раз в минуту'], ['0', 'Один раз']].forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      every.append(o);
    });
    every.value = cfg.trimEvery;
    every.onchange = () => { cfg.trimEvery = every.value; save(); };
    trimRow.append('Как часто', every);
    perf.append(trimRow);

    const game = section('Игровой режим');
    move(game, ['game']);
    const subs = [
      field(game, 'Не показывать OSD', 'checkbox', 'gameOsd', () => setTimeout(pollGame, 0)),
      field(game, 'Понижать приоритет', 'checkbox', 'gamePrio', () => setTimeout(pollGame, 0)),
      field(game, 'Отключать анимации', 'checkbox', 'gameAnim', () => setTimeout(pollGame, 0))
    ];
    // поднастройки спрятаны и плавно выезжают по нажатию на название функции
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '#sptweak .st-fold{display:grid;grid-template-rows:0fr;visibility:hidden;transition:grid-template-rows .3s ease,visibility .3s}' +
      '#sptweak .st-fold.open{grid-template-rows:1fr;visibility:visible}' +
      '#sptweak .st-fold>div{overflow:hidden;min-height:0;background:rgba(0,0,0,.22)}' +
      '#sptweak .st-fold .st-row{padding-left:24px;border-top:1px solid rgba(255,255,255,.06)}' +
      // подсветка и «палец» только там, где есть что раскрывать
      '#sptweak .st-row{cursor:default}#sptweak .st-row:hover{background:transparent}' +
      '#sptweak .st-row.st-has{cursor:pointer}#sptweak .st-row.st-has:hover{background:rgba(255,255,255,.08)}' +
      '#sptweak .st-more{margin-left:8px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.1);color:#cfcfcf;font-size:11px;white-space:nowrap}' +
      '#sptweak .st-has.open .st-more{background:var(--st-accent);color:#fff}';
    const fold = (key, rows) => {
      const parent = rowOf(key);
      if (!parent) return;
      const box = el('div', 'st-fold');
      const inner = el('div');
      inner.append(...rows);
      box.append(inner);
      parent.after(box);
      parent.classList.add('st-has');
      const name = el('span');
      const more = el('span', 'st-more', '⚙ настроить');
      name.append(parent.firstChild, more);
      parent.prepend(name);
      parent.addEventListener('click', e => {
        // сам переключатель по-прежнему включает и выключает функцию
        if (e.target.tagName === 'INPUT') return;
        e.preventDefault();
        const open = box.classList.toggle('open');
        parent.classList.toggle('open', open);
        more.textContent = open ? '⚙ скрыть' : '⚙ настроить';
      });
    };
    fold('eco', [ecoAnim.closest('.st-row')]);
    fold('trimMemory', [trimRow]);
    fold('game', subs.map(i => i.closest('.st-row')));

    // неактивные поднастройки приглушаются
    const dim = (input, on) => { input.closest('.st-row').style.opacity = on ? '' : '.4'; input.disabled = !on; };
    const sync = () => {
      subs.forEach(i => dim(i, cfg.game));
      dim(ecoAnim, cfg.eco);
      every.disabled = !cfg.trimMemory;
      trimRow.style.opacity = cfg.trimMemory ? '' : '.4';
    };
    menu.addEventListener('change', () => setTimeout(() => { sync(); applyCalm(); }, 0));
    sync();
  })();

  // ---------- Глобальные горячие клавиши ----------
  (function hotkeys() {
    const binds = [['hkNext', 'Следующий трек'], ['hkPrev', 'Предыдущий трек'], ['hkPlay', 'Пауза / играть'], ['hkOsd', 'Показать OSD']];
    const card = section('Горячие клавиши');
    const buttons = [];
    let waiting = -1;

    const label = i => (cfg[binds[i][0]] && cfg[binds[i][0]].t) || 'Нет';
    const paint = () => buttons.forEach((b, i) => { b.textContent = waiting === i ? 'Нажмите…' : label(i); });

    async function send() {
      const body = {};
      binds.forEach(([key], i) => {
        const h = cfg[key];
        // пока ждём новое сочетание, старые отключены, иначе Windows перехватит нажатие
        body['k' + i] = waiting < 0 && h && h.k ? h.m + ',' + h.k : '';
      });
      try {
        const r = await (await fetch(COMPANION + '/hotkeys', { method: 'POST', body: JSON.stringify(body) })).text();
        const failed = r[0] === 'H' ? r.charCodeAt(1) - 48 : 0;
        buttons.forEach((b, i) => { if (waiting < 0 && (failed & (1 << i))) b.textContent = label(i) + ' (занято)'; });
      } catch {}
    }

    binds.forEach(([key, name], i) => {
      const row = el('div', 'st-row');
      const b = el('button', 'st-btn');
      b.style.cssText = 'width:auto;margin:0;padding:7px 12px';
      b.onclick = () => { waiting = i; paint(); send(); };
      buttons.push(b);
      row.append(name, b);
      card.append(row);
    });
    const hint = el('div', 'st-row', 'Esc: отмена, Backspace: убрать клавишу');
    hint.style.cssText = 'font-size:11px;color:#a7a7a7';
    card.append(hint);

    window.addEventListener('keydown', e => {
      if (waiting < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if ([16, 17, 18, 91, 92].includes(e.keyCode)) return;
      const key = binds[waiting][0];
      if (e.key === 'Backspace') cfg[key] = { m: 0, k: 0, t: '' };
      else if (e.key !== 'Escape') {
        const m = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0) | (e.metaKey ? 8 : 0);
        // без модификатора разрешены только F-клавиши, чтобы не отнять обычную букву
        if (!m && !(e.keyCode >= 112 && e.keyCode <= 123)) return;
        const arrows = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
        const main = arrows[e.code] || (e.code === 'Space' ? 'Space' : e.code.replace(/^(Key|Digit)/, ''));
        const t = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win', main].filter(Boolean).join('+');
        cfg[key] = { m, k: e.keyCode, t };
      }
      waiting = -1;
      save();
      paint();
      send();
    }, true);

    paint();
    send();
    setInterval(send, 5000);
  })();

  // ---------- Вкладки ----------
  (function buildTabs() {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '#sptweak .st-off{display:none!important}' +
      '#sptweak .st-tabs{position:sticky;top:-16px;z-index:5;display:flex;gap:4px;padding:6px 0;background:#19191b}' +
      '#sptweak .st-tab{flex:1 1 auto;padding:7px 5px;white-space:nowrap;border:0;border-radius:9px;background:rgba(255,255,255,.07);color:#fff;font-size:12px;cursor:pointer}' +
      '#sptweak .st-tab.on{background:var(--st-accent)}' +
      '#sptweak .st-tab{transition:background .25s,transform .15s}#sptweak .st-tab:active{transform:scale(.93)}' +
      '#sptweak .st-in{animation:sptweakTab .28s cubic-bezier(.2,.8,.2,1) both}' +
      '@keyframes sptweakTab{from{opacity:0;transform:translateX(var(--st-from,14px))}to{opacity:1;transform:none}}';
    let current = 0;
    const names = ['Вид', 'Интерфейс', 'OSD', 'Discord', 'Ещё'];
    const byTitle = { 'Панели и список': 1, 'Реклама и уведомления': 1, 'Производительность': 1, 'Игровой режим': 1, 'Окно OSD': 2, 'Статус в Discord': 3 };
    const items = [...menu.children].filter(n => n !== head);
    let tab = 0;
    items.forEach(n => {
      if (n.classList.contains('st-section')) {
        const t = n.textContent;
        tab = t in byTitle ? byTitle[t] : /Оформление|Обложка|Пресет|Фон|фон/.test(t) ? 0 : 4;
      }
      n.dataset.tab = tab;
    });
    const bar = el('div', 'st-tabs');
    const show = i => {
      // контент выезжает с той стороны, куда переключились
      menu.style.setProperty('--st-from', i < current ? '-14px' : '14px');
      current = i;
      menu.style.overflowX = 'hidden';
      let order = 0;
      items.forEach(n => {
        const off = +n.dataset.tab !== i;
        n.classList.toggle('st-off', off);
        n.classList.remove('st-in');
        if (off) return;
        void n.offsetWidth;
        n.style.animationDelay = Math.min(order++ * 25, 150) + 'ms';
        n.classList.add('st-in');
      });
      [...bar.children].forEach((b, k) => b.classList.toggle('on', k === i));
      menu.scrollTop = 0;
    };
    names.forEach((name, i) => {
      const b = el('button', 'st-tab', name);
      b.onclick = () => show(i);
      bar.append(b);
    });
    head.after(bar);
    show(0);
  })();

  // ---------- Игровой режим ----------
  const calm = document.head.appendChild(document.createElement('style'));
  let gaming = false;
  function applyCalm() {
    const quiet = (gaming && cfg.gameAnim) || (cfg.eco && cfg.ecoAnim);
    const css = quiet ? '*,*::before,*::after{animation:none!important;transition:none!important;backdrop-filter:none!important}' : '';
    if (calm.textContent !== css) calm.textContent = css;
  }
  async function pollGame() {
    const flag = v => (v ? '1' : '0');
    gaming = false;
    try {
      const r = await fetch(COMPANION + '/game', { method: 'POST',
        body: JSON.stringify({ on: flag(cfg.game), osd: flag(cfg.gameOsd), prio: flag(cfg.gamePrio) }) });
      gaming = (await r.text()) === 'G1';
    } catch {}
    applyCalm();
  }
  applyCalm();
  setInterval(pollGame, 5000);

  // ---------- Обновления ----------
  const VERSION = '1.1';
  const newer = (a, b) => a.replace(/^v/i, '').localeCompare(b, undefined, { numeric: true }) > 0;
  let banner = null;

  function showUpdate(tag) {
    banner = el('div');
    banner.style.cssText = 'position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:100000;display:flex;align-items:center;gap:12px;padding:10px 12px 10px 18px;border-radius:14px;background:#1c1c1f;color:#fff;border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:14px;white-space:nowrap';
    const text = el('span', '', 'Доступно обновление sptweak ' + tag);
    const btn = (label, color) => {
      const b = el('button', '', label);
      b.style.cssText = 'border:0;border-radius:999px;padding:7px 14px;cursor:pointer;color:#fff;background:' + color;
      return b;
    };
    const get = btn('Скачать', '#1f8f47');
    const later = btn('Позже', 'rgba(255,255,255,.12)');
    get.onclick = async () => {
      text.textContent = 'Обновляю, Spotify перезапустится…';
      get.remove();
      later.textContent = 'Закрыть';
      try { await fetch(COMPANION + '/update', { method: 'POST' }); }
      catch { text.textContent = 'Не удалось запустить обновление'; }
    };
    later.onclick = () => {
      // напомнить через сутки
      try { localStorage.setItem('sptweak_later', String(Date.now() + 864e5)); } catch {}
      banner.remove();
      banner = null;
    };
    banner.append(text, get, later);
    document.body.append(banner);
  }

  async function checkUpdate() {
    if (banner || Date.now() < +(localStorage.getItem('sptweak_later') || 0)) return;
    try {
      const tag = (await (await fetch(COMPANION + '/version', { method: 'POST' })).text()).trim();
      if (/^v?\d+(\.\d+)*$/i.test(tag) && newer(tag, VERSION)) showUpdate(tag);
    } catch {}
  }
  setTimeout(checkUpdate, 8000);
  setInterval(checkUpdate, 10 * 60 * 1000);

  patchNet();
  updateMenu();
  render();
  checkCompanion();

  let wasAd = false;
  setInterval(() => {
    const ad = isAd();
    const idle = cfg.eco && document.hidden;
    // в экономном режиме свёрнутое окно: только смена трека и реклама
    if (!idle || ad !== wasAd) render();
    wasAd = ad;
    watchTrack();
    if (idle) return;
    updateAutoAccent();
    updateMenu();
  }, 600);

  setInterval(checkCompanion, 3000);

  // ---------- Discord ----------
  function sendDiscord() {
    const { title, artist, img } = getNowPlaying();
    const paused = navigator.mediaSession && navigator.mediaSession.playbackState === 'paused';
    const fit = s => (s.length < 2 ? s + '  ' : s).slice(0, 128);
    let cover = img || '';
    if (cover.startsWith('spotify:image:')) cover = 'https://i.scdn.co/image/' + cover.slice(14);
    if (!cover.startsWith('https://')) cover = '';
    fetch(COMPANION + '/discord', {
      method: 'POST',
      body: JSON.stringify({
        id: cfg.discordId,
        on: cfg.discord && title && !paused ? '1' : '0',
        details: fit(title || ''),
        state: fit([artist, cfg.discordText].filter(Boolean).join(' • ')),
        cover: cover
      })
    }).catch(() => {});
  }
  setInterval(sendDiscord, 5000);

  const mo = new MutationObserver(() => {
    if (!(cfg.eco && document.hidden) && (cfg.bgUrl || bgBlobUrl)) scanBackgrounds();
  });
  mo.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('resize', () => {
    if (cfg.bgUrl || bgBlobUrl) {
      clearBackgroundAttrs();
      scanBackgrounds();
    }
  });
})();