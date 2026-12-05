(() => {
  if (globalThis.__DG_THEME_UI__) {
    return;
  }

  const THEME_HASH = '#/ext-themes';
  const EXT_NAV_ID = 'dgExtNavLink';
  const NAV_LINK_ID = 'dgThemeNavLink';
  const UI_STYLE_ID = 'dg-theme-ui-styles';
  const SITE_STYLE_ID = 'dg-site-theme-css';
  const VIEW_ID = 'dgThemeStudioView';
  const ROOT_CLASS = 'dg-theme-active';

  const MAX_DATA_URL_LEN = 2_550_000;
  const RESIZE_THRESHOLD_BYTES = 1_200_000;

  const COLOR_FIELDS = [
    'bg',
    'bgSecondary',
    'panel',
    'headerBg',
    'border',
    'text',
    'muted',
    'accentPrimary',
    'accentSecondary',
    'ok',
    'danger',
  ];

  const FALLBACK_STRINGS = {
    en: {
      localeTag: 'en-US',
      themesTab: 'Themes',
      themesTabTitle: 'Customize background wallpaper and site colors',
      themesPageTitle: 'Themes · Extreme Demon Gacha',
      themesPageHeading: 'Themes & Visuals',
      backHome: 'Home',
      themesSubhead: 'Customize the background image and default site colors locally on demongacha.com.',
      themesEnabledLabel: 'Enable custom site theme',
      themesEnabledHint: 'Turn off anytime to restore DemonGacha original colors while keeping your saved preset.',
      themesPresetsTitle: 'Quick Presets',
      themesPresetsSub: 'Load a curated palette with 1 click and fine-tune anything below.',
      themesPresetNames: {
        site_default: 'DemonGacha Winter',
        classic_amber: 'Classic Demon Gold',
        crimson_abyss: 'Crimson Abyss',
        cyber_violet: 'Cyber Violet',
        emerald_matrix: 'Emerald Matrix',
        clean_light: 'Minimal Daylight',
      },
      themesWallpaperTitle: 'Background Wallpaper',
      themesWallpaperSub: 'Keep the default background, upload an image from your PC, paste an HTTPS image URL, or use a solid color.',
      themesBgModeLabel: 'Background source',
      themesBgModeSite: 'Site default wallpaper',
      themesBgModeCustom: 'Custom image (upload or URL)',
      themesBgModeNone: 'Solid color / gradient only',
      themesBgUploadLabel: 'Upload image file',
      themesBgUploadBtn: 'Choose image',
      themesBgUploadHint: 'PNG, JPG, WebP, GIF, or AVIF. Oversized photos are auto-optimized to fit extension storage.',
      themesBgUrlLabel: 'Or HTTPS image URL',
      themesBgUrlPlaceholder: 'https://example.com/wallpaper.webp',
      themesBgUrlApply: 'Use URL',
      themesBgClearBtn: 'Clear custom image',
      themesBgDimLabel: 'Dark/tint overlay',
      themesBgBlurLabel: 'Backdrop blur',
      themesBgSizeLabel: 'Image fit',
      themesBgSizeCover: 'Cover (fill screen)',
      themesBgSizeContain: 'Contain (fit whole image)',
      themesBgSizeAuto: 'Original size',
      themesBgPosLabel: 'Image alignment',
      themesBgPosCenter: 'Center',
      themesBgPosTop: 'Top',
      themesBgPosBottom: 'Bottom',
      themesBgPosLeft: 'Left',
      themesBgPosRight: 'Right',
      themesBgPreviewEmpty: 'No custom image selected.',
      themesBgPreviewSite: 'Using demongacha.com default wallpaper (/winter-bg.webp).',
      themesColorsTitle: 'Site Color Palette',
      themesColorsSub: 'Overrides base background, panels, headers, borders, text, and primary gradients across all pages.',
      themesPanelOpacityLabel: 'Panel surface opacity',
      themesColorLabels: {
        bg: 'Page background',
        bgSecondary: 'Secondary dark tone',
        panel: 'Cards & panels',
        headerBg: 'Top navbar',
        border: 'Borders & dividers',
        text: 'Main text',
        muted: 'Secondary text',
        accentPrimary: 'Primary accent (links, bar, active)',
        accentSecondary: 'Secondary accent (gradient start)',
        ok: 'Success tone',
        danger: 'Danger / error tone',
      },
      themesSaveBtn: 'Save Theme',
      themesRevertBtn: 'Discard Preview',
      themesResetBtn: 'Reset to Site Default',
      themesUnsavedBadge: 'Live preview (unsaved)',
      themesSavedBadge: 'Active & Saved',
      themesOffBadge: 'Original Site Theme',
      themesMsgSaved: 'Custom theme saved and applied.',
      themesMsgReset: 'Restored original DemonGacha theme.',
      themesMsgReverted: 'Reverted unsaved preview changes.',
      themesMsgPresetLoaded: 'Loaded "{name}" preview — click Save Theme to keep it.',
      themesMsgImageReady: 'Wallpaper ready for preview ({size}). Click Save Theme to keep it.',
      themesErrInvalidImageUrl: 'Enter a valid https:// image URL without quotes or invalid characters.',
      themesErrImageTooLarge: 'Image exceeds the 2.5 MB storage limit even after compression. Try a smaller file or HTTPS URL.',
      themesErrImageRead: 'Could not read that image file. Please try PNG, JPG, or WebP.',
      themesErrInvalidTheme: 'Invalid theme configuration.',
    },
    pt: {
      localeTag: 'pt-BR',
      themesTab: 'Temas',
      themesTabTitle: 'Personalizar imagem de fundo e cores padrão do site',
      themesPageTitle: 'Temas · Extreme Demon Gacha',
      themesPageHeading: 'Temas & Visual',
      backHome: 'Início',
    },
  };

  let currentLang = 'en';
  let stringsCache = null;
  let savedTheme = null;
  let savedCss = '';
  let draftTheme = null;
  let presetsCache = [];
  let dirty = false;
  let statusNotice = null;
  let isSaving = false;
  let previewSeq = 0;
  let previewTimer = null;

  let headerObserver = null;
  let routeObserver = null;
  let observedMain = null;
  let mainObserver = null;
  let viewInstance = null;

  function str(key, vars) {
    const base = FALLBACK_STRINGS[currentLang === 'pt' ? 'pt' : 'en'];
    const raw =
      (stringsCache && stringsCache[key]) ??
      base[key] ??
      FALLBACK_STRINGS.en[key] ??
      key;
    if (!vars || typeof raw !== 'string') return raw;
    return raw.replace(/\{(\w+)\}/g, (_, k) =>
      vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
    );
  }

  function dictObj(key) {
    return (
      (stringsCache && stringsCache[key]) ||
      FALLBACK_STRINGS[currentLang === 'pt' ? 'pt' : 'en'][key] ||
      FALLBACK_STRINGS.en[key] ||
      {}
    );
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null) continue;
      if (key === 'className') node.className = val;
      else if (key === 'textContent') node.textContent = val;
      else if (key === 'dataset' && typeof val === 'object') {
        Object.assign(node.dataset, val);
      } else if (key in node && key !== 'list' && key !== 'type') {
        node[key] = val;
      } else {
        node.setAttribute(key, String(val));
      }
    }
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child !== null && child !== undefined) {
        node.append(child);
      }
    }
    return node;
  }

  function cloneTheme(theme) {
    if (!theme) return null;
    return {
      ...theme,
      colors: { ...(theme.colors || {}) },
    };
  }

  function isThemeRoute() {
    const hash = location.hash || '';
    return (
      hash === THEME_HASH ||
      hash.startsWith(`${THEME_HASH}?`) ||
      hash.startsWith(`${THEME_HASH}/`)
    );
  }

  async function sendSw(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (err) {
      return { ok: false, message: err?.message || 'Extension communication error.' };
    }
  }

  // ---------- Live Site CSS Application ----------

  function applySiteThemeCss(enabled, cssText) {
    let styleEl = document.getElementById(SITE_STYLE_ID);
    const active = Boolean(enabled && cssText);
    if (active) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = SITE_STYLE_ID;
        (document.head || document.documentElement).appendChild(styleEl);
      }
      if (styleEl.textContent !== cssText) {
        styleEl.textContent = cssText;
      }
      document.documentElement.classList.add(ROOT_CLASS);
    } else {
      document.documentElement.classList.remove(ROOT_CLASS);
      if (styleEl && styleEl.textContent !== '') {
        styleEl.textContent = '';
      }
    }
  }

  function schedulePreview(nextDraft) {
    if (previewTimer) {
      clearTimeout(previewTimer);
    }
    const seq = ++previewSeq;
    previewTimer = setTimeout(async () => {
      const res = await sendSw({ type: 'PREVIEW_THEME', theme: nextDraft });
      if (seq !== previewSeq) return;
      if (res?.ok) {
        applySiteThemeCss(res.theme?.enabled, res.css || '');
      }
    }, 45);
  }

  // ---------- UI Styles (inherits site tokens) ----------

  function ensureUiStyles() {
    if (document.getElementById(UI_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = UI_STYLE_ID;
    style.textContent = `
      nav.main a.dg-theme-nav-link {
        color: var(--cyan, #7dd3fc);
        font-weight: 700;
      }

      nav.main a.dg-theme-nav-link:hover {
        color: var(--cyan, #7dd3fc);
        background: rgba(125, 211, 252, 0.14);
      }

      nav.main a.dg-theme-nav-link[aria-current="page"] {
        color: var(--cyan, #7dd3fc);
        background: rgba(125, 211, 252, 0.14);
        box-shadow: inset 0 -2px 0 var(--cyan, #7dd3fc);
      }

      .dg-theme-wrap {
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .dg-theme-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .dg-theme-title-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .dg-theme-title-row h1 {
        margin: 0;
        font-size: 1.55rem;
        letter-spacing: -0.02em;
      }

      .dg-theme-sub {
        margin: 4px 0 0;
        color: var(--muted, #9fb0cf);
        font-size: 0.9rem;
      }

      .dg-theme-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 11px;
        border-radius: 999px;
        font-size: 0.78rem;
        font-weight: 700;
        border: 1px solid var(--line, rgba(255,255,255,0.14));
        background: var(--panel-solid, #0f1a2f);
        color: var(--text, #e8f0ff);
      }

      .dg-theme-badge.is-dirty {
        border-color: var(--gold, #fbbf24);
        color: var(--gold, #fbbf24);
      }

      .dg-theme-badge.is-on {
        border-color: var(--ok, #4ade80);
        color: var(--ok, #4ade80);
      }

      .dg-theme-notice {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 14px;
        border-radius: 10px;
        border: 1px solid var(--line, rgba(255,255,255,0.12));
        background: var(--panel-solid, #0f1a2f);
        font-size: 0.88rem;
      }

      .dg-theme-notice[hidden] {
        display: none;
      }

      .dg-theme-notice.is-ok {
        border-color: var(--ok, #4ade80);
      }

      .dg-theme-notice.is-err {
        border-color: var(--danger, #f87171);
      }

      .dg-theme-card {
        background: var(--panel, rgba(15, 26, 47, 0.78));
        border: 1px solid var(--line, rgba(147, 197, 253, 0.14));
        border-radius: 14px;
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
        margin: 0;
      }

      .dg-theme-card > legend {
        padding: 0 8px;
        font-weight: 700;
        font-size: 1rem;
        color: var(--text, #e8f0ff);
      }

      .dg-theme-card-sub {
        margin: 0;
        font-size: 0.84rem;
        color: var(--muted, #9fb0cf);
      }

      .dg-theme-toggle-row {
        display: flex;
        align-items: center;
        gap: 12px;
        cursor: pointer;
        font-weight: 600;
        font-size: 0.96rem;
      }

      .dg-theme-toggle-row input[type="checkbox"] {
        width: 20px;
        height: 20px;
        flex: 0 0 auto;
        cursor: pointer;
      }

      .dg-presets-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
        gap: 10px;
      }

      .dg-preset-btn {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
        padding: 12px;
        min-height: 68px;
        border-radius: 11px;
        border: 1px solid var(--line, rgba(255,255,255,0.12));
        background: var(--bg2, #0b1324);
        color: var(--text, #e8f0ff);
        font: inherit;
        cursor: pointer;
        text-align: left;
        transition: border-color 140ms ease, transform 140ms ease;
      }

      .dg-preset-btn:hover {
        border-color: var(--cyan, #7dd3fc);
        transform: translateY(-1px);
      }

      .dg-preset-btn[aria-pressed="true"] {
        border-color: var(--cyan, #7dd3fc);
        box-shadow: 0 0 0 1px var(--cyan, #7dd3fc);
      }

      .dg-preset-swatches {
        display: inline-flex;
        gap: 5px;
        align-items: center;
      }

      .dg-preset-dot {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        border: 1px solid rgba(255,255,255,0.28);
        forced-color-adjust: none;
      }

      .dg-preset-name {
        font-weight: 700;
        font-size: 0.86rem;
      }

      .dg-radio-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px 18px;
      }

      .dg-radio-opt {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 40px;
        cursor: pointer;
        font-size: 0.9rem;
      }

      .dg-radio-opt input[type="radio"] {
        width: 18px;
        height: 18px;
        margin: 0;
        cursor: pointer;
      }

      .dg-bg-grid {
        display: grid;
        grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }

      @media (max-width: 760px) {
        .dg-bg-grid {
          grid-template-columns: 1fr;
        }
      }

      .dg-bg-preview {
        aspect-ratio: 16 / 9;
        width: 100%;
        border-radius: 10px;
        border: 1px solid var(--line, rgba(255,255,255,0.14));
        background: var(--bg2, #0b1324);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px;
        text-align: center;
        color: var(--muted, #9fb0cf);
        font-size: 0.8rem;
        overflow: hidden;
        background-size: cover;
        background-position: center;
        background-repeat: no-repeat;
      }

      .dg-bg-controls {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .dg-field-col {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .dg-field-col > label {
        font-size: 0.84rem;
        font-weight: 600;
        color: var(--muted, #9fb0cf);
      }

      .dg-inline-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: center;
      }

      .dg-url-input {
        flex: 1 1 240px;
        min-height: 42px;
        padding: 8px 12px;
        border-radius: 9px;
        border: 1px solid var(--line, rgba(255,255,255,0.16));
        background: var(--bg2, #0b1324);
        color: var(--text, #e8f0ff);
        font: inherit;
        font-size: 0.9rem;
      }

      .dg-sliders-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 14px;
      }

      .dg-slider-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 0.84rem;
        font-weight: 600;
        color: var(--muted, #9fb0cf);
      }

      .dg-slider-head output {
        color: var(--text, #e8f0ff);
        font-variant-numeric: tabular-nums;
      }

      .dg-colors-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
        gap: 12px;
      }

      .dg-color-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--bg2, #0b1324);
        border: 1px solid var(--line, rgba(255,255,255,0.1));
      }

      .dg-color-item > label {
        font-size: 0.82rem;
        font-weight: 600;
        color: var(--muted, #9fb0cf);
      }

      .dg-color-inputs {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .dg-color-picker {
        width: 44px;
        height: 38px;
        padding: 2px;
        border-radius: 8px;
        border: 1px solid var(--line, rgba(255,255,255,0.22));
        background: transparent;
        cursor: pointer;
        flex: 0 0 auto;
        forced-color-adjust: none;
      }

      .dg-color-hex {
        flex: 1 1 auto;
        min-width: 0;
        min-height: 38px;
        padding: 6px 10px;
        border-radius: 8px;
        border: 1px solid var(--line, rgba(255,255,255,0.14));
        background: rgba(0,0,0,0.22);
        color: var(--text, #e8f0ff);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 0.88rem;
        text-transform: lowercase;
      }

      .dg-actions-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 14px 18px;
        border-radius: 14px;
        background: var(--panel, rgba(15, 26, 47, 0.88));
        border: 1px solid var(--line, rgba(147, 197, 253, 0.16));
      }

      .dg-visually-hidden {
        position: absolute;
        clip-path: inset(50%);
        overflow: hidden;
        width: 1px;
        height: 1px;
        margin: -1px;
        padding: 0;
        border: 0;
        white-space: nowrap;
      }

      .dg-hint {
        margin: 0;
        font-size: 0.78rem;
        color: var(--muted, #9fb0cf);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------- Image Upload & Compression ----------

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('READ_FAIL'));
      reader.readAsDataURL(file);
    });
  }

  function loadImageFromDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('IMG_DECODE_FAIL'));
      img.src = dataUrl;
    });
  }

  async function processWallpaperFile(file) {
    if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
      return { ok: false, errorKey: 'themesErrImageRead' };
    }

    let dataUrl;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch {
      return { ok: false, errorKey: 'themesErrImageRead' };
    }

    // Keep animated GIFs or already compact images untouched if within storage budget
    if (file.type === 'image/gif' || dataUrl.length <= RESIZE_THRESHOLD_BYTES) {
      if (dataUrl.length > MAX_DATA_URL_LEN) {
        return { ok: false, errorKey: 'themesErrImageTooLarge' };
      }
      return { ok: true, dataUrl, approxBytes: dataUrl.length };
    }

    // Downscale oversized static images so they fit comfortably in chrome.storage.local
    let img;
    try {
      img = await loadImageFromDataUrl(dataUrl);
    } catch {
      return { ok: false, errorKey: 'themesErrImageRead' };
    }

    const attempts = [
      { maxDim: 1920, mime: 'image/webp', quality: 0.86 },
      { maxDim: 1600, mime: 'image/webp', quality: 0.78 },
      { maxDim: 1280, mime: 'image/jpeg', quality: 0.76 },
    ];

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, width, height);
      const encoded = canvas.toDataURL(attempt.mime, attempt.quality);
      if (encoded && encoded.length <= MAX_DATA_URL_LEN) {
        return { ok: true, dataUrl: encoded, approxBytes: encoded.length };
      }
    }

    return { ok: false, errorKey: 'themesErrImageTooLarge' };
  }

  // ---------- Nav Link Injection (directly beside #dgExtNavLink) ----------

  function closeMobileDrawerIfOpen() {
    const nav = document.getElementById('nav');
    if (nav?.classList.contains('open')) {
      nav.classList.remove('open');
      document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
      document.querySelector('.backdrop')?.classList.remove('open');
    }
  }

  function syncNavLink() {
    ensureUiStyles();
    const header = document.getElementById('header');
    if (header && !headerObserver) {
      headerObserver = new MutationObserver(() => syncNavLink());
      headerObserver.observe(header, { childList: true, subtree: true });
    }
    const nav = document.getElementById('nav');
    if (!nav) return;

    const label = str('themesTab');
    const title = str('themesTabTitle');
    const extLink = document.getElementById(EXT_NAV_ID);

    let link = document.getElementById(NAV_LINK_ID);
    if (!link) {
      link = el('a', {
        id: NAV_LINK_ID,
        className: 'dg-theme-nav-link',
        href: THEME_HASH,
        textContent: label,
        title,
      });
      link.addEventListener('click', (e) => {
        closeMobileDrawerIfOpen();
        if (location.hash === THEME_HASH) {
          e.preventDefault();
          ensureViewMounted();
        }
      });
      if (extLink && extLink.parentElement === nav) {
        extLink.insertAdjacentElement('afterend', link);
      } else {
        nav.append(link);
      }
    } else {
      if (link.textContent !== label) link.textContent = label;
      if (link.title !== title) link.title = title;
      if (extLink && extLink.parentElement === nav && extLink.nextElementSibling !== link) {
        extLink.insertAdjacentElement('afterend', link);
      }
    }

    const active = isThemeRoute();
    if (active) {
      for (const a of nav.querySelectorAll('a[aria-current="page"]')) {
        if (a !== link) a.removeAttribute('aria-current');
      }
      if (link.getAttribute('aria-current') !== 'page') {
        link.setAttribute('aria-current', 'page');
      }
    } else if (link.hasAttribute('aria-current')) {
      link.removeAttribute('aria-current');
    }
  }

  // ---------- Themes View Builder ----------

  function buildThemesView() {
    const view = el('section', {
      id: VIEW_ID,
      className: 'dg-theme-wrap',
    });

    const heading = el('h1', { id: 'dgThemeHeading', textContent: str('themesPageHeading') });
    const statusPill = el('span', { className: 'dg-theme-badge' });
    const subhead = el('p', { className: 'dg-theme-sub', textContent: str('themesSubhead') });
    const homeLink = el('a', { className: 'btn', href: '#/', textContent: str('backHome') });

    const headerRow = el('div', { className: 'dg-theme-head' }, [
      el('div', {}, [
        el('div', { className: 'dg-theme-title-row' }, [heading, statusPill]),
        subhead,
      ]),
      homeLink,
    ]);

    const noticeBox = el('div', {
      className: 'dg-theme-notice',
      role: 'status',
      'aria-live': 'polite',
      hidden: true,
    });

    const form = el('form', {
      className: 'dg-theme-wrap',
      'aria-labelledby': 'dgThemeHeading',
      noValidate: true,
    });

    // 1. Enable toggle
    const enableCheck = el('input', {
      type: 'checkbox',
      id: 'dgThemeEnabled',
      name: 'enabled',
    });
    const enableLabel = el('label', { className: 'dg-theme-toggle-row', htmlFor: 'dgThemeEnabled' }, [
      enableCheck,
      el('span', { id: 'dgThemeEnabledText', textContent: str('themesEnabledLabel') }),
    ]);
    const enableHint = el('p', { className: 'dg-hint', textContent: str('themesEnabledHint') });
    const toggleCard = el('div', { className: 'dg-theme-card' }, [enableLabel, enableHint]);

    // 2. Quick Presets
    const presetsLegend = el('legend', { textContent: str('themesPresetsTitle') });
    const presetsSub = el('p', { className: 'dg-theme-card-sub', textContent: str('themesPresetsSub') });
    const presetsGrid = el('div', { className: 'dg-presets-grid' });
    const presetsFieldset = el('fieldset', { className: 'dg-theme-card' }, [
      presetsLegend,
      presetsSub,
      presetsGrid,
    ]);

    // 3. Background Wallpaper
    const wpLegend = el('legend', { textContent: str('themesWallpaperTitle') });
    const wpSub = el('p', { className: 'dg-theme-card-sub', textContent: str('themesWallpaperSub') });

    const bgModeRadios = {};
    const bgModeSpans = {};
    const bgModeGroup = el('div', { className: 'dg-radio-row', role: 'radiogroup', 'aria-label': str('themesBgModeLabel') });
    for (const [mode, labelKey] of [
      ['site', 'themesBgModeSite'],
      ['custom', 'themesBgModeCustom'],
      ['none', 'themesBgModeNone'],
    ]) {
      const radioId = `dgBgMode_${mode}`;
      const radio = el('input', {
        type: 'radio',
        id: radioId,
        name: 'bgImageMode',
        value: mode,
      });
      const labelSpan = el('span', { textContent: str(labelKey) });
      bgModeRadios[mode] = radio;
      bgModeSpans[mode] = { key: labelKey, node: labelSpan };
      bgModeGroup.append(
        el('label', { className: 'dg-radio-opt', htmlFor: radioId }, [radio, labelSpan])
      );
    }

    const bgPreview = el('div', { className: 'dg-bg-preview' });
    const fileInput = el('input', {
      type: 'file',
      id: 'dgThemeBgFile',
      name: 'bgImageFile',
      className: 'dg-visually-hidden',
      accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    });
    const uploadLabel = el('label', { textContent: str('themesBgUploadLabel'), htmlFor: 'dgThemeBgFile' });
    const uploadBtn = el('button', {
      type: 'button',
      className: 'btn',
      textContent: str('themesBgUploadBtn'),
    });
    const clearImgBtn = el('button', {
      type: 'button',
      className: 'btn',
      textContent: str('themesBgClearBtn'),
    });
    const uploadHint = el('p', {
      id: 'dgThemeUploadHint',
      className: 'dg-hint',
      textContent: str('themesBgUploadHint'),
    });

    const urlLabel = el('label', { textContent: str('themesBgUrlLabel'), htmlFor: 'dgThemeBgUrl' });
    const urlInput = el('input', {
      type: 'url',
      id: 'dgThemeBgUrl',
      name: 'bgImageUrl',
      className: 'dg-url-input',
      placeholder: str('themesBgUrlPlaceholder'),
      autocomplete: 'url',
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: false,
    });
    const applyUrlBtn = el('button', {
      type: 'button',
      className: 'btn',
      textContent: str('themesBgUrlApply'),
    });

    const bgControls = el('div', { className: 'dg-bg-controls' }, [
      el('div', { className: 'dg-field-col' }, [
        uploadLabel,
        el('div', { className: 'dg-inline-row' }, [fileInput, uploadBtn, clearImgBtn]),
        uploadHint,
      ]),
      el('div', { className: 'dg-field-col' }, [
        urlLabel,
        el('div', { className: 'dg-inline-row' }, [urlInput, applyUrlBtn]),
      ]),
    ]);

    const bgGrid = el('div', { className: 'dg-bg-grid' }, [bgPreview, bgControls]);

    const dimLabel = el('label', { htmlFor: 'dgBgDim', textContent: str('themesBgDimLabel') });
    const dimRange = el('input', { type: 'range', id: 'dgBgDim', name: 'bgDim', min: '0', max: '95', step: '1' });
    const dimOut = el('output', { htmlFor: 'dgBgDim' });
    const blurLabel = el('label', { htmlFor: 'dgBgBlur', textContent: str('themesBgBlurLabel') });
    const blurRange = el('input', { type: 'range', id: 'dgBgBlur', name: 'bgBlur', min: '0', max: '24', step: '1' });
    const blurOut = el('output', { htmlFor: 'dgBgBlur' });

    const sizeLabel = el('label', { htmlFor: 'dgBgSize', textContent: str('themesBgSizeLabel') });
    const sizeOptions = [
      el('option', { value: 'cover', textContent: str('themesBgSizeCover') }),
      el('option', { value: 'contain', textContent: str('themesBgSizeContain') }),
      el('option', { value: 'auto', textContent: str('themesBgSizeAuto') }),
    ];
    const sizeSelect = el('select', { id: 'dgBgSize', name: 'bgSize', className: 'dg-url-input' }, sizeOptions);

    const posLabel = el('label', { htmlFor: 'dgBgPosition', textContent: str('themesBgPosLabel') });
    const posOptions = [
      el('option', { value: 'center', textContent: str('themesBgPosCenter') }),
      el('option', { value: 'top', textContent: str('themesBgPosTop') }),
      el('option', { value: 'bottom', textContent: str('themesBgPosBottom') }),
      el('option', { value: 'left', textContent: str('themesBgPosLeft') }),
      el('option', { value: 'right', textContent: str('themesBgPosRight') }),
    ];
    const posSelect = el('select', { id: 'dgBgPosition', name: 'bgPosition', className: 'dg-url-input' }, posOptions);

    const bgSliders = el('div', { className: 'dg-sliders-grid' }, [
      el('div', { className: 'dg-field-col' }, [
        el('div', { className: 'dg-slider-head' }, [dimLabel, dimOut]),
        dimRange,
      ]),
      el('div', { className: 'dg-field-col' }, [
        el('div', { className: 'dg-slider-head' }, [blurLabel, blurOut]),
        blurRange,
      ]),
      el('div', { className: 'dg-field-col' }, [sizeLabel, sizeSelect]),
      el('div', { className: 'dg-field-col' }, [posLabel, posSelect]),
    ]);

    const wallpaperFieldset = el('fieldset', { className: 'dg-theme-card' }, [
      wpLegend,
      wpSub,
      bgModeGroup,
      bgGrid,
      bgSliders,
    ]);

    // 4. Colors Grid
    const colorsLegend = el('legend', { textContent: str('themesColorsTitle') });
    const colorsSub = el('p', { className: 'dg-theme-card-sub', textContent: str('themesColorsSub') });

    const panelOpacityLabel = el('label', {
      htmlFor: 'dgPanelOpacity',
      textContent: str('themesPanelOpacityLabel'),
    });
    const panelOpacityRange = el('input', {
      type: 'range',
      id: 'dgPanelOpacity',
      name: 'panelOpacity',
      min: '20',
      max: '100',
      step: '1',
    });
    const panelOpacityOut = el('output', { htmlFor: 'dgPanelOpacity' });

    const colorControls = {};
    const colorsGrid = el('div', { className: 'dg-colors-grid' });
    const colorLabels = dictObj('themesColorLabels');

    for (const key of COLOR_FIELDS) {
      const pickerId = `dgColorPicker_${key}`;
      const hexId = `dgColorHex_${key}`;
      const picker = el('input', {
        type: 'color',
        id: pickerId,
        name: `color_${key}`,
        className: 'dg-color-picker',
      });
      const hexInput = el('input', {
        type: 'text',
        id: hexId,
        name: `hex_${key}`,
        className: 'dg-color-hex',
        maxLength: 7,
        pattern: '^#[0-9a-fA-F]{6}$',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: false,
        'aria-label': `${colorLabels[key] || key} HEX`,
      });
      const fieldLabel = el('label', { htmlFor: pickerId, textContent: colorLabels[key] || key });
      colorControls[key] = { picker, hexInput, fieldLabel };
      colorsGrid.append(
        el('div', { className: 'dg-color-item' }, [
          fieldLabel,
          el('div', { className: 'dg-color-inputs' }, [picker, hexInput]),
        ])
      );
    }

    const colorsFieldset = el('fieldset', { className: 'dg-theme-card' }, [
      colorsLegend,
      colorsSub,
      el('div', { className: 'dg-field-col' }, [
        el('div', { className: 'dg-slider-head' }, [panelOpacityLabel, panelOpacityOut]),
        panelOpacityRange,
      ]),
      colorsGrid,
    ]);

    // 5. Actions Bar
    const resetBtn = el('button', { type: 'button', className: 'btn danger', textContent: str('themesResetBtn') });
    const revertBtn = el('button', { type: 'button', className: 'btn', textContent: str('themesRevertBtn') });
    const saveBtn = el('button', { type: 'submit', className: 'btn primary', textContent: str('themesSaveBtn') });

    const actionsBar = el('div', { className: 'dg-actions-bar' }, [
      resetBtn,
      el('div', { className: 'dg-inline-row' }, [revertBtn, saveBtn]),
    ]);

    form.append(toggleCard, presetsFieldset, wallpaperFieldset, colorsFieldset, actionsBar);
    view.append(headerRow, noticeBox, form);

    function setNotice(kind, text) {
      statusNotice = text ? { kind, text } : null;
      if (!statusNotice) {
        noticeBox.hidden = true;
        noticeBox.textContent = '';
        noticeBox.className = 'dg-theme-notice';
        return;
      }
      noticeBox.hidden = false;
      noticeBox.className = `dg-theme-notice ${kind === 'err' ? 'is-err' : 'is-ok'}`;
      noticeBox.textContent = '';
      noticeBox.append(
        el('span', { 'aria-hidden': 'true', textContent: kind === 'err' ? '⚠️' : '✅' }),
        el('span', { textContent: statusNotice.text })
      );
    }

    function markDirty(mutateFn) {
      if (!draftTheme) return;
      mutateFn(draftTheme);
      dirty = true;
      renderControls();
      schedulePreview(draftTheme);
    }

    function renderPresets() {
      const names = dictObj('themesPresetNames');
      presetsGrid.textContent = '';
      for (const preset of presetsCache) {
        const isCurrent = draftTheme?.presetId === preset.id;
        const btn = el(
          'button',
          {
            type: 'button',
            className: 'dg-preset-btn',
            'aria-pressed': isCurrent ? 'true' : 'false',
          },
          [
            el('div', { className: 'dg-preset-swatches' }, [
              el('span', { className: 'dg-preset-dot', style: `background:${preset.colors.bg}` }),
              el('span', { className: 'dg-preset-dot', style: `background:${preset.colors.panel}` }),
              el('span', { className: 'dg-preset-dot', style: `background:${preset.colors.accentSecondary}` }),
              el('span', { className: 'dg-preset-dot', style: `background:${preset.colors.accentPrimary}` }),
            ]),
            el('span', { className: 'dg-preset-name', textContent: names[preset.id] || preset.id }),
          ]
        );
        btn.addEventListener('click', () => {
          if (!draftTheme) return;
          const preservedCustomImage = draftTheme.bgImage || '';
          const nextName = names[preset.id] || preset.id;
          draftTheme = {
            ...draftTheme,
            enabled: true,
            presetId: preset.id,
            bgImageMode: preset.bgImageMode,
            bgImage: preservedCustomImage,
            bgDim: preset.bgDim,
            bgBlur: preset.bgBlur,
            bgSize: preset.bgSize,
            bgPosition: preset.bgPosition,
            panelOpacity: preset.panelOpacity,
            colors: { ...preset.colors },
          };
          dirty = true;
          setNotice('ok', str('themesMsgPresetLoaded', { name: nextName }));
          renderControls();
          schedulePreview(draftTheme);
        });
        presetsGrid.append(btn);
      }
    }

    function renderControls() {
      if (!draftTheme) return;

      document.title = str('themesPageTitle');
      heading.textContent = str('themesPageHeading');
      subhead.textContent = str('themesSubhead');
      homeLink.textContent = str('backHome');
      enableLabel.lastElementChild.textContent = str('themesEnabledLabel');
      enableHint.textContent = str('themesEnabledHint');
      presetsLegend.textContent = str('themesPresetsTitle');
      presetsSub.textContent = str('themesPresetsSub');
      wpLegend.textContent = str('themesWallpaperTitle');
      wpSub.textContent = str('themesWallpaperSub');
      bgModeGroup.setAttribute('aria-label', str('themesBgModeLabel'));
      for (const entry of Object.values(bgModeSpans)) {
        entry.node.textContent = str(entry.key);
      }
      uploadLabel.textContent = str('themesBgUploadLabel');
      uploadBtn.textContent = str('themesBgUploadBtn');
      clearImgBtn.textContent = str('themesBgClearBtn');
      uploadHint.textContent = str('themesBgUploadHint');
      urlLabel.textContent = str('themesBgUrlLabel');
      urlInput.placeholder = str('themesBgUrlPlaceholder');
      applyUrlBtn.textContent = str('themesBgUrlApply');
      dimLabel.textContent = str('themesBgDimLabel');
      blurLabel.textContent = str('themesBgBlurLabel');
      sizeLabel.textContent = str('themesBgSizeLabel');
      sizeOptions[0].textContent = str('themesBgSizeCover');
      sizeOptions[1].textContent = str('themesBgSizeContain');
      sizeOptions[2].textContent = str('themesBgSizeAuto');
      posLabel.textContent = str('themesBgPosLabel');
      posOptions[0].textContent = str('themesBgPosCenter');
      posOptions[1].textContent = str('themesBgPosTop');
      posOptions[2].textContent = str('themesBgPosBottom');
      posOptions[3].textContent = str('themesBgPosLeft');
      posOptions[4].textContent = str('themesBgPosRight');
      panelOpacityLabel.textContent = str('themesPanelOpacityLabel');
      colorsLegend.textContent = str('themesColorsTitle');
      colorsSub.textContent = str('themesColorsSub');
      saveBtn.textContent = str('themesSaveBtn');
      revertBtn.textContent = str('themesRevertBtn');
      resetBtn.textContent = str('themesResetBtn');

      if (dirty) {
        statusPill.className = 'dg-theme-badge is-dirty';
        statusPill.textContent = `● ${str('themesUnsavedBadge')}`;
      } else if (draftTheme.enabled) {
        statusPill.className = 'dg-theme-badge is-on';
        statusPill.textContent = `✓ ${str('themesSavedBadge')}`;
      } else {
        statusPill.className = 'dg-theme-badge';
        statusPill.textContent = str('themesOffBadge');
      }

      enableCheck.checked = Boolean(draftTheme.enabled);
      for (const [mode, radio] of Object.entries(bgModeRadios)) {
        radio.checked = draftTheme.bgImageMode === mode;
      }

      const isHttpsUrl =
        typeof draftTheme.bgImage === 'string' && draftTheme.bgImage.startsWith('https://');
      if (document.activeElement !== urlInput) {
        urlInput.value = isHttpsUrl ? draftTheme.bgImage : '';
      }

      bgPreview.textContent = '';
      if (draftTheme.bgImageMode === 'custom' && draftTheme.bgImage) {
        bgPreview.style.backgroundImage = `url("${draftTheme.bgImage}")`;
        bgPreview.style.backgroundColor = draftTheme.colors.bg;
      } else if (draftTheme.bgImageMode === 'site') {
        bgPreview.style.backgroundImage = `url("/winter-bg.webp")`;
        bgPreview.style.backgroundColor = draftTheme.colors.bg;
      } else {
        bgPreview.style.backgroundImage = 'none';
        bgPreview.style.backgroundColor = draftTheme.colors.bg;
        bgPreview.textContent =
          draftTheme.bgImageMode === 'custom'
            ? str('themesBgPreviewEmpty')
            : str('themesBgModeNone');
      }

      clearImgBtn.disabled = !draftTheme.bgImage;
      dimRange.value = String(draftTheme.bgDim);
      dimOut.textContent = `${draftTheme.bgDim}%`;
      blurRange.value = String(draftTheme.bgBlur);
      blurOut.textContent = `${draftTheme.bgBlur} px`;
      sizeSelect.value = draftTheme.bgSize;
      posSelect.value = draftTheme.bgPosition;

      panelOpacityRange.value = String(draftTheme.panelOpacity);
      panelOpacityOut.textContent = `${draftTheme.panelOpacity}%`;

      const latestLabels = dictObj('themesColorLabels');
      for (const key of COLOR_FIELDS) {
        const ctrl = colorControls[key];
        const hex = draftTheme.colors[key] || '#000000';
        ctrl.fieldLabel.textContent = latestLabels[key] || key;
        ctrl.picker.value = hex;
        if (document.activeElement !== ctrl.hexInput) {
          ctrl.hexInput.value = hex;
          ctrl.hexInput.removeAttribute('aria-invalid');
        }
      }

      revertBtn.disabled = !dirty || isSaving;
      saveBtn.disabled = isSaving;
      resetBtn.disabled = isSaving;
      renderPresets();
    }

    // Event bindings
    enableCheck.addEventListener('change', () => {
      markDirty((d) => {
        d.enabled = enableCheck.checked;
      });
    });

    for (const [mode, radio] of Object.entries(bgModeRadios)) {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        markDirty((d) => {
          d.enabled = true;
          d.bgImageMode = mode;
        });
      });
    }

    uploadBtn.addEventListener('click', () => {
      fileInput.click();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      const result = await processWallpaperFile(file);
      if (!result.ok) {
        setNotice('err', str(result.errorKey));
        return;
      }
      setNotice('ok', str('themesMsgImageReady', { size: formatBytes(result.approxBytes) }));
      markDirty((d) => {
        d.enabled = true;
        d.bgImageMode = 'custom';
        d.bgImage = result.dataUrl;
      });
    });

    clearImgBtn.addEventListener('click', () => {
      urlInput.value = '';
      delete urlInput.dataset.pendingUrl;
      urlInput.removeAttribute('aria-invalid');
      markDirty((d) => {
        d.bgImage = '';
        if (d.bgImageMode === 'custom') {
          d.bgImageMode = 'none';
        }
      });
    });

    urlInput.addEventListener('input', () => {
      urlInput.removeAttribute('aria-invalid');
      urlInput.dataset.pendingUrl = urlInput.value.trim();
    });

    async function applyUrlInput({ silent = false } = {}) {
      const candidate = urlInput.value.trim();
      if (!candidate) {
        if (!silent) {
          setNotice('err', str('themesErrInvalidImageUrl'));
          urlInput.focus();
        }
        return false;
      }
      const nextDraft = {
        ...cloneTheme(draftTheme),
        enabled: true,
        bgImageMode: 'custom',
        bgImage: candidate,
      };
      const res = await sendSw({ type: 'PREVIEW_THEME', theme: nextDraft });
      if (!res?.ok) {
        setNotice('err', res?.message || str('themesErrInvalidImageUrl'));
        urlInput.setAttribute('aria-invalid', 'true');
        urlInput.focus();
        return false;
      }
      urlInput.removeAttribute('aria-invalid');
      delete urlInput.dataset.pendingUrl;
      draftTheme = nextDraft;
      dirty = true;
      if (!silent) {
        setNotice('ok', str('themesMsgImageReady', { size: 'HTTPS' }));
      }
      renderControls();
      applySiteThemeCss(res.theme?.enabled, res.css || '');
      return true;
    }

    applyUrlBtn.addEventListener('click', () => {
      applyUrlInput({ silent: false });
    });

    dimRange.addEventListener('input', () => {
      markDirty((d) => {
        d.enabled = true;
        d.bgDim = Number(dimRange.value);
      });
    });

    blurRange.addEventListener('input', () => {
      markDirty((d) => {
        d.enabled = true;
        d.bgBlur = Number(blurRange.value);
      });
    });

    sizeSelect.addEventListener('change', () => {
      markDirty((d) => {
        d.enabled = true;
        d.bgSize = sizeSelect.value;
      });
    });

    posSelect.addEventListener('change', () => {
      markDirty((d) => {
        d.enabled = true;
        d.bgPosition = posSelect.value;
      });
    });

    panelOpacityRange.addEventListener('input', () => {
      markDirty((d) => {
        d.enabled = true;
        d.panelOpacity = Number(panelOpacityRange.value);
      });
    });

    for (const key of COLOR_FIELDS) {
      const { picker, hexInput } = colorControls[key];
      picker.addEventListener('input', () => {
        const hex = picker.value.toLowerCase();
        hexInput.value = hex;
        hexInput.removeAttribute('aria-invalid');
        markDirty((d) => {
          d.enabled = true;
          d.presetId = 'custom';
          d.colors[key] = hex;
        });
      });

      hexInput.addEventListener('input', () => {
        const val = hexInput.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
          const normalized = val.toLowerCase();
          hexInput.removeAttribute('aria-invalid');
          picker.value = normalized;
          markDirty((d) => {
            d.enabled = true;
            d.presetId = 'custom';
            d.colors[key] = normalized;
          });
        }
      });

      hexInput.addEventListener('blur', () => {
        const val = hexInput.value.trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(val)) {
          hexInput.setAttribute('aria-invalid', 'true');
        }
      });
    }

    revertBtn.addEventListener('click', () => {
      if (!savedTheme) return;
      delete urlInput.dataset.pendingUrl;
      urlInput.removeAttribute('aria-invalid');
      draftTheme = cloneTheme(savedTheme);
      dirty = false;
      applySiteThemeCss(savedTheme.enabled, savedCss);
      setNotice('ok', str('themesMsgReverted'));
      renderControls();
    });

    resetBtn.addEventListener('click', async () => {
      isSaving = true;
      renderControls();
      const res = await sendSw({ type: 'RESET_THEME' });
      isSaving = false;
      if (res?.ok) {
        delete urlInput.dataset.pendingUrl;
        urlInput.removeAttribute('aria-invalid');
        savedTheme = cloneTheme(res.theme);
        savedCss = res.css || '';
        draftTheme = cloneTheme(res.theme);
        dirty = false;
        applySiteThemeCss(savedTheme.enabled, savedCss);
        setNotice('ok', str('themesMsgReset'));
      } else {
        setNotice('err', res?.message || str('themesErrInvalidTheme'));
      }
      renderControls();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!draftTheme || isSaving) return;
      if (urlInput.dataset.pendingUrl && urlInput.value.trim()) {
        const applied = await applyUrlInput({ silent: true });
        if (!applied) return;
      }
      isSaving = true;
      renderControls();
      const res = await sendSw({ type: 'UPDATE_THEME', theme: draftTheme });
      isSaving = false;
      if (res?.ok) {
        if (res.strings) stringsCache = res.strings;
        if (res.language) currentLang = res.language;
        savedTheme = cloneTheme(res.theme);
        savedCss = res.css || '';
        draftTheme = cloneTheme(res.theme);
        dirty = false;
        applySiteThemeCss(savedTheme.enabled, savedCss);
        setNotice('ok', str('themesMsgSaved'));
      } else {
        setNotice('err', res?.message || str('themesErrInvalidTheme'));
      }
      renderControls();
    });

    view.__dgRenderTheme = renderControls;
    view.__dgSetNotice = setNotice;
    return view;
  }

  // ---------- Route Mounting & Sync ----------

  function observeActiveMain(main) {
    if (!main || main === observedMain) return;
    if (mainObserver) mainObserver.disconnect();
    observedMain = main;
    mainObserver = new MutationObserver(() => {
      if (isThemeRoute()) {
        ensureViewMounted();
      }
    });
    mainObserver.observe(main, { childList: true, subtree: false });
  }

  function ensureViewMounted() {
    if (!isThemeRoute()) return;
    ensureUiStyles();

    const main =
      document.querySelector('main#main:not([inert])') ||
      document.getElementById('main');
    if (!main) return;

    observeActiveMain(main);
    document.title = str('themesPageTitle');

    if (!viewInstance) {
      viewInstance = buildThemesView();
    }

    if (main.firstElementChild !== viewInstance || main.children.length !== 1) {
      main.textContent = '';
      main.append(viewInstance);
      if (draftTheme && viewInstance.__dgRenderTheme) {
        viewInstance.__dgRenderTheme();
      }
      loadThemeState({ preserveDraft: dirty });
    }
  }

  async function loadThemeState({ preserveDraft = false } = {}) {
    const res = await sendSw({ type: 'GET_THEME' });
    if (!res?.ok) return;

    if (res.strings) stringsCache = res.strings;
    if (res.language) currentLang = res.language;
    if (Array.isArray(res.presets)) presetsCache = res.presets;

    savedTheme = cloneTheme(res.theme);
    savedCss = res.css || '';

    if (!preserveDraft || !draftTheme) {
      draftTheme = cloneTheme(res.theme);
      dirty = false;
      applySiteThemeCss(savedTheme.enabled, savedCss);
    }

    syncNavLink();
    if (viewInstance && viewInstance.isConnected && viewInstance.__dgRenderTheme) {
      viewInstance.__dgRenderTheme();
    }
  }

  function handleRouteChange() {
    syncNavLink();
    if (isThemeRoute()) {
      ensureViewMounted();
      requestAnimationFrame(ensureViewMounted);
      setTimeout(ensureViewMounted, 50);
    } else if (dirty && savedTheme) {
      // Revert unsaved preview automatically when user navigates to another page
      draftTheme = cloneTheme(savedTheme);
      dirty = false;
      applySiteThemeCss(savedTheme.enabled, savedCss);
    }
  }

  function init() {
    ensureUiStyles();
    syncNavLink();
    loadThemeState();

    if (document.body && !routeObserver) {
      routeObserver = new MutationObserver(() => {
        syncNavLink();
        if (isThemeRoute()) {
          ensureViewMounted();
        }
      });
      routeObserver.observe(document.body, { childList: true, subtree: false });
    }

    window.addEventListener('hashchange', handleRouteChange);

    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes.dg_settings?.newValue?.language) {
          currentLang = changes.dg_settings.newValue.language;
          loadThemeState({ preserveDraft: dirty });
        }
        if ('dg_theme' in changes) {
          loadThemeState({ preserveDraft: false });
        }
      });
    }

    if (isThemeRoute()) {
      handleRouteChange();
    }
  }

  function navigate() {
    if (location.hash === THEME_HASH) {
      ensureViewMounted();
    } else {
      location.hash = THEME_HASH;
    }
  }

  globalThis.__DG_THEME_UI__ = { init, navigate };
})();