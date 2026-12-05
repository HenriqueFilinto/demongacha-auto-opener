import assert from 'node:assert/strict';
import test from 'node:test';

import {
  VERDICT_CODES,
  analyzeTrade,
  computeLevelScore,
  estimateUnitCardValue,
  harmonicNumber,
} from '../src/core/trade-analyzer.js';

test('harmonicNumber and computeLevelScore match demongacha.com scoring rules', () => {
  assert.equal(harmonicNumber(0), 0);
  assert.equal(harmonicNumber(1), 1);
  assert.equal(harmonicNumber(2), 1.5);

  const card = { value: 10000, active: true };
  assert.equal(computeLevelScore(card, 0, 0), 0);
  assert.equal(computeLevelScore(card, 1, 0), 10000);
  assert.equal(computeLevelScore(card, 2, 0), 15000);
  assert.equal(computeLevelScore(card, 1, 1), 30000);
  assert.equal(computeLevelScore(card, 2, 1), 35000);
  assert.equal(computeLevelScore(card, 2, 2), 45000);
  assert.equal(computeLevelScore({ value: 10000, active: false }, 2, 1), 0);
});

test('estimateUnitCardValue uses holoValue or 3x normal value and falls back cleanly', () => {
  assert.equal(estimateUnitCardValue({ holo: false, value: 3800 }), 3800);
  assert.equal(estimateUnitCardValue({ holo: true, value: 3800 }), 11400);
  assert.equal(estimateUnitCardValue({ holo: true, value: 3800 }, { holoValue: 11400 }), 11400);
  assert.equal(estimateUnitCardValue({ holo: false, tier: 'Epic' }), 300);
  assert.equal(estimateUnitCardValue({ holo: true, tier: 'Limited' }), 0);
});

test('analyzeTrade maps incoming vs outgoing sides correctly and detects W for dupe-to-new upgrade', () => {
  // Incoming trade: partner (fromGives) gives 1 new #14 Mythic; you (toGives) give spare dupe #15 Mythic
  const result = analyzeTrade({
    trade: {
      id: 77,
      status: 'pending',
      incoming: true,
      from: 'partner',
      to: 'me',
      fromGives: [
        { id: 14, rank: 14, name: 'Abyss of Darkness', tier: 'Mythic', holo: false, count: 1, value: 3450, youOwn: 0, youOwnHolo: 0 },
      ],
      toGives: [
        { id: 15, rank: 15, name: 'Kyouki', tier: 'Mythic', holo: false, count: 1, value: 3400, youOwn: 2, youOwnHolo: 0 },
      ],
      score: { lose: -1700, gain: 3450, net: 1750, value: { give: 3400, get: 3450 } },
    },
    levelsById: {
      14: { id: 14, rank: 14, value: 3450, holoValue: 10350, points: 45000, p: 0.0001, perPack: 0.0005, holoP: 0.000005, active: true },
      15: { id: 15, rank: 15, value: 3400, holoValue: 10200, points: 44000, p: 0.0001, perPack: 0.0005, holoP: 0.000005, active: true },
    },
  });

  assert.equal(result.give.totalCopies, 1);
  assert.equal(result.get.totalCopies, 1);
  assert.equal(result.cards.give[0].name, 'Kyouki');
  assert.equal(result.cards.get[0].name, 'Abyss of Darkness');
  assert.equal(result.deltas.cardValue, 50);
  assert.equal(result.deltas.scoreNet, 1750);
  assert.equal(result.get.newLevelCount, 1);
  assert.equal(result.give.lastCopyCount, 0);
  assert.ok([VERDICT_CODES.W, VERDICT_CODES.BIG_W].includes(result.verdict.code));
});

test('sanity guards detect BIG L downgrade trap even when 10th duplicate gives positive leaderboard net score', () => {
  // You have 10 copies of #1 Apex (value 10,000, losing 10th copy only costs -1,000 pts),
  // partner offers 4 new Epics (total value 1,200, +1,200 pts -> net +200!). Must STILL be L/BIG_L!
  const result = analyzeTrade({
    giveCards: [
      { id: 1, rank: 1, name: 'GRIEF', tier: 'Apex', holo: false, count: 1, value: 10000 },
    ],
    getCards: [
      { id: 201, rank: 201, name: 'Epic 1', tier: 'Epic', holo: false, count: 1, value: 300 },
      { id: 202, rank: 202, name: 'Epic 2', tier: 'Epic', holo: false, count: 1, value: 300 },
      { id: 203, rank: 203, name: 'Epic 3', tier: 'Epic', holo: false, count: 1, value: 300 },
      { id: 204, rank: 204, name: 'Epic 4', tier: 'Epic', holo: false, count: 1, value: 300 },
    ],
    levelsById: {
      1: { id: 1, rank: 1, value: 10000, holoValue: 30000, points: 50000, p: 0.00004, perPack: 0.0002, holoP: 0.000002, active: true, owned: [{ holo: false, n: 10 }] },
      201: { id: 201, rank: 201, value: 300, p: 0.01, perPack: 0.05, holoP: 0.0005, active: true, owned: [] },
      202: { id: 202, rank: 202, value: 300, p: 0.01, perPack: 0.05, holoP: 0.0005, active: true, owned: [] },
      203: { id: 203, rank: 203, value: 300, p: 0.01, perPack: 0.05, holoP: 0.0005, active: true, owned: [] },
      204: { id: 204, rank: 204, value: 300, p: 0.01, perPack: 0.05, holoP: 0.0005, active: true, owned: [] },
    },
  });

  assert.equal(result.deltas.scoreNet, 200);
  assert.equal(result.deltas.cardValue, -8800);
  assert.ok([VERDICT_CODES.L, VERDICT_CODES.BIG_L].includes(result.verdict.code));
  assert.ok(result.alerts.some((a) => a.code === 'HIGH_TIER_DOWNGRADE'));
  assert.ok(result.alerts.some((a) => a.code === 'SCARCITY_LOSS'));
});

test('detects last holo, favorite card, retired zero-pt cards, rank drops, and one-sided blocks', () => {
  const result = analyzeTrade({
    trade: {
      id: 90,
      status: 'pending',
      incoming: false,
      from: 'me',
      to: 'other',
      fromGives: [
        { id: 5, rank: 5, name: 'Slaughterhouse', tier: 'Mythic', holo: true, count: 1, value: 3500, youOwn: 2, youOwnHolo: 1, favorite: true },
      ],
      toGives: [
        { id: 999, rank: 999, name: 'Legacy Demon', tier: 'Retired', holo: false, count: 1, value: 0, active: false, youOwn: 0, youOwnHolo: 0 },
      ],
      score: { lose: -7000, gain: 0, net: -7000, oneSided: 'you', value: { give: 10500, get: 0, need: 5250 } },
    },
    levelsById: {
      5: { id: 5, rank: 5, value: 3500, holoValue: 10500, p: 0.0001, perPack: 0.0005, holoP: 0.000005, active: true },
      999: {
        id: 999,
        rank: 999,
        tier: 'Retired',
        value: 0,
        p: null,
        perPack: null,
        holoP: null,
        active: false,
        history: [{ changedAt: 1700000000000, oldRank: 450, newRank: 999 }],
      },
    },
  });

  assert.equal(result.verdict.code, VERDICT_CODES.BIG_L);
  assert.equal(result.verdict.blockedOneSided, 'you');
  assert.equal(result.give.lastHoloCount, 1);
  assert.equal(result.give.favoriteCount, 1);
  assert.equal(result.get.retiredCount, 1);
  const codes = new Set(result.alerts.map((a) => a.code));
  assert.ok(codes.has('ONE_SIDED_YOU'));
  assert.ok(codes.has('LOSING_LAST_HOLO'));
  assert.ok(codes.has('LOSING_FAVORITE'));
  assert.ok(codes.has('RECEIVING_RETIRED_ZERO_PTS'));
  assert.ok(codes.has('INCOMING_RANK_DROPPING'));
});