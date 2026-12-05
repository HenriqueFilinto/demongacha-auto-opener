// Pure theme sanitization, presets, luminance contrast math, and CSS builder
// for customizing demongacha.com's background wallpaper and site colors.

export const BG_IMAGE_MODES = Object.freeze({
  SITE: 'site',
  CUSTOM: 'custom',
  NONE: 'none',
});

export const BG_SIZE_OPTIONS = Object.freeze(['cover', 'contain', 'auto']);
export const BG_POSITION_OPTIONS = Object.freeze([
  'center',
  'top',
  'bottom',
  'left',
  'right',
]);

export const MAX_CUSTOM_IMAGE_BYTES = 2_600_000;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

export const DEFAULT_THEME_COLORS = Object.freeze({
  bg: '#070c18',
  bgSecondary: '#0b1324',
  panel: '#0f1a2f',
  headerBg: '#050a16',
  border: '#4b6b94',
  text: '#e8f0ff',
  muted: '#9fb0cf',
  accentPrimary: '#7dd3fc',
  accentSecondary: '#60a5fa',
  ok: '#4ade80',
  danger: '#f87171',
});

export const DEFAULT_THEME = Object.freeze({
  enabled: false,
  presetId: 'site_default',
  bgImageMode: BG_IMAGE_MODES.SITE,
  bgImage: '',
  bgDim: 55,
  bgBlur: 0,
  bgSize: 'cover',
  bgPosition: 'center',
  panelOpacity: 82,
  colors: DEFAULT_THEME_COLORS,
});

export const THEME_PRESETS = Object.freeze([
  Object.freeze({
    id: 'site_default',
    bgImageMode: BG_IMAGE_MODES.SITE,
    bgDim: 55,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 82,
    colors: Object.freeze({
      bg: '#070c18',
      bgSecondary: '#0b1324',
      panel: '#0f1a2f',
      headerBg: '#050a16',
      border: '#4b6b94',
      text: '#e8f0ff',
      muted: '#9fb0cf',
      accentPrimary: '#7dd3fc',
      accentSecondary: '#60a5fa',
      ok: '#4ade80',
      danger: '#f87171',
    }),
  }),
  Object.freeze({
    id: 'classic_amber',
    bgImageMode: BG_IMAGE_MODES.NONE,
    bgDim: 45,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 84,
    colors: Object.freeze({
      bg: '#0b0b10',
      bgSecondary: '#111118',
      panel: '#15151d',
      headerBg: '#06060b',
      border: '#4c4c63',
      text: '#eceefa',
      muted: '#a2a8c3',
      accentPrimary: '#fbbf24',
      accentSecondary: '#f87171',
      ok: '#4ade80',
      danger: '#f87171',
    }),
  }),
  Object.freeze({
    id: 'crimson_abyss',
    bgImageMode: BG_IMAGE_MODES.NONE,
    bgDim: 50,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 85,
    colors: Object.freeze({
      bg: '#090508',
      bgSecondary: '#13090e',
      panel: '#1a0d13',
      headerBg: '#070306',
      border: '#6e3040',
      text: '#fbeff2',
      muted: '#cda5b0',
      accentPrimary: '#ff4d5e',
      accentSecondary: '#fb923c',
      ok: '#4ade80',
      danger: '#fda4af',
    }),
  }),
  Object.freeze({
    id: 'cyber_violet',
    bgImageMode: BG_IMAGE_MODES.NONE,
    bgDim: 50,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 82,
    colors: Object.freeze({
      bg: '#080614',
      bgSecondary: '#100c24',
      panel: '#151130',
      headerBg: '#060410',
      border: '#57468f',
      text: '#eff0ff',
      muted: '#acaad4',
      accentPrimary: '#22d3ee',
      accentSecondary: '#a855f7',
      ok: '#34d399',
      danger: '#fb7185',
    }),
  }),
  Object.freeze({
    id: 'emerald_matrix',
    bgImageMode: BG_IMAGE_MODES.NONE,
    bgDim: 50,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 84,
    colors: Object.freeze({
      bg: '#040d09',
      bgSecondary: '#081710',
      panel: '#0b2117',
      headerBg: '#030a07',
      border: '#2f6e50',
      text: '#e8fbf0',
      muted: '#9bc9b0',
      accentPrimary: '#34d399',
      accentSecondary: '#06b6d4',
      ok: '#4ade80',
      danger: '#f87171',
    }),
  }),
  Object.freeze({
    id: 'clean_light',
    bgImageMode: BG_IMAGE_MODES.NONE,
    bgDim: 20,
    bgBlur: 0,
    bgSize: 'cover',
    bgPosition: 'center',
    panelOpacity: 92,
    colors: Object.freeze({
      bg: '#edf1f7',
      bgSecondary: '#e2e8f0',
      panel: '#ffffff',
      headerBg: '#ffffff',
      border: '#94a3b8',
      text: '#0f172a',
      muted: '#475569',
      accentPrimary: '#0284c7',
      accentSecondary: '#4f46e5',
      ok: '#16a34a',
      danger: '#dc2626',
    }),
  }),
]);

export function sanitizeHex(value, fallback = '#000000') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (SHORT_HEX_RE.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex) {
  const clean = sanitizeHex(hex, '#000000');
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

export function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  const rounded = Math.round(clamped * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${rounded})`;
}

// W3C WCAG relative luminance (0 = pure black, 1 = pure white)
export function computeRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function computeContrastRatio(hexA, hexB) {
  const lumA = computeRelativeLuminance(hexA);
  const lumB = computeRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

// Choose dark or light foreground text to maximize contrast over primary accent buttons
export function pickReadableTextColor(bgHexA, bgHexB = bgHexA) {
  const darkText = '#08101c';
  const lightText = '#ffffff';
  const darkMin = Math.min(
    computeContrastRatio(darkText, bgHexA),
    computeContrastRatio(darkText, bgHexB)
  );
  const lightMin = Math.min(
    computeContrastRatio(lightText, bgHexA),
    computeContrastRatio(lightText, bgHexB)
  );
  return darkMin >= lightMin ? darkText : lightText;
}

export function sanitizeBgImage(value) {
  if (typeof value !== 'string') {
    return { ok: true, value: '' };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }
  if (trimmed.length > MAX_CUSTOM_IMAGE_BYTES) {
    return { ok: false, errorCode: 'IMAGE_TOO_LARGE', value: '' };
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, errorCode: 'INVALID_IMAGE_URL', value: '' };
    }
    const href = parsed.href;
    if (/["'()\\\r\n\t<>]/.test(href)) {
      return { ok: false, errorCode: 'INVALID_IMAGE_URL', value: '' };
    }
    return { ok: true, value: href };
  } catch {
    return { ok: false, errorCode: 'INVALID_IMAGE_URL', value: '' };
  }
}

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeTheme(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const presetMatch = THEME_PRESETS.find((p) => p.id === src.presetId);
  const presetId = presetMatch ? presetMatch.id : src.presetId === 'custom' ? 'custom' : 'site_default';

  const bgImageCheck = sanitizeBgImage(src.bgImage);
  const bgImage = bgImageCheck.ok ? bgImageCheck.value : '';

  let bgImageMode = Object.values(BG_IMAGE_MODES).includes(src.bgImageMode)
    ? src.bgImageMode
    : bgImage
      ? BG_IMAGE_MODES.CUSTOM
      : DEFAULT_THEME.bgImageMode;

  if (bgImageMode === BG_IMAGE_MODES.CUSTOM && !bgImage) {
    bgImageMode = BG_IMAGE_MODES.NONE;
  }

  const rawColors = src.colors && typeof src.colors === 'object' ? src.colors : {};
  const colors = {};
  for (const [key, defHex] of Object.entries(DEFAULT_THEME_COLORS)) {
    colors[key] = sanitizeHex(rawColors[key], defHex);
  }

  return {
    enabled: Boolean(src.enabled),
    presetId,
    bgImageMode,
    bgImage,
    bgDim: clampInt(src.bgDim, 0, 95, DEFAULT_THEME.bgDim),
    bgBlur: clampInt(src.bgBlur, 0, 24, DEFAULT_THEME.bgBlur),
    bgSize: BG_SIZE_OPTIONS.includes(src.bgSize) ? src.bgSize : DEFAULT_THEME.bgSize,
    bgPosition: BG_POSITION_OPTIONS.includes(src.bgPosition)
      ? src.bgPosition
      : DEFAULT_THEME.bgPosition,
    panelOpacity: clampInt(src.panelOpacity, 20, 100, DEFAULT_THEME.panelOpacity),
    colors,
  };
}

export function validateThemePatch(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errorCode: 'INVALID_THEME_PAYLOAD' };
  }
  if ('bgImage' in raw && raw.bgImage) {
    const check = sanitizeBgImage(raw.bgImage);
    if (!check.ok) {
      return { ok: false, errorCode: check.errorCode };
    }
  }
  return { ok: true, theme: normalizeTheme(raw) };
}

export function isLightColor(hex) {
  return computeRelativeLuminance(hex) > 0.42;
}

export function buildThemeCss(rawTheme) {
  const theme = normalizeTheme(rawTheme);
  if (!theme.enabled) {
    return '';
  }

  const c = theme.colors;
  const lightScheme = isLightColor(c.bg);
  const scheme = lightScheme ? 'light' : 'dark';
  const panelAlpha = theme.panelOpacity / 100;
  const panelRgba = hexToRgba(c.panel, panelAlpha);
  const lineAlpha = lightScheme ? 0.34 : 0.28;
  const lineRgba = hexToRgba(c.border, lineAlpha);
  const headerAlpha = lightScheme ? 0.92 : 0.94;
  const headerRgba = hexToRgba(c.headerBg, headerAlpha);
  const trayAlpha = Math.max(panelAlpha, 0.94);
  const trayRgba = hexToRgba(c.panel, trayAlpha);
  const softAccentBg = hexToRgba(c.accentPrimary, 0.14);
  const inputBg = lightScheme ? hexToRgba('#0f172a', 0.05) : hexToRgba('#000000', 0.34);
  const btnText = pickReadableTextColor(c.accentPrimary, c.accentSecondary);
  const dangerText = pickReadableTextColor(c.danger, c.danger);
  const okText = pickReadableTextColor(c.ok, c.ok);
  const gradient = `linear-gradient(90deg, ${c.accentSecondary}, ${c.accentPrimary})`;

  const dimTop = hexToRgba(c.bg, theme.bgDim / 100);
  const dimBot = hexToRgba(c.bg, Math.min(0.98, (theme.bgDim + 10) / 100));

  let backdropBg;
  if (theme.bgImageMode === BG_IMAGE_MODES.CUSTOM && theme.bgImage) {
    backdropBg = `linear-gradient(${dimTop}, ${dimBot}), url("${theme.bgImage}") ${theme.bgPosition} / ${theme.bgSize} no-repeat, ${c.bg}`;
  } else if (theme.bgImageMode === BG_IMAGE_MODES.SITE) {
    const pos = theme.bgPosition === 'center' ? 'center 56px' : theme.bgPosition;
    backdropBg = `linear-gradient(${dimTop}, ${dimBot}), url('/winter-bg.webp') ${pos} / ${theme.bgSize} no-repeat, ${c.bg}`;
  } else {
    const glowPrimary = hexToRgba(c.accentPrimary, lightScheme ? 0.12 : 0.14);
    const glowSecondary = hexToRgba(c.accentSecondary, lightScheme ? 0.12 : 0.14);
    backdropBg = `radial-gradient(900px 520px at 14% 8%, ${glowPrimary}, transparent 65%), radial-gradient(820px 480px at 88% 12%, ${glowSecondary}, transparent 68%), ${c.bg}`;
  }

  const hasBlur = theme.bgBlur > 0 && theme.bgImageMode !== BG_IMAGE_MODES.NONE;
  const blurRule = hasBlur
    ? `filter: blur(${theme.bgBlur}px); inset: -${Math.max(16, theme.bgBlur * 2)}px;`
    : `filter: none; inset: 0;`;

  return `
html.dg-theme-active,
html.dg-theme-active.winter {
  color-scheme: ${scheme};
  --bg: ${c.bg};
  --bg2: ${c.bgSecondary};
  --panel: ${panelRgba};
  --panel-solid: ${c.panel};
  --line: ${lineRgba};
  --text: ${c.text};
  --muted: ${c.muted};
  --cyan: ${c.accentPrimary};
  --purple: ${c.accentSecondary};
  --gold: ${c.accentPrimary};
  --ice: ${gradient};
  --ok: ${c.ok};
  --danger: ${c.danger};
  --dg-input-bg: ${inputBg};
  --dg-soft-accent: ${softAccentBg};
}

html.dg-theme-active body {
  background: ${c.bg};
  color: ${c.text};
  accent-color: ${c.accentPrimary};
}

html.dg-theme-active .backdrop,
html.dg-theme-active.winter .backdrop {
  background: ${backdropBg};
  ${blurRule}
}

html.dg-theme-active header.top,
html.dg-theme-active.winter header.top {
  background: ${headerRgba};
  border-bottom-color: ${lineRgba};
}

html.dg-theme-active .trade-tray,
html.dg-theme-active.winter .trade-tray {
  background: ${trayRgba};
  border-color: ${lineRgba};
}

html.dg-theme-active :is(input, select, textarea):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]) {
  background-color: ${inputBg};
  color: ${c.text};
  border-color: ${lineRgba};
}

html.dg-theme-active :is(input, select, textarea):focus,
html.dg-theme-active.winter :is(input, select, textarea):focus {
  border-color: ${c.accentPrimary};
}

html.dg-theme-active :is(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: 2px solid ${c.accentPrimary};
  outline-offset: 2px;
}

html.dg-theme-active nav.main a[aria-current="page"]:not(.dg-ext-nav-link) {
  color: ${c.accentPrimary};
  background: ${softAccentBg};
  box-shadow: inset 0 -2px 0 ${c.accentPrimary};
}

html.dg-theme-active .logo b,
html.dg-theme-active.winter .logo b,
html.dg-theme-active .auth-logo b,
html.dg-theme-active.winter .auth-logo b {
  background: ${gradient};
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

html.dg-theme-active .btn.primary,
html.dg-theme-active.winter .btn.primary {
  background: ${gradient};
  color: ${btnText};
  border-color: transparent;
}

html.dg-theme-active .btn.primary:hover:not(:disabled),
html.dg-theme-active.winter .btn.primary:hover:not(:disabled) {
  background: ${gradient};
  color: ${btnText};
  filter: brightness(1.08);
}

html.dg-theme-active .bar i,
html.dg-theme-active.winter .bar i,
html.dg-theme-active .badge-bar i,
html.dg-theme-active.winter .badge-bar i {
  background: ${gradient};
}

html.dg-theme-active .dm-btn,
html.dg-theme-active.winter .dm-btn,
html.dg-theme-active .pick-badge,
html.dg-theme-active .copies-chip,
html.dg-theme-active .role-badge.owner {
  background: ${gradient};
  color: ${btnText};
}

html.dg-theme-active .dm-msg.mine p,
html.dg-theme-active.winter .dm-msg.mine p {
  background: ${gradient};
  color: ${btnText};
}

html.dg-theme-active .pill-ok {
  color: ${okText};
}

html.dg-theme-active .btn.danger:hover:not(:disabled) {
  color: ${dangerText};
}

@media (forced-colors: active) {
  html.dg-theme-active .backdrop,
  html.dg-theme-active.winter .backdrop {
    background: Canvas;
    filter: none;
  }
  html.dg-theme-active .btn.primary,
  html.dg-theme-active.winter .btn.primary {
    background: Highlight;
    color: HighlightText;
    border: 1px solid ButtonText;
  }
}
`.trim();
}