import assert from 'node:assert/strict';
import test from 'node:test';

import {
  collectCardsToFavorite,
  normalizeRankRange,
  shouldAutoFavoriteCard,
} from '../src/core/favorites.js';

test('normalizeRankRange clamps invalid values and enforces min <= max', () => {
  assert.deepEqual(normalizeRankRange(1, 150), { min: 1, max: 150 });
  assert.deepEqual(normalizeRankRange(0, -5), { min: 1, max: 150 });
  assert.deepEqual(normalizeRankRange(50, 20), { min: 50, max: 50 });
  assert.deepEqual(normalizeRankRange('10.9', '25.2'), { min: 10, max: 25 });
});

test('shouldAutoFavoriteCard matches general rank range and holo rank range accurately', () => {
  const onlyTop25 = {
    autoFavEnabled: true,
    autoFavMinRank: 1,
    autoFavMaxRank: 25,
    autoFavHoloEnabled: false,
    autoFavHoloMinRank: 1,
    autoFavHoloMaxRank: 150,
  };

  assert.equal(shouldAutoFavoriteCard({ id: 1, rank: 1, holo: false }, onlyTop25), true);
  assert.equal(shouldAutoFavoriteCard({ id: 25, rank: 25, holo: false }, onlyTop25), true);
  assert.equal(shouldAutoFavoriteCard({ id: 26, rank: 26, holo: false }, onlyTop25), false);
  // Limited / rankless cards never match a numeric rank range
  assert.equal(shouldAutoFavoriteCard({ id: 99, rank: null, tier: 'Limited', holo: false }, onlyTop25), false);
  // Missing id rejected
  assert.equal(shouldAutoFavoriteCard({ rank: 5, holo: false }, onlyTop25), false);

  const holoOnlyWideRange = {
    autoFavEnabled: false,
    autoFavMinRank: 1,
    autoFavMaxRank: 25,
    autoFavHoloEnabled: true,
    autoFavHoloMinRank: 1,
    autoFavHoloMaxRank: 500,
  };

  assert.equal(shouldAutoFavoriteCard({ id: 10, rank: 10, holo: false }, holoOnlyWideRange), false);
  assert.equal(shouldAutoFavoriteCard({ id: 10, rank: 10, holo: true }, holoOnlyWideRange), true);
  assert.equal(shouldAutoFavoriteCard({ id: 499, rank: 499, holo: true }, holoOnlyWideRange), true);
  assert.equal(shouldAutoFavoriteCard({ id: 501, rank: 501, holo: true }, holoOnlyWideRange), false);

  const combined = {
    autoFavEnabled: true,
    autoFavMinRank: 1,
    autoFavMaxRank: 25,
    autoFavHoloEnabled: true,
    autoFavHoloMinRank: 1,
    autoFavHoloMaxRank: 150,
  };

  assert.equal(shouldAutoFavoriteCard({ id: 20, rank: 20, holo: false }, combined), true);
  assert.equal(shouldAutoFavoriteCard({ id: 100, rank: 100, holo: false }, combined), false);
  assert.equal(shouldAutoFavoriteCard({ id: 100, rank: 100, holo: true }, combined), true);
});

test('collectCardsToFavorite deduplicates by (id, holo) and skips already-favorited cards', () => {
  const settings = {
    autoFavEnabled: true,
    autoFavMinRank: 1,
    autoFavMaxRank: 150,
    autoFavHoloEnabled: true,
    autoFavHoloMinRank: 1,
    autoFavHoloMaxRank: 500,
  };

  const targets = collectCardsToFavorite(
    [
      { id: 10, rank: 10, name: 'Acheron', tier: 'Mythic', holo: false },
      { id: 10, rank: 10, name: 'Acheron', tier: 'Mythic', holo: false }, // duplicate normal
      { id: 10, rank: 10, name: 'Acheron', tier: 'Mythic', holo: true },  // distinct holo variant
      { id: 200, rank: 200, name: 'Mid', tier: 'Epic', holo: false },     // outside normal range
      { id: 200, rank: 200, name: 'Mid', tier: 'Epic', holo: true },      // inside holo range
      { id: 5, rank: 5, name: 'Already', tier: 'Apex', holo: true, favorite: true },
    ],
    settings
  );

  assert.deepEqual(
    targets.map((t) => `${t.levelId}:${t.holo}`),
    ['10:false', '10:true', '200:true']
  );
});
