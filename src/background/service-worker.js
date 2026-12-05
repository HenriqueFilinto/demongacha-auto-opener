import {
  ALARM_NAME,
  DEFAULT_RUNTIME,
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  ERROR_CODES,
  GIFT_ALARM_NAME,
  HARD_PAUSE_ERRORS,
  LIMITS,
  MODES,
  MSG,
  SESSION_KEYS,
  STATUS,
  STORAGE_KEYS,
  TARGET_ORIGIN,
  TARGET_TAB_PATTERN,
  TARGET_URL,
  TRANSIENT_BACKOFF_ERRORS,
} from '../core/constants.js';
import {
  buildDiscordPullPayloads,
  buildDiscordTestPayload,
  maskDiscordWebhookUrl,
  postDiscordWebhook,
  validateDiscordWebhookUrl,
} from '../core/discord.js';
import { collectCardsToFavorite, normalizeRankRange } from '../core/favorites.js';
import { isGiftClaimable, normalizeGiftState } from '../core/gifts.js';
import { getLocaleStrings, normalizeLanguage, t } from '../core/i18n.js';
import { normalizeQuestState, shouldClaimQuests } from '../core/quests.js';
import {
  buildThemeCss,
  DEFAULT_THEME,
  normalizeTheme,
  THEME_PRESETS,
  validateThemePatch,
} from '../core/themes.js';
import { analyzeTrade } from '../core/trade-analyzer.js';
import {
  appendHistory,
  computeBackoffDelayMs,
  computeNextRunAt,
  decideManualOpenCount,
  decideOpenCount,
  normalizePackState,
  normalizePulledCards,
} from '../core/scheduler.js';

// ---------- Storage Helpers ----------

async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const merged = { ...DEFAULT_SETTINGS, ...(data[STORAGE_KEYS.SETTINGS] || {}) };
  merged.language = normalizeLanguage(merged.language);
  return merged;
}

async function getThemeConfig() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.THEME);
  return normalizeTheme(data[STORAGE_KEYS.THEME]);
}

function getThemeErrorMessage(lang, errorCode) {
  switch (errorCode) {
    case 'IMAGE_TOO_LARGE':
      return t(lang, 'themesErrImageTooLarge');
    case 'INVALID_IMAGE_URL':
      return t(lang, 'themesErrInvalidImageUrl');
    default:
      return t(lang, 'themesErrInvalidTheme');
  }
}

async function saveSettings(patch) {
  const current = await getSettings();
  const nextLang =
    'language' in patch ? normalizeLanguage(patch.language) : current.language;

  let discordWebhookUrl = current.discordWebhookUrl;
  if ('discordWebhookUrl' in patch) {
    const check = validateDiscordWebhookUrl(patch.discordWebhookUrl, nextLang);
    if (!check.ok) {
      throw new Error(check.error);
    }
    discordWebhookUrl = check.normalized;
  }

  const normalRange = normalizeRankRange(
    'autoFavMinRank' in patch ? patch.autoFavMinRank : current.autoFavMinRank,
    'autoFavMaxRank' in patch ? patch.autoFavMaxRank : current.autoFavMaxRank,
    DEFAULT_SETTINGS.autoFavMinRank,
    DEFAULT_SETTINGS.autoFavMaxRank
  );

  const holoRange = normalizeRankRange(
    'autoFavHoloMinRank' in patch ? patch.autoFavHoloMinRank : current.autoFavHoloMinRank,
    'autoFavHoloMaxRank' in patch ? patch.autoFavHoloMaxRank : current.autoFavHoloMaxRank,
    DEFAULT_SETTINGS.autoFavHoloMinRank,
    DEFAULT_SETTINGS.autoFavHoloMaxRank
  );

  const next = {
    language: nextLang,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    mode:
      patch.mode === MODES.FULL
        ? MODES.FULL
        : patch.mode === MODES.SINGLE
          ? MODES.SINGLE
          : current.mode,
    includeBonus:
      typeof patch.includeBonus === 'boolean' ? patch.includeBonus : current.includeBonus,
    humanJitter:
      typeof patch.humanJitter === 'boolean' ? patch.humanJitter : current.humanJitter,
    autoClaimQuests:
      typeof patch.autoClaimQuests === 'boolean'
        ? patch.autoClaimQuests
        : current.autoClaimQuests,
    autoClaimGift:
      typeof patch.autoClaimGift === 'boolean'
        ? patch.autoClaimGift
        : current.autoClaimGift,
    autoFavEnabled:
      typeof patch.autoFavEnabled === 'boolean'
        ? patch.autoFavEnabled
        : current.autoFavEnabled,
    autoFavMinRank: normalRange.min,
    autoFavMaxRank: normalRange.max,
    autoFavHoloEnabled:
      typeof patch.autoFavHoloEnabled === 'boolean'
        ? patch.autoFavHoloEnabled
        : current.autoFavHoloEnabled,
    autoFavHoloMinRank: holoRange.min,
    autoFavHoloMaxRank: holoRange.max,
    tradeAnalyzerEnabled:
      typeof patch.tradeAnalyzerEnabled === 'boolean'
        ? patch.tradeAnalyzerEnabled
        : current.tradeAnalyzerEnabled,
    discordWebhookUrl,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

async function getRuntime() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.RUNTIME);
  return { ...DEFAULT_RUNTIME, ...(data[STORAGE_KEYS.RUNTIME] || {}) };
}

async function saveRuntime(patch) {
  const current = await getRuntime();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.RUNTIME]: next });
  await updateBadge(next);
  return next;
}

async function getHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  return Array.isArray(data[STORAGE_KEYS.HISTORY]) ? data[STORAGE_KEYS.HISTORY] : [];
}

async function getStats() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.STATS);
  return { ...DEFAULT_STATS, ...(data[STORAGE_KEYS.STATS] || {}) };
}

function sanitizeSnapshotForContent(snapshot) {
  if (!snapshot) return snapshot;
  const lang = snapshot.settings?.language || DEFAULT_SETTINGS.language;
  const rawWebhook = snapshot.settings?.discordWebhookUrl || '';
  return {
    ...snapshot,
    settings: {
      ...snapshot.settings,
      discordWebhookUrl: '',
      hasDiscordWebhook: Boolean(rawWebhook),
      discordWebhookPreview: maskDiscordWebhookUrl(rawWebhook, lang),
    },
  };
}

function sanitizeResponseForSender(res, sender) {
  if (!sender?.tab || !res?.snapshot) {
    return res;
  }
  return {
    ...res,
    snapshot: sanitizeSnapshotForContent(res.snapshot),
  };
}

async function getSnapshot() {
  const [settings, runtime, history, stats, tabs] = await Promise.all([
    getSettings(),
    getRuntime(),
    getHistory(),
    getStats(),
    queryTargetTabs(),
  ]);
  const lang = settings.language;
  return {
    settings: {
      ...settings,
      hasDiscordWebhook: Boolean(settings.discordWebhookUrl),
      discordWebhookPreview: maskDiscordWebhookUrl(settings.discordWebhookUrl, lang),
    },
    runtime,
    history,
    stats,
    strings: getLocaleStrings(lang),
    hasOpenTab: tabs.length > 0,
  };
}

// ---------- Localized Error Formatting ----------

function formatErrorMessage(errResult, lang) {
  if (!errResult) {
    return t(lang, 'errUnknown');
  }
  const code = errResult.errorCode;
  if (code === ERROR_CODES.NOT_LOGGED_IN) {
    return t(lang, 'errNotLoggedIn');
  }
  if (code === ERROR_CODES.RULES_PENDING) {
    return t(lang, 'errRulesPending');
  }
  if (code === ERROR_CODES.RATE_LIMITED) {
    return errResult.retryAfter
      ? t(lang, 'errRateLimitedWait', { seconds: errResult.retryAfter })
      : t(lang, 'errRateLimited');
  }
  if (code === ERROR_CODES.FORBIDDEN_OR_CHALLENGE) {
    return errResult.apiMessage || t(lang, 'errForbidden', { status: errResult.status || 403 });
  }
  if (code === ERROR_CODES.SERVER_MAINTENANCE) {
    return errResult.apiMessage || t(lang, 'errMaintenance', { status: errResult.status || 503 });
  }
  if (code === ERROR_CODES.NETWORK_ERROR && errResult.isTimeout) {
    return t(lang, 'errNetworkTimeout');
  }
  return errResult.message || t(lang, 'errUnknown');
}

// ---------- Alarm Helpers ----------

async function syncGiftSchedule(settings, nowMs = Date.now()) {
  if (settings.enabled && settings.autoClaimGift) {
    const jitterMs = settings.humanJitter
      ? Math.floor(Math.random() * LIMITS.GIFT_JITTER_MAX_MS)
      : 0;
    await chrome.alarms.create(GIFT_ALARM_NAME, {
      when: nowMs + LIMITS.GIFT_POLL_INTERVAL_MS + jitterMs,
    });
  } else {
    await chrome.alarms.clear(GIFT_ALARM_NAME);
  }
}

async function clearAllAlarms() {
  await Promise.all([
    chrome.alarms.clear(ALARM_NAME),
    chrome.alarms.clear(GIFT_ALARM_NAME),
  ]);
}

// ---------- Badge Helper ----------

async function updateBadge(runtime) {
  try {
    switch (runtime.status) {
      case STATUS.PAUSED_ERROR:
        await chrome.action.setBadgeText({ text: '!' });
        await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
        break;
      case STATUS.WAITING_TAB:
        await chrome.action.setBadgeText({ text: 'TAB' });
        await chrome.action.setBadgeBackgroundColor({ color: '#d97706' });
        break;
      case STATUS.WAITING_SERVER: {
        const text =
          runtime.lastErrorCode === ERROR_CODES.SERVER_MAINTENANCE ? 'MNT' : 'NET';
        await chrome.action.setBadgeText({ text });
        await chrome.action.setBadgeBackgroundColor({ color: '#d97706' });
        break;
      }
      case STATUS.RUNNING:
        await chrome.action.setBadgeText({ text: '...' });
        await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
        break;
      case STATUS.SCHEDULED: {
        const packsText =
          runtime.packState && Number.isFinite(runtime.packState.packs)
            ? String(runtime.packState.packs)
            : 'ON';
        await chrome.action.setBadgeText({ text: packsText });
        await chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
        break;
      }
      default:
        await chrome.action.setBadgeText({ text: '' });
        break;
    }
  } catch (err) {
    console.warn('Badge update failed:', err?.message);
  }
}

// ---------- Concurrency Lock (chrome.storage.session) ----------

async function acquireLock() {
  const now = Date.now();
  const data = await chrome.storage.session.get(SESSION_KEYS.LOCK);
  const existing = data[SESSION_KEYS.LOCK];

  if (existing && existing.locked && now - existing.startedAt < LIMITS.LOCK_TTL_MS) {
    return null;
  }

  const token = crypto.randomUUID();
  await chrome.storage.session.set({
    [SESSION_KEYS.LOCK]: { locked: true, startedAt: now, token },
  });

  const verify = await chrome.storage.session.get(SESSION_KEYS.LOCK);
  if (verify[SESSION_KEYS.LOCK]?.token !== token) {
    return null;
  }

  return token;
}

async function releaseLock(token) {
  if (!token) return;
  try {
    const data = await chrome.storage.session.get(SESSION_KEYS.LOCK);
    if (data[SESSION_KEYS.LOCK]?.token === token) {
      await chrome.storage.session.remove(SESSION_KEYS.LOCK);
    }
  } catch (err) {
    console.warn('Lock release failed:', err?.message);
  }
}

// ---------- Tab Discovery & Messaging ----------

async function queryTargetTabs() {
  try {
    return await chrome.tabs.query({ url: TARGET_TAB_PATTERN });
  } catch (err) {
    console.warn('Failed to query target tabs:', err?.message);
    return [];
  }
}

function pickBestTab(tabs) {
  if (!Array.isArray(tabs) || tabs.length === 0) {
    return null;
  }

  const sorted = [...tabs].sort((a, b) => {
    const score = (tab) =>
      (tab.discarded ? 0 : 100) +
      (tab.status === 'complete' ? 20 : 0) +
      (tab.active ? 10 : 0) +
      (tab.pinned ? 5 : 0);
    return score(b) - score(a);
  });

  return sorted[0];
}

async function setTabsAutoDiscardable(autoDiscardable) {
  const tabs = await queryTargetTabs();
  for (const tab of tabs) {
    if (typeof tab.id !== 'number') continue;
    try {
      await chrome.tabs.update(tab.id, { autoDiscardable });
    } catch {
      // Some Chromium forks restrict autoDiscardable; safe to ignore
    }
  }
}

async function sendToTabWithFallback(tabId, message, lang = 'en') {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (firstErr) {
    // Tab may have been open before the extension was installed/reloaded
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [
          'src/content/in-site-ui.js',
          'src/content/trade-ui.js',
          'src/content/theme-ui.js',
          'src/content/content.js',
        ],
      });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (secondErr) {
      return {
        ok: false,
        status: 0,
        errorCode: ERROR_CODES.NETWORK_ERROR,
        message: t(lang, 'errTabComm', { detail: secondErr?.message || firstErr?.message }),
      };
    }
  }
}

// ---------- Quest, Reindeer Gift, & Auto-Favorite Helpers ----------

async function syncAndMaybeClaimQuests(tabId, { shouldClaim, lang }) {
  const questsRes = await sendToTabWithFallback(tabId, { type: MSG.FETCH_QUESTS }, lang);
  if (!questsRes?.ok) {
    const code = questsRes?.errorCode;
    const fatal = HARD_PAUSE_ERRORS.has(code) || code === ERROR_CODES.SERVER_MAINTENANCE;
    return {
      ok: false,
      fatal,
      errResult: questsRes,
      message: formatErrorMessage(questsRes, lang) || t(lang, 'errQuestsFetch'),
    };
  }

  const questState = normalizeQuestState(questsRes.holiday);
  if (!questState) {
    return {
      ok: true,
      claimedPacks: 0,
      questState: null,
      packState: null,
    };
  }

  if (!shouldClaim || !shouldClaimQuests(questState)) {
    return {
      ok: true,
      claimedPacks: 0,
      questState,
      packState: null,
    };
  }

  const claimRes = await sendToTabWithFallback(tabId, { type: MSG.CLAIM_QUESTS }, lang);
  if (!claimRes?.ok) {
    const code = claimRes?.errorCode;
    const fatal = HARD_PAUSE_ERRORS.has(code) || code === ERROR_CODES.SERVER_MAINTENANCE;
    if (fatal) {
      return {
        ok: false,
        fatal: true,
        errResult: claimRes,
        message: formatErrorMessage(claimRes, lang) || t(lang, 'errQuestsClaim'),
      };
    }

    if (claimRes?.status === 400 || claimRes?.status === 409) {
      return {
        ok: true,
        claimedPacks: 0,
        questState: { ...questState, ready: 0 },
        packState: null,
      };
    }

    return {
      ok: false,
      fatal: false,
      questState,
      message: formatErrorMessage(claimRes, lang) || t(lang, 'errQuestsClaim'),
    };
  }

  const claimedAt = Date.now();
  const claimedPacks = Math.max(0, Math.floor(Number(claimRes.packs ?? 0)));
  const updatedPackState = normalizePackState(claimRes.packState, claimedAt);

  if (claimedPacks > 0) {
    const existingStats = await getStats();
    await chrome.storage.local.set({
      [STORAGE_KEYS.STATS]: {
        ...existingStats,
        totalQuestPacksClaimed: (existingStats.totalQuestPacksClaimed || 0) + claimedPacks,
      },
    });
  }

  return {
    ok: true,
    claimedPacks,
    claimedAt,
    questState: { ...questState, ready: 0 },
    packState: updatedPackState,
  };
}

async function checkAndClaimGift(tabId, { shouldClaim, clockOffsetMs = 0, lang }) {
  const checkedAt = Date.now();
  const giftRes = await sendToTabWithFallback(tabId, { type: MSG.FETCH_GIFT }, lang);
  if (!giftRes?.ok) {
    const code = giftRes?.errorCode;
    const fatal =
      HARD_PAUSE_ERRORS.has(code) ||
      code === ERROR_CODES.SERVER_MAINTENANCE ||
      code === ERROR_CODES.NETWORK_ERROR;
    return {
      ok: false,
      fatal,
      checkedAt,
      errResult: giftRes,
      message: formatErrorMessage(giftRes, lang) || t(lang, 'errGiftFetch'),
    };
  }

  const gift = normalizeGiftState(giftRes.gift);
  if (!gift || !isGiftClaimable(gift, checkedAt, clockOffsetMs)) {
    return {
      ok: true,
      checkedAt,
      giftFound: false,
      claimedGift: 0,
      packState: null,
    };
  }

  if (!shouldClaim) {
    return {
      ok: true,
      checkedAt,
      giftFound: true,
      claimedGift: 0,
      giftSlot: gift.slot,
      packState: null,
    };
  }

  const claimRes = await sendToTabWithFallback(tabId, { type: MSG.CLAIM_GIFT }, lang);
  if (!claimRes?.ok) {
    const code = claimRes?.errorCode;
    const fatal =
      HARD_PAUSE_ERRORS.has(code) ||
      code === ERROR_CODES.SERVER_MAINTENANCE ||
      code === ERROR_CODES.NETWORK_ERROR;
    if (fatal) {
      return {
        ok: false,
        fatal: true,
        checkedAt,
        errResult: claimRes,
        message: formatErrorMessage(claimRes, lang) || t(lang, 'errGiftClaim'),
      };
    }

    return {
      ok: false,
      fatal: false,
      checkedAt,
      message: formatErrorMessage(claimRes, lang) || t(lang, 'errGiftClaim'),
    };
  }

  if (!claimRes.claimed) {
    return {
      ok: true,
      checkedAt,
      giftFound: false,
      claimedGift: 0,
      packState: null,
    };
  }

  const claimedAt = Date.now();
  const claimedGift = Math.max(1, Math.floor(Number(claimRes.packs ?? 1)));
  const updatedPackState = normalizePackState(claimRes.packState, claimedAt);

  const existingStats = await getStats();
  await chrome.storage.local.set({
    [STORAGE_KEYS.STATS]: {
      ...existingStats,
      totalGiftPacksClaimed: (existingStats.totalGiftPacksClaimed || 0) + claimedGift,
    },
  });

  return {
    ok: true,
    checkedAt,
    claimedAt,
    giftFound: true,
    claimedGift,
    giftSlot: gift.slot,
    packState: updatedPackState,
  };
}

async function autoFavoritePulledCards(tabId, rawCards, settings) {
  const lang = settings.language;
  const targets = collectCardsToFavorite(rawCards, settings);
  if (targets.length === 0) {
    return { ok: true, fatal: false, favoritedCount: 0, patch: {} };
  }

  const favRes = await sendToTabWithFallback(
    tabId,
    { type: MSG.FAVORITE_CARDS, items: targets },
    lang
  );

  if (!favRes?.ok) {
    const code = favRes?.errorCode;
    const fatal =
      HARD_PAUSE_ERRORS.has(code) ||
      code === ERROR_CODES.SERVER_MAINTENANCE ||
      code === ERROR_CODES.NETWORK_ERROR;

    const partialCount = Math.max(0, Math.floor(Number(favRes?.favoritedCount ?? 0)));
    if (partialCount > 0) {
      const existingStats = await getStats();
      await chrome.storage.local.set({
        [STORAGE_KEYS.STATS]: {
          ...existingStats,
          totalCardsFavorited: (existingStats.totalCardsFavorited || 0) + partialCount,
        },
      });
    }

    return {
      ok: false,
      fatal,
      errResult: favRes,
      favoritedCount: partialCount,
      patch: { lastFavError: formatErrorMessage(favRes, lang) || t(lang, 'errFavCards') },
    };
  }

  const favoritedCount = Math.max(0, Math.floor(Number(favRes.favoritedCount ?? 0)));
  if (favoritedCount > 0) {
    const existingStats = await getStats();
    await chrome.storage.local.set({
      [STORAGE_KEYS.STATS]: {
        ...existingStats,
        totalCardsFavorited: (existingStats.totalCardsFavorited || 0) + favoritedCount,
      },
    });
  }

  return {
    ok: true,
    fatal: false,
    favoritedCount,
    patch: {
      lastFavAt: favoritedCount > 0 ? Date.now() : undefined,
      lastFavError: favRes.warning || null,
    },
  };
}

// ---------- Discord Notification Helper (Non-Blocking) ----------

async function notifyDiscordForLegendaryPulls(pulledCards, username, webhookUrl, lang) {
  if (!webhookUrl) {
    return { attempted: false, ok: true };
  }

  const payloads = buildDiscordPullPayloads(pulledCards, username, lang);
  if (payloads.length === 0) {
    return { attempted: false, ok: true };
  }

  for (const payload of payloads) {
    const res = await postDiscordWebhook(webhookUrl, payload, fetch, lang);
    if (!res.ok) {
      return { attempted: true, ok: false, message: res.message };
    }
  }

  return { attempted: true, ok: true, sentAt: Date.now() };
}

// ---------- Error Handling ----------

async function handleCycleError(errResult, settings, runtime) {
  const lang = settings.language;
  const errorCode = errResult?.errorCode || ERROR_CODES.HTTP_ERROR;
  const message = formatErrorMessage(errResult, lang);
  const now = Date.now();

  if (HARD_PAUSE_ERRORS.has(errorCode)) {
    await clearAllAlarms();
    if (settings.enabled) {
      await saveSettings({ enabled: false });
      await setTabsAutoDiscardable(true);
    }
    await saveRuntime({
      status: STATUS.PAUSED_ERROR,
      nextRunAt: null,
      lastCheckedAt: now,
      lastError: message,
      lastErrorCode: errorCode,
      consecutiveNetworkErrors: 0,
    });
    return { ok: false, errorCode, message };
  }

  if (!settings.enabled) {
    await saveRuntime({
      status: STATUS.DISABLED,
      nextRunAt: null,
      lastCheckedAt: now,
      lastError: message,
      lastErrorCode: errorCode,
    });
    return { ok: false, errorCode, message };
  }

  const failures = (runtime.consecutiveNetworkErrors || 0) + 1;

  if (TRANSIENT_BACKOFF_ERRORS.has(errorCode)) {
    const delayMs = computeBackoffDelayMs(failures);
    const retryAt = now + delayMs;
    const mins = Math.round(delayMs / 60_000);
    await chrome.alarms.clear(GIFT_ALARM_NAME);
    await chrome.alarms.create(ALARM_NAME, { when: retryAt });
    await saveRuntime({
      status: STATUS.WAITING_SERVER,
      nextRunAt: retryAt,
      lastCheckedAt: now,
      lastError: t(lang, 'errRetryBackoff', { message, mins, failures }),
      lastErrorCode: errorCode,
      consecutiveNetworkErrors: failures,
    });
    return { ok: false, errorCode, message };
  }

  if (failures < LIMITS.MAX_NON_TRANSIENT_RETRIES) {
    const retryAt = now + LIMITS.NETWORK_RETRY_DELAY_MS;
    await chrome.alarms.create(ALARM_NAME, { when: retryAt });
    await saveRuntime({
      status: STATUS.SCHEDULED,
      nextRunAt: retryAt,
      lastCheckedAt: now,
      lastError: t(lang, 'errRetryAttempt', {
        message,
        failures,
        max: LIMITS.MAX_NON_TRANSIENT_RETRIES,
      }),
      lastErrorCode: errorCode,
      consecutiveNetworkErrors: failures,
    });
    return { ok: false, errorCode, message };
  }

  await clearAllAlarms();
  await saveSettings({ enabled: false });
  await setTabsAutoDiscardable(true);
  await saveRuntime({
    status: STATUS.PAUSED_ERROR,
    nextRunAt: null,
    lastCheckedAt: now,
    lastError: t(lang, 'errPausedFailures', { message, failures }),
    lastErrorCode: errorCode,
    consecutiveNetworkErrors: failures,
  });
  return { ok: false, errorCode, message };
}

// ---------- Core Automation Cycle ----------

async function runCycle({
  trigger = 'alarm',
  forceOpenNow = false,
  forceClaimQuests = false,
  forceCheckGift = false,
} = {}) {
  const lockToken = await acquireLock();
  if (!lockToken) {
    return { ok: true, busy: true, snapshot: await getSnapshot() };
  }

  try {
    const settings = await getSettings();
    const runtime = await getRuntime();
    const lang = settings.language;

    const isGiftTrigger =
      trigger === 'gift_alarm' || trigger === 'gift_spawned' || trigger === 'check_gift';

    if (
      !forceOpenNow &&
      !forceClaimQuests &&
      !forceCheckGift &&
      trigger !== 'sync' &&
      !settings.enabled
    ) {
      await clearAllAlarms();
      await saveRuntime({
        status: STATUS.DISABLED,
        nextRunAt: null,
      });
      return {
        ok: true,
        opened: 0,
        claimedPacks: 0,
        claimedGift: 0,
        favoritedCount: 0,
        snapshot: await getSnapshot(),
      };
    }

    if ((trigger === 'gift_alarm' || trigger === 'gift_spawned') && !settings.autoClaimGift) {
      await chrome.alarms.clear(GIFT_ALARM_NAME);
      return {
        ok: true,
        opened: 0,
        claimedPacks: 0,
        claimedGift: 0,
        favoritedCount: 0,
        snapshot: await getSnapshot(),
      };
    }

    const tabs = await queryTargetTabs();
    const tab = pickBestTab(tabs);

    if (!tab || typeof tab.id !== 'number') {
      const noTabMsg = t(lang, 'errNoTab');
      if (settings.enabled) {
        const recheckAt = Date.now() + LIMITS.WAITING_TAB_POLL_MS;
        await chrome.alarms.clear(GIFT_ALARM_NAME);
        await chrome.alarms.create(ALARM_NAME, { when: recheckAt });
        await saveRuntime({
          status: STATUS.WAITING_TAB,
          nextRunAt: recheckAt,
          lastCheckedAt: Date.now(),
          lastError: noTabMsg,
          lastErrorCode: ERROR_CODES.NO_TAB,
          activeTabId: null,
        });
      } else {
        await saveRuntime({
          lastCheckedAt: Date.now(),
          lastError: noTabMsg,
          lastErrorCode: ERROR_CODES.NO_TAB,
          activeTabId: null,
        });
      }
      return { ok: false, errorCode: ERROR_CODES.NO_TAB, message: noTabMsg, snapshot: await getSnapshot() };
    }

    if (tab.discarded) {
      try {
        await chrome.tabs.reload(tab.id);
      } catch {
        // Ignore reload error
      }
      const wakeMsg = t(lang, 'errTabDiscarded');
      if (settings.enabled) {
        const recheckAt = Date.now() + LIMITS.MIN_ALARM_DELAY_MS * 3;
        await chrome.alarms.clear(GIFT_ALARM_NAME);
        await chrome.alarms.create(ALARM_NAME, { when: recheckAt });
        await saveRuntime({
          status: STATUS.WAITING_TAB,
          nextRunAt: recheckAt,
          lastCheckedAt: Date.now(),
          lastError: wakeMsg,
          lastErrorCode: ERROR_CODES.NO_TAB,
          activeTabId: tab.id,
        });
      }
      return { ok: false, errorCode: ERROR_CODES.NO_TAB, message: wakeMsg, snapshot: await getSnapshot() };
    }

    if (settings.enabled) {
      try {
        await chrome.tabs.update(tab.id, { autoDiscardable: false });
      } catch {
        // Safe fallback
      }
    }

    await saveRuntime({
      status: STATUS.RUNNING,
      activeTabId: tab.id,
    });

    let packState = normalizePackState(runtime.packState, Date.now());
    let username = runtime.username ?? null;

    const needsFullState = !isGiftTrigger || !packState;
    if (needsFullState) {
      const stateRes = await sendToTabWithFallback(tab.id, { type: MSG.FETCH_STATE }, lang);
      if (!stateRes?.ok) {
        const errOut = await handleCycleError(stateRes, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }

      packState = normalizePackState(stateRes.packState, Date.now());
      if (!packState) {
        const errOut = await handleCycleError(
          { errorCode: ERROR_CODES.INVALID_STATE, message: t(lang, 'errInvalidPackState') },
          settings,
          runtime
        );
        return { ...errOut, snapshot: await getSnapshot() };
      }
      username = stateRes.username ?? username;
    }

    let questState = runtime.questState ?? null;
    let questPatch = {};
    let giftPatch = {};
    let favPatch = {};
    let totalClaimedPacks = 0;
    let claimedGift = 0;
    let giftFound = false;
    let favoritedCount = 0;

    const nowPre = Date.now();
    const recentlyCheckedGift =
      runtime.lastGiftCheckAt && nowPre - runtime.lastGiftCheckAt < LIMITS.GIFT_RECENT_CHECK_MS;

    const shouldInspectGift =
      forceCheckGift ||
      trigger === 'gift_alarm' ||
      trigger === 'gift_spawned' ||
      (settings.autoClaimGift &&
        (trigger === 'sync' ||
          trigger === 'startup' ||
          trigger === 'settings_change' ||
          trigger === 'tab_ready' ||
          trigger === 'manual' ||
          (trigger === 'alarm' && !recentlyCheckedGift)));

    const shouldClaimGiftNow =
      forceCheckGift ||
      (settings.autoClaimGift && (settings.enabled || forceOpenNow));

    if (shouldInspectGift) {
      const clockOffsetMs = packState ? packState.serverNow - nowPre : 0;
      const giftCheckRes = await checkAndClaimGift(tab.id, {
        shouldClaim: shouldClaimGiftNow,
        clockOffsetMs,
        lang,
      });

      if (!giftCheckRes.ok && giftCheckRes.fatal) {
        const errOut = await handleCycleError(giftCheckRes.errResult, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }

      giftPatch.lastGiftCheckAt = giftCheckRes.checkedAt;
      if (!giftCheckRes.ok) {
        giftPatch.lastGiftError = giftCheckRes.message;
      } else {
        giftPatch.lastGiftError = null;
        giftFound = Boolean(giftCheckRes.giftFound);
        giftPatch.giftAvailable = Boolean(giftCheckRes.giftFound && giftCheckRes.claimedGift === 0);
        if (giftCheckRes.packState) {
          packState = giftCheckRes.packState;
        }
        if (giftCheckRes.claimedGift > 0) {
          claimedGift = giftCheckRes.claimedGift;
          giftPatch.lastGiftClaimAt = giftCheckRes.claimedAt;
          giftPatch.lastGiftSlot = giftCheckRes.giftSlot;
        }
      }
    }

    const shouldInspectQuests =
      !isGiftTrigger &&
      (forceClaimQuests || trigger === 'sync' || settings.autoClaimQuests);
    const shouldClaimQuestsNow =
      forceClaimQuests ||
      (trigger !== 'sync' && settings.autoClaimQuests && (settings.enabled || forceOpenNow));

    if (shouldInspectQuests) {
      const preQuestRes = await syncAndMaybeClaimQuests(tab.id, {
        shouldClaim: shouldClaimQuestsNow,
        lang,
      });
      if (!preQuestRes.ok && preQuestRes.fatal) {
        const errOut = await handleCycleError(preQuestRes.errResult, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }
      if (!preQuestRes.ok) {
        questPatch.lastQuestError = preQuestRes.message;
        if (preQuestRes.questState) questState = preQuestRes.questState;
      } else {
        questPatch.lastQuestError = null;
        if (preQuestRes.questState) questState = preQuestRes.questState;
        if (preQuestRes.packState) packState = preQuestRes.packState;
        if (preQuestRes.claimedPacks > 0) {
          totalClaimedPacks += preQuestRes.claimedPacks;
          questPatch.lastQuestClaimAt = preQuestRes.claimedAt;
        }
      }
    }

    let openCount = 0;
    const allowPackOpenOnTrigger =
      trigger !== 'claim_quests' &&
      trigger !== 'check_gift' &&
      (!isGiftTrigger || claimedGift > 0);

    if (allowPackOpenOnTrigger) {
      if (forceOpenNow) {
        openCount = decideManualOpenCount(packState, settings);
      } else if (trigger !== 'sync' && settings.enabled) {
        openCount = decideOpenCount(packState, settings);
      }
    }

    let opened = 0;
    let pulledCards = [];
    let webhookPatch = {};

    if (openCount >= 1) {
      const openRes = await sendToTabWithFallback(
        tab.id,
        {
          type: MSG.OPEN_PACKS,
          count: openCount,
          requestId: crypto.randomUUID(),
        },
        lang
      );

      if (!openRes?.ok) {
        const errOut = await handleCycleError(openRes, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }

      const openedAt = Date.now();
      opened = Number(openRes.opened ?? openCount);
      pulledCards = normalizePulledCards(openRes.cards, openedAt);

      const updatedPackState = normalizePackState(openRes.packState, openedAt);
      if (updatedPackState) {
        packState = updatedPackState;
      } else {
        const refreshRes = await sendToTabWithFallback(tab.id, { type: MSG.FETCH_STATE }, lang);
        const refreshedState = refreshRes?.ok ? normalizePackState(refreshRes.packState, Date.now()) : null;
        packState = refreshedState ?? {
          ...packState,
          packs: Math.max(0, packState.packs - opened),
          serverNow: openedAt,
          nextPackAt: openedAt + packState.intervalMs,
        };
      }

      const [existingHistory, existingStats] = await Promise.all([getHistory(), getStats()]);
      const nextHistory = appendHistory(existingHistory, pulledCards);
      const nextStats = {
        ...existingStats,
        totalPacksOpened: existingStats.totalPacksOpened + opened,
        totalCardsPulled: existingStats.totalCardsPulled + pulledCards.length,
        lastOpenedAt: openedAt,
      };
      await chrome.storage.local.set({
        [STORAGE_KEYS.HISTORY]: nextHistory,
        [STORAGE_KEYS.STATS]: nextStats,
      });

      const favRes = await autoFavoritePulledCards(tab.id, openRes.cards, settings);
      if (favRes.fatal) {
        const errOut = await handleCycleError(favRes.errResult, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }
      favoritedCount = favRes.favoritedCount;
      if (favRes.patch.lastFavAt !== undefined) {
        favPatch.lastFavAt = favRes.patch.lastFavAt;
      }
      favPatch.lastFavError = favRes.patch.lastFavError ?? null;

      const webhookResult = await notifyDiscordForLegendaryPulls(
        pulledCards,
        username,
        settings.discordWebhookUrl,
        lang
      );
      if (webhookResult.attempted) {
        webhookPatch = webhookResult.ok
          ? { lastWebhookError: null, lastWebhookSentAt: webhookResult.sentAt }
          : { lastWebhookError: webhookResult.message };
      }

      if (shouldClaimQuestsNow && settings.autoClaimQuests) {
        const postQuestRes = await syncAndMaybeClaimQuests(tab.id, {
          shouldClaim: true,
          lang,
        });
        if (!postQuestRes.ok && postQuestRes.fatal) {
          const errOut = await handleCycleError(postQuestRes.errResult, settings, runtime);
          return { ...errOut, snapshot: await getSnapshot() };
        }
        if (!postQuestRes.ok) {
          questPatch.lastQuestError = postQuestRes.message;
        } else {
          questPatch.lastQuestError = null;
          if (postQuestRes.questState) questState = postQuestRes.questState;
          if (postQuestRes.packState) packState = postQuestRes.packState;
          if (postQuestRes.claimedPacks > 0) {
            totalClaimedPacks += postQuestRes.claimedPacks;
            questPatch.lastQuestClaimAt = postQuestRes.claimedAt;
          }
        }
      }
    }

    const now = Date.now();
    if (settings.enabled) {
      const existingPackAlarm = await chrome.alarms.get(ALARM_NAME);
      const keepExistingPackSchedule =
        isGiftTrigger &&
        opened === 0 &&
        existingPackAlarm &&
        existingPackAlarm.scheduledTime > now &&
        runtime.nextRunAt &&
        runtime.nextRunAt > now;

      let nextRunAt = runtime.nextRunAt;
      if (!keepExistingPackSchedule) {
        nextRunAt = computeNextRunAt(packState, settings, now).nextRunAt;
        await chrome.alarms.create(ALARM_NAME, { when: nextRunAt });
      }

      await syncGiftSchedule(settings, now);
      await saveRuntime({
        status: STATUS.SCHEDULED,
        username,
        packState,
        questState,
        nextRunAt,
        lastCheckedAt: now,
        lastError: null,
        lastErrorCode: null,
        consecutiveNetworkErrors: 0,
        activeTabId: tab.id,
        ...giftPatch,
        ...questPatch,
        ...favPatch,
        ...webhookPatch,
      });
    } else {
      await clearAllAlarms();
      await saveRuntime({
        status: STATUS.DISABLED,
        username,
        packState,
        questState,
        nextRunAt: null,
        lastCheckedAt: now,
        lastError: null,
        lastErrorCode: null,
        consecutiveNetworkErrors: 0,
        activeTabId: tab.id,
        ...giftPatch,
        ...questPatch,
        ...favPatch,
        ...webhookPatch,
      });
    }

    return {
      ok: true,
      opened,
      claimedPacks: totalClaimedPacks,
      claimedGift,
      giftFound,
      favoritedCount,
      cards: pulledCards,
      snapshot: await getSnapshot(),
    };
  } finally {
    await releaseLock(lockToken);
  }
}

async function runApplyFavoritesCollection() {
  const lockToken = await acquireLock();
  if (!lockToken) {
    return { ok: true, busy: true, snapshot: await getSnapshot() };
  }

  try {
    const settings = await getSettings();
    const runtime = await getRuntime();
    const lang = settings.language;

    if (!settings.autoFavEnabled && !settings.autoFavHoloEnabled) {
      return {
        ok: false,
        message: t(lang, 'favNoneToApply'),
        snapshot: await getSnapshot(),
      };
    }

    const tabs = await queryTargetTabs();
    const tab = pickBestTab(tabs);
    if (!tab || typeof tab.id !== 'number') {
      return {
        ok: false,
        errorCode: ERROR_CODES.NO_TAB,
        message: t(lang, 'errNoTab'),
        snapshot: await getSnapshot(),
      };
    }

    const favRes = await sendToTabWithFallback(
      tab.id,
      {
        type: MSG.APPLY_FAVORITES_COLLECTION,
        settings: {
          autoFavEnabled: settings.autoFavEnabled,
          autoFavMinRank: settings.autoFavMinRank,
          autoFavMaxRank: settings.autoFavMaxRank,
          autoFavHoloEnabled: settings.autoFavHoloEnabled,
          autoFavHoloMinRank: settings.autoFavHoloMinRank,
          autoFavHoloMaxRank: settings.autoFavHoloMaxRank,
        },
      },
      lang
    );

    if (!favRes?.ok) {
      const code = favRes?.errorCode;
      const fatal = HARD_PAUSE_ERRORS.has(code) || code === ERROR_CODES.SERVER_MAINTENANCE;
      if (fatal) {
        const errOut = await handleCycleError(favRes, settings, runtime);
        return { ...errOut, snapshot: await getSnapshot() };
      }
      const errMsg = formatErrorMessage(favRes, lang) || t(lang, 'errFavCollection');
      await saveRuntime({ lastFavError: errMsg });
      return {
        ok: false,
        message: errMsg,
        snapshot: await getSnapshot(),
      };
    }

    const favoritedCount = Math.max(0, Math.floor(Number(favRes.favoritedCount ?? 0)));
    if (favoritedCount > 0) {
      const existingStats = await getStats();
      await chrome.storage.local.set({
        [STORAGE_KEYS.STATS]: {
          ...existingStats,
          totalCardsFavorited: (existingStats.totalCardsFavorited || 0) + favoritedCount,
        },
      });
    }

    await saveRuntime({
      lastFavAt: favoritedCount > 0 ? Date.now() : runtime.lastFavAt,
      lastFavError: favRes.warning || null,
    });

    return {
      ok: true,
      scannedCount: Number(favRes.scannedCount ?? 0),
      matchedCount: Number(favRes.matchedCount ?? 0),
      favoritedCount,
      snapshot: await getSnapshot(),
    };
  } finally {
    await releaseLock(lockToken);
  }
}

// ---------- Top-Level MV3 Event Listeners ----------

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  const runtime = await getRuntime();
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  await updateBadge(runtime);

  if (settings.enabled) {
    await runCycle({ trigger: 'startup' });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  const runtime = await getRuntime();
  await updateBadge(runtime);

  if (!settings.enabled) {
    return;
  }

  const [packAlarm, giftAlarm] = await Promise.all([
    chrome.alarms.get(ALARM_NAME),
    chrome.alarms.get(GIFT_ALARM_NAME),
  ]);

  const packMissing = !packAlarm || packAlarm.scheduledTime <= Date.now();
  const giftMissing =
    settings.autoClaimGift && (!giftAlarm || giftAlarm.scheduledTime <= Date.now());

  if (packMissing) {
    await runCycle({ trigger: 'startup' });
  } else if (giftMissing) {
    await runCycle({ trigger: 'gift_alarm' });
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    await runCycle({ trigger: 'alarm' });
  } else if (alarm.name === GIFT_ALARM_NAME) {
    await runCycle({ trigger: 'gift_alarm' });
  }
});

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  if (!tab.url || !tab.url.startsWith(TARGET_ORIGIN)) return;

  const [settings, runtime] = await Promise.all([getSettings(), getRuntime()]);
  if (!settings.enabled) return;

  if (runtime.status === STATUS.WAITING_TAB || !runtime.nextRunAt || runtime.nextRunAt <= Date.now()) {
    await runCycle({ trigger: 'tab_ready' });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const [settings, runtime] = await Promise.all([getSettings(), getRuntime()]);
  if (!settings.enabled) return;
  if (runtime.activeTabId !== tabId) return;

  const remaining = await queryTargetTabs();
  if (remaining.length === 0) {
    const recheckAt = Date.now() + LIMITS.WAITING_TAB_POLL_MS;
    await chrome.alarms.clear(GIFT_ALARM_NAME);
    await chrome.alarms.create(ALARM_NAME, { when: recheckAt });
    await saveRuntime({
      status: STATUS.WAITING_TAB,
      nextRunAt: recheckAt,
      lastError: t(settings.language, 'errTabClosed'),
      lastErrorCode: ERROR_CODES.NO_TAB,
      activeTabId: null,
    });
  } else {
    await saveRuntime({ activeTabId: remaining[0].id ?? null });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') {
    return undefined;
  }

  (async () => {
    const reply = (res) => sendResponse(sanitizeResponseForSender(res, sender));

    try {
      switch (message.type) {
        case MSG.TAB_READY: {
          const [settings, runtime] = await Promise.all([getSettings(), getRuntime()]);
          if (
            settings.enabled &&
            (runtime.status === STATUS.WAITING_TAB || !runtime.nextRunAt || runtime.nextRunAt <= Date.now())
          ) {
            await runCycle({ trigger: 'tab_ready' });
          }
          reply({ ok: true, tabId: sender?.tab?.id ?? null });
          return;
        }

        case MSG.GIFT_SPAWNED: {
          const settings = await getSettings();
          if (settings.enabled && settings.autoClaimGift) {
            reply(await runCycle({ trigger: 'gift_spawned' }));
            return;
          }
          reply({ ok: true, skipped: true });
          return;
        }

        case MSG.GET_SNAPSHOT: {
          reply({ ok: true, snapshot: await getSnapshot() });
          return;
        }

        case MSG.UPDATE_SETTINGS: {
          const prev = await getSettings();
          const patch = message.patch || {};

          let next;
          try {
            next = await saveSettings(patch);
          } catch (validationErr) {
            reply({
              ok: false,
              message: validationErr.message,
              snapshot: await getSnapshot(),
            });
            return;
          }

          if ('discordWebhookUrl' in patch) {
            await saveRuntime({ lastWebhookError: null });
          }

          if (prev.language !== next.language) {
            const curRuntime = await getRuntime();
            if (curRuntime.lastErrorCode === ERROR_CODES.NO_TAB) {
              await saveRuntime({ lastError: t(next.language, 'errNoTab') });
            }
          }

          if (!next.enabled) {
            await clearAllAlarms();
            await setTabsAutoDiscardable(true);
            await saveRuntime({
              status: STATUS.DISABLED,
              nextRunAt: null,
              lastError: null,
              lastErrorCode: null,
              consecutiveNetworkErrors: 0,
            });
            reply({ ok: true, snapshot: await getSnapshot() });
            return;
          }

          const shouldReevaluate =
            !prev.enabled ||
            prev.mode !== next.mode ||
            prev.includeBonus !== next.includeBonus ||
            prev.humanJitter !== next.humanJitter ||
            prev.autoClaimQuests !== next.autoClaimQuests ||
            prev.autoClaimGift !== next.autoClaimGift;

          if (shouldReevaluate) {
            reply(await runCycle({ trigger: 'settings_change' }));
            return;
          }

          reply({ ok: true, snapshot: await getSnapshot() });
          return;
        }

        case MSG.TEST_DISCORD_WEBHOOK: {
          const [settings, runtime] = await Promise.all([getSettings(), getRuntime()]);
          const lang = settings.language;
          const candidateUrl =
            typeof message.webhookUrl === 'string' && message.webhookUrl.trim() !== ''
              ? message.webhookUrl
              : settings.discordWebhookUrl;

          const check = validateDiscordWebhookUrl(candidateUrl, lang);
          if (!check.ok || !check.normalized) {
            reply({
              ok: false,
              message: check.error || t(lang, 'webhookConfigureBeforeTest'),
              snapshot: await getSnapshot(),
            });
            return;
          }

          if (typeof message.webhookUrl === 'string' && message.webhookUrl.trim() !== '') {
            await saveSettings({ discordWebhookUrl: check.normalized });
          }

          const payload = buildDiscordTestPayload(runtime.username, lang);
          const result = await postDiscordWebhook(check.normalized, payload, fetch, lang);
          await saveRuntime(
            result.ok
              ? { lastWebhookError: null, lastWebhookSentAt: Date.now() }
              : { lastWebhookError: result.message }
          );

          reply({
            ok: result.ok,
            message: result.ok ? t(lang, 'webhookTestSent') : result.message,
            snapshot: await getSnapshot(),
          });
          return;
        }

        case MSG.SYNC_NOW: {
          reply(await runCycle({ trigger: 'sync', forceOpenNow: false }));
          return;
        }

        case MSG.OPEN_NOW: {
          reply(await runCycle({ trigger: 'manual', forceOpenNow: true }));
          return;
        }

        case MSG.CLAIM_QUESTS_NOW: {
          reply(
            await runCycle({
              trigger: 'claim_quests',
              forceOpenNow: false,
              forceClaimQuests: true,
            })
          );
          return;
        }

        case MSG.CHECK_GIFT_NOW: {
          reply(
            await runCycle({
              trigger: 'check_gift',
              forceOpenNow: false,
              forceCheckGift: true,
            })
          );
          return;
        }

        case MSG.APPLY_FAVORITES_NOW: {
          reply(await runApplyFavoritesCollection());
          return;
        }

        case MSG.CLEAR_HISTORY: {
          await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [] });
          reply({ ok: true, snapshot: await getSnapshot() });
          return;
        }

        case MSG.OPEN_TARGET_TAB: {
          const existing = await queryTargetTabs();
          if (existing.length > 0 && typeof existing[0].id === 'number') {
            await chrome.tabs.update(existing[0].id, { active: true });
            if (typeof existing[0].windowId === 'number') {
              await chrome.windows.update(existing[0].windowId, { focused: true });
            }
          } else {
            await chrome.tabs.create({ url: TARGET_URL, active: true });
          }
          reply({ ok: true, snapshot: await getSnapshot() });
          return;
        }

        case MSG.OPEN_EXT_SETTINGS_TAB: {
          const extUrl = `${TARGET_ORIGIN}/#/ext-settings`;
          const settings = await getSettings();
          const existing = await queryTargetTabs();
          if (existing.length > 0 && typeof existing[0].id === 'number') {
            const targetTab = existing[0];
            await chrome.tabs.update(targetTab.id, { active: true });
            if (typeof targetTab.windowId === 'number') {
              await chrome.windows.update(targetTab.windowId, { focused: true });
            }
            const navRes = await sendToTabWithFallback(
              targetTab.id,
              { type: MSG.NAVIGATE_EXT_SETTINGS },
              settings.language
            );
            if (!navRes?.ok) {
              await chrome.tabs.update(targetTab.id, { url: extUrl, active: true });
            }
          } else {
            await chrome.tabs.create({ url: extUrl, active: true });
          }
          reply({ ok: true, snapshot: await getSnapshot() });
          return;
        }

        case MSG.ANALYZE_TRADE: {
          const settings = await getSettings();
          const lang = settings.language;
          const analysis = analyzeTrade({
            trade: message.trade || null,
            giveCards: message.giveCards || null,
            getCards: message.getCards || null,
            levelsById: message.levelsById || null,
            serverScore: message.serverScore || null,
          });
          reply({
            ok: true,
            analysis,
            language: lang,
            strings: getLocaleStrings(lang),
          });
          return;
        }

        case MSG.GET_THEME: {
          const settings = await getSettings();
          const lang = settings.language;
          const theme = await getThemeConfig();
          reply({
            ok: true,
            theme,
            css: buildThemeCss(theme),
            presets: THEME_PRESETS,
            language: lang,
            strings: getLocaleStrings(lang),
          });
          return;
        }

        case MSG.PREVIEW_THEME: {
          const settings = await getSettings();
          const lang = settings.language;
          const check = validateThemePatch(message.theme);
          if (!check.ok) {
            reply({
              ok: false,
              errorCode: check.errorCode,
              message: getThemeErrorMessage(lang, check.errorCode),
            });
            return;
          }
          reply({
            ok: true,
            theme: check.theme,
            css: buildThemeCss(check.theme),
            language: lang,
          });
          return;
        }

        case MSG.UPDATE_THEME: {
          const settings = await getSettings();
          const lang = settings.language;
          const check = validateThemePatch(message.theme);
          if (!check.ok) {
            reply({
              ok: false,
              errorCode: check.errorCode,
              message: getThemeErrorMessage(lang, check.errorCode),
            });
            return;
          }
          await chrome.storage.local.set({ [STORAGE_KEYS.THEME]: check.theme });
          reply({
            ok: true,
            theme: check.theme,
            css: buildThemeCss(check.theme),
            presets: THEME_PRESETS,
            language: lang,
            strings: getLocaleStrings(lang),
          });
          return;
        }

        case MSG.RESET_THEME: {
          const settings = await getSettings();
          const lang = settings.language;
          await chrome.storage.local.remove(STORAGE_KEYS.THEME);
          const resetTheme = { ...DEFAULT_THEME, colors: { ...DEFAULT_THEME.colors } };
          reply({
            ok: true,
            theme: resetTheme,
            css: '',
            presets: THEME_PRESETS,
            language: lang,
            strings: getLocaleStrings(lang),
          });
          return;
        }

        default:
          reply({ ok: false, message: 'Unknown message.' });
      }
    } catch (err) {
      const settings = await getSettings();
      reply({
        ok: false,
        message: err?.message || t(settings.language, 'errUnknown'),
      });
    }
  })();

  return true;
});