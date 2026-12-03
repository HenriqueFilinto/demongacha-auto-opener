import assert from 'node:assert/strict';
import test from 'node:test';

import { LIMITS, MODES } from '../src/core/constants.js';
import {
  appendHistory,
  computeBackoffDelayMs,
  computeJitterMs,
  computeNextRunAt,
  decideManualOpenCount,
  decideOpenCount,
  formatCountdown,
  normalizePackState,
  normalizePulledCards,
} from '../src/core/scheduler.js';

test('normalizePackState parses valid payload and rejects malformed input', () => {
  const valid = normalizePackState({
    packs: 3,
    cap: 10,
    bonus: 2,
    intervalMs: 600_000,
    serverNow: 1_700_000_000_000,
    nextPackAt: 1_700_000_300_000,
  });

  assert.deepEqual(valid, {
    packs: 3,
    cap: 10,
    bonus: 2,
    intervalMs: 600_000,
    serverNow: 1_700_000_000_000,
    nextPackAt: 1_700_000_300_000,
  });

  assert.equal(normalizePackState(null), null);
  assert.equal(normalizePackState({ packs: -1, cap: 10 }), null);
  assert.equal(normalizePackState({ packs: 1, cap: 0 }), null);
  assert.equal(normalizePackState({ packs: 'abc', cap: 10 }), null);
});

test('decideOpenCount handles 10-min (single) mode with and without bonus', () => {
  const state = { packs: 1, cap: 10, bonus: 3, intervalMs: 600_000, serverNow: 1000, nextPackAt: 2000 };

  assert.equal(decideOpenCount(state, { mode: MODES.SINGLE, includeBonus: false }), 1);
  assert.equal(decideOpenCount(state, { mode: MODES.SINGLE, includeBonus: true }), 4);

  const emptyRegularWithBonus = { ...state, packs: 0, bonus: 3 };
  assert.equal(decideOpenCount(emptyRegularWithBonus, { mode: MODES.SINGLE, includeBonus: false }), 0);
  assert.equal(decideOpenCount(emptyRegularWithBonus, { mode: MODES.SINGLE, includeBonus: true }), 3);

  // Backlog drain (e.g. after machine sleep) opens accumulated packs in 1 call
  const backlog = { ...state, packs: 5, bonus: 0 };
  assert.equal(decideOpenCount(backlog, { mode: MODES.SINGLE, includeBonus: false }), 5);
});

test('decideOpenCount handles 100-min (full cap) mode accurately', () => {
  const partial = { packs: 9, cap: 10, bonus: 5, intervalMs: 600_000, serverNow: 1000, nextPackAt: 2000 };
  assert.equal(decideOpenCount(partial, { mode: MODES.FULL, includeBonus: false }), 0);
  assert.equal(decideOpenCount(partial, { mode: MODES.FULL, includeBonus: true }), 0);

  const full = { packs: 10, cap: 10, bonus: 5, intervalMs: 600_000, serverNow: 1000, nextPackAt: null };
  assert.equal(decideOpenCount(full, { mode: MODES.FULL, includeBonus: false }), 10);
  assert.equal(decideOpenCount(full, { mode: MODES.FULL, includeBonus: true }), 15);
});

test('decideManualOpenCount ignores full-cap wait and opens available packs immediately', () => {
  const partial = { packs: 4, cap: 10, bonus: 2 };
  assert.equal(decideManualOpenCount(partial, { mode: MODES.FULL, includeBonus: false }), 4);
  assert.equal(decideManualOpenCount(partial, { mode: MODES.FULL, includeBonus: true }), 6);
  assert.equal(decideManualOpenCount({ packs: 0, cap: 10, bonus: 0 }, { includeBonus: true }), 0);
});

test('computeNextRunAt syncs with server clock offset for 10-min mode', () => {
  const nowMs = 1_000_000;
  // Server clock is 30s ahead of local clock; next pack arrives in 4 min server time
  const packState = {
    packs: 0,
    cap: 10,
    bonus: 0,
    intervalMs: 600_000,
    serverNow: nowMs + 30_000,
    nextPackAt: nowMs + 30_000 + 240_000,
  };

  const { nextRunAt, packsNeeded } = computeNextRunAt(
    packState,
    { mode: MODES.SINGLE, includeBonus: false, humanJitter: false },
    nowMs
  );

  assert.equal(packsNeeded, 1);
  assert.equal(nextRunAt, nowMs + 240_000 + LIMITS.SERVER_TICK_BUFFER_MS);
});

test('computeNextRunAt computes exact remaining time to cap (100-min mode)', () => {
  const nowMs = 5_000_000;
  // 3/10 packs, next pack (#4) arrives in 4 minutes, then 6 more 10-min intervals -> 64 min total
  const packState = {
    packs: 3,
    cap: 10,
    bonus: 0,
    intervalMs: 600_000,
    serverNow: nowMs,
    nextPackAt: nowMs + 240_000,
  };

  const { nextRunAt, packsNeeded } = computeNextRunAt(
    packState,
    { mode: MODES.FULL, includeBonus: false, humanJitter: false },
    nowMs
  );

  assert.equal(packsNeeded, 7);
  assert.equal(nextRunAt, nowMs + 240_000 + 6 * 600_000 + LIMITS.SERVER_TICK_BUFFER_MS);

  // 0/10 packs right after opening all -> full 100 minutes (10 * 600_000)
  const freshEmpty = {
    packs: 0,
    cap: 10,
    bonus: 0,
    intervalMs: 600_000,
    serverNow: nowMs,
    nextPackAt: nowMs + 600_000,
  };
  const fullCycle = computeNextRunAt(
    freshEmpty,
    { mode: MODES.FULL, includeBonus: false, humanJitter: false },
    nowMs
  );
  assert.equal(fullCycle.packsNeeded, 10);
  assert.equal(fullCycle.nextRunAt, nowMs + 6_000_000 + LIMITS.SERVER_TICK_BUFFER_MS);
});

test('computeJitterMs stays strictly within configured bounds', () => {
  assert.equal(computeJitterMs(false, () => 0.5), 0);
  assert.equal(computeJitterMs(true, () => 0), LIMITS.JITTER_MIN_MS);
  assert.ok(computeJitterMs(true, () => 0.999999) < LIMITS.JITTER_MAX_MS);
  assert.ok(computeJitterMs(true, () => 0.5) >= LIMITS.JITTER_MIN_MS);
});

test('normalizePulledCards and appendHistory keep bounded clean history', () => {
  const cards = normalizePulledCards(
    [
      {
        id: 420,
        name: 'Bloodbath',
        rank: 42,
        tier: 'Legendary',
        holo: true,
        isNew: 'holo',
        p: 0.01,
        thumb: 'https://i.ytimg.com/vi/abc/mqdefault.jpg',
        verifier: 'Riot',
        creator: 'Riot',
      },
      { id: 500, name: 'Cataclysm', rank: 105, tier: 'Epic', holo: false, isNew: false },
    ],
    123456
  );

  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0], {
    timestamp: 123456,
    id: 420,
    name: 'Bloodbath',
    rank: 42,
    tier: 'Legendary',
    holo: true,
    isNew: true,
    isNewHolo: true,
    p: 0.01,
    thumb: 'https://i.ytimg.com/vi/abc/mqdefault.jpg',
    verifier: 'Riot',
    creator: 'Riot',
  });

  const existing = Array.from({ length: 50 }, (_, i) => ({ name: `Old ${i}` }));
  const merged = appendHistory(existing, cards, 50);
  assert.equal(merged.length, 50);
  assert.equal(merged[0].name, 'Bloodbath');
  assert.equal(merged[1].name, 'Cataclysm');
});

test('computeBackoffDelayMs progresses 2m -> 5m -> 10m cap', () => {
  assert.equal(computeBackoffDelayMs(1), 120_000);
  assert.equal(computeBackoffDelayMs(2), 300_000);
  assert.equal(computeBackoffDelayMs(3), 600_000);
  assert.equal(computeBackoffDelayMs(10), 600_000);
});

test('formatCountdown formats sub-hour and multi-hour durations', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(9 * 60_000 + 5_000), '09:05');
  assert.equal(formatCountdown(100 * 60_000), '1h 40m 00s');
});
