'use strict';

(function initDiscordLayerUI() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__discordLayerUiMounted) return;
  window.__discordLayerUiMounted = true;

  const { DEFAULT_CONFIG, BUILTIN_PRESETS, mergeConfig } = window.__discordLayerDefaults;
  const { rgba, buildThemeCSS, buildExportCSS } = window.__discordLayerCssEngine;

  // Fallback browser bridge (used when opening preview/index.html directly in Chrome/Firefox)
  function createFallbackBridge() {
    const CONFIG_KEY = 'discord-layer-preview-config-v1';
    const PROFILES_KEY = 'discord-layer-preview-profiles-v1';
    const BG_KEY = 'discord-layer-preview-backgrounds-v1';
    let memBackgrounds = [];

    try {
      const saved = JSON.parse(localStorage.getItem(BG_KEY) || '[]');
      if (Array.isArray(saved)) memBackgrounds = saved;
    } catch {
      memBackgrounds = [];
    }

    function persistBackgrounds() {
      try {
        // Keep only items small enough for localStorage
        const storable = memBackgrounds.filter((b) => (b.url || '').length < 2_500_000).slice(0, 8);
        localStorage.setItem(BG_KEY, JSON.stringify(storable));
      } catch {
        // Ignore quota errors in browser preview mode
      }
    }

    function fileToAsset(file) {
      return new Promise((resolve, reject) => {
        const isVideo = file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name);
        const id = `${Date.now().toString(16)}-${file.name}`;
        if (isVideo) {
          const url = URL.createObjectURL(file);
          const item = { id, name: file.name, type: 'video', url, addedAt: Date.now() };
          memBackgrounds = [item, ...memBackgrounds];
          resolve(Object.assign({}, item, { backgrounds: memBackgrounds }));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const item = {
            id,
            name: file.name,
            type: 'image',
            url: String(reader.result),
            addedAt: Date.now()
          };
          memBackgrounds = [item, ...memBackgrounds];
          persistBackgrounds();
          resolve(Object.assign({}, item, { backgrounds: memBackgrounds }));
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
    }

    return {
      isElectron: false,
      async getState() {
        let savedConfig = {};
        let profiles = [];
        try {
          savedConfig = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
          profiles = JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]');
        } catch {
          // ignore
        }
        return {
          config: mergeConfig(savedConfig),
          profiles: Array.isArray(profiles) ? profiles : [],
          backgrounds: memBackgrounds
        };
      },
      async saveConfig(cfg) {
        const merged = mergeConfig(cfg);
        try {
          localStorage.setItem(CONFIG_KEY, JSON.stringify(merged));
        } catch {
          // ignore
        }
        return merged;
      },
      async saveProfiles(list) {
        try {
          localStorage.setItem(PROFILES_KEY, JSON.stringify(list));
        } catch {
          // ignore
        }
        return list;
      },
      async pickBackground() {
        return new Promise((resolve) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm';
          input.onchange = async () => {
            const file = input.files && input.files[0];
            if (!file) return resolve(null);
            try {
              resolve(await fileToAsset(file));
            } catch {
              resolve(null);
            }
          };
          input.click();
        });
      },
      async uploadBackgroundFile(file) {
        return fileToAsset(file);
      },
      async deleteBackground(id) {
        memBackgrounds = memBackgrounds.filter((b) => b.id !== id);
        persistBackgrounds();
        return memBackgrounds;
      },
      async exportCSS(cssText) {
        const blob = new Blob([cssText], { type: 'text/css' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'discord-layer.theme.css';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { saved: true };
      },
      async openBackgroundsFolder() {},
      async reloadDiscord() {
        window.location.reload();
      },
      async getDesktopPrefs() {
        return { closeToTray: true, alwaysOnTop: false, openAtLogin: false };
      },
      async setDesktopPrefs(prefs) {
        return prefs || {};
      },
      onShortcut(cb) {
        const handler = (e) => {
          if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
            const k = e.key.toLowerCase();
            if (k === 'l') {
              e.preventDefault();
              cb('toggle-drawer');
            } else if (k === 'z') {
              e.preventDefault();
              cb('toggle-zen');
            } else if (k === 'b') {
              e.preventDefault();
              cb('toggle-privacy');
            } else if (k === 'n') {
              e.preventDefault();
              cb('toggle-night');
            }
          }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
      }
    };
  }

  const bridge = window.__discordLayerBridge || createFallbackBridge();

  const state = {
    config: mergeConfig(DEFAULT_CONFIG),
    backgrounds: [],
    profiles: [],
    desktopPrefs: { closeToTray: true, alwaysOnTop: false, openAtLogin: false },
    drawerOpen: false,
    activeTab: 'background',
    saveTimer: null,
    toastTimer: null
  };

  const ACCENT_SWATCHES = [
    '#7c5cff',
    '#5865f2',
    '#00d2ff',
    '#f472b6',
    '#10b981',
    '#f59e0b',
    '#ef4444',
    '#e2e8f0'
  ];

  // =========================================================================
  // 1. Background Layer, Smart Panel Transparency & Theme Stylesheet
  // =========================================================================
  let scanTimer = null;

  function parseRgbColor(str) {
    if (!str || str === 'transparent') return null;
    const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4])
    };
  }

  function isExcludedOverlayContainer(el) {
    return Boolean(
      el.closest(
        '[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], ' +
        '[class*="popout"], [class*="Popout"], [class*="modal"], [class*="Modal"], ' +
        '[class*="layerContainer"], [class*="tooltip"], [class*="menu_"], ' +
        '[class*="autocomplete"], [class*="quickswitcher"], [class*="elevationHigh"], ' +
        '[class*="emojiPicker"], [class*="drawer"], ' +
        '[class*="itemCard_"], [class*="panels_"], [class*="searchBar_"], ' +
        '[class*="scrollableContainer_"], [class*="channelTextArea_"]'
      )
    );
  }

  function clearOpaqueDiscordPanels() {
    if (!state.config.enabled || state.config.bgLayerMode === 'front') {
      document.querySelectorAll('[data-dl-clear="1"]').forEach((el) => {
        el.removeAttribute('data-dl-clear');
      });
      return;
    }

    const mount = document.getElementById('app-mount');
    if (!mount) return;

    const candidates = mount.querySelectorAll('div, main, nav, aside, section, header, ul');
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (el.getAttribute('data-dl-clear') === '1') continue;
      if (isExcludedOverlayContainer(el)) continue;

      const rect = el.getBoundingClientRect();
      const isMainColumn = rect.width >= 56 && rect.height >= 160;
      const isTopBar = rect.width >= 260 && rect.height >= 24 && rect.height <= 68 && rect.top <= 100;
      if (!isMainColumn && !isTopBar) continue;

      const style = window.getComputedStyle(el);
      const parsed = parseRgbColor(style.backgroundColor);
      if (!parsed || parsed.a <= 0.45) continue;

      // Only strip neutral dark/gray structural slabs (leave colored brand banners/buttons intact)
      const spread = Math.max(parsed.r, parsed.g, parsed.b) - Math.min(parsed.r, parsed.g, parsed.b);
      const isNeutralDark = spread < 36 && parsed.r < 95 && parsed.g < 95 && parsed.b < 95;
      if (isNeutralDark) {
        el.setAttribute('data-dl-clear', '1');
      }
    }
  }

  function schedulePanelScan() {
    if (scanTimer || document.hidden) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (!document.hidden) {
        clearOpaqueDiscordPanels();
      }
    }, 600);
  }

  // =========================================================================
  // 1b. Ambient Particles Canvas (Embers / Snow / Stars) & Slideshow
  // =========================================================================
  let particleRaf = null;
  let particleModeRunning = 'none';
  let particles = [];
  let slideshowTimer = null;

  function stopParticles() {
    if (particleRaf) {
      cancelAnimationFrame(particleRaf);
      particleRaf = null;
    }
    particleModeRunning = 'none';
    const canvas = document.getElementById('discord-layer-particles');
    if (canvas) canvas.style.display = 'none';
  }

  function syncParticles() {
    const mode = state.config.enabled ? state.config.ambientParticles || 'none' : 'none';
    if (mode === 'none') {
      stopParticles();
      return;
    }

    let canvas = document.getElementById('discord-layer-particles');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'discord-layer-particles';
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, {
        position: 'fixed',
        inset: '0',
        width: '100%',
        height: '100%',
        zIndex: '0',
        pointerEvents: 'none'
      });
      const bg = document.getElementById('discord-layer-bg');
      if (bg && bg.parentNode) {
        bg.parentNode.insertBefore(canvas, bg.nextSibling);
      } else {
        (document.body || document.documentElement).appendChild(canvas);
      }
    }
    canvas.style.display = 'block';

    if (particleModeRunning === mode && particleRaf) return;
    stopParticles();
    canvas.style.display = 'block';
    particleModeRunning = mode;

    const ctx = canvas.getContext('2d');
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const count = mode === 'embers' ? 40 : mode === 'snow' ? 48 : 60;
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: mode === 'embers' ? 1.2 + Math.random() * 2.4 : mode === 'snow' ? 1.5 + Math.random() * 2.5 : 0.8 + Math.random() * 1.6,
      vx: mode === 'embers' ? (Math.random() - 0.5) * 0.45 : mode === 'snow' ? (Math.random() - 0.5) * 0.35 : 0,
      vy: mode === 'embers' ? -(0.35 + Math.random() * 0.95) : mode === 'snow' ? 0.35 + Math.random() * 0.85 : 0,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.25 + Math.random() * 0.65
    }));

    const tick = () => {
      if (particleModeRunning !== mode) return;
      if (!document.hidden) {
        if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
          resize();
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.phase += 0.025;
          if (mode === 'embers') {
            p.x += p.vx + Math.sin(p.phase) * 0.35;
            p.y += p.vy;
            if (p.y < -12) {
              p.y = canvas.height + 10;
              p.x = Math.random() * canvas.width;
            }
            const glow = 0.45 + 0.55 * Math.sin(p.phase * 1.4);
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, ${155 + Math.round(glow * 75)}, 48, ${(p.alpha * glow).toFixed(3)})`;
            ctx.shadowColor = 'rgba(255, 165, 38, 0.85)';
            ctx.shadowBlur = 10;
            ctx.fill();
          } else if (mode === 'snow') {
            p.x += p.vx + Math.sin(p.phase * 0.7) * 0.3;
            p.y += p.vy;
            if (p.y > canvas.height + 10) {
              p.y = -10;
              p.x = Math.random() * canvas.width;
            }
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.shadowBlur = 0;
            ctx.fillStyle = `rgba(235, 244, 255, ${(p.alpha * 0.75).toFixed(3)})`;
            ctx.fill();
          } else {
            const twinkle = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(p.phase));
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.shadowColor = 'rgba(220, 235, 255, 0.8)';
            ctx.shadowBlur = 6;
            ctx.fillStyle = `rgba(240, 246, 255, ${(p.alpha * twinkle).toFixed(3)})`;
            ctx.fill();
          }
        }
      }
      particleRaf = requestAnimationFrame(tick);
    };
    particleRaf = requestAnimationFrame(tick);
  }

  function syncSlideshow() {
    clearInterval(slideshowTimer);
    slideshowTimer = null;
    const mins = Number(state.config.slideshowMinutes) || 0;
    if (!state.config.enabled || mins <= 0 || state.backgrounds.length < 2) return;

    slideshowTimer = setInterval(async () => {
      if (state.backgrounds.length < 2) return;
      const idx = state.backgrounds.findIndex((b) => b.id === state.config.bgAssetId);
      const nextBg = state.backgrounds[(idx + 1) % state.backgrounds.length];
      if (!nextBg) return;
      let url = nextBg.url;
      if (!url && typeof bridge.resolveBackgroundUrl === 'function') {
        url = await bridge.resolveBackgroundUrl(nextBg.id);
        nextBg.url = url;
      }
      if (url) {
        updateConfig(
          {
            bgType: nextBg.type,
            bgUrl: url,
            bgAssetId: nextBg.id,
            presetId: 'custom-upload'
          },
          state.drawerOpen && state.activeTab === 'background'
        );
      }
    }, mins * 60 * 1000);
  }

  function ensureBackgroundHost() {
    let bg = document.getElementById('discord-layer-bg');
    const targetParent = document.body || document.documentElement;
    if (!bg) {
      bg = document.createElement('div');
      bg.id = 'discord-layer-bg';
      bg.setAttribute('aria-hidden', 'true');
      Object.assign(bg.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '0',
        pointerEvents: 'none',
        overflow: 'hidden',
        backgroundColor: '#090b12'
      });

      const mediaLayer = document.createElement('div');
      mediaLayer.className = 'dl-bg-media';
      Object.assign(mediaLayer.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        backgroundRepeat: 'no-repeat',
        transition: 'filter 180ms ease, opacity 180ms ease'
      });

      const imgEl = document.createElement('img');
      imgEl.className = 'dl-bg-img';
      imgEl.alt = '';
      imgEl.decoding = 'async';
      Object.assign(imgEl.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        display: 'none',
        pointerEvents: 'none',
        transition: 'filter 180ms ease, opacity 180ms ease'
      });
      imgEl.addEventListener('error', () => {
        if (imgEl.style.display !== 'none') {
          showToast('Could not load background image (check URL or file)');
        }
      });

      const videoEl = document.createElement('video');
      videoEl.className = 'dl-bg-video';
      videoEl.autoplay = true;
      videoEl.muted = true;
      videoEl.loop = true;
      videoEl.playsInline = true;
      Object.assign(videoEl.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        display: 'none',
        pointerEvents: 'none'
      });

      const overlay = document.createElement('div');
      overlay.className = 'dl-bg-overlay';
      Object.assign(overlay.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        transition: 'background-color 180ms ease'
      });

      bg.appendChild(mediaLayer);
      bg.appendChild(imgEl);
      bg.appendChild(videoEl);
      bg.appendChild(overlay);
      targetParent.insertBefore(bg, targetParent.firstChild);
    } else if (document.body && bg.parentNode !== document.body) {
      document.body.insertBefore(bg, document.body.firstChild);
    }
    return bg;
  }

  function ensureNightCareOverlay() {
    let el = document.getElementById('discord-layer-nightcare');
    if (!el) {
      el = document.createElement('div');
      el.id = 'discord-layer-nightcare';
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483635',
        pointerEvents: 'none',
        mixBlendMode: 'multiply',
        transition: 'opacity 240ms ease, background-color 240ms ease',
        opacity: '0'
      });
      (document.body || document.documentElement).appendChild(el);
    }
    return el;
  }

  function applyNightCare() {
    const el = ensureNightCareOverlay();
    const cfg = state.config;
    if (!cfg.enabled || !cfg.nightCare) {
      el.style.opacity = '0';
      return;
    }
    const strength = Math.max(10, Math.min(65, Number(cfg.nightCareStrength) || 30)) / 100;
    // Warm amber multiply filter reduces harsh blue light while keeping text crisp
    el.style.backgroundColor = `rgb(255, ${Math.round(212 - strength * 75)}, ${Math.round(168 - strength * 120)})`;
    el.style.opacity = String(Math.min(0.85, 0.35 + strength * 0.75));
  }

  function ensureStyleTag() {
    let style = document.getElementById('discord-layer-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'discord-layer-style';
      (document.head || document.documentElement).appendChild(style);
    }
    return style;
  }

  function applyThemeToPage() {
    const cfg = state.config;
    const bgHost = ensureBackgroundHost();
    const styleTag = ensureStyleTag();

    if (!cfg.enabled) {
      bgHost.style.display = 'none';
      styleTag.textContent = '/* Discord Layer paused */';
      applyNightCare();
      syncParticles();
      syncSlideshow();
      clearOpaqueDiscordPanels();
      return;
    }

    bgHost.style.display = 'block';
    const isFront = cfg.bgLayerMode === 'front';
    const frontOpacity = Math.max(5, Math.min(95, Number(cfg.bgFrontOpacity) || 35)) / 100;
    bgHost.style.zIndex = isFront ? '2147483630' : '0';
    bgHost.style.opacity = isFront ? String(frontOpacity) : '1';
    bgHost.style.mixBlendMode = isFront ? (cfg.bgBlendMode || 'screen') : 'normal';
    bgHost.style.backgroundColor = isFront ? 'transparent' : '#090b12';

    const mediaLayer = bgHost.querySelector('.dl-bg-media');
    const imgEl = bgHost.querySelector('.dl-bg-img');
    const videoEl = bgHost.querySelector('.dl-bg-video');
    const overlay = bgHost.querySelector('.dl-bg-overlay');

    const blur = Number(cfg.bgBlur) || 0;
    const brightness = Number(cfg.bgBrightness) || 100;
    const saturation = Number(cfg.bgSaturation) || 100;
    const filterCss = `blur(${blur}px) brightness(${brightness}%) saturate(${saturation}%)`;
    const scaleCss = blur > 0 ? `scale(${(1 + blur * 0.0045).toFixed(3)})` : 'scale(1)';
    const fitCss = cfg.bgFit === 'fill' ? 'fill' : cfg.bgFit || 'cover';
    const posCss = cfg.bgPosition || 'center center';

    if (cfg.bgType === 'video' && cfg.bgUrl) {
      mediaLayer.style.display = 'none';
      imgEl.style.display = 'none';
      videoEl.style.display = 'block';
      if (videoEl.getAttribute('data-src') !== cfg.bgUrl) {
        videoEl.setAttribute('data-src', cfg.bgUrl);
        videoEl.src = cfg.bgUrl;
        videoEl.play().catch(() => {});
      }
      videoEl.style.objectFit = fitCss;
      videoEl.style.objectPosition = posCss;
      videoEl.style.filter = filterCss;
      videoEl.style.transform = scaleCss;
    } else if (cfg.bgType === 'image' && cfg.bgUrl) {
      if (videoEl.style.display !== 'none') {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.removeAttribute('data-src');
        videoEl.style.display = 'none';
      }
      mediaLayer.style.display = 'none';
      imgEl.style.display = 'block';
      if (imgEl.getAttribute('data-src') !== cfg.bgUrl) {
        imgEl.setAttribute('data-src', cfg.bgUrl);
        imgEl.src = cfg.bgUrl;
      }
      imgEl.style.objectFit = fitCss;
      imgEl.style.objectPosition = posCss;
      imgEl.style.filter = filterCss;
      imgEl.style.transform = scaleCss;
    } else {
      if (videoEl.style.display !== 'none') {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.removeAttribute('data-src');
        videoEl.style.display = 'none';
      }
      imgEl.style.display = 'none';
      mediaLayer.style.display = 'block';
      if (cfg.bgType === 'gradient') {
        mediaLayer.style.backgroundImage = cfg.bgGradient || DEFAULT_CONFIG.bgGradient;
        mediaLayer.style.backgroundSize = 'cover';
        mediaLayer.style.backgroundPosition = 'center center';
      } else {
        mediaLayer.style.backgroundImage = 'none';
      }
      mediaLayer.style.filter = filterCss;
      mediaLayer.style.transform = scaleCss;
    }

    const overlayAlpha = isFront ? 0 : Math.max(0, Math.min(90, Number(cfg.bgOverlayOpacity) || 0)) / 100;
    overlay.style.backgroundColor = rgba(cfg.bgOverlayColor || '#070910', overlayAlpha);

    styleTag.textContent = buildThemeCSS(cfg, { embedBackgroundInCss: false });
    applyNightCare();
    syncParticles();
    syncSlideshow();
    schedulePanelScan();
  }

  function scheduleSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      bridge.saveConfig(state.config).catch(() => {});
    }, 180);
  }

  function updateConfig(patch, rerenderControls) {
    state.config = mergeConfig(Object.assign({}, state.config, patch));
    applyThemeToPage();
    scheduleSave();
    updateQuickBadges();
    if (rerenderControls) {
      renderDrawerBody();
    }
  }

  // =========================================================================
  // 2. Shadow DOM Floating Pill + Layer Studio Drawer
  // =========================================================================
  const host = document.createElement('div');
  host.id = 'discord-layer-host';
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483640',
    pointerEvents: 'none'
  });
  const shadow = host.attachShadow({ mode: 'open' });

  const uiStyles = document.createElement('style');
  uiStyles.textContent = `
    :host {
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #f1f5f9;
      box-sizing: border-box;
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }

    /* Floating Launcher Bar */
    .dl-fab-bar {
      position: fixed;
      right: 18px;
      bottom: 18px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px;
      border-radius: 999px;
      background: rgba(13, 16, 26, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.14);
      backdrop-filter: blur(18px) saturate(140%);
      -webkit-backdrop-filter: blur(18px) saturate(140%);
      box-shadow: 0 12px 34px rgba(0, 0, 0, 0.45);
      pointer-events: auto;
      transition: transform 180ms ease, opacity 180ms ease;
    }
    .dl-fab-bar.hidden {
      opacity: 0 !important;
      pointer-events: none !important;
      transform: translateY(12px);
    }
    .dl-fab-bar.auto-hide {
      opacity: 0.32;
      padding: 4px;
      gap: 0;
      right: 10px;
      bottom: 10px;
    }
    .dl-fab-bar.auto-hide .dl-fab-icon,
    .dl-fab-bar.auto-hide .dl-fab-label {
      width: 0;
      padding: 0;
      margin: 0;
      opacity: 0;
      overflow: hidden;
      border-width: 0;
      pointer-events: none;
    }
    .dl-fab-bar.auto-hide .dl-fab-btn {
      padding: 0 9px;
      height: 30px;
      gap: 0;
    }
    .dl-fab-bar.auto-hide:hover {
      opacity: 1;
      padding: 5px;
      gap: 6px;
      right: 18px;
      bottom: 18px;
    }
    .dl-fab-bar.auto-hide:hover .dl-fab-icon {
      width: 32px;
      opacity: 1;
      border-width: 1px;
      pointer-events: auto;
    }
    .dl-fab-bar.auto-hide:hover .dl-fab-label {
      width: auto;
      opacity: 1;
      margin-left: 6px;
    }
    .dl-fab-bar.auto-hide:hover .dl-fab-btn {
      padding: 0 13px;
      height: 34px;
    }
    .dl-fab-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 34px;
      padding: 0 13px;
      border: none;
      border-radius: 999px;
      background: linear-gradient(135deg, #7c5cff, #4f46e5);
      color: #fff;
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: 0.01em;
      cursor: pointer;
      transition: filter 150ms ease, transform 150ms ease;
    }
    .dl-fab-btn:hover {
      filter: brightness(1.12);
      transform: translateY(-1px);
    }
    .dl-fab-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 999px;
      border: 1px solid transparent;
      background: rgba(255, 255, 255, 0.06);
      color: #cbd5e1;
      font-size: 14px;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
    }
    .dl-fab-icon:hover {
      background: rgba(255, 255, 255, 0.13);
      color: #fff;
    }
    .dl-fab-icon.active {
      background: rgba(124, 92, 255, 0.25);
      border-color: rgba(124, 92, 255, 0.65);
      color: #e9d5ff;
    }

    /* Drawer Backdrop & Panel */
    .dl-drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 4, 10, 0.35);
      opacity: 0;
      pointer-events: none;
      transition: opacity 200ms ease;
    }
    .dl-drawer-backdrop.open {
      opacity: 1;
      pointer-events: auto;
    }

    .dl-drawer {
      position: fixed;
      top: 12px;
      right: 12px;
      bottom: 12px;
      width: 400px;
      max-width: calc(100vw - 24px);
      display: flex;
      flex-direction: column;
      border-radius: 18px;
      background: rgba(12, 15, 24, 0.9);
      border: 1px solid rgba(255, 255, 255, 0.13);
      backdrop-filter: blur(26px) saturate(150%);
      -webkit-backdrop-filter: blur(26px) saturate(150%);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
      transform: translateX(calc(100% + 24px));
      transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
      pointer-events: auto;
      overflow: hidden;
    }
    .dl-drawer.open {
      transform: translateX(0);
    }

    /* Header */
    .dl-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 15px 16px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .dl-brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dl-brand-dot {
      width: 28px;
      height: 28px;
      border-radius: 9px;
      background: linear-gradient(135deg, #7c5cff, #00d2ff);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      box-shadow: 0 6px 16px rgba(124, 92, 255, 0.35);
    }
    .dl-brand-title {
      font-size: 14.5px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .dl-brand-sub {
      font-size: 11px;
      color: #94a3b8;
    }
    .dl-header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dl-close-btn {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.05);
      color: #cbd5e1;
      font-size: 15px;
      cursor: pointer;
    }
    .dl-close-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      color: #fff;
    }

    /* Tabs */
    .dl-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      padding: 8px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.02);
    }
    .dl-tab {
      border: none;
      background: transparent;
      color: #94a3b8;
      font-size: 12px;
      font-weight: 600;
      padding: 7px 6px;
      border-radius: 9px;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease;
    }
    .dl-tab:hover {
      color: #e2e8f0;
      background: rgba(255, 255, 255, 0.05);
    }
    .dl-tab.active {
      background: rgba(124, 92, 255, 0.22);
      color: #fff;
      box-shadow: inset 0 0 0 1px rgba(124, 92, 255, 0.45);
    }

    /* Scrollable Body */
    .dl-body {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px 24px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .dl-body::-webkit-scrollbar { width: 6px; }
    .dl-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 999px; }

    /* Cards & Sections */
    .dl-section {
      background: rgba(255, 255, 255, 0.035);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 13px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .dl-section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: #94a3b8;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    /* Dropzone */
    .dl-dropzone {
      border: 1.5px dashed rgba(124, 92, 255, 0.55);
      background: linear-gradient(135deg, rgba(124, 92, 255, 0.1), rgba(0, 210, 255, 0.05));
      border-radius: 12px;
      padding: 18px 14px;
      text-align: center;
      cursor: pointer;
      transition: border-color 150ms ease, background 150ms ease, transform 150ms ease;
    }
    .dl-dropzone:hover,
    .dl-dropzone.dragover {
      border-color: #a78bfa;
      background: linear-gradient(135deg, rgba(124, 92, 255, 0.2), rgba(0, 210, 255, 0.12));
      transform: translateY(-1px);
    }
    .dl-dropzone-title {
      font-size: 13px;
      font-weight: 600;
      color: #f8fafc;
      margin-bottom: 4px;
    }
    .dl-dropzone-sub {
      font-size: 11px;
      color: #94a3b8;
    }

    /* Inputs & Buttons */
    .dl-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .dl-input,
    .dl-select,
    .dl-textarea {
      width: 100%;
      background: rgba(7, 10, 18, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 9px;
      color: #f1f5f9;
      font-size: 12.5px;
      padding: 8px 10px;
      outline: none;
    }
    .dl-input:focus,
    .dl-select:focus,
    .dl-textarea:focus {
      border-color: #7c5cff;
    }
    .dl-textarea {
      min-height: 150px;
      resize: vertical;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      line-height: 1.45;
    }
    .dl-btn {
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(255, 255, 255, 0.07);
      color: #f1f5f9;
      font-size: 12px;
      font-weight: 600;
      padding: 7px 11px;
      border-radius: 9px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 140ms ease, border-color 140ms ease;
    }
    .dl-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .dl-btn-primary {
      background: linear-gradient(135deg, #7c5cff, #4f46e5);
      border-color: transparent;
      color: #fff;
    }
    .dl-btn-primary:hover {
      filter: brightness(1.1);
    }
    .dl-btn-danger {
      background: rgba(239, 68, 68, 0.14);
      border-color: rgba(239, 68, 68, 0.35);
      color: #fca5a5;
    }
    .dl-btn-danger:hover {
      background: rgba(239, 68, 68, 0.25);
    }
    .dl-link-btn {
      border: none;
      background: none;
      color: #a78bfa;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
    }
    .dl-link-btn:hover {
      text-decoration: underline;
    }

    /* Gallery Grid */
    .dl-gallery {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .dl-thumb {
      position: relative;
      aspect-ratio: 16 / 10;
      border-radius: 9px;
      overflow: hidden;
      border: 2px solid rgba(255, 255, 255, 0.1);
      background: #0b0f1a;
      cursor: pointer;
    }
    .dl-thumb.active {
      border-color: #7c5cff;
      box-shadow: 0 0 0 2px rgba(124, 92, 255, 0.35);
    }
    .dl-thumb img,
    .dl-thumb video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .dl-thumb-badge {
      position: absolute;
      left: 5px;
      bottom: 5px;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      background: rgba(0, 0, 0, 0.72);
      color: #fff;
      padding: 2px 5px;
      border-radius: 5px;
    }
    .dl-thumb-del {
      position: absolute;
      top: 4px;
      right: 4px;
      width: 20px;
      height: 20px;
      border-radius: 999px;
      border: none;
      background: rgba(0, 0, 0, 0.72);
      color: #fca5a5;
      font-size: 12px;
      cursor: pointer;
      opacity: 0;
      transition: opacity 120ms ease;
    }
    .dl-thumb:hover .dl-thumb-del {
      opacity: 1;
    }

    /* Presets */
    .dl-presets {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }
    .dl-preset-card {
      position: relative;
      border-radius: 10px;
      padding: 10px;
      min-height: 62px;
      border: 1.5px solid rgba(255, 255, 255, 0.12);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      text-align: left;
      overflow: hidden;
      transition: transform 140ms ease, border-color 140ms ease;
    }
    .dl-preset-card::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(to top, rgba(0,0,0,0.72), rgba(0,0,0,0.08));
    }
    .dl-preset-card:hover {
      transform: translateY(-1px);
      border-color: rgba(255, 255, 255, 0.35);
    }
    .dl-preset-card.active {
      border-color: #a78bfa;
      box-shadow: 0 0 0 2px rgba(124, 92, 255, 0.35);
    }
    .dl-preset-name {
      position: relative;
      z-index: 1;
      font-size: 12px;
      font-weight: 700;
      color: #fff;
    }

    /* Sliders */
    .dl-slider-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .dl-slider-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #cbd5e1;
    }
    .dl-slider-val {
      color: #a78bfa;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    input[type="range"] {
      width: 100%;
      accent-color: #7c5cff;
      cursor: pointer;
      margin: 0;
    }

    /* Toggle Switch */
    .dl-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .dl-toggle-label {
      font-size: 12.5px;
      font-weight: 500;
      color: #e2e8f0;
    }
    .dl-toggle-desc {
      font-size: 11px;
      color: #94a3b8;
      margin-top: 2px;
    }
    .dl-switch {
      position: relative;
      width: 38px;
      height: 22px;
      flex-shrink: 0;
    }
    .dl-switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .dl-switch-track {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      cursor: pointer;
      transition: background 160ms ease;
    }
    .dl-switch-track::after {
      content: "";
      position: absolute;
      top: 3px;
      left: 3px;
      width: 16px;
      height: 16px;
      border-radius: 999px;
      background: #fff;
      transition: transform 160ms ease;
    }
    .dl-switch input:checked + .dl-switch-track {
      background: #7c5cff;
    }
    .dl-switch input:checked + .dl-switch-track::after {
      transform: translateX(16px);
    }

    /* Color Swatches */
    .dl-swatches {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 7px;
    }
    .dl-swatch {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      border: 2px solid rgba(255, 255, 255, 0.2);
      cursor: pointer;
      padding: 0;
    }
    .dl-swatch.active {
      border-color: #fff;
      transform: scale(1.12);
    }
    .dl-color-picker {
      width: 34px;
      height: 28px;
      border: none;
      background: none;
      cursor: pointer;
      padding: 0;
    }

    /* Segmented buttons */
    .dl-segmented {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      background: rgba(0, 0, 0, 0.28);
      padding: 3px;
      border-radius: 9px;
    }
    .dl-seg-btn {
      border: none;
      background: transparent;
      color: #94a3b8;
      font-size: 11.5px;
      font-weight: 600;
      padding: 6px;
      border-radius: 7px;
      cursor: pointer;
    }
    .dl-seg-btn.active {
      background: rgba(124, 92, 255, 0.28);
      color: #fff;
    }

    /* Profiles list */
    .dl-profile-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .dl-profile-name {
      font-size: 12.5px;
      font-weight: 600;
    }

    /* Shortcut hint */
    .dl-kbd {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 5px;
      font-size: 10.5px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: #e2e8f0;
    }

    /* Toast */
    .dl-toast {
      position: fixed;
      right: 22px;
      bottom: 68px;
      background: rgba(15, 23, 42, 0.94);
      color: #f8fafc;
      border: 1px solid rgba(124, 92, 255, 0.5);
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 12.5px;
      font-weight: 600;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
      opacity: 0;
      transform: translateY(8px);
      pointer-events: none;
      transition: opacity 180ms ease, transform 180ms ease;
    }
    .dl-toast.show {
      opacity: 1;
      transform: translateY(0);
    }
  `;

  shadow.appendChild(uiStyles);

  const wrapper = document.createElement('div');
  wrapper.innerHTML = `
    <div class="dl-fab-bar" id="dl-fab-bar">
      <button class="dl-fab-icon" id="dl-quick-night" title="Night Eye-Care Mode (Ctrl+Shift+N)">🌙</button>
      <button class="dl-fab-icon" id="dl-quick-zen" title="Zen / Focus Mode (Ctrl+Shift+Z)">🧘</button>
      <button class="dl-fab-icon" id="dl-quick-blur" title="Privacy Blur (Ctrl+Shift+B)">👁️</button>
      <button class="dl-fab-btn" id="dl-open-studio" title="Open Discord Layer Studio (Ctrl+Shift+L)">
        <span>✨</span><span class="dl-fab-label">Layer</span>
      </button>
    </div>

    <div class="dl-drawer-backdrop" id="dl-backdrop"></div>

    <aside class="dl-drawer" id="dl-drawer" aria-label="Discord Layer Customization Studio">
      <div class="dl-header">
        <div class="dl-brand">
          <div class="dl-brand-dot">✨</div>
          <div>
            <div class="dl-brand-title">Discord Layer</div>
            <div class="dl-brand-sub">Personal UI Studio</div>
          </div>
        </div>
        <div class="dl-header-actions">
          <label class="dl-switch" title="Enable / Pause Layer">
            <input type="checkbox" id="dl-master-enable" />
            <span class="dl-switch-track"></span>
          </label>
          <button class="dl-close-btn" id="dl-close-drawer" title="Close (Esc)">✕</button>
        </div>
      </div>

      <div class="dl-tabs" id="dl-tabs">
        <button class="dl-tab active" data-tab="background">Background</button>
        <button class="dl-tab" data-tab="style">Glass & Style</button>
        <button class="dl-tab" data-tab="enhance">Enhance</button>
        <button class="dl-tab" data-tab="css">CSS & Save</button>
      </div>

      <div class="dl-body" id="dl-body"></div>
    </aside>

    <div class="dl-toast" id="dl-toast"></div>
  `;
  shadow.appendChild(wrapper);

  const fabBar = shadow.getElementById('dl-fab-bar');
  const openBtn = shadow.getElementById('dl-open-studio');
  const quickNightBtn = shadow.getElementById('dl-quick-night');
  const quickZenBtn = shadow.getElementById('dl-quick-zen');
  const quickBlurBtn = shadow.getElementById('dl-quick-blur');
  const backdrop = shadow.getElementById('dl-backdrop');
  const drawer = shadow.getElementById('dl-drawer');
  const closeBtn = shadow.getElementById('dl-close-drawer');
  const masterEnable = shadow.getElementById('dl-master-enable');
  const tabsEl = shadow.getElementById('dl-tabs');
  const bodyEl = shadow.getElementById('dl-body');
  const toastEl = shadow.getElementById('dl-toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, 2400);
  }

  function applyFabVisibility() {
    const mode = state.config.fabMode || 'auto-hide';
    const shouldHide = state.drawerOpen || mode === 'hidden';
    fabBar.classList.toggle('hidden', shouldHide);
    fabBar.classList.toggle('auto-hide', mode === 'auto-hide');
  }

  function releaseGalleryMemory() {
    const keepId = state.config.bgAssetId || '';
    if (typeof bridge.releaseUnusedBackgrounds === 'function') {
      bridge.releaseUnusedBackgrounds(keepId);
    }
    state.backgrounds.forEach((bg) => {
      if (bg.id !== keepId && typeof bg.url === 'string' && bg.url.startsWith('blob:')) {
        bg.url = '';
      }
    });
  }

  function setDrawerOpen(nextOpen) {
    state.drawerOpen = Boolean(nextOpen);
    drawer.classList.toggle('open', state.drawerOpen);
    backdrop.classList.toggle('open', state.drawerOpen);
    applyFabVisibility();
    if (state.drawerOpen) {
      renderDrawerBody();
    } else {
      bodyEl.innerHTML = '';
      releaseGalleryMemory();
    }
  }

  function updateQuickBadges() {
    masterEnable.checked = Boolean(state.config.enabled);
    quickNightBtn.classList.toggle('active', Boolean(state.config.nightCare));
    quickZenBtn.classList.toggle('active', Boolean(state.config.zenMode));
    quickBlurBtn.classList.toggle('active', Boolean(state.config.privacyBlur));
    applyFabVisibility();
  }

  openBtn.addEventListener('click', () => setDrawerOpen(true));
  closeBtn.addEventListener('click', () => setDrawerOpen(false));
  backdrop.addEventListener('click', () => setDrawerOpen(false));
  masterEnable.addEventListener('change', () => {
    updateConfig({ enabled: masterEnable.checked }, false);
    showToast(masterEnable.checked ? 'Discord Layer enabled' : 'Discord Layer paused');
  });

  quickNightBtn.addEventListener('click', () => {
    const next = !state.config.nightCare;
    updateConfig({ nightCare: next }, state.drawerOpen);
    showToast(next ? 'Night Eye-Care ON 🌙' : 'Night Eye-Care OFF');
  });

  quickZenBtn.addEventListener('click', () => {
    const next = !state.config.zenMode;
    updateConfig({ zenMode: next }, state.drawerOpen);
    showToast(next ? 'Zen Mode ON' : 'Zen Mode OFF');
  });

  quickBlurBtn.addEventListener('click', () => {
    const next = !state.config.privacyBlur;
    updateConfig({ privacyBlur: next }, state.drawerOpen);
    showToast(next ? 'Privacy Blur ON (hover to reveal)' : 'Privacy Blur OFF');
  });

  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.dl-tab');
    if (!btn) return;
    state.activeTab = btn.dataset.tab;
    tabsEl.querySelectorAll('.dl-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === state.activeTab);
    });
    renderDrawerBody();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.drawerOpen) {
      setDrawerOpen(false);
    }
  });

  // =========================================================================
  // 3. Control Builders
  // =========================================================================
  function createSlider({ label, value, min, max, step = 1, unit = '', onInput }) {
    const row = document.createElement('div');
    row.className = 'dl-slider-row';
    row.innerHTML = `
      <div class="dl-slider-head">
        <span>${label}</span>
        <span class="dl-slider-val">${value}${unit}</span>
      </div>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" />
    `;
    const input = row.querySelector('input');
    const valEl = row.querySelector('.dl-slider-val');
    input.addEventListener('input', () => {
      const num = Number(input.value);
      valEl.textContent = `${num}${unit}`;
      onInput(num);
    });
    return row;
  }

  function createToggle({ label, desc, checked, onChange }) {
    const row = document.createElement('div');
    row.className = 'dl-toggle-row';
    row.innerHTML = `
      <div>
        <div class="dl-toggle-label">${label}</div>
        ${desc ? `<div class="dl-toggle-desc">${desc}</div>` : ''}
      </div>
      <label class="dl-switch">
        <input type="checkbox" ${checked ? 'checked' : ''} />
        <span class="dl-switch-track"></span>
      </label>
    `;
    const input = row.querySelector('input');
    input.addEventListener('change', () => onChange(input.checked));
    return row;
  }

  function applyCustomMediaPatch(result) {
    const patch = {
      enabled: true,
      bgType: result.type,
      bgUrl: result.url,
      bgAssetId: result.id || '',
      presetId: result.presetId || 'custom-upload'
    };
    // Ensure uploaded wallpapers are immediately clear and visible
    if (state.config.bgBlur > 4) patch.bgBlur = 0;
    if (state.config.bgBrightness < 90) patch.bgBrightness = 100;
    if (state.config.bgOverlayOpacity > 28) patch.bgOverlayOpacity = 18;
    if (state.config.panelOpacity > 42) patch.panelOpacity = 32;
    updateConfig(patch, true);
  }

  async function handleFileUpload(file) {
    if (!file) return;
    try {
      let result = null;
      if (bridge.isElectron && typeof bridge.uploadBackgroundBuffer === 'function') {
        const buf = await file.arrayBuffer();
        result = await bridge.uploadBackgroundBuffer({
          name: file.name,
          data: new Uint8Array(buf)
        });
      } else if (typeof bridge.uploadBackgroundFile === 'function') {
        result = await bridge.uploadBackgroundFile(file);
      }
      if (result) {
        state.backgrounds = result.backgrounds || state.backgrounds;
        applyCustomMediaPatch(result);
        showToast(`Applied ${result.name}`);
      }
    } catch (err) {
      showToast(err && err.message ? err.message : 'Upload failed');
    }
  }

  // =========================================================================
  // 4. Tab Renderers
  // =========================================================================
  function renderBackgroundTab() {
    const cfg = state.config;

    // Upload section
    const uploadSection = document.createElement('div');
    uploadSection.className = 'dl-section';
    uploadSection.innerHTML = `
      <div class="dl-section-title">
        <span>Upload Wallpaper / Video</span>
        ${bridge.isElectron ? '<button class="dl-link-btn" id="dl-open-folder">Open Folder</button>' : ''}
      </div>
      <div class="dl-dropzone" id="dl-dropzone">
        <div class="dl-dropzone-title">🖼️ Drop an image, GIF, or video here</div>
        <div class="dl-dropzone-sub">or click to browse (PNG, JPG, WEBP, GIF, MP4, WebM)</div>
      </div>
      <div class="dl-row">
        <input class="dl-input" id="dl-url-input" placeholder="Or paste an image URL (https://...)" />
        <button class="dl-btn dl-btn-primary" id="dl-apply-url">Apply</button>
      </div>
    `;

    const urlInputInit = uploadSection.querySelector('#dl-url-input');
    if (cfg.bgType === 'image' && /^https?:\/\//i.test(cfg.bgUrl || '')) {
      urlInputInit.value = cfg.bgUrl;
    }

    const dropzone = uploadSection.querySelector('#dl-dropzone');
    dropzone.addEventListener('click', async () => {
      try {
        const picked = await bridge.pickBackground();
        if (picked) {
          state.backgrounds = picked.backgrounds || state.backgrounds;
          applyCustomMediaPatch(picked);
          showToast(`Applied ${picked.name}`);
        }
      } catch (err) {
        showToast(err && err.message ? err.message : 'Could not load file');
      }
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFileUpload(file);
    });

    const urlInput = uploadSection.querySelector('#dl-url-input');
    uploadSection.querySelector('#dl-apply-url').addEventListener('click', () => {
      const val = urlInput.value.trim();
      if (!val) return;
      const isVid = /\.(mp4|webm)(\?.*)?$/i.test(val);
      applyCustomMediaPatch({
        type: isVid ? 'video' : 'image',
        url: val,
        id: '',
        presetId: 'custom-url'
      });
      showToast('Applied custom background URL');
    });

    const openFolderBtn = uploadSection.querySelector('#dl-open-folder');
    if (openFolderBtn) {
      openFolderBtn.addEventListener('click', () => bridge.openBackgroundsFolder());
    }

    bodyEl.appendChild(uploadSection);

    // Uploaded Gallery
    if (state.backgrounds.length > 0) {
      const gallerySec = document.createElement('div');
      gallerySec.className = 'dl-section';
      gallerySec.innerHTML = `<div class="dl-section-title"><span>My Uploaded Backgrounds (${state.backgrounds.length})</span></div>`;
      const grid = document.createElement('div');
      grid.className = 'dl-gallery';

      state.backgrounds.forEach((bg) => {
        const card = document.createElement('div');
        card.className = 'dl-thumb' + (cfg.bgUrl === bg.url ? ' active' : '');
        card.title = bg.name;

        if (bg.type === 'video') {
          const tile = document.createElement('div');
          Object.assign(tile.style, {
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, #1e1b4b, #0f172a)',
            fontSize: '20px'
          });
          tile.textContent = '🎬';
          card.appendChild(tile);
          const badge = document.createElement('span');
          badge.className = 'dl-thumb-badge';
          badge.textContent = 'VIDEO';
          card.appendChild(badge);
        } else {
          const img = document.createElement('img');
          img.alt = bg.name;
          img.loading = 'lazy';
          img.decoding = 'async';
          if (bg.url) {
            img.src = bg.url;
          } else if (typeof bridge.resolveBackgroundUrl === 'function') {
            bridge.resolveBackgroundUrl(bg.id).then((resolved) => {
              if (resolved && state.drawerOpen) {
                bg.url = resolved;
                img.src = resolved;
              }
            });
          }
          card.appendChild(img);
        }

        const delBtn = document.createElement('button');
        delBtn.className = 'dl-thumb-del';
        delBtn.textContent = '×';
        delBtn.title = 'Remove wallpaper';
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          state.backgrounds = await bridge.deleteBackground(bg.id);
          if (cfg.bgUrl === bg.url) {
            updateConfig({ bgType: 'gradient', bgUrl: '', bgAssetId: '' }, true);
          } else {
            renderDrawerBody();
          }
          showToast('Background removed');
        });
        card.appendChild(delBtn);

        card.addEventListener('click', async () => {
          let resolvedUrl = bg.url;
          if (!resolvedUrl && typeof bridge.resolveBackgroundUrl === 'function') {
            resolvedUrl = await bridge.resolveBackgroundUrl(bg.id);
            bg.url = resolvedUrl;
          }
          applyCustomMediaPatch({
            type: bg.type,
            url: resolvedUrl,
            id: bg.id,
            presetId: 'custom-upload'
          });
          showToast(`Switched to ${bg.name}`);
        });

        grid.appendChild(card);
      });

      gallerySec.appendChild(grid);
      bodyEl.appendChild(gallerySec);
    }

    // Built-in Presets
    const presetsSec = document.createElement('div');
    presetsSec.className = 'dl-section';
    presetsSec.innerHTML = `<div class="dl-section-title"><span>Built-in Themes</span></div>`;
    const presetsGrid = document.createElement('div');
    presetsGrid.className = 'dl-presets';

    BUILTIN_PRESETS.forEach((preset) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'dl-preset-card' + (cfg.presetId === preset.id ? ' active' : '');
      card.style.background = preset.preview;
      card.title = preset.description;
      card.innerHTML = `<span class="dl-preset-name">${preset.name}</span>`;
      card.addEventListener('click', () => {
        updateConfig(
          Object.assign({}, preset.patch, {
            presetId: preset.id,
            bgUrl: '',
            bgAssetId: ''
          }),
          true
        );
        showToast(`Preset: ${preset.name}`);
      });
      presetsGrid.appendChild(card);
    });

    presetsSec.appendChild(presetsGrid);
    bodyEl.appendChild(presetsSec);

    // Fine-tune background controls
    const tuneSec = document.createElement('div');
    tuneSec.className = 'dl-section';
    tuneSec.innerHTML = `<div class="dl-section-title"><span>Layer Position & Tuning</span></div>`;

    const modeSeg = document.createElement('div');
    modeSeg.className = 'dl-segmented';
    modeSeg.style.gridTemplateColumns = 'repeat(2, 1fr)';
    [
      { id: 'behind', label: 'Behind UI (Glass)' },
      { id: 'front', label: 'In Front of App' }
    ].forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dl-seg-btn' + ((cfg.bgLayerMode || 'behind') === opt.id ? ' active' : '');
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        updateConfig({ bgLayerMode: opt.id }, true);
        showToast(opt.id === 'front' ? 'Image placed in front of Discord' : 'Image set as full glass wallpaper');
      });
      modeSeg.appendChild(b);
    });
    tuneSec.appendChild(modeSeg);

    if (cfg.bgLayerMode === 'front') {
      tuneSec.appendChild(
        createSlider({
          label: 'Front Overlay Opacity',
          value: cfg.bgFrontOpacity,
          min: 5,
          max: 90,
          unit: '%',
          onInput: (v) => updateConfig({ bgFrontOpacity: v }, false)
        })
      );
      const blendSelect = document.createElement('select');
      blendSelect.className = 'dl-select';
      blendSelect.innerHTML = `
        <option value="screen" ${cfg.bgBlendMode === 'screen' ? 'selected' : ''}>Blend: Screen (Recommended)</option>
        <option value="normal" ${cfg.bgBlendMode === 'normal' ? 'selected' : ''}>Blend: Normal (Direct)</option>
        <option value="lighten" ${cfg.bgBlendMode === 'lighten' ? 'selected' : ''}>Blend: Lighten</option>
        <option value="soft-light" ${cfg.bgBlendMode === 'soft-light' ? 'selected' : ''}>Blend: Soft Light</option>
        <option value="overlay" ${cfg.bgBlendMode === 'overlay' ? 'selected' : ''}>Blend: Overlay</option>
      `;
      blendSelect.addEventListener('change', (e) => updateConfig({ bgBlendMode: e.target.value }, false));
      tuneSec.appendChild(blendSelect);
    }

    tuneSec.appendChild(
      createSlider({
        label: 'Background Blur',
        value: cfg.bgBlur,
        min: 0,
        max: 30,
        unit: 'px',
        onInput: (v) => updateConfig({ bgBlur: v }, false)
      })
    );
    tuneSec.appendChild(
      createSlider({
        label: 'Brightness',
        value: cfg.bgBrightness,
        min: 20,
        max: 150,
        unit: '%',
        onInput: (v) => updateConfig({ bgBrightness: v }, false)
      })
    );
    tuneSec.appendChild(
      createSlider({
        label: 'Saturation',
        value: cfg.bgSaturation,
        min: 0,
        max: 200,
        unit: '%',
        onInput: (v) => updateConfig({ bgSaturation: v }, false)
      })
    );
    tuneSec.appendChild(
      createSlider({
        label: 'Dim Overlay (Readability)',
        value: cfg.bgOverlayOpacity,
        min: 0,
        max: 90,
        unit: '%',
        onInput: (v) => updateConfig({ bgOverlayOpacity: v }, false)
      })
    );

    const extraRow = document.createElement('div');
    extraRow.className = 'dl-row';
    extraRow.innerHTML = `
      <select class="dl-select" id="dl-bg-fit" title="Image Fit">
        <option value="cover" ${cfg.bgFit === 'cover' ? 'selected' : ''}>Fit: Cover</option>
        <option value="contain" ${cfg.bgFit === 'contain' ? 'selected' : ''}>Fit: Contain</option>
        <option value="fill" ${cfg.bgFit === 'fill' ? 'selected' : ''}>Fit: Stretch</option>
      </select>
      <select class="dl-select" id="dl-bg-pos" title="Position">
        <option value="center center" ${cfg.bgPosition === 'center center' ? 'selected' : ''}>Pos: Center</option>
        <option value="center top" ${cfg.bgPosition === 'center top' ? 'selected' : ''}>Pos: Top</option>
        <option value="center bottom" ${cfg.bgPosition === 'center bottom' ? 'selected' : ''}>Pos: Bottom</option>
      </select>
      <input type="color" class="dl-color-picker" id="dl-overlay-color" value="${cfg.bgOverlayColor}" title="Overlay Tint Color" />
    `;
    extraRow.querySelector('#dl-bg-fit').addEventListener('change', (e) => {
      updateConfig({ bgFit: e.target.value }, false);
    });
    extraRow.querySelector('#dl-bg-pos').addEventListener('change', (e) => {
      updateConfig({ bgPosition: e.target.value }, false);
    });
    extraRow.querySelector('#dl-overlay-color').addEventListener('input', (e) => {
      updateConfig({ bgOverlayColor: e.target.value }, false);
    });
    tuneSec.appendChild(extraRow);

    const fxRow = document.createElement('div');
    fxRow.className = 'dl-row';
    fxRow.innerHTML = `
      <select class="dl-select" id="dl-particles" title="Ambient Particles">
        <option value="none" ${(cfg.ambientParticles || 'none') === 'none' ? 'selected' : ''}>Effects: None</option>
        <option value="embers" ${cfg.ambientParticles === 'embers' ? 'selected' : ''}>Effects: 🔥 Golden Embers</option>
        <option value="snow" ${cfg.ambientParticles === 'snow' ? 'selected' : ''}>Effects: ❄️ Soft Snow</option>
        <option value="stars" ${cfg.ambientParticles === 'stars' ? 'selected' : ''}>Effects: ✨ Twinkling Stars</option>
      </select>
      <select class="dl-select" id="dl-slideshow" title="Auto-Rotate Uploaded Wallpapers">
        <option value="0" ${(Number(cfg.slideshowMinutes) || 0) === 0 ? 'selected' : ''}>Slideshow: Off</option>
        <option value="5" ${Number(cfg.slideshowMinutes) === 5 ? 'selected' : ''}>Rotate: 5 min</option>
        <option value="15" ${Number(cfg.slideshowMinutes) === 15 ? 'selected' : ''}>Rotate: 15 min</option>
        <option value="30" ${Number(cfg.slideshowMinutes) === 30 ? 'selected' : ''}>Rotate: 30 min</option>
        <option value="60" ${Number(cfg.slideshowMinutes) === 60 ? 'selected' : ''}>Rotate: 60 min</option>
      </select>
    `;
    fxRow.querySelector('#dl-particles').addEventListener('change', (e) => {
      updateConfig({ ambientParticles: e.target.value }, false);
    });
    fxRow.querySelector('#dl-slideshow').addEventListener('change', (e) => {
      updateConfig({ slideshowMinutes: Number(e.target.value) }, false);
    });
    tuneSec.appendChild(fxRow);

    bodyEl.appendChild(tuneSec);
  }

  function renderStyleTab() {
    const cfg = state.config;

    // Glass section
    const glassSec = document.createElement('div');
    glassSec.className = 'dl-section';
    glassSec.innerHTML = `<div class="dl-section-title"><span>Glassmorphism & Panels</span></div>`;

    glassSec.appendChild(
      createSlider({
        label: 'Panel Opacity',
        value: cfg.panelOpacity,
        min: 0,
        max: 100,
        unit: '%',
        onInput: (v) => updateConfig({ panelOpacity: v }, false)
      })
    );
    glassSec.appendChild(
      createSlider({
        label: 'Frosted Glass Blur',
        value: cfg.panelBlur,
        min: 0,
        max: 32,
        unit: 'px',
        onInput: (v) => updateConfig({ panelBlur: v }, false)
      })
    );
    glassSec.appendChild(
      createSlider({
        label: 'Corner Roundness',
        value: cfg.borderRadius,
        min: 0,
        max: 24,
        unit: 'px',
        onInput: (v) => updateConfig({ borderRadius: v }, false)
      })
    );

    const tintRow = document.createElement('div');
    tintRow.className = 'dl-toggle-row';
    tintRow.innerHTML = `
      <span class="dl-toggle-label">Panel Glass Tint</span>
      <input type="color" class="dl-color-picker" value="${cfg.panelTint}" />
    `;
    tintRow.querySelector('input').addEventListener('input', (e) => {
      updateConfig({ panelTint: e.target.value }, false);
    });
    glassSec.appendChild(tintRow);

    glassSec.appendChild(
      createToggle({
        label: 'Floating Glass Islands',
        desc: 'Separates servers, channels, and chat into rounded glass cards',
        checked: cfg.floatingIslands,
        onChange: (v) => updateConfig({ floatingIslands: v }, true)
      })
    );

    if (cfg.floatingIslands) {
      glassSec.appendChild(
        createSlider({
          label: 'Island Gap',
          value: cfg.islandGap,
          min: 2,
          max: 20,
          unit: 'px',
          onInput: (v) => updateConfig({ islandGap: v }, false)
        })
      );
    }

    bodyEl.appendChild(glassSec);

    // Readability & People visibility section
    const readSec = document.createElement('div');
    readSec.className = 'dl-section';
    readSec.innerHTML = `<div class="dl-section-title"><span>Text & People Readability</span></div>`;

    readSec.appendChild(
      createToggle({
        label: 'High-Contrast Text & People',
        desc: 'Brighter text, crisp drop-shadows, and frosted backing cards behind Friends, DMs & Members',
        checked: cfg.highContrastText !== false,
        onChange: (v) => updateConfig({ highContrastText: v }, true)
      })
    );

    if (cfg.highContrastText !== false) {
      readSec.appendChild(
        createSlider({
          label: 'People & Message Card Backing',
          value: cfg.peopleCardOpacity,
          min: 0,
          max: 85,
          unit: '%',
          onInput: (v) => updateConfig({ peopleCardOpacity: v }, false)
        })
      );
      readSec.appendChild(
        createSlider({
          label: 'Text Shadow Strength',
          value: cfg.textShadowStrength,
          min: 0,
          max: 100,
          unit: '%',
          onInput: (v) => updateConfig({ textShadowStrength: v }, false)
        })
      );
    }

    bodyEl.appendChild(readSec);

    // Accent Color
    const accentSec = document.createElement('div');
    accentSec.className = 'dl-section';
    accentSec.innerHTML = `<div class="dl-section-title"><span>Accent Color</span></div>`;

    const swatchRow = document.createElement('div');
    swatchRow.className = 'dl-swatches';
    ACCENT_SWATCHES.forEach((hex) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dl-swatch' + (cfg.accentColor.toLowerCase() === hex ? ' active' : '');
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener('click', () => updateConfig({ accentColor: hex }, true));
      swatchRow.appendChild(btn);
    });
    const customAccent = document.createElement('input');
    customAccent.type = 'color';
    customAccent.className = 'dl-color-picker';
    customAccent.value = cfg.accentColor;
    customAccent.title = 'Custom Accent Color';
    customAccent.addEventListener('input', (e) => updateConfig({ accentColor: e.target.value }, false));
    swatchRow.appendChild(customAccent);
    accentSec.appendChild(swatchRow);
    bodyEl.appendChild(accentSec);

    // Messages & Typography
    const typeSec = document.createElement('div');
    typeSec.className = 'dl-section';
    typeSec.innerHTML = `<div class="dl-section-title"><span>Messages & Typography</span></div>`;

    const seg = document.createElement('div');
    seg.className = 'dl-segmented';
    [
      { id: 'glass', label: 'Glass Cards' },
      { id: 'default', label: 'Classic' },
      { id: 'minimal', label: 'Minimal' }
    ].forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dl-seg-btn' + (cfg.messageStyle === opt.id ? ' active' : '');
      b.textContent = opt.label;
      b.addEventListener('click', () => updateConfig({ messageStyle: opt.id }, true));
      seg.appendChild(b);
    });
    typeSec.appendChild(seg);

    const fontSelect = document.createElement('select');
    fontSelect.className = 'dl-select';
    fontSelect.innerHTML = `
      <option value="default" ${cfg.fontFamily === 'default' ? 'selected' : ''}>Font: Discord Default (gg sans)</option>
      <option value="Inter" ${cfg.fontFamily === 'Inter' ? 'selected' : ''}>Font: Inter</option>
      <option value="Poppins" ${cfg.fontFamily === 'Poppins' ? 'selected' : ''}>Font: Poppins</option>
      <option value="Space Grotesk" ${cfg.fontFamily === 'Space Grotesk' ? 'selected' : ''}>Font: Space Grotesk</option>
      <option value="JetBrains Mono" ${cfg.fontFamily === 'JetBrains Mono' ? 'selected' : ''}>Font: JetBrains Mono</option>
      <option value="custom" ${cfg.fontFamily === 'custom' ? 'selected' : ''}>Font: Custom System Font...</option>
    `;
    fontSelect.addEventListener('change', (e) => updateConfig({ fontFamily: e.target.value }, true));
    typeSec.appendChild(fontSelect);

    if (cfg.fontFamily === 'custom') {
      const customFontInput = document.createElement('input');
      customFontInput.className = 'dl-input';
      customFontInput.placeholder = 'Enter installed font name (e.g. Fira Code)';
      customFontInput.value = cfg.customFontName || '';
      customFontInput.addEventListener('input', (e) => updateConfig({ customFontName: e.target.value }, false));
      typeSec.appendChild(customFontInput);
    }

    typeSec.appendChild(
      createSlider({
        label: 'Text Size Scale',
        value: cfg.fontScale,
        min: 85,
        max: 120,
        unit: '%',
        onInput: (v) => updateConfig({ fontScale: v }, false)
      })
    );

    typeSec.appendChild(
      createToggle({
        label: 'Smooth Hover Animations',
        desc: 'Subtle motion on channels, messages, and buttons',
        checked: cfg.smoothAnimations,
        onChange: (v) => updateConfig({ smoothAnimations: v }, false)
      })
    );

    bodyEl.appendChild(typeSec);
  }

  function renderEnhanceTab() {
    const cfg = state.config;

    // Eye-Care & Layout Comfort
    const comfortSec = document.createElement('div');
    comfortSec.className = 'dl-section';
    comfortSec.innerHTML = `<div class="dl-section-title"><span>Performance & Comfort</span></div>`;

    comfortSec.appendChild(
      createToggle({
        label: 'Low-RAM / Gaming Mode ⚡',
        desc: 'Disables heavy per-panel GPU backdrop blurs to cut RAM & VRAM (use Background Blur instead)',
        checked: cfg.lowRamMode !== false,
        onChange: (v) => updateConfig({ lowRamMode: v }, false)
      })
    );

    comfortSec.appendChild(
      createToggle({
        label: 'Night Eye-Care Mode 🌙',
        desc: 'Warm low-blue-light filter for comfortable late-night sessions (Ctrl+Shift+N)',
        checked: Boolean(cfg.nightCare),
        onChange: (v) => updateConfig({ nightCare: v }, true)
      })
    );

    if (cfg.nightCare) {
      comfortSec.appendChild(
        createSlider({
          label: 'Warm Filter Strength',
          value: cfg.nightCareStrength || 30,
          min: 10,
          max: 65,
          unit: '%',
          onInput: (v) => updateConfig({ nightCareStrength: v }, false)
        })
      );
    }

    comfortSec.appendChild(
      createToggle({
        label: 'Hover-to-Expand Left Sidebar',
        desc: 'Auto-collapses DMs & channels to a slim strip until hovered',
        checked: Boolean(cfg.collapseLeftSidebar),
        onChange: (v) => updateConfig({ collapseLeftSidebar: v }, false)
      })
    );
    comfortSec.appendChild(
      createToggle({
        label: 'Hover-to-Expand Right Panel',
        desc: 'Auto-collapses Members & Active Now until hovered',
        checked: Boolean(cfg.collapseRightPanel),
        onChange: (v) => updateConfig({ collapseRightPanel: v }, false)
      })
    );
    bodyEl.appendChild(comfortSec);

    // Desktop App & Floating Pill Comfort
    const deskSec = document.createElement('div');
    deskSec.className = 'dl-section';
    deskSec.innerHTML = `<div class="dl-section-title"><span>Desktop & Pill Behavior</span></div>`;

    const fabSeg = document.createElement('div');
    fabSeg.className = 'dl-segmented';
    [
      { id: 'auto-hide', label: 'Auto-Hide Pill' },
      { id: 'always', label: 'Always Show' },
      { id: 'hidden', label: 'Hide (Shortcut)' }
    ].forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dl-seg-btn' + ((cfg.fabMode || 'auto-hide') === opt.id ? ' active' : '');
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        updateConfig({ fabMode: opt.id }, true);
        if (opt.id === 'hidden') showToast('Pill hidden — press Ctrl+Shift+L anytime');
      });
      fabSeg.appendChild(b);
    });
    deskSec.appendChild(fabSeg);

    if (bridge.isElectron) {
      deskSec.appendChild(
        createToggle({
          label: 'Close to System Tray',
          desc: 'Clicking X keeps Discord running in the tray so you never miss calls',
          checked: cfg.closeToTray !== false,
          onChange: async (v) => {
            updateConfig({ closeToTray: v }, false);
            await bridge.setDesktopPrefs({ closeToTray: v });
            showToast(v ? 'Minimize to tray ON' : 'Close will exit app');
          }
        })
      );
      deskSec.appendChild(
        createToggle({
          label: 'Always on Top',
          desc: 'Keep Discord Layer pinned above other windows',
          checked: Boolean(cfg.alwaysOnTop),
          onChange: async (v) => {
            updateConfig({ alwaysOnTop: v }, false);
            await bridge.setDesktopPrefs({ alwaysOnTop: v });
            showToast(v ? 'Pinned Always on Top' : 'Unpinned');
          }
        })
      );
      deskSec.appendChild(
        createToggle({
          label: 'Launch with Windows',
          desc: 'Automatically start Discord Layer when you sign into your PC',
          checked: Boolean(state.desktopPrefs.openAtLogin),
          onChange: async (v) => {
            state.desktopPrefs.openAtLogin = v;
            await bridge.setDesktopPrefs({ openAtLogin: v });
            showToast(v ? 'Will start with Windows' : 'Startup disabled');
          }
        })
      );
    }
    bodyEl.appendChild(deskSec);

    const focusSec = document.createElement('div');
    focusSec.className = 'dl-section';
    focusSec.innerHTML = `<div class="dl-section-title"><span>Focus & Privacy</span></div>`;

    focusSec.appendChild(
      createToggle({
        label: 'Zen / Focus Mode',
        desc: 'Hide servers, channel list, and members for distraction-free chat',
        checked: cfg.zenMode,
        onChange: (v) => updateConfig({ zenMode: v }, false)
      })
    );
    focusSec.appendChild(
      createToggle({
        label: 'Privacy / Streamer Blur',
        desc: 'Blur messages, avatars & usernames — hover any item to reveal',
        checked: cfg.privacyBlur,
        onChange: (v) => updateConfig({ privacyBlur: v }, false)
      })
    );
    focusSec.appendChild(
      createToggle({
        label: 'Compact Message Spacing',
        desc: 'Tighter vertical padding so more chat fits on screen',
        checked: cfg.compactChat,
        onChange: (v) => updateConfig({ compactChat: v }, false)
      })
    );
    bodyEl.appendChild(focusSec);

    const cleanSec = document.createElement('div');
    cleanSec.className = 'dl-section';
    cleanSec.innerHTML = `<div class="dl-section-title"><span>Declutter Discord</span></div>`;

    cleanSec.appendChild(
      createToggle({
        label: 'Hide Nitro, Shop & Quests',
        desc: 'Removes Nitro/Shop promotional links from the Home sidebar',
        checked: cfg.hideNitroShop,
        onChange: (v) => updateConfig({ hideNitroShop: v }, false)
      })
    );
    cleanSec.appendChild(
      createToggle({
        label: 'Hide Gift & Sticker Buttons',
        desc: 'Keeps the message input bar minimal and clean',
        checked: cfg.hideGiftSticker,
        onChange: (v) => updateConfig({ hideGiftSticker: v }, false)
      })
    );
    cleanSec.appendChild(
      createToggle({
        label: 'Hide "Active Now" Column',
        desc: 'Removes the right-hand activity feed on the Friends screen',
        checked: cfg.hideActiveNow,
        onChange: (v) => updateConfig({ hideActiveNow: v }, false)
      })
    );
    cleanSec.appendChild(
      createToggle({
        label: 'Hide Super Reaction Buttons',
        desc: 'Hides burst/super reaction clutter on messages',
        checked: cfg.hideSuperReactions,
        onChange: (v) => updateConfig({ hideSuperReactions: v }, false)
      })
    );
    bodyEl.appendChild(cleanSec);

    const keysSec = document.createElement('div');
    keysSec.className = 'dl-section';
    keysSec.innerHTML = `
      <div class="dl-section-title"><span>Keyboard Shortcuts</span></div>
      <div class="dl-toggle-row"><span class="dl-toggle-label">Open / Close Studio</span><span class="dl-kbd">Ctrl + Shift + L</span></div>
      <div class="dl-toggle-row"><span class="dl-toggle-label">Toggle Night Eye-Care</span><span class="dl-kbd">Ctrl + Shift + N</span></div>
      <div class="dl-toggle-row"><span class="dl-toggle-label">Toggle Zen Mode</span><span class="dl-kbd">Ctrl + Shift + Z</span></div>
      <div class="dl-toggle-row"><span class="dl-toggle-label">Toggle Privacy Blur</span><span class="dl-kbd">Ctrl + Shift + B</span></div>
      <div class="dl-toggle-row"><span class="dl-toggle-label">Reload Discord</span><span class="dl-kbd">Ctrl + Shift + R</span></div>
    `;
    bodyEl.appendChild(keysSec);
  }

  function renderCssTab() {
    const cfg = state.config;

    // Profiles
    const profSec = document.createElement('div');
    profSec.className = 'dl-section';
    profSec.innerHTML = `
      <div class="dl-section-title"><span>Saved Profiles</span></div>
      <div class="dl-row">
        <input class="dl-input" id="dl-profile-name" placeholder="Name this look (e.g. Late Night)" />
        <button class="dl-btn dl-btn-primary" id="dl-save-profile">Save</button>
      </div>
    `;

    const nameInput = profSec.querySelector('#dl-profile-name');
    profSec.querySelector('#dl-save-profile').addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) {
        showToast('Enter a profile name first');
        return;
      }
      const next = [
        { id: Date.now().toString(36), name, config: Object.assign({}, state.config) },
        ...state.profiles.filter((p) => p.name.toLowerCase() !== name.toLowerCase())
      ];
      state.profiles = await bridge.saveProfiles(next);
      showToast(`Saved profile "${name}"`);
      renderDrawerBody();
    });

    state.profiles.forEach((prof) => {
      const item = document.createElement('div');
      item.className = 'dl-profile-item';
      item.innerHTML = `
        <span class="dl-profile-name"></span>
        <div class="dl-row">
          <button class="dl-btn" data-act="load">Load</button>
          <button class="dl-btn dl-btn-danger" data-act="del">✕</button>
        </div>
      `;
      item.querySelector('.dl-profile-name').textContent = prof.name;
      item.querySelector('[data-act="load"]').addEventListener('click', async () => {
        const nextCfg = Object.assign({}, prof.config);
        if (nextCfg.bgAssetId && !nextCfg.bgUrl && typeof bridge.resolveBackgroundUrl === 'function') {
          nextCfg.bgUrl = await bridge.resolveBackgroundUrl(nextCfg.bgAssetId);
        }
        updateConfig(nextCfg, true);
        showToast(`Loaded "${prof.name}"`);
      });
      item.querySelector('[data-act="del"]').addEventListener('click', async () => {
        const next = state.profiles.filter((p) => p.id !== prof.id);
        state.profiles = await bridge.saveProfiles(next);
        showToast(`Deleted "${prof.name}"`);
        renderDrawerBody();
      });
      profSec.appendChild(item);
    });

    bodyEl.appendChild(profSec);

    // Custom CSS editor
    const cssSec = document.createElement('div');
    cssSec.className = 'dl-section';
    cssSec.innerHTML = `
      <div class="dl-section-title"><span>Live Custom CSS</span></div>
      <textarea class="dl-textarea" id="dl-custom-css" spellcheck="false" placeholder="/* Add any custom CSS rules here... */\n/* Example: */\n/* [class*='username_'] { font-weight: 700; } */"></textarea>
    `;
    const textarea = cssSec.querySelector('#dl-custom-css');
    textarea.value = cfg.customCSS || '';
    textarea.addEventListener('input', () => {
      updateConfig({ customCSS: textarea.value }, false);
    });
    bodyEl.appendChild(cssSec);

    // Export / Reset actions
    const actSec = document.createElement('div');
    actSec.className = 'dl-section';
    actSec.innerHTML = `
      <div class="dl-section-title"><span>Export & Maintenance</span></div>
      <div class="dl-row">
        <button class="dl-btn dl-btn-primary" id="dl-export-file" style="flex:1">Export .theme.css</button>
        <button class="dl-btn" id="dl-copy-css" style="flex:1">Copy CSS</button>
      </div>
      <div class="dl-row">
        <button class="dl-btn" id="dl-reload-btn" style="flex:1">Reload Discord</button>
        <button class="dl-btn dl-btn-danger" id="dl-reset-btn" style="flex:1">Reset Defaults</button>
      </div>
    `;

    actSec.querySelector('#dl-export-file').addEventListener('click', async () => {
      const cssText = buildExportCSS(state.config);
      const res = await bridge.exportCSS(cssText);
      if (res && res.saved) {
        showToast('Exported discord-layer.theme.css!');
      }
    });

    actSec.querySelector('#dl-copy-css').addEventListener('click', async () => {
      const cssText = buildExportCSS(state.config);
      try {
        await navigator.clipboard.writeText(cssText);
        showToast('Copied theme CSS to clipboard!');
      } catch {
        showToast('Could not access clipboard');
      }
    });

    actSec.querySelector('#dl-reload-btn').addEventListener('click', () => {
      bridge.reloadDiscord();
    });

    actSec.querySelector('#dl-reset-btn').addEventListener('click', () => {
      updateConfig(DEFAULT_CONFIG, true);
      showToast('Reset to default theme');
    });

    bodyEl.appendChild(actSec);
  }

  function renderDrawerBody() {
    bodyEl.innerHTML = '';
    if (state.activeTab === 'background') renderBackgroundTab();
    else if (state.activeTab === 'style') renderStyleTab();
    else if (state.activeTab === 'enhance') renderEnhanceTab();
    else renderCssTab();
  }

  // Mount Shadow DOM host safely
  function mountHost() {
    if (!document.getElementById('discord-layer-host')) {
      (document.body || document.documentElement).appendChild(host);
    }
  }

  // Keep background, panel transparency & UI host alive across Discord SPA navigations
  const observer = new MutationObserver(() => {
    if (!document.getElementById('discord-layer-bg') && state.config.enabled) {
      applyThemeToPage();
    }
    if (!document.getElementById('discord-layer-host')) {
      mountHost();
    }
    if (state.config.enabled && state.config.bgLayerMode !== 'front') {
      schedulePanelScan();
    }
  });

  // Boot sequence
  async function boot() {
    mountHost();
    try {
      const loaded = await bridge.getState();
      state.config = mergeConfig(loaded && loaded.config);
      state.backgrounds = (loaded && loaded.backgrounds) || [];
      state.profiles = (loaded && loaded.profiles) || [];
      if (typeof bridge.getDesktopPrefs === 'function') {
        state.desktopPrefs = Object.assign(state.desktopPrefs, await bridge.getDesktopPrefs());
      }
    } catch {
      state.config = mergeConfig(DEFAULT_CONFIG);
    }

    applyThemeToPage();
    updateQuickBadges();
    setTimeout(clearOpaqueDiscordPanels, 600);
    setTimeout(clearOpaqueDiscordPanels, 1800);

    if (typeof bridge.onShortcut === 'function') {
      bridge.onShortcut(async (action) => {
        if (action === 'toggle-drawer') {
          setDrawerOpen(!state.drawerOpen);
        } else if (action === 'toggle-zen') {
          const next = !state.config.zenMode;
          updateConfig({ zenMode: next }, state.drawerOpen);
          showToast(next ? 'Zen Mode ON' : 'Zen Mode OFF');
        } else if (action === 'toggle-privacy') {
          const next = !state.config.privacyBlur;
          updateConfig({ privacyBlur: next }, state.drawerOpen);
          showToast(next ? 'Privacy Blur ON' : 'Privacy Blur OFF');
        } else if (action === 'toggle-night') {
          const next = !state.config.nightCare;
          updateConfig({ nightCare: next }, state.drawerOpen);
          showToast(next ? 'Night Eye-Care ON 🌙' : 'Night Eye-Care OFF');
        } else if (action === 'trim-memory') {
          if (state.drawerOpen) setDrawerOpen(false);
          else releaseGalleryMemory();
        } else if (action === 'sync-state') {
          try {
            const refreshed = await bridge.getState();
            state.config = mergeConfig(refreshed && refreshed.config);
            if (typeof bridge.getDesktopPrefs === 'function') {
              state.desktopPrefs = Object.assign(state.desktopPrefs, await bridge.getDesktopPrefs());
            }
            updateQuickBadges();
            if (state.drawerOpen) renderDrawerBody();
          } catch {
            // ignore
          }
        }
      });
    }

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
