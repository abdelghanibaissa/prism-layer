'use strict';

function hexToRgb(hex) {
  const clean = String(hex || '#0d1018').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 13, g: 16, b: 24 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, Number(alpha) || 0));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}

function shiftHex(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v) => clamp(v).toString(16).padStart(2, '0');
  return `#${toHex(r + amount)}${toHex(g + amount)}${toHex(b + amount)}`;
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeFontName(name) {
  return String(name || '')
    .replace(/["';{}<>\\]/g, '')
    .trim()
    .slice(0, 64);
}

const GOOGLE_FONT_URLS = {
  Inter: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
  Poppins: 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap',
  'Space Grotesk': 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap',
  'JetBrains Mono': 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap'
};

function resolveFontStack(config) {
  if (!config || config.fontFamily === 'default') return null;
  if (config.fontFamily === 'custom') {
    const custom = sanitizeFontName(config.customFontName);
    return custom ? `"${custom}", "gg sans", system-ui, -apple-system, sans-serif` : null;
  }
  const chosen = sanitizeFontName(config.fontFamily);
  return chosen ? `"${chosen}", "gg sans", system-ui, -apple-system, sans-serif` : null;
}

function buildThemeCSS(config, options) {
  const opts = options || {};
  if (!config || config.enabled === false) {
    return '/* Discord Layer disabled */';
  }

  const lowRamMode = config.lowRamMode !== false;
  const panelOpacity = clampNum(config.panelOpacity, 0, 100, 36) / 100;
  const panelBlur = lowRamMode ? 0 : clampNum(config.panelBlur, 0, 32, 10);
  const borderRadius = clampNum(config.borderRadius, 0, 24, 14);
  const backdropRule =
    panelBlur > 0
      ? `backdrop-filter: blur(${panelBlur}px) saturate(120%);\n  -webkit-backdrop-filter: blur(${panelBlur}px) saturate(120%);`
      : '';
  const floatingBackdropRule =
    panelBlur > 0
      ? `backdrop-filter: blur(${panelBlur + 8}px) saturate(140%) !important;\n  -webkit-backdrop-filter: blur(${panelBlur + 8}px) saturate(140%) !important;`
      : '';
  const islandGap = clampNum(config.islandGap, 0, 20, 10);
  const fontScale = clampNum(config.fontScale, 85, 120, 100);
  const tint = config.panelTint || '#0d1018';
  const accent = config.accentColor || '#7c5cff';
  const accentHover = shiftHex(accent, -22);
  const accentActive = shiftHex(accent, -38);
  const accentSoft = rgba(accent, 0.24);
  const accentBorder = rgba(accent, 0.5);

  const surfacePrimary = rgba(tint, panelOpacity);
  const surfaceSecondary = rgba(tint, Math.min(0.88, panelOpacity + 0.06));
  const surfaceTertiary = rgba(tint, Math.min(0.9, panelOpacity + 0.12));
  const surfaceFloating = rgba(tint, Math.min(0.95, Math.max(0.72, panelOpacity + 0.35)));
  const surfaceInput = rgba(tint, Math.min(0.85, panelOpacity + 0.14));
  const surfaceSubtle = rgba(tint, Math.max(0.12, panelOpacity * 0.65));
  const surfaceCard = rgba(tint, Math.min(0.75, panelOpacity + 0.08));
  const glassBorder = 'rgba(255, 255, 255, 0.1)';

  const fontStack = resolveFontStack(config);
  const googleFontUrl = GOOGLE_FONT_URLS[config.fontFamily];
  const highContrastText = config.highContrastText !== false;
  const textShadowAlpha = clampNum(config.textShadowStrength, 0, 100, 80) / 100;
  const peopleCardAlpha = clampNum(config.peopleCardOpacity, 0, 85, 44) / 100;
  const peopleCardBg = rgba(tint, peopleCardAlpha);
  const peopleCardHoverBg = rgba(tint, Math.min(0.88, peopleCardAlpha + 0.18));

  const blocks = [];

  if (googleFontUrl) {
    blocks.push(`@import url("${googleFontUrl}");`);
  }

  // Optional pure-CSS background rule for exported standalone .theme.css mode
  if (opts.embedBackgroundInCss) {
    const bgBlur = clampNum(config.bgBlur, 0, 30, 8);
    const bgBrightness = clampNum(config.bgBrightness, 20, 150, 80);
    const bgSaturation = clampNum(config.bgSaturation, 0, 200, 115);
    const overlayOpacity = clampNum(config.bgOverlayOpacity, 0, 90, 42) / 100;
    const overlayColor = rgba(config.bgOverlayColor || '#070910', overlayOpacity);
    let bgValue = config.bgGradient || 'linear-gradient(135deg, #0b0d17, #161b2e)';
    if (config.bgType === 'image' && config.bgUrl) {
      bgValue = `url("${config.bgUrl}")`;
    }
    blocks.push(`
/* Standalone Background Layer */
body::before {
  content: "";
  position: fixed;
  inset: -24px;
  z-index: -2;
  background: ${bgValue};
  background-size: ${config.bgFit === 'fill' ? '100% 100%' : config.bgFit || 'cover'};
  background-position: ${config.bgPosition || 'center center'};
  background-repeat: no-repeat;
  filter: blur(${bgBlur}px) brightness(${bgBrightness}%) saturate(${bgSaturation}%);
  pointer-events: none;
}
body::after {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -1;
  background: ${overlayColor};
  pointer-events: none;
}`);
  }

  blocks.push(`
/* =========================================================
   Discord Layer — Core Glassmorphism & Variables
   ========================================================= */
:root,
html,
body,
html.theme-dark,
html.theme-darker,
html.theme-midnight,
html.theme-ash,
html.theme-onyx,
html.theme-light,
html.visual-refresh,
html.visual-refresh.theme-dark,
html.visual-refresh.theme-darker,
html.visual-refresh.theme-midnight,
html.visual-refresh.theme-ash,
html.visual-refresh.theme-onyx,
.theme-dark,
.theme-midnight,
.theme-darker,
.theme-ash,
.theme-onyx,
.theme-light,
.visual-refresh,
.visual-refresh .theme-dark,
.visual-refresh .theme-darker,
.visual-refresh .theme-midnight {
  --dl-surface-primary: ${surfacePrimary};
  --dl-surface-secondary: ${surfaceSecondary};
  --dl-surface-tertiary: ${surfaceTertiary};
  --dl-surface-floating: ${surfaceFloating};
  --dl-surface-input: ${surfaceInput};
  --dl-surface-subtle: ${surfaceSubtle};
  --dl-surface-card: ${surfaceCard};
  --dl-border: ${glassBorder};
  --dl-blur: ${panelBlur}px;
  --dl-radius: ${borderRadius}px;
  --dl-accent: ${accent};
  --dl-accent-hover: ${accentHover};
  --dl-accent-active: ${accentActive};
  --dl-accent-soft: ${accentSoft};

  /* Classic Discord background tokens -> transparent so background shines through */
  --background-primary: transparent !important;
  --background-secondary: transparent !important;
  --background-secondary-alt: transparent !important;
  --background-tertiary: transparent !important;
  --background-accent: ${accentSoft} !important;
  --background-floating: ${surfaceFloating} !important;
  --background-mobile-primary: transparent !important;
  --background-mobile-secondary: transparent !important;
  --background-modifier-hover: rgba(255, 255, 255, 0.07) !important;
  --background-modifier-active: rgba(255, 255, 255, 0.12) !important;
  --background-modifier-selected: ${accentSoft} !important;
  --channeltextarea-background: ${surfaceInput} !important;
  --input-background: ${surfaceInput} !important;
  --home-background: transparent !important;

  /* Modern Discord Visual Refresh (2025/2026) tokens */
  --background-base-lowest: transparent !important;
  --background-base-low: transparent !important;
  --background-base-lower: transparent !important;
  --background-surface-high: ${surfaceCard} !important;
  --background-surface-higher: ${surfaceCard} !important;
  --background-surface-highest: ${surfaceFloating} !important;
  --background-grad-base: transparent !important;
  --bg-base-primary: transparent !important;
  --bg-base-secondary: transparent !important;
  --bg-base-tertiary: transparent !important;
  --bg-overlay-app-frame: transparent !important;
  --bg-overlay-chat: transparent !important;
  --bg-overlay-home: transparent !important;
  --bg-overlay-1: transparent !important;
  --bg-overlay-2: transparent !important;
  --bg-overlay-3: transparent !important;
  --bg-overlay-4: transparent !important;
  --bg-overlay-5: transparent !important;
  --bg-overlay-6: transparent !important;
  --bg-overlay-floating: ${surfaceFloating} !important;
  --bg-surface-overlay: ${surfaceFloating} !important;
  --bg-surface-raised: ${surfaceCard} !important;
  --card-primary-bg: ${surfaceCard} !important;
  --card-secondary-bg: ${surfaceSubtle} !important;
  --chat-background-default: transparent !important;
  --custom-channel-members-bg: transparent !important;

  /* Accent / Brand overrides */
  --brand-500: ${accent} !important;
  --brand-560: ${accentHover} !important;
  --brand-600: ${accentActive} !important;
  --brand-experiment: ${accent} !important;
  --brand-experiment-500: ${accent} !important;
  --brand-experiment-560: ${accentHover} !important;
  --brand-experiment-600: ${accentActive} !important;
  --mention-background: ${accentSoft} !important;
  --mention-foreground: #ffffff !important;
  --control-brand-foreground: ${accent} !important;
  --focus-primary: ${accent} !important;
  ${
    highContrastText
      ? `/* High-contrast readable text tokens over wallpapers */
  --header-primary: #ffffff !important;
  --header-secondary: #e2e8f0 !important;
  --text-normal: #f8fafc !important;
  --text-default: #f8fafc !important;
  --text-muted: #d1d9e6 !important;
  --text-secondary: #dbe4f0 !important;
  --text-strong: #ffffff !important;
  --channels-default: #eef2ff !important;
  --channel-icon: #e2e8f0 !important;
  --interactive-normal: #e8edf5 !important;
  --interactive-hover: #ffffff !important;
  --interactive-active: #ffffff !important;
  --interactive-muted: #b0bccf !important;`
      : ''
  }
  ${fontStack ? `--font-primary: ${fontStack} !important;\n  --font-display: ${fontStack} !important;` : ''}
}

/* Strip opaque backgrounds from all structural containers so the wallpaper is clearly visible */
html,
body,
#app-mount,
[class*="appMount_"],
[class*="app_"],
[class*="bg_"],
[class*="layers_"],
[class*="layer_"],
[class*="baseLayer_"],
[class*="base_"],
[class*="content_"],
[class*="page_"],
[class*="page_"] > [class*="container_"],
[class*="page_"] > main,
[class*="sidebar_"],
[class*="tabBody_"],
[class*="peopleList_"],
[class*="privateChannels_"],
[class*="chatContent_"],
[class*="members_"],
[class*="scroller_"],
[class*="scrollerBase_"],
[class*="tree_"],
[class*="itemsContainer_"],
[class*="standardSidebarView_"],
[class*="contentRegion_"],
[class*="contentRegionScroller_"],
[class*="sidebarRegion_"],
[class*="sidebarRegionScroller_"] {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
}

/* Runtime-detected opaque Discord layout panels -> guaranteed transparent */
[data-dl-clear="1"] {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
}

#app-mount {
  position: relative !important;
  z-index: 1 !important;
}

/* Single glass surface ONLY on primary leaf panels (prevents dark double-stacking) */
[class*="guilds_"],
nav[aria-label="Servers sidebar"],
[class*="sidebarList_"],
[class*="chat_"],
[class*="peopleColumn_"],
[class*="nowPlayingColumn_"],
[class*="membersWrap_"] {
  background-color: var(--dl-surface-primary) !important;
  ${backdropRule}
}

/* Top title bar & channel header bar — extra-light glass */
[class*="bar_"],
section[class*="title_"],
[class*="themed_"][class*="container_"] {
  background-color: var(--dl-surface-subtle) !important;
}

/* Active Now cards & Friend list cards */
[class*="itemCard_"],
[class*="outer_"][class*="interactive_"] {
  background-color: var(--dl-surface-card) !important;
  border: 1px solid var(--dl-border) !important;
  border-radius: calc(var(--dl-radius) * 0.85) !important;
}

/* Ensure nested children inside glass panels stay clear (no extra opacity stacking) */
[class*="chat_"] [class*="chatContent_"],
[class*="membersWrap_"] [class*="members_"],
[class*="sidebarList_"] [class*="privateChannels_"],
[class*="sidebarList_"] [class*="container_"],
[class*="nowPlayingColumn_"] [class*="container_"],
[class*="peopleColumn_"] [class*="peopleList_"],
[class*="scroller_"],
[class*="scrollerBase_"] {
  background-color: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}

/* User status bar & channel input bar */
[class*="panels_"],
[class*="scrollableContainer_"][class*="themedBackground_"],
[class*="channelTextArea_"] [class*="scrollableContainer_"],
[class*="searchBar_"] {
  background-color: var(--dl-surface-input) !important;
  border: 1px solid var(--dl-border) !important;
  border-radius: var(--dl-radius) !important;
}

/* Popouts, menus, tooltips, modals, @mention autocomplete, pickers & User Settings */
[class*="menu_"],
[class*="popout_"],
[class*="userPopoutOuter_"],
[class*="modal_"],
[class*="root_"][role="dialog"],
[class*="contentWrapper_"],
[class*="drawerSizingWrapper_"],
[class*="searchResultsWrap_"],
[class*="autocomplete_"],
[class*="quickswitcher_"],
[class*="elevationHigh_"],
[class*="tooltip_"] {
  background-color: var(--dl-surface-floating) !important;
  border: 1px solid rgba(255, 255, 255, 0.13) !important;
  border-radius: var(--dl-radius) !important;
  box-shadow: 0 14px 38px rgba(0, 0, 0, 0.6) !important;
  ${floatingBackdropRule}
}

/* Ensure @mention / #channel / slash-command autocomplete card is opaque & crystal clear */
#app-mount [class*="autocomplete_"],
#app-mount [class*="autocompleteInner_"],
#app-mount [class*="outerWrapper_"] {
  background-color: rgba(11, 14, 23, 0.96) !important;
  border: 1px solid rgba(255, 255, 255, 0.14) !important;
  border-radius: var(--dl-radius) !important;
  box-shadow: 0 14px 38px rgba(0, 0, 0, 0.68) !important;
  z-index: 100 !important;
}
#app-mount [class*="autocomplete_"] [class*="categoryHeader_"] {
  background-color: rgba(11, 14, 23, 0.98) !important;
}
#app-mount [class*="autocomplete_"] [class*="selected_"],
#app-mount [class*="autocompleteRow_"][aria-selected="true"],
#app-mount [class*="autocomplete_"] [class*="clickable_"]:hover {
  background-color: var(--dl-accent-soft) !important;
  border-radius: 8px !important;
}

/* User Settings overlay stays crisp and legible */
[class*="standardSidebarView_"] [class*="sidebarRegionScroller_"] {
  background-color: rgba(11, 14, 23, 0.88) !important;
}
[class*="standardSidebarView_"] [class*="contentRegionScroller_"] {
  background-color: rgba(11, 14, 23, 0.94) !important;
}

/* Voice Call (VC) grid — make ALL participant cards translucent glass (even light/colored avatar tiles) */
#app-mount [class*="callContainer_"],
#app-mount [class*="videoGrid_"],
#app-mount [class*="videoGridWrapper_"],
#app-mount [class*="tile_"] [class*="background_"],
#app-mount [class*="tile_"] [class*="tileChild_"],
#app-mount [class*="tile_"] [class*="tileSizer_"],
#app-mount [class*="callContainer_"] [class*="background_"],
#app-mount [class*="callContainer_"] [class*="tile_"] div[style*="background-color"]:not([class*="overlayTitle_"]):not([class*="border_"]):not([class*="badge_"]) {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
}
#app-mount [class*="callContainer_"] [class*="tile_"] {
  background-color: var(--dl-surface-primary) !important;
  border: 1px solid rgba(255, 255, 255, 0.11) !important;
  border-radius: var(--dl-radius) !important;
  overflow: hidden !important;
}
#app-mount [class*="callContainer_"] [class*="tile_"]:hover {
  border-color: ${accentBorder} !important;
}
#app-mount [class*="callContainer_"] [class*="overlayTitle_"] {
  background-color: rgba(9, 12, 20, 0.72) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  border-radius: 8px !important;
}

/* Chat Embeds, Code Blocks & Replies polish */
#app-mount [class*="embedFull_"],
#app-mount [class*="markup_"] pre,
#app-mount [class*="markup_"] code.inline {
  background-color: rgba(9, 12, 20, 0.78) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  border-radius: calc(var(--dl-radius) * 0.65) !important;
}
#app-mount [class*="repliedMessage_"] {
  background-color: rgba(9, 12, 20, 0.42) !important;
  padding: 2px 8px !important;
  border-radius: 6px !important;
  margin-bottom: 4px !important;
}

/* Accent styling touches */
[class*="selected_"][class*="link_"],
[class*="modeSelected_"] [class*="link_"] {
  background-color: var(--dl-accent-soft) !important;
  box-shadow: inset 2px 0 0 var(--dl-accent) !important;
}

[class*="pill_"] span,
[class*="item_"][class*="selected_"] {
  background-color: var(--dl-accent) !important;
}

/* Custom sleek scrollbars */
::-webkit-scrollbar {
  width: 8px !important;
  height: 8px !important;
}
::-webkit-scrollbar-track {
  background: transparent !important;
}
::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.16) !important;
  border-radius: 999px !important;
}
::-webkit-scrollbar-thumb:hover {
  background: ${accentBorder} !important;
}
`);

  if (fontStack || fontScale !== 100) {
    blocks.push(`
/* Typography */
html {
  font-size: ${fontScale}% !important;
}
${
  fontStack
    ? `body, button, input, textarea, select {
  font-family: ${fontStack} !important;
}`
    : ''
}`);
  }

  if (config.floatingIslands) {
    blocks.push(`
/* Floating Glass Islands Layout */
[class*="app_"] [class*="base_"],
.dl-mock-shell {
  padding: ${islandGap}px !important;
  gap: ${islandGap}px !important;
  box-sizing: border-box !important;
}
[class*="guilds_"],
[class*="sidebarList_"],
[class*="chat_"],
[class*="membersWrap_"],
[class*="peopleColumn_"],
[class*="nowPlayingColumn_"],
.dl-mock-island {
  border-radius: var(--dl-radius) !important;
  border: 1px solid var(--dl-border) !important;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28) !important;
  overflow: hidden !important;
}
[class*="guilds_"] {
  margin-right: ${islandGap}px !important;
}
[class*="sidebarList_"] {
  margin-right: ${islandGap}px !important;
}
[class*="membersWrap_"],
[class*="nowPlayingColumn_"] {
  margin-left: ${islandGap}px !important;
}`);
  }

  if (highContrastText) {
    const hardShadow = `rgba(0, 0, 0, ${(textShadowAlpha * 0.95).toFixed(3)})`;
    const softShadow = `rgba(0, 0, 0, ${(textShadowAlpha * 0.7).toFixed(3)})`;
    blocks.push(`
/* =========================================================
   High-Contrast Text & People Visibility Boost
   ========================================================= */
#app-mount [class*="username_"],
#app-mount [class*="name_"],
#app-mount [class*="title_"],
#app-mount [class*="headerText_"],
#app-mount [class*="messageContent_"],
#app-mount [class*="subtext_"],
#app-mount [class*="text_"],
#app-mount [class*="channelName_"],
#app-mount [class*="overflow_"],
#app-mount [class*="timestamp_"],
#app-mount [class*="activityText_"],
#app-mount [class*="discriminator_"],
#app-mount [class*="tag_"],
#app-mount h1,
#app-mount h2,
#app-mount h3,
.dl-mock-msg,
.dl-mock-channel {
  text-shadow: 0 1px 3px ${hardShadow}, 0 0 10px ${softShadow} !important;
}

/* Crisp white usernames, DM names & channel labels */
#app-mount [class*="peopleListItem_"] [class*="username_"],
#app-mount [class*="privateChannels_"] [class*="name_"],
#app-mount [class*="members_"] [class*="username_"],
#app-mount [class*="sidebarList_"] [class*="name_"],
#app-mount [class*="title_"] {
  color: #ffffff !important;
  font-weight: 600 !important;
}

/* Clearer status subtitles ("Online", "Idle", game activity, custom status) */
#app-mount [class*="peopleListItem_"] [class*="subtext_"],
#app-mount [class*="privateChannels_"] [class*="subtext_"],
#app-mount [class*="members_"] [class*="subtext_"],
#app-mount [class*="activityText_"] {
  color: #dbe4f0 !important;
  opacity: 0.96 !important;
}

/* Readability cards behind every person row (no expensive per-row GPU blur) */
#app-mount [class*="peopleListItem_"] {
  background-color: ${peopleCardBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
  border-radius: calc(var(--dl-radius) * 0.75) !important;
  margin: 4px 12px !important;
  padding: 8px 14px !important;
}
#app-mount [class*="peopleListItem_"]:hover {
  background-color: ${peopleCardHoverBg} !important;
  border-color: ${accentBorder} !important;
}

#app-mount [class*="privateChannels_"] [class*="interactive_"] {
  background-color: ${peopleCardBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.06) !important;
  border-radius: calc(var(--dl-radius) * 0.7) !important;
  margin-bottom: 3px !important;
}
#app-mount [class*="privateChannels_"] [class*="interactive_"]:hover {
  background-color: ${peopleCardHoverBg} !important;
  border-color: ${accentBorder} !important;
}

/* Full-width member card border (wraps entire row including Discord nameplates) */
#app-mount [class*="members_"] [class*="member_"] {
  background-color: ${peopleCardBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.07) !important;
  border-radius: calc(var(--dl-radius) * 0.7) !important;
  margin: 0 8px 4px 8px !important;
  max-width: calc(100% - 16px) !important;
  box-sizing: border-box !important;
  overflow: hidden !important;
}
#app-mount [class*="members_"] [class*="member_"]:hover {
  background-color: ${peopleCardHoverBg} !important;
  border-color: ${accentBorder} !important;
}
#app-mount [class*="members_"] [class*="memberInner_"],
#app-mount [class*="members_"] [class*="member_"] > [class*="layout_"],
#app-mount [class*="members_"] [class*="member_"] [class*="childContainer_"] {
  background-color: transparent !important;
  border: none !important;
  width: 100% !important;
}

/* Make people's avatars & action icons pop sharply without extra GPU filter layers */
#app-mount [class*="peopleListItem_"] [class*="avatar_"] img,
#app-mount [class*="privateChannels_"] [class*="avatar_"] img,
#app-mount [class*="members_"] [class*="avatar_"] img {
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.75), 0 0 0 1.5px rgba(255, 255, 255, 0.22) !important;
}
#app-mount [class*="actionButton_"] {
  background-color: rgba(10, 14, 24, 0.72) !important;
  color: #f8fafc !important;
  border: 1px solid rgba(255, 255, 255, 0.12) !important;
}
#app-mount [class*="actionButton_"]:hover {
  background-color: ${accent} !important;
  color: #ffffff !important;
}

/* Keep Active Now cards clearly legible without extra GPU blur passes */
#app-mount [class*="itemCard_"] {
  background-color: ${peopleCardHoverBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.11) !important;
}`);
  }

  if (config.messageStyle === 'glass') {
    const msgCardBg = highContrastText
      ? rgba(tint, Math.max(0.24, peopleCardAlpha * 0.85))
      : 'rgba(255, 255, 255, 0.025)';
    const msgCardHoverBg = highContrastText
      ? rgba(tint, Math.min(0.85, peopleCardAlpha + 0.14))
      : 'rgba(255, 255, 255, 0.06)';
    blocks.push(`
/* Glass Message Cards (preserve Discord's left gutter for avatars & hover timestamps) */
[class*="message_"][class*="cozyMessage_"] {
  margin: 3px 12px !important;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
  border-radius: calc(var(--dl-radius) * 0.85) !important;
  background-color: ${msgCardBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.07) !important;
}
[class*="message_"][class*="cozyMessage_"][class*="groupStart_"] {
  margin-top: 10px !important;
}
.dl-mock-msg {
  margin: 4px 12px !important;
  padding: 8px 14px !important;
  border-radius: calc(var(--dl-radius) * 0.85) !important;
  background-color: ${msgCardBg} !important;
  border: 1px solid rgba(255, 255, 255, 0.07) !important;
}
[class*="message_"][class*="cozyMessage_"]:hover,
.dl-mock-msg:hover {
  background-color: ${msgCardHoverBg} !important;
  border-color: ${accentBorder} !important;
}`);
  } else if (config.messageStyle === 'minimal') {
    blocks.push(`
/* Minimal Message Style */
[class*="message_"]:hover,
.dl-mock-msg:hover {
  background-color: rgba(255, 255, 255, 0.03) !important;
}`);
  }

  if (config.smoothAnimations) {
    blocks.push(`
/* Smooth Micro-Animations */
[class*="link_"],
[class*="wrapper_"][role="treeitem"],
[class*="message_"],
[class*="button_"],
.dl-mock-channel,
.dl-mock-msg {
  transition: background-color 160ms ease, border-color 160ms ease, transform 160ms ease, box-shadow 160ms ease !important;
}
[class*="link_"]:hover,
.dl-mock-channel:hover {
  transform: translateX(3px);
}`);
  }

  if (config.compactChat) {
    blocks.push(`
/* Compact Chat Spacing */
[class*="message_"][class*="cozyMessage_"],
.dl-mock-msg {
  padding-top: 2px !important;
  padding-bottom: 2px !important;
  margin-top: 1px !important;
  margin-bottom: 1px !important;
}
[class*="groupStart_"] {
  margin-top: 6px !important;
}`);
  }

  if (config.collapseLeftSidebar && !config.zenMode) {
    blocks.push(`
/* Hover-to-Expand Left Sidebar (DMs & Channels) */
[class*="sidebarList_"],
.sidebarList_mock {
  width: 60px !important;
  min-width: 60px !important;
  max-width: 60px !important;
  overflow: hidden !important;
  transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1), min-width 220ms cubic-bezier(0.22, 1, 0.36, 1), max-width 220ms cubic-bezier(0.22, 1, 0.36, 1) !important;
}
[class*="sidebarList_"]:hover,
[class*="sidebarList_"]:focus-within,
.sidebarList_mock:hover,
.sidebarList_mock:focus-within {
  width: 248px !important;
  min-width: 248px !important;
  max-width: 248px !important;
}`);
  }

  if (config.collapseRightPanel && !config.zenMode) {
    blocks.push(`
/* Hover-to-Expand Right Panel (Members & Active Now) */
[class*="membersWrap_"],
[class*="nowPlayingColumn_"] {
  width: 56px !important;
  min-width: 56px !important;
  max-width: 56px !important;
  flex: 0 0 56px !important;
  overflow: hidden !important;
  opacity: 0.72 !important;
  transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1), min-width 220ms cubic-bezier(0.22, 1, 0.36, 1), max-width 220ms cubic-bezier(0.22, 1, 0.36, 1), flex-basis 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease !important;
}
[class*="membersWrap_"]:hover,
[class*="membersWrap_"]:focus-within {
  width: 252px !important;
  min-width: 252px !important;
  max-width: 252px !important;
  flex: 0 0 252px !important;
  opacity: 1 !important;
}
[class*="nowPlayingColumn_"]:hover,
[class*="nowPlayingColumn_"]:focus-within {
  width: 340px !important;
  min-width: 340px !important;
  max-width: 340px !important;
  flex: 0 0 340px !important;
  opacity: 1 !important;
}`);
  }

  if (config.zenMode) {
    blocks.push(`
/* Zen / Focus Mode */
[class*="guilds_"],
nav[aria-label="Servers sidebar"],
[class*="sidebar_"],
[class*="membersWrap_"],
[class*="nowPlayingColumn_"],
.dl-zen-hide {
  display: none !important;
}`);
  }

  if (config.privacyBlur) {
    blocks.push(`
/* Privacy / Streamer Blur (hover any item to reveal) */
[class*="messageContent_"],
[class*="username_"],
[class*="avatar_"],
[class*="embedWrapper_"],
[class*="imageWrapper_"],
[class*="channelName_"],
[class*="name_"][class*="overflow_"],
.dl-privacy-target {
  filter: blur(8px) !important;
  transition: filter 160ms ease !important;
}
[class*="message_"]:hover [class*="messageContent_"],
[class*="message_"]:hover [class*="username_"],
[class*="message_"]:hover [class*="avatar_"],
[class*="message_"]:hover [class*="embedWrapper_"],
[class*="message_"]:hover [class*="imageWrapper_"],
[class*="link_"]:hover [class*="name_"],
.dl-privacy-target:hover {
  filter: none !important;
}`);
  }

  if (config.hideNitroShop) {
    blocks.push(`
/* Hide Nitro, Shop & Quests clutter */
a[href="/store"],
a[href="/shop"],
a[href="/quest-home"],
[data-list-item-id*="nitro"],
[data-list-item-id*="shop"],
[data-list-item-id*="quests"],
.dl-clutter-nitro {
  display: none !important;
}`);
  }

  if (config.hideGiftSticker) {
    blocks.push(`
/* Hide Gift & Sticker buttons in chat box */
button[aria-label*="Send a gift"],
button[aria-label*="Open sticker picker"],
button[aria-label*="Boost"],
.dl-clutter-gift {
  display: none !important;
}`);
  }

  if (config.hideActiveNow) {
    blocks.push(`
/* Hide Active Now sidebar */
[class*="nowPlayingColumn_"],
.dl-clutter-active {
  display: none !important;
}`);
  }

  if (config.hideSuperReactions) {
    blocks.push(`
/* Hide Super Reaction buttons */
[class*="burstToggle_"],
button[aria-label*="Add Super Reaction"],
.dl-clutter-super {
  display: none !important;
}`);
  }

  if (config.customCSS && String(config.customCSS).trim()) {
    blocks.push(`
/* =========================================================
   User Custom CSS
   ========================================================= */
${String(config.customCSS)}`);
  }

  return blocks.join('\n\n').trim() + '\n';
}

function buildExportCSS(config) {
  const header = `/**
 * @name Discord Layer Custom Theme
 * @description Exported from Discord Layer personal customization studio
 * @version 1.0.0
 * @author You (via Discord Layer)
 */
`;
  const note =
    config && (config.bgType === 'image' || config.bgType === 'video') && String(config.bgUrl || '').startsWith('layer-asset://')
      ? `/* Note: Your background is stored locally in Discord Layer (${config.bgAssetId}).\n * If using this CSS outside Discord Layer (e.g. Vencord/BetterDiscord), replace the url(...) below with an https:// image link or local data URL. */\n`
      : '';
  return header + note + buildThemeCSS(config, { embedBackgroundInCss: true });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    hexToRgb,
    rgba,
    shiftHex,
    buildThemeCSS,
    buildExportCSS,
    GOOGLE_FONT_URLS
  };
}
if (typeof window !== 'undefined') {
  window.__discordLayerCssEngine = {
    hexToRgb,
    rgba,
    shiftHex,
    buildThemeCSS,
    buildExportCSS,
    GOOGLE_FONT_URLS
  };
}
