export const TARGET_ORIGIN = 'https://demongacha.com';
export const TARGET_URL = 'https://demongacha.com/#/';
export const TARGET_TAB_PATTERN = 'https://demongacha.com/*';

export const ALARM_NAME = 'dg-auto-open-cycle';
export const GIFT_ALARM_NAME = 'dg-auto-gift-cycle';

// Ordered lowest -> highest, matching https://demongacha.com/app.js
export const CARD_TIERS = Object.freeze([
  'Common',
  'Uncommon',
  'Rare',
  'Epic',
  'Legendary',
  'Mythic',
  'Apex',
]);

export const LEGENDARY_MIN_TIER_INDEX = 4; // Legendary (4), Mythic (5), Apex (6)

export const TIER_EMBED_COLORS = Object.freeze({
  Legendary: 0xf59e0b,
  Mythic: 0xf43f5e,
  Apex: 0xfde68a,
});

export const MODES = Object.freeze({
  SINGLE: 'single', // Every 10 min (open as soon as >= 1 pack is ready)
  FULL: 'full',     // Every 100 min (open all when packs >= cap)
});

export const STATUS = Object.freeze({
  DISABLED: 'disabled',
  SCHEDULED: 'scheduled',
  RUNNING: 'running',
  WAITING_TAB: 'waiting_tab',
  WAITING_SERVER: 'waiting_server',
  PAUSED_ERROR: 'paused_error',
});

export const ERROR_CODES = Object.freeze({
  NOT_LOGGED_IN: 'NOT_LOGGED_IN',
  RULES_PENDING: 'RULES_PENDING',
  FORBIDDEN_OR_CHALLENGE: 'FORBIDDEN_OR_CHALLENGE',
  RATE_LIMITED: 'RATE_LIMITED',
  SERVER_MAINTENANCE: 'SERVER_MAINTENANCE',
  NETWORK_ERROR: 'NETWORK_ERROR',
  HTTP_ERROR: 'HTTP_ERROR',
  NO_TAB: 'NO_TAB',
  INVALID_STATE: 'INVALID_STATE',
});

export const HARD_PAUSE_ERRORS = new Set([
  ERROR_CODES.NOT_LOGGED_IN,
  ERROR_CODES.RULES_PENDING,
  ERROR_CODES.FORBIDDEN_OR_CHALLENGE,
  ERROR_CODES.RATE_LIMITED,
]);

export const TRANSIENT_BACKOFF_ERRORS = new Set([
  ERROR_CODES.SERVER_MAINTENANCE,
  ERROR_CODES.NETWORK_ERROR,
]);

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'dg_settings',
  RUNTIME: 'dg_runtime',
  HISTORY: 'dg_history',
  STATS: 'dg_stats',
  THEME: 'dg_theme',
});

export const SESSION_KEYS = Object.freeze({
  LOCK: 'dg_cycle_lock',
});

export const DEFAULT_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'pt']);

export const DEFAULT_SETTINGS = Object.freeze({
  language: DEFAULT_LANGUAGE,
  enabled: false,
  mode: MODES.SINGLE,
  includeBonus: false,
  humanJitter: true,
  autoClaimQuests: true,
  autoClaimGift: true,
  autoFavEnabled: false,
  autoFavMinRank: 1,
  autoFavMaxRank: 150,
  autoFavHoloEnabled: false,
  autoFavHoloMinRank: 1,
  autoFavHoloMaxRank: 150,
  tradeAnalyzerEnabled: true,
  discordWebhookUrl: '',
});

export const DEFAULT_RUNTIME = Object.freeze({
  status: STATUS.DISABLED,
  username: null,
  packState: null,
  questState: null,
  nextRunAt: null,
  lastCheckedAt: null,
  lastError: null,
  lastErrorCode: null,
  lastQuestClaimAt: null,
  lastQuestError: null,
  lastGiftCheckAt: null,
  lastGiftClaimAt: null,
  lastGiftError: null,
  lastGiftSlot: null,
  giftAvailable: false,
  lastFavAt: null,
  lastFavError: null,
  lastWebhookError: null,
  lastWebhookSentAt: null,
  consecutiveNetworkErrors: 0,
  activeTabId: null,
});

export const DEFAULT_STATS = Object.freeze({
  totalPacksOpened: 0,
  totalCardsPulled: 0,
  totalQuestPacksClaimed: 0,
  totalGiftPacksClaimed: 0,
  totalCardsFavorited: 0,
  lastOpenedAt: null,
});

export const LIMITS = Object.freeze({
  DEFAULT_CAP: 10,
  DEFAULT_INTERVAL_MS: 600_000, // 10 minutes
  GIFT_POLL_INTERVAL_MS: 240_000, // 4 minutes (matches app.js checkGift)
  GIFT_RECENT_CHECK_MS: 60_000, // Skip redundant gift GET if checked <60s ago
  SERVER_TICK_BUFFER_MS: 2_000, // Wait 2s past nextPackAt for server tick safety
  JITTER_MIN_MS: 5_000,
  JITTER_MAX_MS: 35_000,
  GIFT_JITTER_MAX_MS: 15_000,
  MIN_ALARM_DELAY_MS: 5_000,
  WAITING_TAB_POLL_MS: 120_000, // Re-check every 2 min if no tab is open
  BACKOFF_STEPS_MS: Object.freeze([120_000, 300_000, 600_000]), // 2 min -> 5 min -> 10 min cap
  NETWORK_RETRY_DELAY_MS: 120_000,
  MAX_NON_TRANSIENT_RETRIES: 3,
  LOCK_TTL_MS: 45_000,
  MAX_HISTORY_ITEMS: 50,
  DISCORD_TIMEOUT_MS: 10_000,
  DISCORD_MAX_EMBEDS_PER_MESSAGE: 10,
});

export const MSG = Object.freeze({
  // Content script <-> Service worker
  TAB_READY: 'TAB_READY',
  PING: 'PING',
  FETCH_STATE: 'FETCH_STATE',
  OPEN_PACKS: 'OPEN_PACKS',
  FETCH_QUESTS: 'FETCH_QUESTS',
  CLAIM_QUESTS: 'CLAIM_QUESTS',
  FETCH_GIFT: 'FETCH_GIFT',
  CLAIM_GIFT: 'CLAIM_GIFT',
  GIFT_SPAWNED: 'GIFT_SPAWNED',
  FAVORITE_CARDS: 'FAVORITE_CARDS',
  APPLY_FAVORITES_COLLECTION: 'APPLY_FAVORITES_COLLECTION',
  NAVIGATE_EXT_SETTINGS: 'NAVIGATE_EXT_SETTINGS',
  NAVIGATE_EXT_THEMES: 'NAVIGATE_EXT_THEMES',

  // Popup / In-site UI <-> Service worker
  GET_SNAPSHOT: 'GET_SNAPSHOT',
  UPDATE_SETTINGS: 'UPDATE_SETTINGS',
  SYNC_NOW: 'SYNC_NOW',
  OPEN_NOW: 'OPEN_NOW',
  CLAIM_QUESTS_NOW: 'CLAIM_QUESTS_NOW',
  CHECK_GIFT_NOW: 'CHECK_GIFT_NOW',
  APPLY_FAVORITES_NOW: 'APPLY_FAVORITES_NOW',
  CLEAR_HISTORY: 'CLEAR_HISTORY',
  OPEN_TARGET_TAB: 'OPEN_TARGET_TAB',
  OPEN_EXT_SETTINGS_TAB: 'OPEN_EXT_SETTINGS_TAB',
  TEST_DISCORD_WEBHOOK: 'TEST_DISCORD_WEBHOOK',
  ANALYZE_TRADE: 'ANALYZE_TRADE',
  GET_THEME: 'GET_THEME',
  PREVIEW_THEME: 'PREVIEW_THEME',
  UPDATE_THEME: 'UPDATE_THEME',
  RESET_THEME: 'RESET_THEME',
});