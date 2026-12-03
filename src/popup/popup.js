import { MSG, STATUS, STORAGE_KEYS } from '../core/constants.js';
import { getLocaleStrings, normalizeLanguage, t } from '../core/i18n.js';
import { formatCountdown } from '../core/scheduler.js';

const els = {
  popupTitle: document.getElementById('popupTitle'),
  usernameLabel: document.getElementById('usernameLabel'),
  languageSelect: document.getElementById('languageSelect'),
  statusBadge: document.getElementById('statusBadge'),
  noticeBanner: document.getElementById('noticeBanner'),
  noticeText: document.getElementById('noticeText'),
  packsLabel: document.getElementById('packsLabel'),
  packsValue: document.getElementById('packsValue'),
  bonusValue: document.getElementById('bonusValue'),
  nextLabel: document.getElementById('nextLabel'),
  countdownValue: document.getElementById('countdownValue'),
  nextTimeValue: document.getElementById('nextTimeValue'),
  packsProgress: document.getElementById('packsProgress'),
  statOpenedLabel: document.getElementById('statOpenedLabel'),
  statsPacksValue: document.getElementById('statsPacksValue'),
  statQuestLabel: document.getElementById('statQuestLabel'),
  statsQuestValue: document.getElementById('statsQuestValue'),
  statGiftLabel: document.getElementById('statGiftLabel'),
  statsGiftValue: document.getElementById('statsGiftValue'),
  statFavLabel: document.getElementById('statFavLabel'),
  statsFavValue: document.getElementById('statsFavValue'),
  masterTitle: document.getElementById('masterTitle'),
  masterSub: document.getElementById('masterSub'),
  enabledInput: document.getElementById('enabledInput'),
  openSettingsTabBtn: document.getElementById('openSettingsTabBtn'),
  openNowBtn: document.getElementById('openNowBtn'),
  syncBtn: document.getElementById('syncBtn'),
  popupFooter: document.getElementById('popupFooter'),
};

let currentSnapshot = null;
let flashNotice = null;
let isBusy = false;

function getLang() {
  return normalizeLanguage(currentSnapshot?.settings?.language);
}

function formatClockTime(epochMs) {
  if (!epochMs) return '';
  const strings = getLocaleStrings(getLang());
  return new Date(epochMs).toLocaleTimeString(strings.localeTag, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function setButtonsDisabled(disabled) {
  isBusy = disabled;
  els.languageSelect.disabled = disabled;
  els.enabledInput.disabled = disabled;
  els.openNowBtn.disabled = disabled;
  els.syncBtn.disabled = disabled;
}

function applyLocaleText(lang) {
  const strings = getLocaleStrings(lang);
  document.documentElement.lang = strings.htmlLang;
  els.popupTitle.textContent = strings.popupTitle;
  els.languageSelect.setAttribute('aria-label', strings.languageLabel);
  els.languageSelect.title = strings.languageLabel;
  els.packsLabel.textContent = strings.packsLabel;
  els.statOpenedLabel.textContent = strings.statOpened;
  els.statQuestLabel.textContent = strings.statQuests;
  els.statGiftLabel.textContent = strings.statGifts;
  els.statFavLabel.textContent = strings.statFavs;
  els.masterTitle.textContent = strings.masterTitle;
  els.masterSub.textContent = strings.popupMasterSub;
  els.openSettingsTabBtn.textContent = strings.openSiteSettingsBtn;
  els.openNowBtn.textContent = strings.openNowBtn;
  els.syncBtn.textContent = strings.syncBtn;
  els.popupFooter.textContent = strings.popupFooter;
}

function renderBanner(snapshot) {
  const { runtime, hasOpenTab } = snapshot;
  const lang = getLang();

  if (flashNotice) {
    els.noticeBanner.hidden = false;
    els.noticeBanner.dataset.tone = flashNotice.tone;
    els.noticeText.textContent = flashNotice.text;
    return;
  }

  if (runtime.lastError) {
    els.noticeBanner.hidden = false;
    els.noticeBanner.dataset.tone =
      runtime.status === STATUS.PAUSED_ERROR ? 'error' : 'warn';
    els.noticeText.textContent = runtime.lastError;
    return;
  }

  if (!hasOpenTab) {
    els.noticeBanner.hidden = false;
    els.noticeBanner.dataset.tone = 'warn';
    els.noticeText.textContent = t(lang, 'noTabBanner');
    return;
  }

  els.noticeBanner.hidden = true;
}

function renderCountdown(snapshot) {
  const { runtime, settings } = snapshot;
  const lang = getLang();

  els.nextLabel.textContent =
    runtime.status === STATUS.WAITING_SERVER ? t(lang, 'nextRetryLabel') : t(lang, 'nextOpenLabel');

  if (!settings.enabled || !runtime.nextRunAt) {
    els.countdownValue.textContent = '--:--';
    els.nextTimeValue.textContent = settings.enabled ? t(lang, 'waitingLabel') : t(lang, 'stoppedLabel');
    return;
  }

  const remainingMs = runtime.nextRunAt - Date.now();
  if (remainingMs <= 0) {
    els.countdownValue.textContent = '00:00';
    els.nextTimeValue.textContent = t(lang, 'checkingLabel');
    return;
  }

  els.countdownValue.textContent = formatCountdown(remainingMs);
  els.nextTimeValue.textContent = t(lang, 'atTime', { time: formatClockTime(runtime.nextRunAt) });
}

function render(snapshot) {
  if (!snapshot) return;
  currentSnapshot = snapshot;

  const { settings, runtime, stats } = snapshot;
  const lang = getLang();
  const strings = getLocaleStrings(lang);

  applyLocaleText(lang);
  if (document.activeElement !== els.languageSelect) {
    els.languageSelect.value = lang;
  }

  if (runtime.username) {
    els.usernameLabel.textContent = `@${runtime.username}`;
    els.usernameLabel.hidden = false;
  } else {
    els.usernameLabel.hidden = true;
  }

  const statusKey = runtime.status || STATUS.DISABLED;
  els.statusBadge.dataset.status = statusKey;
  els.statusBadge.textContent = strings.status[statusKey] || strings.status[STATUS.DISABLED];

  if (runtime.packState) {
    els.packsValue.textContent = `${runtime.packState.packs}/${runtime.packState.cap}`;
    const hasBonus = runtime.packState.bonus > 0;
    els.bonusValue.textContent = hasBonus
      ? t(lang, 'bonusValue', { count: runtime.packState.bonus })
      : t(lang, 'noBonusLabel');
    els.bonusValue.dataset.hasBonus = hasBonus ? 'true' : 'false';
    els.packsProgress.max = runtime.packState.cap;
    els.packsProgress.value = Math.min(runtime.packState.packs, runtime.packState.cap);
  } else {
    els.packsValue.textContent = '--';
    els.bonusValue.textContent = t(lang, 'notSyncedLabel');
    els.bonusValue.dataset.hasBonus = 'false';
    els.packsProgress.value = 0;
  }

  els.statsPacksValue.textContent = String(stats.totalPacksOpened || 0);
  els.statsQuestValue.textContent = String(stats.totalQuestPacksClaimed || 0);
  els.statsGiftValue.textContent = String(stats.totalGiftPacksClaimed || 0);
  els.statsFavValue.textContent = String(stats.totalCardsFavorited || 0);

  els.enabledInput.checked = Boolean(settings.enabled);

  renderCountdown(snapshot);
  renderBanner(snapshot);
}

async function sendAction(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (err) {
    return { ok: false, message: err?.message || t(getLang(), 'errCommWithExt') };
  }
}

async function loadSnapshot() {
  const res = await sendAction({ type: MSG.GET_SNAPSHOT });
  if (res?.ok && res.snapshot) {
    render(res.snapshot);
  }
}

els.languageSelect.addEventListener('change', async (e) => {
  flashNotice = null;
  setButtonsDisabled(true);
  try {
    const res = await sendAction({
      type: MSG.UPDATE_SETTINGS,
      patch: { language: e.target.value },
    });
    if (res?.snapshot) render(res.snapshot);
  } finally {
    setButtonsDisabled(false);
  }
});

els.enabledInput.addEventListener('change', async (e) => {
  flashNotice = null;
  setButtonsDisabled(true);
  try {
    const res = await sendAction({
      type: MSG.UPDATE_SETTINGS,
      patch: { enabled: e.target.checked },
    });
    if (res?.snapshot) render(res.snapshot);
  } finally {
    setButtonsDisabled(false);
  }
});

els.openSettingsTabBtn.addEventListener('click', async () => {
  await sendAction({ type: MSG.OPEN_EXT_SETTINGS_TAB });
  window.close();
});

els.openNowBtn.addEventListener('click', async () => {
  if (isBusy) return;
  flashNotice = null;
  setButtonsDisabled(true);
  try {
    const res = await sendAction({ type: MSG.OPEN_NOW });
    if (res?.snapshot) render(res.snapshot);
    const lang = getLang();
    if (res?.busy) {
      flashNotice = { tone: 'warn', text: t(lang, 'busyNotice') };
    } else if (!res?.ok) {
      flashNotice = { tone: 'error', text: res?.message || t(lang, 'errOpenFailed') };
    } else if (res.opened > 0 || res.claimedPacks > 0 || res.claimedGift > 0) {
      const parts = [];
      if (res.opened > 0) parts.push(t(lang, 'summaryOpened', { count: res.opened }));
      if (res.claimedPacks > 0) parts.push(t(lang, 'summaryQuests', { count: res.claimedPacks }));
      if (res.claimedGift > 0) parts.push(t(lang, 'summaryGift', { count: res.claimedGift }));
      if (res.favoritedCount > 0) parts.push(t(lang, 'summaryFavs', { count: res.favoritedCount }));
      flashNotice = { tone: 'ok', text: `${parts.join(' • ')}.` };
    } else {
      flashNotice = { tone: 'warn', text: t(lang, 'nothingToOpen') };
    }
    if (currentSnapshot) renderBanner(currentSnapshot);
  } finally {
    setButtonsDisabled(false);
  }
});

els.syncBtn.addEventListener('click', async () => {
  if (isBusy) return;
  flashNotice = null;
  setButtonsDisabled(true);
  try {
    const res = await sendAction({ type: MSG.SYNC_NOW });
    if (res?.snapshot) render(res.snapshot);
    if (res?.ok && !res.busy) {
      flashNotice = { tone: 'ok', text: t(getLang(), 'syncSuccess') };
      if (currentSnapshot) renderBanner(currentSnapshot);
    }
  } finally {
    setButtonsDisabled(false);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (
    STORAGE_KEYS.SETTINGS in changes ||
    STORAGE_KEYS.RUNTIME in changes ||
    STORAGE_KEYS.STATS in changes
  ) {
    loadSnapshot();
  }
});

setInterval(() => {
  if (currentSnapshot) renderCountdown(currentSnapshot);
}, 1000);

document.addEventListener('DOMContentLoaded', async () => {
  await loadSnapshot();
});
