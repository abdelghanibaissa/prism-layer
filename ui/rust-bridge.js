'use strict';

(function initRustLayerBridge() {
  if (typeof window === 'undefined' || window.__discordLayerBridge) return;

  let nextReqId = 1;
  const pending = new Map();
  const shortcutListeners = new Set();
  const blobUrlCache = new Map();

  function base64ToBlobUrl(b64, mime) {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
    return URL.createObjectURL(blob);
  }

  function uint8ToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  function callRust(cmd, payload) {
    return new Promise((resolve, reject) => {
      if (!window.ipc || typeof window.ipc.postMessage !== 'function') {
        reject(new Error('Rust IPC bridge unavailable'));
        return;
      }
      const id = nextReqId++;
      pending.set(id, { resolve, reject });
      window.ipc.postMessage(JSON.stringify({ id, cmd, payload: payload || null }));
    });
  }

  window.__dlRustResolve = function (id, ok, data) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (ok) {
      entry.resolve(data);
    } else {
      entry.reject(new Error(typeof data === 'string' ? data : 'Rust IPC error'));
    }
  };

  window.__dlRustShortcut = function (action) {
    shortcutListeners.forEach((cb) => {
      try {
        cb(action);
      } catch {
        // ignore listener errors
      }
    });
  };

  async function ensureBlobUrl(bgItem) {
    if (!bgItem || !bgItem.id) return '';
    if (blobUrlCache.has(bgItem.id)) {
      return blobUrlCache.get(bgItem.id);
    }
    try {
      const data = await callRust('get_background_data', { id: bgItem.id });
      if (data && data.base64) {
        const url = base64ToBlobUrl(data.base64, data.mime || bgItem.mime);
        blobUrlCache.set(bgItem.id, url);
        return url;
      }
    } catch {
      // ignore missing/unreadable files
    }
    return '';
  }

  async function hydrateBackgroundList(list, activeAssetId) {
    const items = Array.isArray(list) ? list : [];
    const hydrated = [];
    for (const item of items) {
      const copy = Object.assign({}, item);
      // Only hydrate the single active wallpaper eagerly to keep RAM minimal;
      // gallery thumbnails are lazy-loaded only while the Layer drawer is open.
      if (copy.id === activeAssetId) {
        copy.url = await ensureBlobUrl(copy);
      } else {
        copy.url = blobUrlCache.get(copy.id) || '';
      }
      hydrated.push(copy);
    }
    return hydrated;
  }

  function releaseUnusedBlobs(keepAssetId) {
    for (const [id, url] of blobUrlCache.entries()) {
      if (id !== keepAssetId) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
        blobUrlCache.delete(id);
      }
    }
  }

  // Also capture local keyboard shortcuts directly inside WebView2
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'l') {
        e.preventDefault();
        window.__dlRustShortcut('toggle-drawer');
      } else if (k === 'z') {
        e.preventDefault();
        window.__dlRustShortcut('toggle-zen');
      } else if (k === 'b') {
        e.preventDefault();
        window.__dlRustShortcut('toggle-privacy');
      } else if (k === 'n') {
        e.preventDefault();
        window.__dlRustShortcut('toggle-night');
      } else if (k === 'r') {
        e.preventDefault();
        window.location.reload();
      }
    }
  });

  window.__discordLayerBridge = {
    isElectron: true,
    isRust: true,

    async getState() {
      const state = await callRust('get_state');
      const config = (state && state.config) || {};
      const activeId = config.bgAssetId || '';
      const backgrounds = await hydrateBackgroundList(state && state.backgrounds, activeId);
      if (activeId) {
        const match = backgrounds.find((b) => b.id === activeId);
        if (match && match.url) {
          config.bgUrl = match.url;
          config.bgType = match.type;
        }
      }
      return {
        config,
        profiles: (state && state.profiles) || [],
        backgrounds
      };
    },

    async saveConfig(config) {
      const toSave = Object.assign({}, config);
      // Never persist ephemeral blob: URLs to disk; bgAssetId re-hydrates on next launch
      if (typeof toSave.bgUrl === 'string' && toSave.bgUrl.startsWith('blob:')) {
        toSave.bgUrl = '';
      }
      return callRust('save_config', toSave);
    },

    async saveProfiles(profiles) {
      const cleaned = (Array.isArray(profiles) ? profiles : []).map((p) => {
        const cfg = Object.assign({}, p.config || {});
        if (typeof cfg.bgUrl === 'string' && cfg.bgUrl.startsWith('blob:')) {
          cfg.bgUrl = '';
        }
        return Object.assign({}, p, { config: cfg });
      });
      return callRust('save_profiles', cleaned);
    },

    async pickBackground() {
      const picked = await callRust('pick_background');
      if (!picked) return null;
      const url = await ensureBlobUrl(picked);
      const backgrounds = await hydrateBackgroundList(picked.backgrounds, picked.id);
      return Object.assign({}, picked, { url, backgrounds });
    },

    async uploadBackgroundBuffer(payload) {
      if (!payload || !payload.name || !payload.data) return null;
      const bytes = payload.data instanceof Uint8Array ? payload.data : new Uint8Array(payload.data);
      const b64 = uint8ToBase64(bytes);
      const uploaded = await callRust('upload_background_base64', {
        name: payload.name,
        base64: b64
      });
      if (!uploaded) return null;
      const url = await ensureBlobUrl(uploaded);
      const backgrounds = await hydrateBackgroundList(uploaded.backgrounds, uploaded.id);
      return Object.assign({}, uploaded, { url, backgrounds });
    },

    async deleteBackground(id) {
      if (blobUrlCache.has(id)) {
        try {
          URL.revokeObjectURL(blobUrlCache.get(id));
        } catch {
          // ignore
        }
        blobUrlCache.delete(id);
      }
      const list = await callRust('delete_background', { id });
      return hydrateBackgroundList(list, '');
    },

    async resolveBackgroundUrl(id) {
      if (!id) return '';
      return ensureBlobUrl({ id });
    },

    releaseUnusedBackgrounds(keepAssetId) {
      releaseUnusedBlobs(keepAssetId || '');
    },

    async exportCSS(cssText) {
      return callRust('export_css', { css: String(cssText || '') });
    },

    async openBackgroundsFolder() {
      return callRust('open_backgrounds_folder');
    },

    async reloadDiscord() {
      window.location.reload();
    },

    async getDesktopPrefs() {
      return callRust('get_desktop_prefs');
    },

    async setDesktopPrefs(prefs) {
      return callRust('set_desktop_prefs', prefs || {});
    },

    onShortcut(cb) {
      shortcutListeners.add(cb);
      return () => shortcutListeners.delete(cb);
    }
  };
})();
