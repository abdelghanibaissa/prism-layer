'use strict';

const DEFAULT_CONFIG = {
  enabled: true,
  presetId: 'aurora-night',

  // Background
  bgType: 'gradient', // 'gradient' | 'image' | 'video' | 'none'
  bgLayerMode: 'behind', // 'behind' | 'front'
  bgFrontOpacity: 35, // 5..90 % (when bgLayerMode === 'front')
  bgBlendMode: 'screen', // 'normal' | 'screen' | 'lighten' | 'soft-light' | 'overlay'
  bgGradient: 'radial-gradient(circle at 18% 20%, #3b1d60 0%, transparent 45%), radial-gradient(circle at 82% 28%, #0f4c75 0%, transparent 48%), radial-gradient(circle at 50% 85%, #1b1464 0%, #090b12 70%)',
  bgUrl: '',
  bgAssetId: '',
  bgFit: 'cover', // 'cover' | 'contain' | 'fill'
  bgPosition: 'center center',
  bgBlur: 0,
  bgBrightness: 100,
  bgSaturation: 110,
  bgOverlayOpacity: 18,
  bgOverlayColor: '#070910',

  // Glass & Appearance
  panelOpacity: 24, // 0..100
  panelBlur: 6, // 0..32 px
  panelTint: '#0d1018',
  highContrastText: true,
  textShadowStrength: 80, // 0..100 %
  peopleCardOpacity: 44, // 0..85 %
  accentColor: '#7c5cff',
  borderRadius: 14,
  floatingIslands: true,
  islandGap: 10,
  messageStyle: 'glass', // 'default' | 'glass' | 'minimal'
  fontFamily: 'default', // 'default' | 'Inter' | 'Poppins' | 'Space Grotesk' | 'JetBrains Mono' | 'custom'
  customFontName: '',
  fontScale: 100, // 85..120 %
  smoothAnimations: true,

  // Quality of Life / Enhancements
  lowRamMode: true,
  zenMode: false,
  privacyBlur: false,
  ambientParticles: 'none', // 'none' | 'embers' | 'snow' | 'stars'
  slideshowMinutes: 0, // 0 | 5 | 15 | 30 | 60
  nightCare: false,
  nightCareStrength: 30, // 10..65 %
  collapseLeftSidebar: false,
  collapseRightPanel: false,
  hideNitroShop: true,
  hideGiftSticker: false,
  hideActiveNow: false,
  hideSuperReactions: false,
  compactChat: false,

  // Desktop Window Comfort
  closeToTray: true,
  alwaysOnTop: false,

  // Custom CSS
  customCSS: '',

  // Layer UI preferences
  fabPosition: 'bottom-right', // 'bottom-right' | 'top-right'
  fabMode: 'auto-hide' // 'auto-hide' | 'always' | 'hidden'
};

const BUILTIN_PRESETS = [
  {
    id: 'aurora-night',
    name: 'Aurora Night',
    description: 'Deep twilight aurora with frosted glass panels',
    preview: 'linear-gradient(135deg, #3b1d60 0%, #0f4c75 55%, #090b12 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'radial-gradient(circle at 18% 20%, #5b21b6 0%, transparent 48%), radial-gradient(circle at 82% 28%, #0284c7 0%, transparent 50%), radial-gradient(circle at 50% 85%, #312e81 0%, #090b12 75%)',
      bgBlur: 0,
      bgBrightness: 100,
      bgOverlayOpacity: 18,
      bgOverlayColor: '#070910',
      panelOpacity: 34,
      panelBlur: 10,
      panelTint: '#0d1018',
      accentColor: '#7c5cff',
      floatingIslands: true,
      borderRadius: 14
    }
  },
  {
    id: 'cyber-glass',
    name: 'Cyber Glass',
    description: 'Neon cyan & magenta glow with crisp translucent cards',
    preview: 'linear-gradient(135deg, #09203f 0%, #1d2671 50%, #c33764 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'radial-gradient(circle at 15% 15%, #00d2ff 0%, transparent 42%), radial-gradient(circle at 85% 80%, #ff007f 0%, transparent 45%), linear-gradient(135deg, #070b18 0%, #11152c 100%)',
      bgBlur: 0,
      bgBrightness: 100,
      bgOverlayOpacity: 22,
      bgOverlayColor: '#060812',
      panelOpacity: 32,
      panelBlur: 12,
      panelTint: '#0a0e1a',
      accentColor: '#00d2ff',
      floatingIslands: true,
      borderRadius: 16
    }
  },
  {
    id: 'sakura-mist',
    name: 'Sakura Mist',
    description: 'Soft rose & plum sunset atmosphere',
    preview: 'linear-gradient(135deg, #42275a 0%, #734b6d 50%, #e88d9c 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'radial-gradient(circle at 20% 25%, #f472b6 0%, transparent 46%), radial-gradient(circle at 80% 75%, #7e22ce 0%, transparent 50%), linear-gradient(160deg, #1b1024 0%, #2b182e 100%)',
      bgBlur: 0,
      bgBrightness: 100,
      bgOverlayOpacity: 20,
      bgOverlayColor: '#120a16',
      panelOpacity: 36,
      panelBlur: 10,
      panelTint: '#1a1020',
      accentColor: '#f472b6',
      floatingIslands: true,
      borderRadius: 18
    }
  },
  {
    id: 'emerald-forest',
    name: 'Emerald Mist',
    description: 'Calm midnight forest with subtle jade highlights',
    preview: 'linear-gradient(135deg, #09201a 0%, #134e4a 55%, #0f172a 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'radial-gradient(circle at 25% 20%, #0d9488 0%, transparent 50%), radial-gradient(circle at 80% 85%, #16a34a 0%, transparent 48%), linear-gradient(145deg, #050d0c 0%, #0b1615 100%)',
      bgBlur: 0,
      bgBrightness: 100,
      bgOverlayOpacity: 20,
      bgOverlayColor: '#050c0b',
      panelOpacity: 36,
      panelBlur: 10,
      panelTint: '#091413',
      accentColor: '#10b981',
      floatingIslands: true,
      borderRadius: 14
    }
  },
  {
    id: 'sunset-amber',
    name: 'Golden Ember',
    description: 'Warm amber & charcoal contrast for late-night chats',
    preview: 'linear-gradient(135deg, #1f1108 0%, #9a3412 52%, #f59e0b 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'radial-gradient(circle at 80% 18%, #ea580c 0%, transparent 45%), radial-gradient(circle at 20% 82%, #b45309 0%, transparent 50%), linear-gradient(150deg, #120b07 0%, #1c120c 100%)',
      bgBlur: 0,
      bgBrightness: 100,
      bgOverlayOpacity: 22,
      bgOverlayColor: '#0e0906',
      panelOpacity: 38,
      panelBlur: 10,
      panelTint: '#17100b',
      accentColor: '#f59e0b',
      floatingIslands: true,
      borderRadius: 12
    }
  },
  {
    id: 'obsidian-clean',
    name: 'Obsidian Clean',
    description: 'Ultra-sleek minimal OLED dark with crisp borders',
    preview: 'linear-gradient(135deg, #050507 0%, #11131a 60%, #1f2433 100%)',
    patch: {
      bgType: 'gradient',
      bgGradient: 'linear-gradient(180deg, #050608 0%, #0c0e14 100%)',
      bgOverlayOpacity: 20,
      bgOverlayColor: '#000000',
      panelOpacity: 82,
      panelBlur: 8,
      panelTint: '#090b10',
      accentColor: '#5865f2',
      floatingIslands: false,
      borderRadius: 10
    }
  }
];

function mergeConfig(partial) {
  return Object.assign({}, DEFAULT_CONFIG, partial || {});
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DEFAULT_CONFIG, BUILTIN_PRESETS, mergeConfig };
}
if (typeof window !== 'undefined') {
  window.__discordLayerDefaults = { DEFAULT_CONFIG, BUILTIN_PRESETS, mergeConfig };
}
