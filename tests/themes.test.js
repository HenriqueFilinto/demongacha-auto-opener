import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BG_IMAGE_MODES,
  buildThemeCss,
  computeContrastRatio,
  DEFAULT_THEME,
  MAX_CUSTOM_IMAGE_BYTES,
  normalizeTheme,
  pickReadableTextColor,
  sanitizeBgImage,
  sanitizeHex,
  THEME_PRESETS,
  validateThemePatch,
} from '../src/core/themes.js';

test('sanitizeHex normalizes 3-char and 6-char hex values safely', () => {
  assert.equal(sanitizeHex('#AbC', '#000000'), '#aabbcc');
  assert.equal(sanitizeHex(' #12Ef34 ', '#000000'), '#12ef34');
  assert.equal(sanitizeHex('red; color: blue', '#112233'), '#112233');
  assert.equal(sanitizeHex(null, '#112233'), '#112233');
});

test('all built-in presets maintain accessible >= 4.5:1 main text contrast', () => {
  for (const preset of THEME_PRESETS) {
    const ratioOnBg = computeContrastRatio(preset.colors.text, preset.colors.bg);
    const ratioOnPanel = computeContrastRatio(preset.colors.text, preset.colors.panel);
    assert.ok(
      ratioOnBg >= 4.5,
      `Preset ${preset.id} text-on-bg contrast too low: ${ratioOnBg.toFixed(2)}`
    );
    assert.ok(
      ratioOnPanel >= 4.5,
      `Preset ${preset.id} text-on-panel contrast too low: ${ratioOnPanel.toFixed(2)}`
    );
  }
});

test('pickReadableTextColor switches between dark and white foreground by luminance', () => {
  assert.equal(pickReadableTextColor('#fbbf24', '#f87171'), '#08101c');
  assert.equal(pickReadableTextColor('#4f46e5', '#0284c7'), '#ffffff');
});

test('sanitizeBgImage rejects insecure schemes and CSS injection payloads', () => {
  assert.deepEqual(sanitizeBgImage('https://cdn.example.com/bg.webp?v=1'), {
    ok: true,
    value: 'https://cdn.example.com/bg.webp?v=1',
  });

  assert.equal(
    sanitizeBgImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ').ok,
    true
  );

  // Reject insecure schemes and injection attempts
  assert.equal(sanitizeBgImage('http://example.com/bg.png').errorCode, 'INVALID_IMAGE_URL');
  assert.equal(sanitizeBgImage('javascript:alert(1)').errorCode, 'INVALID_IMAGE_URL');
  assert.equal(
    sanitizeBgImage('https://example.com/x.png");body{display:none}').errorCode,
    'INVALID_IMAGE_URL'
  );
  assert.equal(sanitizeBgImage('data:text/html;base64,PHNjcmlwdD4=').errorCode, 'INVALID_IMAGE_URL');

  const oversized = 'data:image/png;base64,' + 'A'.repeat(MAX_CUSTOM_IMAGE_BYTES + 10);
  assert.equal(sanitizeBgImage(oversized).errorCode, 'IMAGE_TOO_LARGE');
});

test('normalizeTheme clamps numeric ranges and ignores invalid enum values', () => {
  const normalized = normalizeTheme({
    enabled: true,
    presetId: 'unknown_preset',
    bgImageMode: 'invalid_mode',
    bgDim: 999,
    bgBlur: -5,
    panelOpacity: 5,
    bgSize: 'stretch',
    bgPosition: 'diagonal',
    colors: {
      bg: '#ABC',
      accentPrimary: 'expression(alert(1))',
    },
  });

  assert.equal(normalized.enabled, true);
  assert.equal(normalized.presetId, 'site_default');
  assert.equal(normalized.bgImageMode, DEFAULT_THEME.bgImageMode);
  assert.equal(normalized.bgDim, 95);
  assert.equal(normalized.bgBlur, 0);
  assert.equal(normalized.panelOpacity, 20);
  assert.equal(normalized.bgSize, 'cover');
  assert.equal(normalized.bgPosition, 'center');
  assert.equal(normalized.colors.bg, '#aabbcc');
  assert.equal(normalized.colors.accentPrimary, DEFAULT_THEME.colors.accentPrimary);
});

test('buildThemeCss returns empty CSS when disabled and overrides html.winter when enabled', () => {
  assert.equal(buildThemeCss({ ...DEFAULT_THEME, enabled: false }), '');

  const customCss = buildThemeCss({
    enabled: true,
    presetId: 'crimson_abyss',
    bgImageMode: BG_IMAGE_MODES.CUSTOM,
    bgImage: 'https://images.example.com/crimson-bg.webp',
    bgDim: 60,
    bgBlur: 8,
    bgSize: 'cover',
    bgPosition: 'top',
    panelOpacity: 85,
    colors: {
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
    },
  });

  assert.match(customCss, /html\.dg-theme-active,\s*html\.dg-theme-active\.winter/);
  assert.match(customCss, /color-scheme: dark;/);
  assert.match(customCss, /url\("https:\/\/images\.example\.com\/crimson-bg\.webp"\) top \/ cover no-repeat/);
  assert.match(customCss, /filter: blur\(8px\);/);
  assert.match(customCss, /--cyan: #ff4d5e;/);
  assert.match(customCss, /--purple: #fb923c;/);
  assert.doesNotMatch(customCss, /\/winter-bg\.webp/);
  // Must not interfere with pack-open visibility rules
  assert.doesNotMatch(customCss, /display:\s*block/);
});

test('buildThemeCss emits light color-scheme and removes site wallpaper when bgImageMode is none', () => {
  const lightPreset = THEME_PRESETS.find((p) => p.id === 'clean_light');
  const css = buildThemeCss({
    ...lightPreset,
    enabled: true,
  });

  assert.match(css, /color-scheme: light;/);
  assert.match(css, /radial-gradient/);
  assert.doesNotMatch(css, /\/winter-bg\.webp/);
});

test('validateThemePatch blocks malformed bgImage URLs while normalizing valid themes', () => {
  const bad = validateThemePatch({ enabled: true, bgImage: 'http://insecure.local/img.png' });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorCode, 'INVALID_IMAGE_URL');

  const good = validateThemePatch({
    enabled: true,
    bgImageMode: BG_IMAGE_MODES.SITE,
    colors: { accentPrimary: '#34d399' },
  });
  assert.equal(good.ok, true);
  assert.equal(good.theme.colors.accentPrimary, '#34d399');
});