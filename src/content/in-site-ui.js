(() => {
  if (globalThis.__DG_EXT_UI__) {
    return;
  }

  const EXT_HASH = '#/ext-settings';
  const STYLE_ID = 'dg-ext-styles';
  const NAV_LINK_ID = 'dgExtNavLink';
  const VIEW_ID = 'dgExtSettingsView';
  const WEBHOOK_PATTERN =
    'https://(discord\\.com|discordapp\\.com|ptb\\.discord\\.com|canary\\.discord\\.com)/api/(v\\d+/)?webhooks/\\d{17,22}/[A-Za-z0-9_-]{20,}(\\?thread_id=\\d+)?';

  // Minimal fallback dictionary used only before the first GET_SNAPSHOT response arrives
  const FALLBACK_STRINGS = {
    en: {
      htmlLang: 'en',
      localeTag: 'en-US',
      navTab: 'Extension',
      navTabTitle: 'DemonGacha Auto Opener settings',
      pageTitle: 'Extension Settings · Extreme Demon Gacha',
      pageHeading: 'Extension Settings',
      backHome: 'Home',
      status: {
        disabled: 'Disabled',
        scheduled: 'Scheduled',
        running: 'Running...',
        waiting_tab: 'No tab',
        waiting_server: 'Waiting site',
        paused_error: 'Paused',
      },
    },
    pt: {
      htmlLang: 'pt-BR',
      localeTag: 'pt-BR',
      navTab: 'Extensão',
      navTabTitle: 'Configurações da extensão DemonGacha Auto Opener',
      pageTitle: 'Configurações da Extensão · Extreme Demon Gacha',
      pageHeading: 'Configurações da Extensão',
      backHome: 'Início',
      status: {
        disabled: 'Desativado',
        scheduled: 'Agendado',
        running: 'Executando...',
        waiting_tab: 'Sem aba',
        waiting_server: 'Aguardando site',
        paused_error: 'Pausado',
      },
    },
  };

  let currentLang = 'en';
  let currentSnapshot = null;
  let flashNotice = null;
  let favFeedback = null;
  let isBusy = false;
  let countdownTimer = null;
  let headerObserver = null;
  let routeObserver = null;
  let observedMain = null;
  let mainObserver = null;
  let viewInstance = null;
  let webhookUi = null;

  function getStrings() {
    if (currentSnapshot?.strings) {
      return currentSnapshot.strings;
    }
    return FALLBACK_STRINGS[currentLang === 'pt' ? 'pt' : 'en'];
  }

  function str(key, vars) {
    const s = getStrings();
    const raw = s[key] ?? FALLBACK_STRINGS.en[key] ?? key;
    if (!vars || typeof raw !== 'string') return raw;
    return raw.replace(/\{(\w+)\}/g, (_, k) =>
      vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
    );
  }

  function isExtRoute() {
    const hash = location.hash || '';
    return hash === EXT_HASH || hash.startsWith(`${EXT_HASH}?`) || hash.startsWith(`${EXT_HASH}/`);
  }

  function formatCountdown(ms) {
    const safeMs = Math.max(0, Number(ms) || 0);
    const totalSeconds = Math.ceil(safeMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function formatClockTime(epochMs) {
    if (!epochMs) return '';
    const tag = getStrings().localeTag || 'en-US';
    return new Date(epochMs).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' });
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

  async function sendSw(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (err) {
      return { ok: false, message: err?.message || str('errCommWithExt') };
    }
  }

  // ---------- Styles (inherits demongacha.com CSS vars + extension theme accent) ----------

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      :root {
        --dg-ext-accent: #ff4d5e;
        --dg-ext-accent-hover: #ff7582;
        --dg-ext-accent-soft: rgba(255, 77, 94, 0.14);
        --dg-ext-accent-border: rgba(255, 77, 94, 0.38);
      }

      nav.main a.dg-ext-nav-link {
        color: var(--dg-ext-accent);
        font-weight: 700;
      }

      nav.main a.dg-ext-nav-link:hover {
        color: var(--dg-ext-accent-hover);
        background: var(--dg-ext-accent-soft);
      }

      nav.main a.dg-ext-nav-link[aria-current="page"] {
        color: var(--dg-ext-accent-hover);
        background: var(--dg-ext-accent-soft);
        box-shadow: inset 0 -2px 0 var(--dg-ext-accent);
      }

      .dg-ext-wrap {
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .dg-ext-wrap a.btn {
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .dg-ext-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .dg-ext-title-block {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .dg-ext-title-block h1 {
        margin: 0;
        font-size: 1.55rem;
        letter-spacing: -0.02em;
      }

      .dg-ext-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 0.8rem;
        font-weight: 700;
        border: 1px solid var(--line);
        background: rgba(255, 255, 255, 0.05);
        color: var(--muted);
      }

      .dg-ext-badge::before {
        content: "";
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
      }

      .dg-ext-badge[data-status="scheduled"] {
        color: var(--ok);
        border-color: rgba(74, 222, 128, 0.35);
        background: rgba(74, 222, 128, 0.12);
      }

      .dg-ext-badge[data-status="running"],
      .dg-ext-badge[data-status="waiting_tab"],
      .dg-ext-badge[data-status="waiting_server"] {
        color: var(--gold);
        border-color: rgba(251, 191, 36, 0.35);
        background: rgba(251, 191, 36, 0.12);
      }

      .dg-ext-badge[data-status="paused_error"] {
        color: var(--danger);
        border-color: rgba(248, 113, 113, 0.4);
        background: rgba(248, 113, 113, 0.14);
      }

      .dg-ext-lang-select {
        min-height: 40px;
        padding: 8px 12px;
        border-radius: 10px;
        border: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.35);
        color: var(--text);
        font: inherit;
        font-size: 0.86rem;
        font-weight: 600;
        cursor: pointer;
      }

      .dg-ext-banner {
        border-left: 3px solid var(--dg-ext-accent);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .dg-ext-banner[data-tone="ok"] { border-left-color: var(--ok); color: var(--ok); }
      .dg-ext-banner[data-tone="warn"] { border-left-color: var(--gold); color: var(--gold); }
      .dg-ext-banner[data-tone="error"] { border-left-color: var(--danger); color: var(--danger); }

      .dg-ext-stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
        gap: 10px;
      }

      .dg-ext-stat-card {
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid var(--line);
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .dg-ext-stat-label {
        font-size: 0.72rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--muted);
        font-weight: 700;
      }

      .dg-ext-stat-val {
        font-size: 1.25rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }

      .dg-ext-stat-sub {
        font-size: 0.78rem;
        color: var(--muted);
      }

      .dg-ext-panel-title {
        margin: 0 0 12px;
        font-size: 1.05rem;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .dg-ext-col {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .dg-ext-modes {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .dg-ext-mode {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.22);
        cursor: pointer;
      }

      .dg-ext-mode:has(input:checked) {
        border-color: var(--dg-ext-accent);
        background: var(--dg-ext-accent-soft);
      }

      .dg-ext-mode input {
        margin: 3px 0 0;
        min-height: 0;
        width: 16px;
        height: 16px;
        accent-color: var(--dg-ext-accent);
      }

      .dg-ext-mode span {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .dg-ext-inline-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.22);
        border: 1px solid var(--line);
        font-size: 0.84rem;
      }

      .dg-ext-range-box {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.22);
        border: 1px solid var(--line);
      }

      .dg-ext-range-inputs {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        gap: 8px;
      }

      .dg-ext-range-inputs input[type="number"] {
        width: 100%;
        min-width: 0;
      }

      .dg-ext-status-note {
        margin: 0;
        font-size: 0.84rem;
        color: var(--muted);
      }

      .dg-ext-status-note[data-tone="ok"] { color: var(--ok); }
      .dg-ext-status-note[data-tone="error"] { color: var(--danger); }

      .dg-ext-history {
        list-style: none;
        margin: 0;
        padding: 0;
        max-height: 260px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .dg-ext-history-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.22);
        border: 1px solid var(--line);
        border-left: 3px solid var(--tier-border, var(--t-common));
        font-size: 0.86rem;
      }

      .dg-ext-history-item[data-tier="uncommon"] { --tier-border: var(--t-uncommon); }
      .dg-ext-history-item[data-tier="rare"] { --tier-border: var(--t-rare); }
      .dg-ext-history-item[data-tier="epic"] { --tier-border: var(--t-epic); }
      .dg-ext-history-item[data-tier="legendary"] { --tier-border: var(--t-legendary); }
      .dg-ext-history-item[data-tier="mythic"] { --tier-border: var(--t-mythic); }
      .dg-ext-history-item[data-tier="apex"] { --tier-border: #fde68a; }
      .dg-ext-history-item[data-tier="limited"] { --tier-border: var(--t-limited); }

      .dg-ext-tag {
        padding: 2px 6px;
        border-radius: 5px;
        font-size: 0.72rem;
        font-weight: 800;
        text-transform: uppercase;
        border: 1px solid var(--line);
      }

      .dg-ext-tag-holo {
        background: linear-gradient(90deg, #f0abfc, #93c5fd, #86efac);
        color: #111;
        border-color: transparent;
      }

      .dg-ext-tag-new {
        background: rgba(74, 222, 128, 0.16);
        color: var(--ok);
        border-color: rgba(74, 222, 128, 0.35);
      }
    `;
    (document.head || document.documentElement).append(style);
  }

  // ---------- Header Navigation Injection ----------

  function closeMobileDrawerIfOpen() {
    const nav = document.getElementById('nav');
    if (nav?.classList.contains('open')) {
      nav.classList.remove('open');
      const menuBtn = document.getElementById('menuBtn');
      menuBtn?.setAttribute('aria-expanded', 'false');
      document.querySelector('.backdrop')?.classList.remove('open');
    }
  }

  function syncNavLink() {
    ensureStyles();
    const header = document.getElementById('header');
    if (header && !headerObserver) {
      headerObserver = new MutationObserver(() => syncNavLink());
      headerObserver.observe(header, { childList: true, subtree: true });
    }
    const nav = document.getElementById('nav');
    if (!nav) return;

    const label = str('navTab');
    const title = str('navTabTitle');

    let link = document.getElementById(NAV_LINK_ID);
    if (!link) {
      link = el('a', {
        id: NAV_LINK_ID,
        className: 'dg-ext-nav-link',
        href: EXT_HASH,
        textContent: label,
        title,
      });
      link.addEventListener('click', (e) => {
        closeMobileDrawerIfOpen();
        if (location.hash === EXT_HASH) {
          e.preventDefault();
          ensureViewMounted();
        }
      });
      const themeLink = document.getElementById('dgThemeNavLink');
      if (themeLink && themeLink.parentElement === nav) {
        nav.insertBefore(link, themeLink);
      } else {
        nav.append(link);
      }
    } else {
      if (link.textContent !== label) link.textContent = label;
      if (link.title !== title) link.title = title;
    }

    const active = isExtRoute();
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

  // ---------- Closed Shadow DOM for Discord Webhook Secret Isolation ----------

  function createIsolatedWebhookPanel() {
    const host = el('div');
    const shadow = host.attachShadow({ mode: 'closed' });

    const shadowStyle = el('style', {
      textContent: `
        :host { display: block; }
        * { box-sizing: border-box; }
        .col { display: flex; flex-direction: column; gap: 10px; font: inherit; color: var(--text, #eceefa); }
        label { font-size: 0.84rem; color: var(--muted, #a2a8c3); font-weight: 600; }
        .hint { font-size: 0.8rem; color: var(--muted, #a2a8c3); margin: 0; }
        input[type="url"] {
          width: 100%;
          min-height: 40px;
          padding: 9px 12px;
          border-radius: 10px;
          border: 1px solid var(--line, rgba(255,255,255,0.08));
          background: rgba(0, 0, 0, 0.35);
          color: var(--text, #eceefa);
          font: inherit;
          font-size: 0.88rem;
        }
        input[type="url"]:user-invalid {
          border-color: var(--danger, #f87171);
          background: rgba(248, 113, 113, 0.12);
        }
        .error {
          display: none;
          font-size: 0.78rem;
          color: var(--danger, #f87171);
        }
        input[type="url"]:user-invalid + .error { display: block; }
        .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        button {
          border: 1px solid var(--line, rgba(255,255,255,0.08));
          background: rgba(255, 255, 255, 0.06);
          color: var(--text, #fff);
          padding: 8px 14px;
          border-radius: 10px;
          min-height: 36px;
          font: inherit;
          font-size: 0.85rem;
          font-weight: 600;
          cursor: pointer;
        }
        button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); }
        button:disabled { opacity: 0.5; cursor: not-allowed; }
        button.danger { color: var(--danger, #f87171); border-color: rgba(248, 113, 113, 0.35); }
        .status { margin: 0; font-size: 0.82rem; color: var(--muted, #a2a8c3); }
        .status[data-tone="ok"] { color: var(--ok, #4ade80); }
        .status[data-tone="error"] { color: var(--danger, #f87171); }
      `,
    });

    const form = el('form', { className: 'col', noValidate: false });
    const label = el('label', {
      htmlFor: 'dgShadowWebhook',
      textContent: str('webhookFieldLabel'),
    });
    const hint = el('p', {
      className: 'hint',
      textContent: str('webhookHint'),
    });
    const input = el('input', {
      id: 'dgShadowWebhook',
      type: 'url',
      inputMode: 'url',
      autocomplete: 'off',
      spellcheck: false,
      placeholder: str('webhookPlaceholderEmpty'),
      pattern: WEBHOOK_PATTERN,
    });
    const errDiv = el('div', {
      className: 'error',
      textContent: str('webhookErrorFormat'),
    });
    const saveBtn = el('button', { type: 'submit', textContent: str('saveWebhookBtn') });
    const testBtn = el('button', { type: 'button', textContent: str('testWebhookBtn') });
    const removeBtn = el('button', {
      type: 'button',
      className: 'danger',
      textContent: str('removeWebhookBtn'),
      hidden: true,
    });
    const status = el('p', { className: 'status', hidden: true });

    let localFeedback = null;

    form.append(
      label,
      hint,
      input,
      errDiv,
      el('div', { className: 'row' }, [saveBtn, testBtn, removeBtn]),
      status
    );
    shadow.append(shadowStyle, form);

    function renderWebhookState(snapshot) {
      label.textContent = str('webhookFieldLabel');
      hint.textContent = str('webhookHint');
      errDiv.textContent = str('webhookErrorFormat');
      saveBtn.textContent = str('saveWebhookBtn');
      testBtn.textContent = str('testWebhookBtn');
      removeBtn.textContent = str('removeWebhookBtn');

      if (!snapshot) return;
      const { settings, runtime } = snapshot;
      const hasHook = Boolean(settings.hasDiscordWebhook);
      removeBtn.hidden = !hasHook;
      input.placeholder = hasHook
        ? str('webhookPlaceholderSaved')
        : str('webhookPlaceholderEmpty');

      if (localFeedback) {
        status.hidden = false;
        status.dataset.tone = localFeedback.tone;
        status.textContent = localFeedback.text;
        return;
      }

      if (runtime.lastWebhookError) {
        status.hidden = false;
        status.dataset.tone = 'error';
        status.textContent = str('webhookLastFailed', { error: runtime.lastWebhookError });
        return;
      }

      if (hasHook) {
        status.hidden = false;
        status.dataset.tone = 'ok';
        const preview = settings.discordWebhookPreview || str('webhookActiveDefault');
        status.textContent = runtime.lastWebhookSentAt
          ? str('webhookActiveAt', { preview, time: formatClockTime(runtime.lastWebhookSentAt) })
          : preview;
        return;
      }

      status.hidden = true;
    }

    function setDisabled(disabled) {
      saveBtn.disabled = disabled;
      testBtn.disabled = disabled;
      removeBtn.disabled = disabled;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isBusy) return;
      const raw = input.value.trim();
      input.value = raw;

      if (!raw) {
        localFeedback = { tone: 'error', text: str('webhookEnterFirst') };
        renderWebhookState(currentSnapshot);
        input.focus();
        return;
      }

      if (!input.checkValidity()) {
        input.reportValidity();
        return;
      }

      setDisabled(true);
      try {
        const res = await sendSw({
          type: 'UPDATE_SETTINGS',
          patch: { discordWebhookUrl: raw },
        });
        if (res?.snapshot) {
          currentSnapshot = res.snapshot;
          currentLang = res.snapshot.settings?.language || currentLang;
        }
        if (res?.ok) {
          input.value = '';
          localFeedback = { tone: 'ok', text: str('webhookSavedMsg') };
        } else {
          localFeedback = { tone: 'error', text: res?.message || str('webhookInvalidUrl') };
        }
        renderWebhookState(currentSnapshot);
      } finally {
        setDisabled(false);
      }
    });

    testBtn.addEventListener('click', async () => {
      if (isBusy) return;
      const raw = input.value.trim();
      if (raw && !input.checkValidity()) {
        input.reportValidity();
        return;
      }
      if (!raw && !currentSnapshot?.settings?.hasDiscordWebhook) {
        localFeedback = { tone: 'error', text: str('webhookConfigureBeforeTest') };
        renderWebhookState(currentSnapshot);
        input.focus();
        return;
      }

      setDisabled(true);
      try {
        const res = await sendSw({
          type: 'TEST_DISCORD_WEBHOOK',
          webhookUrl: raw || undefined,
        });
        if (res?.snapshot) {
          currentSnapshot = res.snapshot;
          currentLang = res.snapshot.settings?.language || currentLang;
        }
        if (res?.ok && raw) {
          input.value = '';
        }
        localFeedback = {
          tone: res?.ok ? 'ok' : 'error',
          text: res?.message || (res?.ok ? str('webhookTestSent') : str('webhookHttpError', { status: '' })),
        };
        renderWebhookState(currentSnapshot);
      } finally {
        setDisabled(false);
      }
    });

    removeBtn.addEventListener('click', async () => {
      if (isBusy) return;
      setDisabled(true);
      try {
        const res = await sendSw({
          type: 'UPDATE_SETTINGS',
          patch: { discordWebhookUrl: '' },
        });
        if (res?.snapshot) {
          currentSnapshot = res.snapshot;
          currentLang = res.snapshot.settings?.language || currentLang;
        }
        input.value = '';
        localFeedback = {
          tone: res?.ok ? 'ok' : 'error',
          text: res?.ok ? str('webhookRemovedMsg') : res?.message || str('errUnknown'),
        };
        renderWebhookState(currentSnapshot);
      } finally {
        setDisabled(false);
      }
    });

    return {
      host,
      render: renderWebhookState,
      setDisabled,
      clearFeedback: () => {
        localFeedback = null;
      },
    };
  }

  // ---------- Main View DOM Construction ----------

  function buildSettingsView() {
    const view = el('div', { id: VIEW_ID, className: 'dg-ext-wrap' });

    const pageTitleHeading = el('h1', { textContent: str('pageHeading') });
    const usernameChip = el('span', { className: 'chip', hidden: true });
    const statusBadge = el('span', {
      className: 'dg-ext-badge',
      dataset: { status: 'disabled' },
      textContent: getStrings().status.disabled,
    });

    const langSelect = el(
      'select',
      {
        className: 'dg-ext-lang-select',
        'aria-label': str('languageLabel'),
        title: str('languageLabel'),
      },
      [
        el('option', { value: 'en', textContent: 'English' }),
        el('option', { value: 'pt', textContent: 'Português (BR)' }),
      ]
    );
    langSelect.value = currentLang;

    const openNowBtn = el('button', {
      type: 'button',
      className: 'btn primary',
      textContent: str('openNowFullBtn'),
    });
    const syncBtn = el('button', {
      type: 'button',
      className: 'btn',
      textContent: str('syncBtn'),
    });
    const homeLink = el('a', {
      className: 'btn',
      href: '#/',
      textContent: str('backHome'),
    });

    const head = el('div', { className: 'dg-ext-head' }, [
      el('div', { className: 'dg-ext-title-block' }, [
        pageTitleHeading,
        usernameChip,
        statusBadge,
      ]),
      el('div', { className: 'row' }, [langSelect, openNowBtn, syncBtn, homeLink]),
    ]);

    const noticeText = el('span');
    const noticePanel = el('div', { className: 'panel dg-ext-banner', hidden: true }, [noticeText]);

    // Stats & Pack Bar Panel
    const lblPacks = el('span', { className: 'dg-ext-stat-label', textContent: str('packsLabel') });
    const packsVal = el('strong', { className: 'dg-ext-stat-val', textContent: '--' });
    const bonusSub = el('span', { className: 'dg-ext-stat-sub', textContent: str('notSyncedLabel') });

    const nextLabel = el('span', { className: 'dg-ext-stat-label', textContent: str('nextOpenLabel') });
    const countdownVal = el('strong', { className: 'dg-ext-stat-val', textContent: '--:--' });
    const nextSub = el('span', { className: 'dg-ext-stat-sub', textContent: str('stoppedLabel') });

    const lblOpened = el('span', { className: 'dg-ext-stat-label', textContent: str('statOpened') });
    const openedVal = el('strong', { className: 'dg-ext-stat-val', textContent: '0' });
    const subOpened = el('span', { className: 'dg-ext-stat-sub', textContent: str('statOpenedSub') });

    const lblCards = el('span', { className: 'dg-ext-stat-label', textContent: str('statCards') });
    const cardsVal = el('strong', { className: 'dg-ext-stat-val', textContent: '0' });
    const subCards = el('span', { className: 'dg-ext-stat-sub', textContent: str('statCardsSub') });

    const lblQuests = el('span', { className: 'dg-ext-stat-label', textContent: str('statQuests') });
    const questsVal = el('strong', { className: 'dg-ext-stat-val', textContent: '0' });
    const subQuests = el('span', { className: 'dg-ext-stat-sub', textContent: str('statQuestsSub') });

    const lblGifts = el('span', { className: 'dg-ext-stat-label', textContent: str('statGifts') });
    const giftsVal = el('strong', { className: 'dg-ext-stat-val', textContent: '0' });
    const subGifts = el('span', { className: 'dg-ext-stat-sub', textContent: str('statGiftsSub') });

    const lblFavs = el('span', { className: 'dg-ext-stat-label', textContent: str('statFavs') });
    const favsVal = el('strong', { className: 'dg-ext-stat-val', textContent: '0' });
    const subFavs = el('span', { className: 'dg-ext-stat-sub', textContent: str('statFavsSub') });

    const barFill = el('i', { style: 'width: 0%' });

    const overviewPanel = el('section', { className: 'panel dg-ext-col' }, [
      el('div', { className: 'dg-ext-stats' }, [
        el('div', { className: 'dg-ext-stat-card' }, [lblPacks, packsVal, bonusSub]),
        el('div', { className: 'dg-ext-stat-card' }, [nextLabel, countdownVal, nextSub]),
        el('div', { className: 'dg-ext-stat-card' }, [lblOpened, openedVal, subOpened]),
        el('div', { className: 'dg-ext-stat-card' }, [lblCards, cardsVal, subCards]),
        el('div', { className: 'dg-ext-stat-card' }, [lblQuests, questsVal, subQuests]),
        el('div', { className: 'dg-ext-stat-card' }, [lblGifts, giftsVal, subGifts]),
        el('div', { className: 'dg-ext-stat-card' }, [lblFavs, favsVal, subFavs]),
      ]),
      el('div', { className: 'bar' }, [barFill]),
    ]);

    // Panel 1: Automation & Rewards
    const autoPanelTitle = el('h2', { className: 'dg-ext-panel-title', textContent: str('sectionAutomation') });
    const enabledInput = el('input', { type: 'checkbox' });
    const enabledLabelSpan = el('span', { textContent: str('inSiteMasterSub') });

    const modeSingleInput = el('input', { type: 'radio', name: 'dgMode', value: 'single' });
    const modeSingleTitle = el('strong', { textContent: str('modeSingleTitle') });
    const modeSingleSub = el('small', { className: 'muted', textContent: str('modeSingleSub') });

    const modeFullInput = el('input', { type: 'radio', name: 'dgMode', value: 'full' });
    const modeFullTitle = el('strong', { textContent: str('modeFullTitle') });
    const modeFullSub = el('small', { className: 'muted', textContent: str('modeFullSub') });

    const includeBonusInput = el('input', { type: 'checkbox' });
    const includeBonusSpan = el('span', { textContent: str('includeBonusLabel') });

    const autoClaimQuestsInput = el('input', { type: 'checkbox' });
    const autoClaimQuestsSpan = el('span', { textContent: str('autoClaimQuestsLabel') });
    const questText = el('span', { textContent: str('questsNotSynced') });
    const claimQuestsBtn = el('button', { type: 'button', className: 'btn sm', textContent: str('claimQuestsBtn') });

    const autoClaimGiftInput = el('input', { type: 'checkbox' });
    const autoClaimGiftSpan = el('span', { textContent: str('autoClaimGiftLabel') });
    const giftText = el('span', { textContent: str('giftsDefault') });
    const checkGiftBtn = el('button', { type: 'button', className: 'btn sm', textContent: str('checkGiftBtn') });

    const humanJitterInput = el('input', { type: 'checkbox' });
    const humanJitterSpan = el('span', { textContent: str('humanJitterLabel') });

    const tradeAnalyzerInput = el('input', { type: 'checkbox' });
    const tradeAnalyzerSpan = el('span', { textContent: str('tradeAnalyzerLabel') });

    const autoPanel = el('section', { className: 'panel dg-ext-col' }, [
      autoPanelTitle,
      el('label', { className: 'check' }, [enabledInput, enabledLabelSpan]),
      el('div', { className: 'dg-ext-modes' }, [
        el('label', { className: 'dg-ext-mode' }, [
          modeSingleInput,
          el('span', {}, [modeSingleTitle, modeSingleSub]),
        ]),
        el('label', { className: 'dg-ext-mode' }, [
          modeFullInput,
          el('span', {}, [modeFullTitle, modeFullSub]),
        ]),
      ]),
      el('label', { className: 'check' }, [includeBonusInput, includeBonusSpan]),
      el('label', { className: 'check' }, [autoClaimQuestsInput, autoClaimQuestsSpan]),
      el('div', { className: 'dg-ext-inline-bar' }, [questText, claimQuestsBtn]),
      el('label', { className: 'check' }, [autoClaimGiftInput, autoClaimGiftSpan]),
      el('div', { className: 'dg-ext-inline-bar' }, [giftText, checkGiftBtn]),
      el('label', { className: 'check' }, [humanJitterInput, humanJitterSpan]),
      el('label', { className: 'check' }, [tradeAnalyzerInput, tradeAnalyzerSpan]),
    ]);

    // Panel 2: Auto-Favorite by Rank Range
    const favPanelTitle = el('h2', { className: 'dg-ext-panel-title', textContent: str('sectionFavorites') });
    const favEnabledInput = el('input', { type: 'checkbox' });
    const favGeneralSpan = el('span', { textContent: str('favGeneralLabel') });
    const favGeneralHint = el('span', { className: 'muted small', textContent: str('favGeneralHint') });
    const favFromSpan = el('span', { textContent: str('favRangeFrom') });
    const favMidSpan1 = el('span', { className: 'muted', textContent: str('favRangeMid') });
    const favToSpan1 = el('span', { textContent: str('favRangeTo') });
    const favMinInput = el('input', { type: 'number', min: 1, max: 100000, step: 1, value: 1 });
    const favMaxInput = el('input', { type: 'number', min: 1, max: 100000, step: 1, value: 150 });

    const favHoloEnabledInput = el('input', { type: 'checkbox' });
    const favHoloSpan = el('span', { textContent: str('favHoloLabel') });
    const favHoloHint = el('span', { className: 'muted small', textContent: str('favHoloHint') });
    const favHoloFromSpan = el('span', { textContent: str('favHoloFrom') });
    const favMidSpan2 = el('span', { className: 'muted', textContent: str('favRangeMid') });
    const favToSpan2 = el('span', { textContent: str('favRangeTo') });
    const favHoloMinInput = el('input', { type: 'number', min: 1, max: 100000, step: 1, value: 1 });
    const favHoloMaxInput = el('input', { type: 'number', min: 1, max: 100000, step: 1, value: 150 });

    const saveFavBtn = el('button', { type: 'button', className: 'btn', textContent: str('saveRangesBtn') });
    const applyFavBtn = el('button', { type: 'button', className: 'btn', textContent: str('applyFavsBtn') });
    const favStatusNote = el('p', { className: 'dg-ext-status-note', hidden: true });

    const favPanel = el('section', { className: 'panel dg-ext-col' }, [
      favPanelTitle,
      el('div', { className: 'dg-ext-range-box' }, [
        el('label', { className: 'check' }, [favEnabledInput, favGeneralSpan]),
        favGeneralHint,
        el('div', { className: 'dg-ext-range-inputs' }, [
          el('label', { className: 'field' }, [favFromSpan, favMinInput]),
          favMidSpan1,
          el('label', { className: 'field' }, [favToSpan1, favMaxInput]),
        ]),
      ]),
      el('div', { className: 'dg-ext-range-box' }, [
        el('label', { className: 'check' }, [favHoloEnabledInput, favHoloSpan]),
        favHoloHint,
        el('div', { className: 'dg-ext-range-inputs' }, [
          el('label', { className: 'field' }, [favHoloFromSpan, favHoloMinInput]),
          favMidSpan2,
          el('label', { className: 'field' }, [favToSpan2, favHoloMaxInput]),
        ]),
      ]),
      el('div', { className: 'row' }, [saveFavBtn, applyFavBtn]),
      favStatusNote,
    ]);

    // Panel 3: Discord Webhook (isolated in closed Shadow DOM)
    webhookUi = createIsolatedWebhookPanel();
    const webhookPanelTitle = el('h2', { className: 'dg-ext-panel-title', textContent: str('sectionDiscord') });
    const webhookPanel = el('section', { className: 'panel dg-ext-col' }, [
      webhookPanelTitle,
      webhookUi.host,
    ]);

    // Panel 4: Recent History
    const historyTitleText = document.createTextNode(`${str('sectionHistory')} `);
    const historyCountSpan = el('span', { className: 'muted small', textContent: '(0)' });
    const clearHistoryBtn = el('button', {
      type: 'button',
      className: 'btn sm',
      textContent: str('clearHistoryBtn'),
      hidden: true,
    });
    const historyList = el('ul', { className: 'dg-ext-history' });
    const historyEmpty = el('p', { className: 'muted', textContent: str('historyEmpty') });

    const historyPanel = el('section', { className: 'panel dg-ext-col' }, [
      el('div', { className: 'dg-ext-panel-title' }, [
        el('span', {}, [historyTitleText, historyCountSpan]),
        clearHistoryBtn,
      ]),
      historyList,
      historyEmpty,
    ]);

    view.append(
      head,
      noticePanel,
      overviewPanel,
      el('div', { className: 'split' }, [autoPanel, favPanel]),
      el('div', { className: 'split' }, [webhookPanel, historyPanel])
    );

    // ---------- Event Wiring ----------

    function setControlsDisabled(disabled) {
      isBusy = disabled;
      for (const node of [
        langSelect,
        openNowBtn,
        syncBtn,
        enabledInput,
        modeSingleInput,
        modeFullInput,
        includeBonusInput,
        autoClaimQuestsInput,
        claimQuestsBtn,
        autoClaimGiftInput,
        checkGiftBtn,
        humanJitterInput,
        tradeAnalyzerInput,
        favEnabledInput,
        favHoloEnabledInput,
        saveFavBtn,
        applyFavBtn,
        clearHistoryBtn,
      ]) {
        node.disabled = disabled;
      }
      webhookUi.setDisabled(disabled);
    }

    function readFavoritePatchFromInputs() {
      const min = Math.max(1, Math.floor(Number(favMinInput.value) || 1));
      const max = Math.max(min, Math.floor(Number(favMaxInput.value) || min));
      const holoMin = Math.max(1, Math.floor(Number(favHoloMinInput.value) || 1));
      const holoMax = Math.max(holoMin, Math.floor(Number(favHoloMaxInput.value) || holoMin));

      return {
        autoFavEnabled: favEnabledInput.checked,
        autoFavMinRank: min,
        autoFavMaxRank: max,
        autoFavHoloEnabled: favHoloEnabledInput.checked,
        autoFavHoloMinRank: holoMin,
        autoFavHoloMaxRank: holoMax,
      };
    }

    async function patchSettings(patch) {
      flashNotice = null;
      setControlsDisabled(true);
      try {
        const res = await sendSw({ type: 'UPDATE_SETTINGS', patch });
        if (res?.snapshot) {
          renderView(res.snapshot);
        }
        if (res?.ok && (res.opened > 0 || res.claimedPacks > 0 || res.claimedGift > 0)) {
          const parts = [];
          if (res.opened > 0) parts.push(str('summaryOpened', { count: res.opened }));
          if (res.claimedPacks > 0) parts.push(str('summaryQuests', { count: res.claimedPacks }));
          if (res.claimedGift > 0) parts.push(str('summaryGift', { count: res.claimedGift }));
          if (res.favoritedCount > 0) parts.push(str('summaryFavs', { count: res.favoritedCount }));
          flashNotice = { tone: 'ok', text: `${parts.join(' • ')}.` };
          renderNotice(currentSnapshot);
        } else if (!res?.ok && res?.message) {
          flashNotice = { tone: 'error', text: res.message };
          renderNotice(currentSnapshot);
        }
        return res;
      } finally {
        setControlsDisabled(false);
      }
    }

    langSelect.addEventListener('change', async () => {
      favFeedback = null;
      webhookUi.clearFeedback();
      const res = await patchSettings({ language: langSelect.value });
      if (res?.ok) {
        flashNotice = { tone: 'ok', text: str('languageSaved') };
        renderNotice(currentSnapshot);
      }
    });

    enabledInput.addEventListener('change', () => patchSettings({ enabled: enabledInput.checked }));
    modeSingleInput.addEventListener('change', () => {
      if (modeSingleInput.checked) patchSettings({ mode: 'single' });
    });
    modeFullInput.addEventListener('change', () => {
      if (modeFullInput.checked) patchSettings({ mode: 'full' });
    });
    includeBonusInput.addEventListener('change', () =>
      patchSettings({ includeBonus: includeBonusInput.checked })
    );
    autoClaimQuestsInput.addEventListener('change', () =>
      patchSettings({ autoClaimQuests: autoClaimQuestsInput.checked })
    );
    autoClaimGiftInput.addEventListener('change', () =>
      patchSettings({ autoClaimGift: autoClaimGiftInput.checked })
    );
    humanJitterInput.addEventListener('change', () =>
      patchSettings({ humanJitter: humanJitterInput.checked })
    );
    tradeAnalyzerInput.addEventListener('change', () =>
      patchSettings({ tradeAnalyzerEnabled: tradeAnalyzerInput.checked })
    );

    favEnabledInput.addEventListener('change', () => {
      favFeedback = null;
      patchSettings(readFavoritePatchFromInputs());
    });
    favHoloEnabledInput.addEventListener('change', () => {
      favFeedback = null;
      patchSettings(readFavoritePatchFromInputs());
    });

    saveFavBtn.addEventListener('click', async () => {
      favFeedback = null;
      const res = await patchSettings(readFavoritePatchFromInputs());
      if (res?.ok) {
        favFeedback = { tone: 'ok', text: str('favSavedNote') };
        renderFavoritesSection(currentSnapshot);
      }
    });

    for (const numInput of [favMinInput, favMaxInput, favHoloMinInput, favHoloMaxInput]) {
      numInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveFavBtn.click();
        }
      });
    }

    applyFavBtn.addEventListener('click', async () => {
      if (isBusy) return;
      favFeedback = null;
      setControlsDisabled(true);
      try {
        const saveRes = await sendSw({
          type: 'UPDATE_SETTINGS',
          patch: readFavoritePatchFromInputs(),
        });
        if (!saveRes?.ok) {
          favFeedback = { tone: 'error', text: saveRes?.message || str('errFavCollection') };
          if (saveRes?.snapshot) renderView(saveRes.snapshot);
          return;
        }

        const res = await sendSw({ type: 'APPLY_FAVORITES_NOW' });
        if (res?.snapshot) currentSnapshot = res.snapshot;
        if (res?.busy) {
          favFeedback = { tone: 'error', text: str('busyNotice') };
        } else if (!res?.ok) {
          favFeedback = { tone: 'error', text: res?.message || str('errFavCollection') };
        } else {
          favFeedback = {
            tone: 'ok',
            text:
              res.favoritedCount > 0
                ? str('favAppliedCount', { count: res.favoritedCount, scanned: res.scannedCount })
                : str('favAppliedNone', { scanned: res.scannedCount }),
          };
        }
        renderView(currentSnapshot);
      } finally {
        setControlsDisabled(false);
      }
    });

    openNowBtn.addEventListener('click', async () => {
      if (isBusy) return;
      flashNotice = null;
      setControlsDisabled(true);
      try {
        const res = await sendSw({ type: 'OPEN_NOW' });
        if (res?.snapshot) renderView(res.snapshot);
        if (res?.busy) {
          flashNotice = { tone: 'warn', text: str('busyNotice') };
        } else if (!res?.ok) {
          flashNotice = { tone: 'error', text: res?.message || str('errOpenFailed') };
        } else if (res.opened > 0 || res.claimedPacks > 0 || res.claimedGift > 0) {
          const parts = [];
          if (res.opened > 0) parts.push(str('summaryOpened', { count: res.opened }));
          if (res.claimedPacks > 0) parts.push(str('summaryQuests', { count: res.claimedPacks }));
          if (res.claimedGift > 0) parts.push(str('summaryGift', { count: res.claimedGift }));
          if (res.favoritedCount > 0) parts.push(str('summaryFavs', { count: res.favoritedCount }));
          flashNotice = { tone: 'ok', text: `${parts.join(' • ')}.` };
        } else {
          flashNotice = { tone: 'warn', text: str('nothingToOpen') };
        }
        renderNotice(currentSnapshot);
      } finally {
        setControlsDisabled(false);
      }
    });

    syncBtn.addEventListener('click', async () => {
      if (isBusy) return;
      flashNotice = null;
      setControlsDisabled(true);
      try {
        const res = await sendSw({ type: 'SYNC_NOW' });
        if (res?.snapshot) renderView(res.snapshot);
        if (res?.ok && !res.busy) {
          flashNotice = { tone: 'ok', text: str('syncSuccess') };
          renderNotice(currentSnapshot);
        }
      } finally {
        setControlsDisabled(false);
      }
    });

    claimQuestsBtn.addEventListener('click', async () => {
      if (isBusy) return;
      flashNotice = null;
      setControlsDisabled(true);
      try {
        const res = await sendSw({ type: 'CLAIM_QUESTS_NOW' });
        if (res?.snapshot) renderView(res.snapshot);
        flashNotice = !res?.ok
          ? { tone: 'error', text: res?.message || str('errQuestsFailed') }
          : res.claimedPacks > 0
            ? { tone: 'ok', text: str('questsClaimedBanner', { count: res.claimedPacks }) }
            : { tone: 'warn', text: str('questsNoneReady') };
        renderNotice(currentSnapshot);
      } finally {
        setControlsDisabled(false);
      }
    });

    checkGiftBtn.addEventListener('click', async () => {
      if (isBusy) return;
      flashNotice = null;
      setControlsDisabled(true);
      try {
        const res = await sendSw({ type: 'CHECK_GIFT_NOW' });
        if (res?.snapshot) renderView(res.snapshot);
        flashNotice = !res?.ok
          ? { tone: 'error', text: res?.message || str('errGiftFailed') }
          : res.claimedGift > 0
            ? { tone: 'ok', text: str('giftsClaimedBanner', { count: res.claimedGift }) }
            : { tone: 'warn', text: str('giftsNoneNow') };
        renderNotice(currentSnapshot);
      } finally {
        setControlsDisabled(false);
      }
    });

    clearHistoryBtn.addEventListener('click', async () => {
      const res = await sendSw({ type: 'CLEAR_HISTORY' });
      if (res?.ok && res.snapshot) {
        renderView(res.snapshot);
      }
    });

    // ---------- Sub-Renderers ----------

    function applyStaticTranslations() {
      document.title = str('pageTitle');
      pageTitleHeading.textContent = str('pageHeading');
      langSelect.setAttribute('aria-label', str('languageLabel'));
      langSelect.title = str('languageLabel');
      openNowBtn.textContent = str('openNowFullBtn');
      syncBtn.textContent = str('syncBtn');
      homeLink.textContent = str('backHome');

      lblPacks.textContent = str('packsLabel');
      lblOpened.textContent = str('statOpened');
      subOpened.textContent = str('statOpenedSub');
      lblCards.textContent = str('statCards');
      subCards.textContent = str('statCardsSub');
      lblQuests.textContent = str('statQuests');
      subQuests.textContent = str('statQuestsSub');
      lblGifts.textContent = str('statGifts');
      subGifts.textContent = str('statGiftsSub');
      lblFavs.textContent = str('statFavs');
      subFavs.textContent = str('statFavsSub');

      autoPanelTitle.textContent = str('sectionAutomation');
      enabledLabelSpan.textContent = str('inSiteMasterSub');
      modeSingleTitle.textContent = str('modeSingleTitle');
      modeSingleSub.textContent = str('modeSingleSub');
      modeFullTitle.textContent = str('modeFullTitle');
      modeFullSub.textContent = str('modeFullSub');
      includeBonusSpan.textContent = str('includeBonusLabel');
      autoClaimQuestsSpan.textContent = str('autoClaimQuestsLabel');
      autoClaimGiftSpan.textContent = str('autoClaimGiftLabel');
      checkGiftBtn.textContent = str('checkGiftBtn');
      humanJitterSpan.textContent = str('humanJitterLabel');
      tradeAnalyzerSpan.textContent = str('tradeAnalyzerLabel');

      favPanelTitle.textContent = str('sectionFavorites');
      favGeneralSpan.textContent = str('favGeneralLabel');
      favGeneralHint.textContent = str('favGeneralHint');
      favFromSpan.textContent = str('favRangeFrom');
      favMidSpan1.textContent = str('favRangeMid');
      favToSpan1.textContent = str('favRangeTo');
      favHoloSpan.textContent = str('favHoloLabel');
      favHoloHint.textContent = str('favHoloHint');
      favHoloFromSpan.textContent = str('favHoloFrom');
      favMidSpan2.textContent = str('favRangeMid');
      favToSpan2.textContent = str('favRangeTo');
      saveFavBtn.textContent = str('saveRangesBtn');
      applyFavBtn.textContent = str('applyFavsBtn');

      webhookPanelTitle.textContent = str('sectionDiscord');
      historyTitleText.nodeValue = `${str('sectionHistory')} `;
      clearHistoryBtn.textContent = str('clearHistoryBtn');
      historyEmpty.textContent = str('historyEmpty');
    }

    function renderNotice(snapshot) {
      if (!snapshot) return;
      const { runtime } = snapshot;

      if (flashNotice) {
        noticePanel.hidden = false;
        noticePanel.dataset.tone = flashNotice.tone;
        noticeText.textContent = flashNotice.text;
        return;
      }

      if (runtime.lastError) {
        noticePanel.hidden = false;
        noticePanel.dataset.tone = runtime.status === 'paused_error' ? 'error' : 'warn';
        noticeText.textContent = runtime.lastError;
        return;
      }

      noticePanel.hidden = true;
    }

    function renderCountdown(snapshot) {
      if (!snapshot) return;
      const { runtime, settings } = snapshot;
      nextLabel.textContent =
        runtime.status === 'waiting_server' ? str('nextRetryLabel') : str('nextOpenLabel');

      if (!settings.enabled || !runtime.nextRunAt) {
        countdownVal.textContent = '--:--';
        nextSub.textContent = settings.enabled ? str('waitingLabel') : str('stoppedLabel');
        return;
      }

      const left = runtime.nextRunAt - Date.now();
      if (left <= 0) {
        countdownVal.textContent = '00:00';
        nextSub.textContent = str('checkingLabel');
        return;
      }
      countdownVal.textContent = formatCountdown(left);
      nextSub.textContent = str('atTime', { time: formatClockTime(runtime.nextRunAt) });
    }

    function renderFavoritesSection(snapshot) {
      if (!snapshot) return;
      const { settings, runtime } = snapshot;

      favEnabledInput.checked = Boolean(settings.autoFavEnabled);
      if (document.activeElement !== favMinInput) {
        favMinInput.value = String(settings.autoFavMinRank ?? 1);
      }
      if (document.activeElement !== favMaxInput) {
        favMaxInput.value = String(settings.autoFavMaxRank ?? 150);
      }

      favHoloEnabledInput.checked = Boolean(settings.autoFavHoloEnabled);
      if (document.activeElement !== favHoloMinInput) {
        favHoloMinInput.value = String(settings.autoFavHoloMinRank ?? 1);
      }
      if (document.activeElement !== favHoloMaxInput) {
        favHoloMaxInput.value = String(settings.autoFavHoloMaxRank ?? 150);
      }

      if (favFeedback) {
        favStatusNote.hidden = false;
        favStatusNote.dataset.tone = favFeedback.tone;
        favStatusNote.textContent = favFeedback.text;
      } else if (runtime.lastFavError) {
        favStatusNote.hidden = false;
        favStatusNote.dataset.tone = 'error';
        favStatusNote.textContent = runtime.lastFavError;
      } else if (runtime.lastFavAt) {
        favStatusNote.hidden = false;
        favStatusNote.dataset.tone = 'ok';
        favStatusNote.textContent = str('favLastAt', { time: formatClockTime(runtime.lastFavAt) });
      } else {
        favStatusNote.hidden = true;
      }
    }

    function renderHistorySection(history) {
      const items = Array.isArray(history) ? history : [];
      historyCountSpan.textContent = `(${items.length})`;
      historyList.textContent = '';

      if (items.length === 0) {
        historyEmpty.hidden = false;
        clearHistoryBtn.hidden = true;
        return;
      }

      historyEmpty.hidden = true;
      clearHistoryBtn.hidden = false;

      const frag = document.createDocumentFragment();
      for (const card of items) {
        const tierLower = String(card.tier || 'common').toLowerCase();
        const main = el('div', { className: 'row', style: 'gap: 6px; min-width: 0;' }, [
          el('strong', { textContent: card.name || 'Unknown' }),
          card.isNewHolo || card.isNew
            ? el('span', {
                className: 'dg-ext-tag dg-ext-tag-new',
                textContent: card.isNewHolo ? 'NEW HOLO' : 'NEW',
              })
            : null,
          card.holo
            ? el('span', { className: 'dg-ext-tag dg-ext-tag-holo', textContent: 'HOLO' })
            : null,
        ]);

        const meta = el('div', { className: 'row', style: 'gap: 8px; flex-shrink: 0;' }, [
          card.tier
            ? el('span', {
                className: `tier-text t-${tierLower}`,
                textContent: String(card.tier).toUpperCase(),
              })
            : null,
          card.rank !== null && card.rank !== undefined
            ? el('span', { className: 'muted', textContent: `#${card.rank}` })
            : null,
          card.timestamp
            ? el('span', { className: 'muted', textContent: formatClockTime(card.timestamp) })
            : null,
        ]);

        frag.append(
          el(
            'li',
            { className: 'dg-ext-history-item', dataset: { tier: tierLower } },
            [main, meta]
          )
        );
      }
      historyList.append(frag);
    }

    function renderView(snapshot) {
      if (!snapshot) return;
      currentSnapshot = snapshot;
      currentLang = snapshot.settings?.language || currentLang;
      const { settings, runtime, stats, history } = snapshot;

      syncNavLink();
      applyStaticTranslations();

      if (document.activeElement !== langSelect) {
        langSelect.value = currentLang;
      }

      if (runtime.username) {
        usernameChip.textContent = `@${runtime.username}`;
        usernameChip.hidden = false;
      } else {
        usernameChip.hidden = true;
      }

      const statusKey = runtime.status || 'disabled';
      statusBadge.dataset.status = statusKey;
      statusBadge.textContent = getStrings().status?.[statusKey] || getStrings().status.disabled;

      if (runtime.packState) {
        packsVal.textContent = `${runtime.packState.packs}/${runtime.packState.cap}`;
        bonusSub.textContent =
          runtime.packState.bonus > 0
            ? str('bonusValue', { count: runtime.packState.bonus })
            : str('noBonusLabel');
        const pct = Math.min(100, (100 * runtime.packState.packs) / Math.max(1, runtime.packState.cap));
        barFill.style.width = `${pct}%`;
      } else {
        packsVal.textContent = '--';
        bonusSub.textContent = str('notSyncedLabel');
        barFill.style.width = '0%';
      }

      openedVal.textContent = String(stats.totalPacksOpened || 0);
      cardsVal.textContent = String(stats.totalCardsPulled || 0);
      questsVal.textContent = String(stats.totalQuestPacksClaimed || 0);
      giftsVal.textContent = String(stats.totalGiftPacksClaimed || 0);
      favsVal.textContent = String(stats.totalCardsFavorited || 0);

      enabledInput.checked = Boolean(settings.enabled);
      modeSingleInput.checked = settings.mode !== 'full';
      modeFullInput.checked = settings.mode === 'full';
      includeBonusInput.checked = Boolean(settings.includeBonus);
      autoClaimQuestsInput.checked = settings.autoClaimQuests !== false;
      autoClaimGiftInput.checked = settings.autoClaimGift !== false;
      humanJitterInput.checked = Boolean(settings.humanJitter);
      tradeAnalyzerInput.checked = settings.tradeAnalyzerEnabled !== false;

      const qs = runtime.questState;
      if (runtime.lastQuestError) {
        questText.textContent = str('questsErrorPrefix', { error: runtime.lastQuestError });
        claimQuestsBtn.hidden = false;
        claimQuestsBtn.textContent = str('claimQuestsBtn');
      } else if (!qs) {
        questText.textContent = str('questsNotSynced');
        claimQuestsBtn.hidden = false;
        claimQuestsBtn.textContent = str('claimQuestsBtn');
      } else if (!qs.open) {
        questText.textContent = str('questsClosed', { name: qs.name });
        claimQuestsBtn.hidden = true;
      } else if (qs.ready > 0) {
        questText.textContent = str('questsReady', { count: qs.ready });
        claimQuestsBtn.hidden = false;
        claimQuestsBtn.textContent = str('questsClaimBtnReady', { count: qs.ready });
      } else {
        questText.textContent = str('questsProgress', {
          done: qs.completedStages,
          total: qs.totalStages,
        });
        claimQuestsBtn.hidden = false;
        claimQuestsBtn.textContent = str('claimQuestsBtn');
      }

      if (runtime.lastGiftError) {
        giftText.textContent = str('giftsErrorPrefix', { error: runtime.lastGiftError });
      } else if (runtime.giftAvailable) {
        giftText.textContent = str('giftsAvailable');
      } else if (runtime.lastGiftClaimAt) {
        giftText.textContent = str('giftsLastClaim', { time: formatClockTime(runtime.lastGiftClaimAt) });
      } else if (runtime.lastGiftCheckAt) {
        giftText.textContent = str('giftsNoneChecked', { time: formatClockTime(runtime.lastGiftCheckAt) });
      } else {
        giftText.textContent = str('giftsDefault');
      }

      renderCountdown(snapshot);
      renderNotice(snapshot);
      renderFavoritesSection(snapshot);
      webhookUi.render(snapshot);
      renderHistorySection(history);
    }

    view.__dgRender = renderView;
    view.__dgRenderCountdown = renderCountdown;
    return view;
  }

  // ---------- Mounting & Lifecycle ----------

  function observeActiveMain(main) {
    if (!main || main === observedMain) return;
    if (mainObserver) mainObserver.disconnect();
    observedMain = main;
    mainObserver = new MutationObserver(() => {
      if (isExtRoute()) {
        ensureViewMounted();
      }
    });
    mainObserver.observe(main, { childList: true, subtree: false });
  }

  function ensureViewMounted() {
    if (!isExtRoute()) return;
    ensureStyles();

    const main =
      document.querySelector('main#main:not([inert])') ||
      document.getElementById('main');
    if (!main) return;

    observeActiveMain(main);
    document.title = str('pageTitle');

    if (!viewInstance) {
      viewInstance = buildSettingsView();
    }

    if (main.firstElementChild !== viewInstance || main.children.length !== 1) {
      main.textContent = '';
      main.append(viewInstance);
      if (currentSnapshot && viewInstance.__dgRender) {
        viewInstance.__dgRender(currentSnapshot);
      }
      refreshSnapshot();
    }
  }

  async function refreshSnapshot() {
    const res = await sendSw({ type: 'GET_SNAPSHOT' });
    if (res?.ok && res.snapshot) {
      currentSnapshot = res.snapshot;
      currentLang = res.snapshot.settings?.language || currentLang;
      syncNavLink();
      if (viewInstance && viewInstance.isConnected && viewInstance.__dgRender) {
        viewInstance.__dgRender(currentSnapshot);
      }
    }
  }

  function handleRouteChange() {
    syncNavLink();
    if (isExtRoute()) {
      ensureViewMounted();
      requestAnimationFrame(ensureViewMounted);
      setTimeout(ensureViewMounted, 50);
    }
  }

  async function loadInitialLanguage() {
    try {
      const data = await chrome.storage.local.get('dg_settings');
      const storedLang = data?.dg_settings?.language;
      if (storedLang === 'pt' || storedLang === 'en') {
        currentLang = storedLang;
        syncNavLink();
      }
    } catch {
      // Ignore if storage unavailable; refreshSnapshot will sync
    }
  }

  function init() {
    ensureStyles();
    syncNavLink();
    loadInitialLanguage();

    if (document.body && !routeObserver) {
      routeObserver = new MutationObserver(() => {
        syncNavLink();
        if (isExtRoute()) {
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
          syncNavLink();
        }
        if (
          'dg_settings' in changes ||
          'dg_runtime' in changes ||
          'dg_history' in changes ||
          'dg_stats' in changes
        ) {
          refreshSnapshot();
        }
      });
    }

    if (!countdownTimer) {
      countdownTimer = setInterval(() => {
        if (isExtRoute() && currentSnapshot && viewInstance?.isConnected) {
          viewInstance.__dgRenderCountdown(currentSnapshot);
        }
      }, 1000);
    }

    if (isExtRoute()) {
      handleRouteChange();
    }
  }

  function navigate() {
    if (location.hash === EXT_HASH) {
      ensureViewMounted();
    } else {
      location.hash = EXT_HASH;
    }
  }

  globalThis.__DG_EXT_UI__ = { init, navigate };
})();