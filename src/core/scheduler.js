import { LIMITS, MODES } from './constants.js';

/**
 * Normalizes the server packState payload into safe numeric fields.
 * Returns null if the payload is missing or malformed.
 */
export function normalizePackState(raw, fallbackNowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const packs = Number(raw.packs);
  const cap = Number(raw.cap ?? LIMITS.DEFAULT_CAP);
  const bonus = Number(raw.bonus ?? 0);
  const intervalMs = Number(raw.intervalMs ?? LIMITS.DEFAULT_INTERVAL_MS);
  const serverNow = Number(raw.serverNow ?? fallbackNowMs);
  const rawNextPackAt = raw.nextPackAt;
  const nextPackAt =
    rawNextPackAt === null || rawNextPackAt === undefined
      ? null
      : Number(rawNextPackAt);

  if (
    !Number.isFinite(packs) ||
    packs < 0 ||
    !Number.isFinite(cap) ||
    cap < 1 ||
    !Number.isFinite(bonus) ||
    bonus < 0 ||
    !Number.isFinite(intervalMs) ||
    intervalMs <= 0 ||
    !Number.isFinite(serverNow)
  ) {
    return null;
  }

  return {
    packs: Math.floor(packs),
    cap: Math.floor(cap),
    bonus: Math.floor(bonus),
    intervalMs,
    serverNow,
    nextPackAt: nextPackAt !== null && Number.isFinite(nextPackAt) ? nextPackAt : null,
  };
}

/**
 * Computes how many packs should be opened right now for the active mode.
 */
export function decideOpenCount(packState, settings) {
  if (!packState) {
    return 0;
  }

  const includeBonus = Boolean(settings?.includeBonus);
  const mode = settings?.mode === MODES.FULL ? MODES.FULL : MODES.SINGLE;

  if (mode === MODES.FULL) {
    if (packState.packs < packState.cap) {
      return 0;
    }
    return includeBonus ? packState.packs + packState.bonus : packState.packs;
  }

  const available = includeBonus ? packState.packs + packState.bonus : packState.packs;
  return available >= 1 ? available : 0;
}

/**
 * Computes how many packs a manual "Open Now" action should open.
 */
export function decideManualOpenCount(packState, settings) {
  if (!packState) {
    return 0;
  }
  const available = settings?.includeBonus
    ? packState.packs + packState.bonus
    : packState.packs;
  return available >= 1 ? available : 0;
}

/**
 * Computes a deterministic jitter value in ms given an RNG function returning [0, 1).
 */
export function computeJitterMs(humanJitter, randomFn = Math.random) {
  if (!humanJitter) {
    return 0;
  }
  const span = LIMITS.JITTER_MAX_MS - LIMITS.JITTER_MIN_MS;
  const r = Math.min(0.999999, Math.max(0, Number(randomFn())));
  return LIMITS.JITTER_MIN_MS + Math.floor(r * span);
}

/**
 * Computes progressive backoff delay (2 min -> 5 min -> 10 min cap) for
 * transient server maintenance (5xx) and network outages.
 */
export function computeBackoffDelayMs(consecutiveFailures) {
  const steps = LIMITS.BACKOFF_STEPS_MS;
  const idx = Math.min(steps.length - 1, Math.max(0, (Number(consecutiveFailures) || 1) - 1));
  return steps[idx];
}

/**
 * Computes the local epoch timestamp (ms) when the next automatic check/open should run.
 *
 * Uses `clockOffset = serverNow - nowMs` so server timestamps map cleanly onto local clock.
 *
 * Returns `{ nextRunAt, packsNeeded }`.
 */
export function computeNextRunAt(packState, settings, nowMs = Date.now(), randomFn = Math.random) {
  const mode = settings?.mode === MODES.FULL ? MODES.FULL : MODES.SINGLE;
  const jitterMs = computeJitterMs(Boolean(settings?.humanJitter), randomFn);

  if (!packState) {
    return {
      nextRunAt: nowMs + LIMITS.DEFAULT_INTERVAL_MS + jitterMs,
      packsNeeded: mode === MODES.FULL ? LIMITS.DEFAULT_CAP : 1,
    };
  }

  const eligibleNow = settings?.includeBonus
    ? packState.packs + packState.bonus
    : packState.packs;

  const packsNeeded =
    mode === MODES.FULL
      ? Math.max(0, packState.cap - packState.packs)
      : eligibleNow >= 1
        ? 0
        : 1;

  if (packsNeeded === 0) {
    return {
      nextRunAt: nowMs + LIMITS.MIN_ALARM_DELAY_MS + jitterMs,
      packsNeeded: 0,
    };
  }

  const clockOffset = packState.serverNow - nowMs;

  let firstPackLocalAt;
  if (packState.nextPackAt !== null) {
    firstPackLocalAt = packState.nextPackAt - clockOffset;
  } else {
    firstPackLocalAt = nowMs + packState.intervalMs;
  }

  const clampedFirstPackAt = Math.max(nowMs, firstPackLocalAt);
  const remainingFullIntervals = Math.max(0, packsNeeded - 1);
  const targetLocalAt =
    clampedFirstPackAt +
    remainingFullIntervals * packState.intervalMs +
    LIMITS.SERVER_TICK_BUFFER_MS +
    jitterMs;

  return {
    nextRunAt: Math.max(nowMs + LIMITS.MIN_ALARM_DELAY_MS, Math.ceil(targetLocalAt)),
    packsNeeded,
  };
}

/**
 * Normalizes cards returned from POST /api/packs/open into compact history/webhook entries.
 */
export function normalizePulledCards(rawCards, timestamp = Date.now()) {
  if (!Array.isArray(rawCards)) {
    return [];
  }

  return rawCards
    .filter((card) => card && typeof card === 'object')
    .map((card) => {
      const probability = Number(card.p);
      return {
        timestamp,
        id: card.id !== undefined && card.id !== null ? card.id : null,
        name: String(card.name ?? 'Unknown'),
        rank: card.rank !== undefined && card.rank !== null ? Number(card.rank) : null,
        tier: String(card.tier ?? ''),
        holo: Boolean(card.holo),
        isNew: Boolean(card.isNew),
        isNewHolo: card.isNew === 'holo',
        p: Number.isFinite(probability) && probability > 0 ? probability : null,
        thumb:
          typeof card.thumb === 'string' && card.thumb.startsWith('https://')
            ? card.thumb
            : null,
        verifier: card.verifier ? String(card.verifier) : null,
        creator: card.creator ? String(card.creator) : null,
      };
    });
}

/**
 * Prepends new cards to history while enforcing MAX_HISTORY_ITEMS cap.
 */
export function appendHistory(existingHistory, newCards, maxItems = LIMITS.MAX_HISTORY_ITEMS) {
  const safeExisting = Array.isArray(existingHistory) ? existingHistory : [];
  const safeNew = Array.isArray(newCards) ? newCards : [];
  return [...safeNew, ...safeExisting].slice(0, maxItems);
}

/**
 * Formats milliseconds into human-readable countdown (e.g. "09:42" or "1h 32m 05s").
 */
export function formatCountdown(ms) {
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
