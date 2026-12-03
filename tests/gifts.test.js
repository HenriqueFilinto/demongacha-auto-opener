import assert from 'node:assert/strict';
import test from 'node:test';

import { isGiftClaimable, normalizeGiftState } from '../src/core/gifts.js';

test('normalizeGiftState parses /api/holiday/gift payload and handles null/missing safely', () => {
  assert.equal(normalizeGiftState(null), null);
  assert.equal(normalizeGiftState({ gift: null }), null);
  assert.equal(normalizeGiftState({ gift: { spot: 0.4 } }), null);

  assert.deepEqual(
    normalizeGiftState({
      gift: { slot: 77, spot: 0.85, until: 1_800_000_000_000 },
    }),
    {
      slot: '77',
      spot: 0.85,
      until: 1_800_000_000_000,
    }
  );

  // Clamps out-of-range spot coordinates
  assert.deepEqual(
    normalizeGiftState({ slot: 'abc', spot: 1.8, until: 0 }),
    {
      slot: 'abc',
      spot: 1,
      until: null,
    }
  );
});

test('isGiftClaimable respects server clock offset and expiration', () => {
  const now = 1_000_000;
  assert.equal(isGiftClaimable(null, now), false);
  assert.equal(isGiftClaimable({ slot: '1', spot: 0.5, until: null }, now), true);

  // Gift expires in 10s on server clock -> claimable
  assert.equal(
    isGiftClaimable({ slot: '1', spot: 0.5, until: now + 10_000 }, now, 0),
    true
  );

  // Expired 10s ago -> not claimable
  assert.equal(
    isGiftClaimable({ slot: '1', spot: 0.5, until: now - 10_000 }, now, 0),
    false
  );

  // Server clock is 30s ahead -> until = now + 15s is already 15s expired in server time
  assert.equal(
    isGiftClaimable({ slot: '1', spot: 0.5, until: now + 15_000 }, now, 30_000),
    false
  );
});
