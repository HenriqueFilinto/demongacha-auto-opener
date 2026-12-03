import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeQuestState, shouldClaimQuests } from '../src/core/quests.js';

test('normalizeQuestState parses /api/holiday payload including locked and unlocked quests', () => {
  const parsed = normalizeQuestState({
    name: 'Holiday Quests',
    open: true,
    live: true,
    ready: 2,
    claimUntil: 1_800_000_000_000,
    quests: [
      { locked: true, opens: 1_799_000_000_000 },
      {
        name: 'Pack Opener',
        progress: 10,
        counted: true,
        stages: [
          { label: 'Open 5', target: 5, done: true, claimed: true },
          { label: 'Open 10', target: 10, done: true, claimed: false },
          { label: 'Open 25', target: 25, done: false, claimed: false },
        ],
      },
      {
        name: 'Holo Hunter',
        progress: 1,
        counted: true,
        stages: [{ label: 'Pull 1 Holo', target: 1, done: true, claimed: false }],
      },
    ],
  });

  assert.deepEqual(parsed, {
    name: 'Holiday Quests',
    open: true,
    live: true,
    ready: 2,
    completedStages: 3,
    totalStages: 4,
    claimUntil: 1_800_000_000_000,
  });

  assert.equal(shouldClaimQuests(parsed), true);
});

test('normalizeQuestState falls back to counting unclaimed done stages when ready is omitted', () => {
  const parsed = normalizeQuestState({
    name: 'Holiday Quests',
    open: true,
    live: true,
    quests: [
      {
        name: 'Quest A',
        stages: [
          { done: true, claimed: false },
          { done: true, claimed: true },
          { done: false, claimed: false },
        ],
      },
    ],
  });

  assert.equal(parsed.ready, 1);
  assert.equal(shouldClaimQuests(parsed), true);
});

test('shouldClaimQuests returns false when closed, zero ready, or null', () => {
  assert.equal(shouldClaimQuests(null), false);
  assert.equal(normalizeQuestState(null), null);
  assert.equal(shouldClaimQuests({ open: false, ready: 3 }), false);
  assert.equal(shouldClaimQuests({ open: true, ready: 0 }), false);
});
