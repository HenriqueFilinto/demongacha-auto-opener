(() => {
  if (globalThis.__DG_AUTO_OPENER_LOADED__) {
    return;
  }
  globalThis.__DG_AUTO_OPENER_LOADED__ = true;

  const TIMEOUT_STATE_MS = 15_000;
  const TIMEOUT_OPEN_MS = 20_000;
  const FAVORITE_PACING_MS = 40;
  const MAX_COLLECTION_SCAN_PAGES = 50;
  let lastObservedGiftSlot = null;

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function fetchJson(path, options, timeoutMs) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(path, {
        ...options,
        credentials: 'same-origin',
        signal: controller.signal,
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isJson = contentType.includes('application/json');

      if (!isJson) {
        if (response.status === 401) {
          return {
            ok: false,
            status: 401,
            errorCode: 'NOT_LOGGED_IN',
            message: 'Session expired or not logged in on demongacha.com.',
          };
        }

        if (response.status === 429) {
          const retryAfter = response.headers.get('retry-after');
          return {
            ok: false,
            status: 429,
            errorCode: 'RATE_LIMITED',
            retryAfter,
            message: retryAfter
              ? `Rate limit reached (HTTP 429). Wait ${retryAfter}s before re-enabling.`
              : 'Rate limit reached (HTTP 429). Wait before re-enabling.',
          };
        }

        if (response.status >= 500) {
          return {
            ok: false,
            status: response.status,
            errorCode: 'SERVER_MAINTENANCE',
            message: `demongacha.com server is unavailable or under maintenance (HTTP ${response.status}).`,
          };
        }

        return {
          ok: false,
          status: response.status,
          errorCode: 'FORBIDDEN_OR_CHALLENGE',
          message: `Non-JSON response (HTTP ${response.status}). Possible Cloudflare block.`,
        };
      }

      let data = null;
      try {
        data = await response.json();
      } catch {
        if (response.status >= 500) {
          return {
            ok: false,
            status: response.status,
            errorCode: 'SERVER_MAINTENANCE',
            message: `demongacha.com server is unavailable (HTTP ${response.status}).`,
          };
        }
        return {
          ok: false,
          status: response.status,
          errorCode: 'HTTP_ERROR',
          message: `Failed to parse API JSON (HTTP ${response.status}).`,
        };
      }

      if (response.status === 401) {
        return {
          ok: false,
          status: 401,
          errorCode: 'NOT_LOGGED_IN',
          message: 'Session expired or not logged in on demongacha.com.',
        };
      }

      if (response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        return {
          ok: false,
          status: 429,
          errorCode: 'RATE_LIMITED',
          retryAfter,
          message: retryAfter
            ? `Rate limit reached (HTTP 429). Wait ${retryAfter}s before re-enabling.`
            : 'Rate limit reached (HTTP 429). Wait before re-enabling.',
        };
      }

      if (response.status === 403) {
        const apiErr = String(data?.error || data?.message || '');
        if (/rule/i.test(apiErr)) {
          return {
            ok: false,
            status: 403,
            errorCode: 'RULES_PENDING',
            apiMessage: apiErr,
            message: 'Accept pending rules on demongacha.com before opening packs.',
          };
        }
        return {
          ok: false,
          status: 403,
          errorCode: 'FORBIDDEN_OR_CHALLENGE',
          apiMessage: apiErr,
          message: apiErr || 'Access blocked by server or Cloudflare (HTTP 403).',
        };
      }

      if (response.status >= 500) {
        const apiErr = String(data?.error || data?.message || '');
        return {
          ok: false,
          status: response.status,
          errorCode: 'SERVER_MAINTENANCE',
          apiMessage: apiErr,
          message: apiErr || `demongacha.com server under maintenance (HTTP ${response.status}).`,
        };
      }

      if (!response.ok) {
        const apiErr = String(data?.error || data?.message || `HTTP Error ${response.status}`);
        return {
          ok: false,
          status: response.status,
          errorCode: 'HTTP_ERROR',
          apiMessage: apiErr,
          message: apiErr,
        };
      }

      return {
        ok: true,
        status: response.status,
        data,
      };
    } catch (err) {
      const isTimeout = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        errorCode: 'NETWORK_ERROR',
        isTimeout,
        detail: err?.message || '',
        message: isTimeout
          ? 'Timed out contacting demongacha.com.'
          : `Network error: ${err?.message || 'request failed'}`,
      };
    } finally {
      clearTimeout(timerId);
    }
  }

  async function handleFetchState() {
    const meRes = await fetchJson(
      '/api/me',
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      TIMEOUT_STATE_MS
    );

    if (!meRes.ok) {
      return meRes;
    }

    const me = meRes.data;
    if (!me || typeof me !== 'object') {
      return {
        ok: false,
        status: 401,
        errorCode: 'NOT_LOGGED_IN',
        message: 'Not logged in on demongacha.com.',
      };
    }

    if (me.rulesPending) {
      return {
        ok: false,
        status: 403,
        errorCode: 'RULES_PENDING',
        message: 'Accept pending rules on demongacha.com before continuing.',
      };
    }

    let packState = me.packState ?? null;
    if (!packState) {
      const packsRes = await fetchJson(
        '/api/packs',
        {
          method: 'GET',
          headers: { accept: 'application/json' },
        },
        TIMEOUT_STATE_MS
      );
      if (!packsRes.ok) {
        return packsRes;
      }
      packState = packsRes.data?.packState ?? packsRes.data ?? null;
    }

    if (!packState) {
      return {
        ok: false,
        status: 200,
        errorCode: 'INVALID_STATE',
        message: 'API did not return packState.',
      };
    }

    return {
      ok: true,
      username: me.username || me.displayName || null,
      packState,
    };
  }

  async function handleOpenPacks(message) {
    const count = Number(message?.count);
    if (!Number.isInteger(count) || count < 1) {
      return {
        ok: false,
        status: 400,
        errorCode: 'INVALID_STATE',
        message: 'Invalid pack count.',
      };
    }

    const requestId =
      typeof message?.requestId === 'string' && message.requestId.length > 0
        ? message.requestId
        : crypto.randomUUID();

    const openRes = await fetchJson(
      '/api/packs/open',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ requestId, count }),
      },
      TIMEOUT_OPEN_MS
    );

    if (!openRes.ok) {
      return openRes;
    }

    const payload = openRes.data || {};
    return {
      ok: true,
      opened: Number(payload.opened ?? count),
      packState: payload.packState ?? null,
      cards: Array.isArray(payload.cards) ? payload.cards : [],
      badges: Array.isArray(payload.badges) ? payload.badges : [],
    };
  }

  async function handleFetchQuests() {
    const res = await fetchJson(
      '/api/holiday',
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      TIMEOUT_STATE_MS
    );

    if (!res.ok) {
      if (res.status === 404) {
        return {
          ok: true,
          holiday: { open: false, live: false, ready: 0, quests: [] },
        };
      }
      return res;
    }

    return {
      ok: true,
      holiday: res.data ?? null,
    };
  }

  async function handleClaimQuests() {
    const res = await fetchJson(
      '/api/holiday/claim',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: '{}',
      },
      TIMEOUT_OPEN_MS
    );

    if (!res.ok) {
      return res;
    }

    const payload = res.data || {};
    return {
      ok: true,
      packs: Number(payload.packs ?? 0),
      packState: payload.packState ?? null,
    };
  }

  async function handleFetchGift() {
    const res = await fetchJson(
      '/api/holiday/gift',
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      TIMEOUT_STATE_MS
    );

    if (!res.ok) {
      if (res.status === 404) {
        return { ok: true, gift: null, ended: true };
      }
      return res;
    }

    return {
      ok: true,
      gift: res.data?.gift ?? null,
    };
  }

  function removeGiftSpriteFromDom() {
    const sprite = document.getElementById('giftSprite');
    if (sprite) {
      sprite.remove();
    }
  }

  async function handleClaimGift() {
    const res = await fetchJson(
      '/api/holiday/gift',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: '{}',
      },
      TIMEOUT_OPEN_MS
    );

    if (!res.ok) {
      if (res.status === 400 || res.status === 404 || res.status === 409 || res.status === 410) {
        removeGiftSpriteFromDom();
        return { ok: true, claimed: false, alreadyGone: true };
      }
      return res;
    }

    removeGiftSpriteFromDom();
    const payload = res.data || {};
    return {
      ok: true,
      claimed: true,
      packs: 1,
      packState: payload.packState ?? null,
    };
  }

  function isFatalFavoriteError(res) {
    return (
      res?.errorCode === 'NOT_LOGGED_IN' ||
      res?.errorCode === 'RULES_PENDING' ||
      res?.errorCode === 'FORBIDDEN_OR_CHALLENGE' ||
      res?.errorCode === 'RATE_LIMITED' ||
      res?.errorCode === 'SERVER_MAINTENANCE' ||
      res?.errorCode === 'NETWORK_ERROR'
    );
  }

  async function handleFavoriteCards(items) {
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: true, favoritedCount: 0 };
    }

    let favoritedCount = 0;
    let firstError = null;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || item.levelId === undefined || item.levelId === null) {
        continue;
      }

      const res = await fetchJson(
        '/api/collection/favorite',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify({
            levelId: item.levelId,
            holo: Boolean(item.holo),
            favorite: true,
          }),
        },
        TIMEOUT_STATE_MS
      );

      if (!res.ok) {
        if (isFatalFavoriteError(res)) {
          return {
            ...res,
            favoritedCount,
          };
        }
        if (!firstError) {
          firstError = res.message;
        }
        continue;
      }

      favoritedCount++;
      if (i + 1 < items.length) {
        await delay(FAVORITE_PACING_MS);
      }
    }

    return {
      ok: true,
      favoritedCount,
      warning: firstError,
    };
  }

  async function fetchCollectionVariant(holoParam, minRank, maxRank) {
    const collected = [];
    for (let page = 1; page <= MAX_COLLECTION_SCAN_PAGES; page++) {
      const params = new URLSearchParams({
        q: '',
        sort: 'rank',
        owned: 'owned',
        holo: holoParam,
        minRank: String(minRank),
        maxRank: String(maxRank),
        person: '',
        fav: '',
        dupes: '',
        tier: '',
        page: String(page),
        pageSize: '60',
      });

      const res = await fetchJson(
        `/api/collection?${params.toString()}`,
        {
          method: 'GET',
          headers: { accept: 'application/json' },
        },
        TIMEOUT_STATE_MS
      );

      if (!res.ok) {
        return res;
      }

      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      collected.push(...items);

      const totalPages = Number(res.data?.pages ?? 1);
      if (!Number.isFinite(totalPages) || page >= totalPages || items.length === 0) {
        break;
      }
    }
    return { ok: true, items: collected };
  }

  async function handleApplyFavoritesCollection(favSettings) {
    const autoFavEnabled = Boolean(favSettings?.autoFavEnabled);
    const autoFavHoloEnabled = Boolean(favSettings?.autoFavHoloEnabled);

    if (!autoFavEnabled && !autoFavHoloEnabled) {
      return { ok: true, scannedCount: 0, favoritedCount: 0 };
    }

    const min = Math.max(1, Math.floor(Number(favSettings.autoFavMinRank) || 1));
    const max = Math.max(min, Math.floor(Number(favSettings.autoFavMaxRank) || min));
    const holoMin = Math.max(1, Math.floor(Number(favSettings.autoFavHoloMinRank) || 1));
    const holoMax = Math.max(holoMin, Math.floor(Number(favSettings.autoFavHoloMaxRank) || holoMin));

    const seen = new Set();
    const toFavorite = [];
    let scannedCount = 0;

    if (autoFavEnabled) {
      const normalRes = await fetchCollectionVariant('0', min, max);
      if (!normalRes.ok) {
        return normalRes;
      }
      for (const item of normalRes.items) {
        scannedCount++;
        const rank = Number(item?.rank);
        if (!item?.id || !Number.isInteger(rank) || rank < min || rank > max || item.favorite) {
          continue;
        }
        const key = `${item.id}:0`;
        if (!seen.has(key)) {
          seen.add(key);
          toFavorite.push({ levelId: item.id, holo: false });
        }
      }
    }

    // Both general range (any variant) and holo-specific range apply to holos
    const queryHoloMin =
      autoFavEnabled && autoFavHoloEnabled
        ? Math.min(min, holoMin)
        : autoFavHoloEnabled
          ? holoMin
          : min;
    const queryHoloMax =
      autoFavEnabled && autoFavHoloEnabled
        ? Math.max(max, holoMax)
        : autoFavHoloEnabled
          ? holoMax
          : max;

    const holoRes = await fetchCollectionVariant('1', queryHoloMin, queryHoloMax);
    if (!holoRes.ok) {
      return holoRes;
    }

    for (const item of holoRes.items) {
      scannedCount++;
      const rank = Number(item?.rank);
      if (!item?.id || !Number.isInteger(rank) || item.favorite) {
        continue;
      }
      const inGeneral = autoFavEnabled && rank >= min && rank <= max;
      const inHolo = autoFavHoloEnabled && rank >= holoMin && rank <= holoMax;
      if (!inGeneral && !inHolo) {
        continue;
      }
      const key = `${item.id}:1`;
      if (!seen.has(key)) {
        seen.add(key);
        toFavorite.push({ levelId: item.id, holo: true });
      }
    }

    const favExec = await handleFavoriteCards(toFavorite);
    if (!favExec.ok) {
      return {
        ...favExec,
        scannedCount,
      };
    }

    return {
      ok: true,
      scannedCount,
      matchedCount: toFavorite.length,
      favoritedCount: favExec.favoritedCount,
      warning: favExec.warning || null,
    };
  }

  function notifyIfGiftSprite(node) {
    if (!(node instanceof Element) || node.id !== 'giftSprite') {
      return;
    }
    const slot = String(node.dataset?.giftSlot || '');
    if (slot && slot === lastObservedGiftSlot) {
      return;
    }
    lastObservedGiftSlot = slot || '__seen__';
    (async () => {
      try {
        await chrome.runtime.sendMessage({ type: 'GIFT_SPAWNED', slot });
      } catch {
        // Service worker inactive; periodic alarm still covers it
      }
    })();
  }

  function startGiftObserver() {
    if (!document.body || typeof MutationObserver !== 'function') {
      return;
    }

    const existing = document.getElementById('giftSprite');
    if (existing) {
      notifyIfGiftSprite(existing);
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const added of mutation.addedNodes) {
          notifyIfGiftSprite(added);
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: false });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') {
      return undefined;
    }

    if (message.type === 'PING') {
      sendResponse({ ok: true, href: location.href });
      return false;
    }

    if (message.type === 'NAVIGATE_EXT_SETTINGS') {
      if (globalThis.__DG_EXT_UI__?.navigate) {
        globalThis.__DG_EXT_UI__.navigate();
      } else {
        location.hash = '#/ext-settings';
      }
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'NAVIGATE_EXT_THEMES') {
      if (globalThis.__DG_THEME_UI__?.navigate) {
        globalThis.__DG_THEME_UI__.navigate();
      } else {
        location.hash = '#/ext-themes';
      }
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'FETCH_STATE') {
      (async () => {
        sendResponse(await handleFetchState());
      })();
      return true;
    }

    if (message.type === 'OPEN_PACKS') {
      (async () => {
        sendResponse(await handleOpenPacks(message));
      })();
      return true;
    }

    if (message.type === 'FETCH_QUESTS') {
      (async () => {
        sendResponse(await handleFetchQuests());
      })();
      return true;
    }

    if (message.type === 'CLAIM_QUESTS') {
      (async () => {
        sendResponse(await handleClaimQuests());
      })();
      return true;
    }

    if (message.type === 'FETCH_GIFT') {
      (async () => {
        sendResponse(await handleFetchGift());
      })();
      return true;
    }

    if (message.type === 'CLAIM_GIFT') {
      (async () => {
        sendResponse(await handleClaimGift());
      })();
      return true;
    }

    if (message.type === 'FAVORITE_CARDS') {
      (async () => {
        sendResponse(await handleFavoriteCards(message.items));
      })();
      return true;
    }

    if (message.type === 'APPLY_FAVORITES_COLLECTION') {
      (async () => {
        sendResponse(await handleApplyFavoritesCollection(message.settings));
      })();
      return true;
    }

    return undefined;
  });

  const LEVEL_CACHE_TTL_MS = 180_000;
  const DRAFT_LEVEL_TTL_MS = 15_000;
  const levelCache = new Map();

  async function fetchTradeDetail(tradeId) {
    if (!tradeId && tradeId !== 0) {
      return { ok: false, status: 400, message: 'Invalid trade ID.' };
    }
    return await fetchJson(
      `/api/trades/${encodeURIComponent(String(tradeId))}`,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      TIMEOUT_STATE_MS
    );
  }

  async function fetchLevelDetail(levelId, ttlMs = LEVEL_CACHE_TTL_MS) {
    const key = String(levelId ?? '');
    if (!key) return null;

    const now = Date.now();
    const cached = levelCache.get(key);
    if (cached && now - cached.fetchedAt < ttlMs) {
      return cached.data;
    }

    const res = await fetchJson(
      `/api/levels/${encodeURIComponent(key)}`,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      TIMEOUT_STATE_MS
    );

    if (!res.ok) {
      if (
        res.errorCode === 'RATE_LIMITED' ||
        res.errorCode === 'NOT_LOGGED_IN' ||
        res.errorCode === 'SERVER_MAINTENANCE'
      ) {
        throw Object.assign(new Error(res.message || 'Level fetch stopped'), { apiError: res });
      }
      return cached?.data ?? null;
    }

    if (res.data && typeof res.data === 'object') {
      levelCache.set(key, { fetchedAt: Date.now(), data: res.data });
      return res.data;
    }
    return null;
  }

  async function fetchLevelsById(levelIds, { fresh = false } = {}) {
    const uniqueIds = [...new Set((levelIds || []).map((id) => String(id ?? '')).filter(Boolean))];
    const ttlMs = fresh ? DRAFT_LEVEL_TTL_MS : LEVEL_CACHE_TTL_MS;
    const out = {};
    const CONCURRENCY = 3;
    let index = 0;
    let fatalError = null;

    async function worker() {
      while (index < uniqueIds.length && !fatalError) {
        const id = uniqueIds[index++];
        try {
          const level = await fetchLevelDetail(id, ttlMs);
          if (level) {
            out[id] = level;
          }
        } catch (err) {
          fatalError = err?.apiError || {
            ok: false,
            message: err?.message || 'Error fetching level metadata.',
          };
        }
      }
    }

    const workers = Array.from({ length: Math.min(CONCURRENCY, uniqueIds.length) }, () => worker());
    await Promise.all(workers);

    if (fatalError) {
      return { ok: false, ...fatalError, levelsById: out };
    }
    return { ok: true, levelsById: out };
  }

  async function fetchTradeScore(toUsername, offer, request) {
    return await fetchJson(
      '/api/trades/score',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          to: toUsername,
          offer: Array.isArray(offer) ? offer : [],
          request: Array.isArray(request) ? request : [],
        }),
      },
      TIMEOUT_STATE_MS
    );
  }

  globalThis.__DG_TRADE_API__ = {
    fetchTradeDetail,
    fetchLevelsById,
    fetchTradeScore,
  };

  startGiftObserver();

  if (globalThis.__DG_EXT_UI__?.init) {
    globalThis.__DG_EXT_UI__.init();
  }
  if (globalThis.__DG_THEME_UI__?.init) {
    globalThis.__DG_THEME_UI__.init();
  }
  if (globalThis.__DG_TRADE_UI__?.init) {
    globalThis.__DG_TRADE_UI__.init();
  }

  // Notify service worker that a demongacha.com tab is ready
  (async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'TAB_READY' });
    } catch {
      // Service worker may not be active yet; ignore safely
    }
  })();
})();