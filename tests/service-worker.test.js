import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALARM_NAME,
  ERROR_CODES,
  GIFT_ALARM_NAME,
  MODES,
  MSG,
  STATUS,
  STORAGE_KEYS,
} from '../src/core/constants.js';

const VALID_WEBHOOK_URL =
  'https://discord.com/api/webhooks/123456789012345678/aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-';

function createChromeMock() {
  const localStore = new Map();
  const sessionStore = new Map();
  const alarms = new Map();
  const listeners = {
    installed: [],
    startup: [],
    alarm: [],
    tabUpdated: [],
    tabRemoved: [],
    message: [],
  };

  let tabs = [];
  let tabMessageHandler = async () => ({ ok: false });
  const executedScripts = [];
  const badge = { text: '', color: '' };
  const tabUpdates = [];

  const makeArea = (store) => ({
    async get(keys) {
      if (typeof keys === 'string') {
        return store.has(keys) ? { [keys]: structuredClone(store.get(keys)) } : {};
      }
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) {
          if (store.has(k)) out[k] = structuredClone(store.get(k));
        }
        return out;
      }
      const out = {};
      for (const [k, v] of store.entries()) {
        out[k] = structuredClone(v);
      }
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store.set(k, structuredClone(v));
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        store.delete(k);
      }
    },
  });

  const chrome = {
    storage: {
      local: makeArea(localStore),
      session: makeArea(sessionStore),
    },
    alarms: {
      async create(name, info) {
        alarms.set(name, { name, scheduledTime: info.when });
      },
      async get(name) {
        return alarms.get(name) ?? null;
      },
      async clear(name) {
        return alarms.delete(name);
      },
      onAlarm: {
        addListener(fn) {
          listeners.alarm.push(fn);
        },
      },
    },
    action: {
      async setBadgeText({ text }) {
        badge.text = text;
      },
      async setBadgeBackgroundColor({ color }) {
        badge.color = color;
      },
    },
    tabs: {
      async query() {
        return structuredClone(tabs);
      },
      async update(tabId, props) {
        tabUpdates.push({ tabId, props });
        return { id: tabId, ...props };
      },
      async reload() {},
      async create(props) {
        const tab = { id: 999, url: props.url, status: 'complete', discarded: false };
        tabs.push(tab);
        return tab;
      },
      async sendMessage(tabId, message) {
        return await tabMessageHandler(tabId, message);
      },
      onUpdated: {
        addListener(fn) {
          listeners.tabUpdated.push(fn);
        },
      },
      onRemoved: {
        addListener(fn) {
          listeners.tabRemoved.push(fn);
        },
      },
    },
    windows: {
      async update() {},
    },
    scripting: {
      async executeScript(details) {
        executedScripts.push(details);
        return [{ result: true }];
      },
    },
    runtime: {
      onInstalled: {
        addListener(fn) {
          listeners.installed.push(fn);
        },
      },
      onStartup: {
        addListener(fn) {
          listeners.startup.push(fn);
        },
      },
      onMessage: {
        addListener(fn) {
          listeners.message.push(fn);
        },
      },
    },
  };

  async function dispatchMessage(message, sender = {}) {
    return await new Promise((resolve, reject) => {
      const fn = listeners.message[0];
      if (!fn) {
        reject(new Error('No onMessage listener registered'));
        return;
      }
      const keepOpen = fn(message, sender, (response) => resolve(response));
      if (keepOpen !== true) {
        reject(new Error('Expected async onMessage listener to return true'));
      }
    });
  }

  async function triggerAlarm(name = ALARM_NAME) {
    for (const fn of listeners.alarm) {
      await fn({ name });
    }
  }

  function reset() {
    localStore.clear();
    sessionStore.clear();
    alarms.clear();
    tabs = [];
    executedScripts.length = 0;
    tabUpdates.length = 0;
    badge.text = '';
    badge.color = '';
    tabMessageHandler = async () => ({ ok: false });
  }

  return {
    chrome,
    alarms,
    badge,
    executedScripts,
    tabUpdates,
    localStore,
    setTabs(nextTabs) {
      tabs = nextTabs;
    },
    setTabMessageHandler(fn) {
      tabMessageHandler = fn;
    },
    dispatchMessage,
    triggerAlarm,
    reset,
  };
}

const mock = createChromeMock();
globalThis.chrome = mock.chrome;

const originalFetch = globalThis.fetch;
let discordFetchCalls = [];
let discordFetchHandler = async () => ({ ok: true, status: 204 });

globalThis.fetch = async (url, options) => {
  discordFetchCalls.push({ url, options, body: options?.body ? JSON.parse(options.body) : null });
  return await discordFetchHandler(url, options);
};

test.after(() => {
  globalThis.fetch = originalFetch;
});

await import('../src/background/service-worker.js');

test('enabling 10-min mode opens available pack, stores card history, and schedules next alarm', async () => {
  mock.reset();
  discordFetchCalls = [];
  const now = Date.now();
  mock.setTabs([{ id: 10, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  const calls = [];
  mock.setTabMessageHandler(async (_tabId, message) => {
    calls.push(message);
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 1,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.FETCH_QUESTS) {
      return { ok: true, holiday: { name: 'Holiday Quests', open: true, live: true, ready: 0, quests: [] } };
    }
    if (message.type === MSG.OPEN_PACKS) {
      return {
        ok: true,
        opened: message.count,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
        cards: [{ name: 'Tidal Wave', rank: 1, tier: 'Apex', holo: true, isNew: true }],
      };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      enabled: true,
      mode: MODES.SINGLE,
      includeBonus: false,
      humanJitter: false,
      autoClaimQuests: false,
      autoClaimGift: false,
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.opened, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].type, MSG.OPEN_PACKS);
  assert.equal(calls[1].count, 1);
  assert.equal(res.snapshot.runtime.status, STATUS.SCHEDULED);
  assert.equal(res.snapshot.history[0].name, 'Tidal Wave');
  assert.equal(mock.badge.text, '0');
  assert.equal(discordFetchCalls.length, 0);
  assert.ok(mock.alarms.has(ALARM_NAME));
});

test('auto-claims ready quests before and after opening packs and updates bonus packState', async () => {
  mock.reset();
  discordFetchCalls = [];
  const now = Date.now();
  mock.setTabs([{ id: 15, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let questFetchCount = 0;
  let claimCalls = 0;
  let openCountReceived = 0;

  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 1,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.FETCH_QUESTS) {
      questFetchCount++;
      // Pre-open: 2 stages ready; Post-open: 1 new stage completed by opening packs!
      return {
        ok: true,
        holiday: {
          name: 'Holiday Quests',
          open: true,
          live: true,
          ready: questFetchCount === 1 ? 2 : 1,
          quests: [],
        },
      };
    }
    if (message.type === MSG.CLAIM_QUESTS) {
      claimCalls++;
      if (claimCalls === 1) {
        return {
          ok: true,
          packs: 2,
          packState: {
            packs: 1,
            cap: 10,
            bonus: 2,
            intervalMs: 600_000,
            serverNow: now,
            nextPackAt: now + 600_000,
          },
        };
      }
      return {
        ok: true,
        packs: 1,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 1,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openCountReceived = message.count;
      return {
        ok: true,
        opened: message.count,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
        cards: [{ name: 'Cataclysm', rank: 100, tier: 'Rare', holo: false, isNew: false }],
      };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      enabled: true,
      mode: MODES.SINGLE,
      includeBonus: true,
      autoClaimQuests: true,
      autoClaimGift: false,
      humanJitter: false,
    },
  });

  assert.equal(res.ok, true);
  // Pre-open claim added +2 bonus to the 1 regular pack -> opened 3 packs in one call
  assert.equal(openCountReceived, 3);
  assert.equal(res.opened, 3);
  // 2 pre-open + 1 post-open = 3 claimed quest packs
  assert.equal(claimCalls, 2);
  assert.equal(res.claimedPacks, 3);
  assert.equal(res.snapshot.stats.totalQuestPacksClaimed, 3);
  assert.equal(res.snapshot.runtime.packState.bonus, 1);
  assert.equal(res.snapshot.runtime.questState.ready, 0);
  assert.equal(res.snapshot.runtime.lastQuestError, null);
});

test('CLAIM_QUESTS_NOW claims ready quests manually without opening packs even when disabled', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 16, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let openCalled = false;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 5, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.FETCH_QUESTS) {
      return {
        ok: true,
        holiday: { name: 'Holiday Quests', open: true, live: true, ready: 3, quests: [] },
      };
    }
    if (message.type === MSG.CLAIM_QUESTS) {
      return {
        ok: true,
        packs: 3,
        packState: { packs: 5, cap: 10, bonus: 3, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openCalled = true;
      return { ok: true, opened: 5, cards: [] };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({ type: MSG.CLAIM_QUESTS_NOW });
  assert.equal(res.ok, true);
  assert.equal(openCalled, false);
  assert.equal(res.opened, 0);
  assert.equal(res.claimedPacks, 3);
  assert.equal(res.snapshot.runtime.status, STATUS.DISABLED);
  assert.equal(res.snapshot.runtime.packState.bonus, 3);
  assert.equal(res.snapshot.stats.totalQuestPacksClaimed, 3);
});

test('100-min mode waits when packs < cap and opens all when packs === cap', async () => {
  mock.reset();
  discordFetchCalls = [];
  const now = Date.now();
  mock.setTabs([{ id: 20, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let openedCalls = 0;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 4,
          cap: 10,
          bonus: 2,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 300_000,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openedCalls++;
      return { ok: true, opened: message.count, cards: [] };
    }
    return { ok: false };
  });

  const waitRes = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.FULL, includeBonus: true, humanJitter: false },
  });

  assert.equal(waitRes.ok, true);
  assert.equal(waitRes.opened, 0);
  assert.equal(openedCalls, 0);
  assert.equal(waitRes.snapshot.runtime.status, STATUS.SCHEDULED);
  assert.equal(mock.badge.text, '4');

  let lastCount = 0;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 10,
          cap: 10,
          bonus: 2,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: null,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      lastCount = message.count;
      return {
        ok: true,
        opened: message.count,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
        cards: [],
      };
    }
    return { ok: false };
  });

  const openRes = await mock.dispatchMessage({ type: MSG.OPEN_NOW });
  assert.equal(openRes.ok, true);
  assert.equal(lastCount, 12);
  assert.equal(openRes.opened, 12);
});

test('server maintenance (5xx) enters waiting_server backoff (2m->5m->10m) and auto-resumes without disabling', async () => {
  mock.reset();
  mock.setTabs([{ id: 25, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  mock.setTabMessageHandler(async () => ({
    ok: false,
    status: 503,
    errorCode: ERROR_CODES.SERVER_MAINTENANCE,
    message: "We're doing some maintenance. Your cards are safe, check back in a little while.",
  }));

  // Failure #1 -> 2 min backoff, stays enabled!
  const f1 = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.SINGLE, humanJitter: false },
  });
  assert.equal(f1.ok, false);
  assert.equal(f1.snapshot.settings.enabled, true);
  assert.equal(f1.snapshot.runtime.status, STATUS.WAITING_SERVER);
  assert.equal(f1.snapshot.runtime.consecutiveNetworkErrors, 1);
  assert.equal(mock.badge.text, 'MNT');
  assert.ok(mock.alarms.has(ALARM_NAME));

  // Failures #2, #3, #4 -> STILL enabled (never permanently disables during maintenance!)
  await mock.triggerAlarm();
  await mock.triggerAlarm();
  await mock.triggerAlarm();
  const midSnap = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(midSnap.snapshot.settings.enabled, true);
  assert.equal(midSnap.snapshot.runtime.status, STATUS.WAITING_SERVER);
  assert.equal(midSnap.snapshot.runtime.consecutiveNetworkErrors, 4);
  assert.ok(mock.alarms.has(ALARM_NAME));

  // Server comes back online -> next alarm auto-resumes and opens pack!
  const now = Date.now();
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 2,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      return {
        ok: true,
        opened: 2,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
        cards: [{ name: 'Acu', rank: 900, tier: 'Common', holo: false, isNew: false }],
      };
    }
    return { ok: false };
  });

  await mock.triggerAlarm();
  const recovered = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(recovered.snapshot.settings.enabled, true);
  assert.equal(recovered.snapshot.runtime.status, STATUS.SCHEDULED);
  assert.equal(recovered.snapshot.runtime.consecutiveNetworkErrors, 0);
  assert.equal(recovered.snapshot.runtime.lastError, null);
  assert.equal(recovered.snapshot.stats.totalPacksOpened, 2);
});

test('sends Discord webhook only for Legendary+ pulls and never pauses automation if Discord fails', async () => {
  mock.reset();
  discordFetchCalls = [];
  discordFetchHandler = async () => ({ ok: true, status: 204 });
  const now = Date.now();
  mock.setTabs([{ id: 28, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  // Configure webhook first
  const saveRes = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { discordWebhookUrl: VALID_WEBHOOK_URL },
  });
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.snapshot.settings.discordWebhookUrl, VALID_WEBHOOK_URL);

  // Pull only Epic & Common -> must NOT call Discord
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 1, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    return {
      ok: true,
      opened: 1,
      packState: { packs: 0, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      cards: [{ name: 'Nine Circles', rank: 500, tier: 'Epic', holo: false, isNew: false }],
    };
  });

  await mock.dispatchMessage({ type: MSG.OPEN_NOW });
  assert.equal(discordFetchCalls.length, 0);

  // Pull Legendary + Mythic -> MUST call Discord with 2 embeds sorted Mythic first
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 1, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    return {
      ok: true,
      opened: 1,
      packState: { packs: 0, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      cards: [
        { name: 'Bloodbath', rank: 80, tier: 'Legendary', holo: false, isNew: true },
        { name: 'Acheron', rank: 6, tier: 'Mythic', holo: true, isNew: 'holo' },
      ],
    };
  });

  const legRes = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.SINGLE, humanJitter: false },
  });
  assert.equal(legRes.ok, true);
  assert.equal(discordFetchCalls.length, 1);
  assert.equal(discordFetchCalls[0].url, VALID_WEBHOOK_URL);
  assert.equal(discordFetchCalls[0].body.embeds.length, 2);
  assert.match(discordFetchCalls[0].body.embeds[0].title, /\[MYTHIC\] Acheron/);
  assert.match(discordFetchCalls[0].body.embeds[1].title, /\[LEGENDARY\] Bloodbath/);
  assert.equal(legRes.snapshot.runtime.lastWebhookError, null);

  // Even if Discord returns 404, automation stays enabled and scheduled!
  discordFetchHandler = async () => ({ ok: false, status: 404 });
  const failWebhookRes = await mock.dispatchMessage({ type: MSG.OPEN_NOW });
  assert.equal(failWebhookRes.ok, true);
  assert.equal(failWebhookRes.snapshot.settings.enabled, true);
  assert.equal(failWebhookRes.snapshot.runtime.status, STATUS.SCHEDULED);
  assert.match(failWebhookRes.snapshot.runtime.lastWebhookError, /404/);
});

test('TEST_DISCORD_WEBHOOK validates and posts test notification', async () => {
  mock.reset();
  discordFetchCalls = [];
  discordFetchHandler = async () => ({ ok: true, status: 204 });

  const invalid = await mock.dispatchMessage({
    type: MSG.TEST_DISCORD_WEBHOOK,
    webhookUrl: 'https://example.com/hook',
  });
  assert.equal(invalid.ok, false);
  assert.equal(discordFetchCalls.length, 0);

  const valid = await mock.dispatchMessage({
    type: MSG.TEST_DISCORD_WEBHOOK,
    webhookUrl: VALID_WEBHOOK_URL,
  });
  assert.equal(valid.ok, true);
  assert.equal(discordFetchCalls.length, 1);
  assert.match(discordFetchCalls[0].body.embeds[0].title, /Legendary \/ Mythic \/ Apex/);
});

test('auto-pauses immediately on 403/Cloudflare or 429 rate-limit errors', async () => {
  mock.reset();
  mock.setTabs([{ id: 30, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);
  mock.setTabMessageHandler(async () => ({
    ok: false,
    status: 429,
    errorCode: ERROR_CODES.RATE_LIMITED,
    message: 'Rate limit atingido (HTTP 429).',
  }));

  const res = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.SINGLE },
  });

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, ERROR_CODES.RATE_LIMITED);
  assert.equal(res.snapshot.settings.enabled, false);
  assert.equal(res.snapshot.runtime.status, STATUS.PAUSED_ERROR);
  assert.equal(mock.alarms.has(ALARM_NAME), false);
  assert.equal(mock.badge.text, '!');
});

test('enters waiting_tab state when no demongacha.com tab is open', async () => {
  mock.reset();
  mock.setTabs([]);

  const res = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.SINGLE },
  });

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, ERROR_CODES.NO_TAB);
  assert.equal(res.snapshot.runtime.status, STATUS.WAITING_TAB);
  assert.equal(mock.badge.text, 'TAB');
  assert.ok(mock.alarms.has(ALARM_NAME));
});

test('injects content script fallback when existing tab has no listener yet', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 40, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let attempts = 0;
  mock.setTabMessageHandler(async (_tabId, message) => {
    attempts++;
    if (attempts === 1) {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    }
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({ type: MSG.SYNC_NOW });
  assert.equal(res.ok, true);
  assert.equal(mock.executedScripts.length, 1);
  assert.deepEqual(mock.executedScripts[0].files, [
    'src/content/in-site-ui.js',
    'src/content/trade-ui.js',
    'src/content/theme-ui.js',
    'src/content/content.js',
  ]);
  assert.equal(res.snapshot.runtime.username, 'demo_user');
});

test('GIFT_ALARM_NAME polls /api/holiday/gift every 4 min, preserves 100-min pack timer, and claims +1 bonus pack', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 50, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let stateCalls = 0;
  let giftCalls = 0;
  let claimGiftCalls = 0;
  let openCalls = 0;
  let activeGift = null;

  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      stateCalls++;
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 3,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 300_000,
        },
      };
    }
    if (message.type === MSG.FETCH_QUESTS) {
      return { ok: true, holiday: { name: 'Holiday Quests', open: true, live: true, ready: 0, quests: [] } };
    }
    if (message.type === MSG.FETCH_GIFT) {
      giftCalls++;
      return { ok: true, gift: activeGift };
    }
    if (message.type === MSG.CLAIM_GIFT) {
      claimGiftCalls++;
      activeGift = null;
      return {
        ok: true,
        claimed: true,
        packs: 1,
        packState: {
          packs: 3,
          cap: 10,
          bonus: 1,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 300_000,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openCalls++;
      return { ok: true, opened: message.count, cards: [] };
    }
    return { ok: false };
  });

  // Start in 100-min mode with autoClaimGift enabled
  const startRes = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      enabled: true,
      mode: MODES.FULL,
      includeBonus: true,
      autoClaimQuests: false,
      autoClaimGift: true,
      humanJitter: false,
    },
  });
  assert.equal(startRes.ok, true);
  assert.equal(stateCalls, 1);
  assert.equal(giftCalls, 1);
  assert.equal(claimGiftCalls, 0);
  assert.ok(mock.alarms.has(ALARM_NAME));
  assert.ok(mock.alarms.has(GIFT_ALARM_NAME));

  const originalPackNextRun = startRes.snapshot.runtime.nextRunAt;

  // 4-min gift poll with no gift -> does NOT re-call FETCH_STATE and preserves pack timer
  await mock.triggerAlarm(GIFT_ALARM_NAME);
  assert.equal(stateCalls, 1);
  assert.equal(giftCalls, 2);
  assert.equal(claimGiftCalls, 0);
  assert.equal(mock.alarms.get(ALARM_NAME).scheduledTime, originalPackNextRun);

  // Reindeer spawns on next 4-min gift poll -> claims +1 bonus pack, keeps 100-min pack countdown intact
  activeGift = { slot: '99', spot: 0.42, until: now + 600_000 };
  await mock.triggerAlarm(GIFT_ALARM_NAME);
  assert.equal(giftCalls, 3);
  assert.equal(claimGiftCalls, 1);
  assert.equal(openCalls, 0);
  assert.equal(mock.alarms.get(ALARM_NAME).scheduledTime, originalPackNextRun);

  const snapAfterGift = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(snapAfterGift.snapshot.stats.totalGiftPacksClaimed, 1);
  assert.equal(snapAfterGift.snapshot.runtime.packState.bonus, 1);
  assert.equal(snapAfterGift.snapshot.runtime.lastGiftSlot, '99');
  assert.equal(snapAfterGift.snapshot.runtime.status, STATUS.SCHEDULED);
});

test('GIFT_SPAWNED immediately claims reindeer and opens +1 pack in 10-min mode when includeBonus is enabled', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 51, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let openedCount = 0;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.FETCH_GIFT) {
      return { ok: true, gift: { slot: '105', spot: 0.25, until: now + 600_000 } };
    }
    if (message.type === MSG.CLAIM_GIFT) {
      return {
        ok: true,
        claimed: true,
        packs: 1,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 1,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openedCount = message.count;
      return {
        ok: true,
        opened: message.count,
        packState: {
          packs: 0,
          cap: 10,
          bonus: 0,
          intervalMs: 600_000,
          serverNow: now,
          nextPackAt: now + 600_000,
        },
        cards: [{ name: 'Sonic Wave', rank: 95, tier: 'Legendary', holo: false, isNew: true }],
      };
    }
    return { ok: false };
  });

  // Disabled -> GIFT_SPAWNED does nothing
  const skipped = await mock.dispatchMessage({ type: MSG.GIFT_SPAWNED, slot: '105' });
  assert.equal(skipped.skipped, true);
  assert.equal(openedCount, 0);

  // Enable 10-min + includeBonus + autoClaimGift (without triggering gift yet, simulate spawned later)
  await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      enabled: true,
      mode: MODES.SINGLE,
      includeBonus: true,
      autoClaimQuests: false,
      autoClaimGift: true,
      humanJitter: false,
    },
  });

  // Note: settings_change already ran checkAndClaimGift and opened the spawned gift immediately!
  assert.equal(openedCount, 1);
  const snap = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(snap.snapshot.stats.totalGiftPacksClaimed, 1);
  assert.equal(snap.snapshot.stats.totalPacksOpened, 1);

  // Subsequent GIFT_SPAWNED with a new slot also claims + opens immediately
  openedCount = 0;
  const spawnRes = await mock.dispatchMessage({ type: MSG.GIFT_SPAWNED, slot: '106' });
  assert.equal(spawnRes.ok, true);
  assert.equal(spawnRes.claimedGift, 1);
  assert.equal(spawnRes.opened, 1);
  assert.equal(openedCount, 1);
});

test('CHECK_GIFT_NOW manually checks and claims reindeer without opening packs when disabled', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 52, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let openCalled = false;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 2, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.FETCH_GIFT) {
      return { ok: true, gift: { slot: '88', spot: 0.6, until: now + 300_000 } };
    }
    if (message.type === MSG.CLAIM_GIFT) {
      return {
        ok: true,
        claimed: true,
        packs: 1,
        packState: { packs: 2, cap: 10, bonus: 1, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      openCalled = true;
      return { ok: true, opened: 2, cards: [] };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({ type: MSG.CHECK_GIFT_NOW });
  assert.equal(res.ok, true);
  assert.equal(res.giftFound, true);
  assert.equal(res.claimedGift, 1);
  assert.equal(res.opened, 0);
  assert.equal(openCalled, false);
  assert.equal(res.snapshot.runtime.status, STATUS.DISABLED);
  assert.equal(res.snapshot.runtime.packState.bonus, 1);
  assert.equal(res.snapshot.stats.totalGiftPacksClaimed, 1);
});

test('gift poll handles 503 maintenance by clearing GIFT_ALARM_NAME and entering waiting_server backoff', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 53, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let failGift = false;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 0, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.FETCH_GIFT) {
      if (failGift) {
        return {
          ok: false,
          status: 503,
          errorCode: ERROR_CODES.SERVER_MAINTENANCE,
          message: 'Servidor em manutencao (HTTP 503).',
        };
      }
      return { ok: true, gift: null };
    }
    return { ok: false };
  });

  await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { enabled: true, mode: MODES.SINGLE, autoClaimQuests: false, autoClaimGift: true, humanJitter: false },
  });
  assert.equal(mock.alarms.has(GIFT_ALARM_NAME), true);

  failGift = true;
  await mock.triggerAlarm(GIFT_ALARM_NAME);
  const snap = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(snap.snapshot.settings.enabled, true);
  assert.equal(snap.snapshot.runtime.status, STATUS.WAITING_SERVER);
  assert.equal(mock.alarms.has(GIFT_ALARM_NAME), false);
  assert.equal(mock.alarms.has(ALARM_NAME), true);
});

test('auto-favorites pulled cards matching normal and holo rank ranges and tracks totalCardsFavorited', async () => {
  mock.reset();
  const now = Date.now();
  mock.setTabs([{ id: 60, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let favoriteCalls = [];
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.FETCH_STATE) {
      return {
        ok: true,
        username: 'demo_user',
        packState: { packs: 2, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
      };
    }
    if (message.type === MSG.OPEN_PACKS) {
      return {
        ok: true,
        opened: 2,
        packState: { packs: 0, cap: 10, bonus: 0, intervalMs: 600_000, serverNow: now, nextPackAt: now + 600_000 },
        cards: [
          { id: 10, rank: 15, name: 'Top15 Normal', tier: 'Mythic', holo: false, isNew: true },
          { id: 20, rank: 80, name: 'Mid Normal', tier: 'Legendary', holo: false, isNew: false },
          { id: 30, rank: 120, name: 'Top120 Holo', tier: 'Epic', holo: true, isNew: true },
          { id: 40, rank: 400, name: 'Low Holo', tier: 'Rare', holo: true, isNew: false },
        ],
      };
    }
    if (message.type === MSG.FAVORITE_CARDS) {
      favoriteCalls = message.items;
      return { ok: true, favoritedCount: message.items.length };
    }
    return { ok: false };
  });

  const res = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      enabled: true,
      mode: MODES.SINGLE,
      autoClaimQuests: false,
      autoClaimGift: false,
      autoFavEnabled: true,
      autoFavMinRank: 1,
      autoFavMaxRank: 25,
      autoFavHoloEnabled: true,
      autoFavHoloMinRank: 1,
      autoFavHoloMaxRank: 150,
      humanJitter: false,
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.favoritedCount, 2);
  assert.deepEqual(
    favoriteCalls.map((c) => `${c.levelId}:${c.holo}`),
    ['10:false', '30:true']
  );
  assert.equal(res.snapshot.stats.totalCardsFavorited, 2);
  assert.ok(res.snapshot.runtime.lastFavAt > 0);
});

test('APPLY_FAVORITES_NOW scans existing collection and OPEN_EXT_SETTINGS_TAB navigates existing tab', async () => {
  mock.reset();
  mock.setTabs([{ id: 61, url: 'https://demongacha.com/#/', status: 'complete', discarded: false }]);

  let applyPayload = null;
  let navigated = false;
  mock.setTabMessageHandler(async (_tabId, message) => {
    if (message.type === MSG.APPLY_FAVORITES_COLLECTION) {
      applyPayload = message.settings;
      return { ok: true, scannedCount: 50, matchedCount: 4, favoritedCount: 4 };
    }
    if (message.type === MSG.NAVIGATE_EXT_SETTINGS) {
      navigated = true;
      return { ok: true };
    }
    return { ok: false };
  });

  await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: {
      autoFavEnabled: true,
      autoFavMinRank: 1,
      autoFavMaxRank: 25,
      autoFavHoloEnabled: true,
      autoFavHoloMinRank: 1,
      autoFavHoloMaxRank: 200,
    },
  });

  const applyRes = await mock.dispatchMessage({ type: MSG.APPLY_FAVORITES_NOW });
  assert.equal(applyRes.ok, true);
  assert.equal(applyRes.favoritedCount, 4);
  assert.equal(applyPayload.autoFavMaxRank, 25);
  assert.equal(applyPayload.autoFavHoloMaxRank, 200);
  assert.equal(applyRes.snapshot.stats.totalCardsFavorited, 4);

  const navRes = await mock.dispatchMessage({ type: MSG.OPEN_EXT_SETTINGS_TAB });
  assert.equal(navRes.ok, true);
  assert.equal(navigated, true);
});

test('sanitizes discordWebhookUrl out of content-script responses while allowing TEST_DISCORD_WEBHOOK using saved secret', async () => {
  mock.reset();
  discordFetchCalls = [];
  discordFetchHandler = async () => ({ ok: true, status: 204 });

  // Save webhook from trusted popup (no sender.tab)
  const popupSave = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { discordWebhookUrl: VALID_WEBHOOK_URL },
  });
  assert.equal(popupSave.snapshot.settings.discordWebhookUrl, VALID_WEBHOOK_URL);

  // Content script request (sender.tab present) must NEVER receive raw discordWebhookUrl
  const tabSnap = await mock.dispatchMessage(
    { type: MSG.GET_SNAPSHOT },
    { tab: { id: 70 } }
  );
  assert.equal(tabSnap.ok, true);
  assert.equal(tabSnap.snapshot.settings.discordWebhookUrl, '');
  assert.equal(tabSnap.snapshot.settings.hasDiscordWebhook, true);
  assert.match(tabSnap.snapshot.settings.discordWebhookPreview, /••••/);

  // Clicking Testar from content script without re-typing URL still tests the saved webhook
  const tabTest = await mock.dispatchMessage(
    { type: MSG.TEST_DISCORD_WEBHOOK },
    { tab: { id: 70 } }
  );
  assert.equal(tabTest.ok, true);
  assert.equal(discordFetchCalls.length, 1);
  assert.equal(discordFetchCalls[0].url, VALID_WEBHOOK_URL);
  assert.equal(tabTest.snapshot.settings.discordWebhookUrl, '');
});

test('defaults language to en, persists switch to pt, and localizes snapshot strings and errors', async () => {
  mock.reset();

  const initial = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(initial.snapshot.settings.language, 'en');
  assert.equal(initial.snapshot.strings.navTab, 'Extension');

  const ptRes = await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { language: 'pt' },
  });
  assert.equal(ptRes.ok, true);
  assert.equal(ptRes.snapshot.settings.language, 'pt');
  assert.equal(ptRes.snapshot.strings.navTab, 'Extensão');

  // Persisted in chrome.storage.local across subsequent reads
  const after = await mock.dispatchMessage({ type: MSG.GET_SNAPSHOT });
  assert.equal(after.snapshot.settings.language, 'pt');
  assert.equal(after.snapshot.strings.pageHeading, 'Configurações da Extensão');

  // Missing tab error uses selected Portuguese language
  mock.setTabs([]);
  const errRes = await mock.dispatchMessage({ type: MSG.OPEN_NOW });
  assert.equal(errRes.ok, false);
  assert.match(errRes.message, /Nenhuma aba/);
});

test('ANALYZE_TRADE computes deep trade breakdown and localized strings in active language', async () => {
  mock.reset();
  await mock.dispatchMessage({
    type: MSG.UPDATE_SETTINGS,
    patch: { language: 'pt' },
  });

  const res = await mock.dispatchMessage({
    type: MSG.ANALYZE_TRADE,
    trade: {
      id: 42,
      status: 'pending',
      incoming: true,
      from: 'trader_a',
      to: 'demo_user',
      fromGives: [
        { id: 100, rank: 80, name: 'Cataclysm', tier: 'Legendary', holo: false, count: 1, value: 1000, youOwn: 0, youOwnHolo: 0 },
      ],
      toGives: [
        { id: 101, rank: 85, name: 'Bloodbath', tier: 'Legendary', holo: false, count: 1, value: 1000, youOwn: 2, youOwnHolo: 0 },
      ],
      score: { lose: -500, gain: 1000, net: 500, value: { give: 1000, get: 1000 } },
    },
    levelsById: {
      100: { id: 100, value: 1000, holoValue: 3000, points: 32000, p: 0.0005, perPack: 0.0025, holoP: 0.000025, active: true },
      101: { id: 101, value: 1000, holoValue: 3000, points: 31000, p: 0.0005, perPack: 0.0025, holoP: 0.000025, active: true },
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.language, 'pt');
  assert.equal(res.strings.taVerdictBIG_W, 'BIG W');
  assert.equal(res.analysis.deltas.scoreNet, 500);
  assert.equal(res.analysis.get.newLevelCount, 1);
  assert.ok(['W', 'SLIGHT_W', 'BIG_W'].includes(res.analysis.verdict.code));
});

test('GET_THEME, PREVIEW_THEME, UPDATE_THEME, and RESET_THEME validate, persist, and clear custom CSS', async () => {
  mock.reset();

  const initial = await mock.dispatchMessage({ type: MSG.GET_THEME });
  assert.equal(initial.ok, true);
  assert.equal(initial.theme.enabled, false);
  assert.equal(initial.css, '');
  assert.equal(initial.strings.themesTab, 'Themes');

  const rejected = await mock.dispatchMessage({
    type: MSG.PREVIEW_THEME,
    theme: {
      enabled: true,
      bgImageMode: 'custom',
      bgImage: 'http://insecure.example.com/bg.png',
    },
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.errorCode, 'INVALID_IMAGE_URL');

  await mock.dispatchMessage({ type: MSG.UPDATE_SETTINGS, patch: { language: 'pt' } });
  const saved = await mock.dispatchMessage({
    type: MSG.UPDATE_THEME,
    theme: {
      enabled: true,
      presetId: 'crimson_abyss',
      bgImageMode: 'custom',
      bgImage: 'https://cdn.example.com/bg.webp',
      bgDim: 65,
      bgBlur: 6,
      panelOpacity: 85,
      colors: {
        bg: '#090508',
        accentPrimary: '#ff4d5e',
        accentSecondary: '#fb923c',
      },
    },
  });

  assert.equal(saved.ok, true);
  assert.equal(saved.language, 'pt');
  assert.equal(saved.strings.themesTab, 'Temas');
  assert.match(saved.css, /https:\/\/cdn\.example\.com\/bg\.webp/);
  assert.match(saved.css, /#ff4d5e/);
  assert.equal(mock.localStore.has(STORAGE_KEYS.THEME), true);

  const reloaded = await mock.dispatchMessage({ type: MSG.GET_THEME });
  assert.equal(reloaded.theme.enabled, true);
  assert.equal(reloaded.theme.bgImage, 'https://cdn.example.com/bg.webp');

  const reset = await mock.dispatchMessage({ type: MSG.RESET_THEME });
  assert.equal(reset.ok, true);
  assert.equal(reset.theme.enabled, false);
  assert.equal(reset.css, '');
  assert.equal(mock.localStore.has(STORAGE_KEYS.THEME), false);
});