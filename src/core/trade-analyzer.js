import { CARD_TIERS } from './constants.js';

export const TIER_BASE_VALUES = Object.freeze({
  Common: 10,
  Uncommon: 30,
  Rare: 100,
  Epic: 300,
  Legendary: 1_000,
  Mythic: 3_000,
  Apex: 10_000,
  Limited: 0,
  Retired: 0,
});

export const VERDICT_CODES = Object.freeze({
  BIG_W: 'BIG_W',
  W: 'W',
  SLIGHT_W: 'SLIGHT_W',
  FAIR: 'FAIR',
  SLIGHT_L: 'SLIGHT_L',
  L: 'L',
  BIG_L: 'BIG_L',
});

const TIER_INDEX_MAP = new Map(
  CARD_TIERS.map((tier, index) => [tier.toLowerCase(), index])
);

const HARM = [0];

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Matches demongacha.com's exact harmonic series (`harm(k)` in app.js).
 */
export function harmonicNumber(k) {
  const target = Math.max(0, Math.floor(Number(k) || 0));
  while (HARM.length <= target) {
    HARM.push(HARM[HARM.length - 1] + 1 / HARM.length);
  }
  return HARM[target];
}

/**
 * Matches demongacha.com's exact `levelPts(c, n, h)` formula for leaderboard score.
 */
export function computeLevelScore(cardOrLevel, totalCopies, holoCopies) {
  const n = Math.max(0, Math.floor(Number(totalCopies) || 0));
  const h = Math.min(n, Math.max(0, Math.floor(Number(holoCopies) || 0)));
  if (n <= 0 || cardOrLevel?.active === false) {
    return 0;
  }
  const baseValue = Number(cardOrLevel?.value ?? 0);
  if (!Number.isFinite(baseValue) || baseValue <= 0) {
    return 0;
  }
  return Math.round(baseValue * (harmonicNumber(n) + 2 * harmonicNumber(h)));
}

export function resolveTierName(card, levelMeta) {
  const raw = levelMeta?.tier || card?.tier || card?.acqTier || 'Common';
  return String(raw).trim() || 'Common';
}

export function resolveTierIndex(tierName) {
  const found = TIER_INDEX_MAP.get(String(tierName ?? '').trim().toLowerCase());
  return found !== undefined ? found : -1;
}

/**
 * Returns per-copy card value (`value` for normal, `holoValue` or `3 * value` for holo).
 */
export function estimateUnitCardValue(card, levelMeta = null) {
  const tier = resolveTierName(card, levelMeta);
  const rawBase = levelMeta?.value ?? card?.value;
  const parsedBase = Number(rawBase);
  const normalVal =
    rawBase !== null && rawBase !== undefined && Number.isFinite(parsedBase)
      ? Math.max(0, parsedBase)
      : TIER_BASE_VALUES[tier] ?? 0;

  if (!card?.holo) {
    return normalVal;
  }

  const rawHolo = levelMeta?.holoValue ?? card?.holoValue;
  const parsedHolo = Number(rawHolo);
  if (rawHolo !== null && rawHolo !== undefined && Number.isFinite(parsedHolo)) {
    return Math.max(0, parsedHolo);
  }
  return normalVal * 3;
}

function resolveOwnershipForLevel(card, levelMeta) {
  if (card?.youOwn !== null && card?.youOwn !== undefined) {
    const total = Math.max(0, Math.floor(Number(card.youOwn) || 0));
    const holo = Math.min(
      total,
      Math.max(0, Math.floor(Number(card.youOwnHolo) || 0))
    );
    return {
      known: true,
      total,
      holo,
      normal: total - holo,
      favoriteNormal: Boolean(!card.holo && card.favorite),
      favoriteHolo: Boolean(card.holo && card.favorite),
    };
  }

  if (Array.isArray(levelMeta?.owned)) {
    let normal = 0;
    let holo = 0;
    let favoriteNormal = false;
    let favoriteHolo = false;
    for (const row of levelMeta.owned) {
      if (!row || typeof row !== 'object') continue;
      const qty = Math.max(0, Math.floor(Number(row.n) || 0));
      if (row.holo) {
        holo += qty;
        if (row.favorite) favoriteHolo = true;
      } else {
        normal += qty;
        if (row.favorite) favoriteNormal = true;
      }
    }
    return {
      known: true,
      total: normal + holo,
      holo,
      normal,
      favoriteNormal,
      favoriteHolo,
    };
  }

  return {
    known: false,
    total: 0,
    holo: 0,
    normal: 0,
    favoriteNormal: Boolean(!card?.holo && card?.favorite),
    favoriteHolo: Boolean(card?.holo && card?.favorite),
  };
}

function getLatestRankMomentum(levelMeta) {
  const hist = Array.isArray(levelMeta?.history) ? levelMeta.history : [];
  if (hist.length === 0) {
    return null;
  }

  const latest = [...hist]
    .filter(
      (h) =>
        h &&
        Number.isFinite(Number(h.oldRank)) &&
        Number.isFinite(Number(h.newRank))
    )
    .sort((a, b) => Number(b.changedAt || 0) - Number(a.changedAt || 0))[0];

  if (!latest) {
    return null;
  }

  // Positive delta = climbed up toward #1
  return {
    changedAt: Number(latest.changedAt || 0),
    oldRank: Number(latest.oldRank),
    newRank: Number(latest.newRank),
    delta: Number(latest.oldRank) - Number(latest.newRank),
  };
}

function sortCardsLikeSite(cards) {
  return [...(Array.isArray(cards) ? cards : [])].sort((a, b) => {
    const rankA = a?.rank !== null && a?.rank !== undefined ? Number(a.rank) : Number.MAX_SAFE_INTEGER;
    const rankB = b?.rank !== null && b?.rank !== undefined ? Number(b.rank) : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return (b?.holo ? 1 : 0) - (a?.holo ? 1 : 0);
  });
}

function getLevelFromMap(levelsById, levelId) {
  if (!levelsById || levelId === null || levelId === undefined) return null;
  if (levelsById instanceof Map) {
    return levelsById.get(String(levelId)) ?? levelsById.get(levelId) ?? null;
  }
  return levelsById[String(levelId)] ?? levelsById[levelId] ?? null;
}

function computeOddsInfo(card, levelMeta, count) {
  if (!levelMeta) {
    return {
      known: false,
      effectiveCardProb: null,
      oneInCardRolls: null,
      oneInPacks: null,
      expectedRollsTotal: null,
      nonDroppable: false,
    };
  }

  const normalProb = Number(levelMeta.p);
  const perPackProb = Number(levelMeta.perPack);
  const holoProb = Number(levelMeta.holoP);

  const effProb = card.holo ? holoProb : normalProb;
  if (!Number.isFinite(effProb) || effProb <= 0) {
    return {
      known: true,
      effectiveCardProb: null,
      oneInCardRolls: null,
      oneInPacks: null,
      expectedRollsTotal: null,
      nonDroppable: true,
    };
  }

  const oneInCardRolls = Math.max(1, Math.round(1 / effProb));
  const expectedRollsTotal = count / effProb;

  let oneInPacks = null;
  if (!card.holo && Number.isFinite(perPackProb) && perPackProb > 0) {
    oneInPacks = Math.max(1, Math.round(1 / perPackProb));
  } else if (
    card.holo &&
    Number.isFinite(normalProb) &&
    normalProb > 0 &&
    Number.isFinite(perPackProb) &&
    perPackProb > 0
  ) {
    const cardsPerPack = Math.max(1, Math.round(perPackProb / normalProb));
    const holoPerPack = 1 - Math.pow(1 - effProb, cardsPerPack);
    if (holoPerPack > 0) {
      oneInPacks = Math.max(1, Math.round(1 / holoPerPack));
    }
  }

  return {
    known: true,
    effectiveCardProb: effProb,
    oneInCardRolls,
    oneInPacks,
    expectedRollsTotal,
    nonDroppable: false,
  };
}

function analyzeOneSide(sortedCards, side, levelsById, sharedHaveMap) {
  const sameSideLevelTotals = new Map();
  for (const raw of sortedCards) {
    const key = String(raw.id ?? raw.level ?? '');
    const count = Math.max(1, Math.floor(Number(raw.count ?? raw.n ?? 1) || 1));
    const cur = sameSideLevelTotals.get(key) || { total: 0, holo: 0 };
    cur.total += count;
    if (raw.holo) cur.holo += count;
    sameSideLevelTotals.set(key, cur);
  }

  const analyzedCards = [];
  const tierCounts = {};
  let totalCopies = 0;
  let uniqueLevels = 0;
  let holoCount = 0;
  let marketValue = 0;
  let scoreDeltaTotal = 0;
  let aredlPointsTotal = 0;
  let rankSum = 0;
  let rankWeightCount = 0;
  let bestRank = null;
  let worstRank = null;
  let maxTierIndex = -1;
  let newLevelCount = 0;
  let newHoloCount = 0;
  let dupeCount = 0;
  let lastCopyCount = 0;
  let lastHoloCount = 0;
  let favoriteCount = 0;
  let retiredCount = 0;
  let limitedCount = 0;
  let nonDroppableCount = 0;
  let expectedRollsTotal = 0;
  let knownOddsCopies = 0;
  let rarestOneIn = 0;
  let rarestCardName = null;

  const seenLevels = new Set();

  for (const raw of sortedCards) {
    const levelId = raw.id ?? raw.level ?? null;
    const levelKey = String(levelId ?? '');
    const meta = getLevelFromMap(levelsById, levelId);
    const count = Math.max(1, Math.floor(Number(raw.count ?? raw.n ?? 1) || 1));
    const holo = Boolean(raw.holo);
    const tier = resolveTierName(raw, meta);
    const tierIdx = resolveTierIndex(tier);
    const rankNum = meta?.rank ?? raw.rank;
    const rank =
      rankNum !== null && rankNum !== undefined && Number.isFinite(Number(rankNum))
        ? Number(rankNum)
        : null;
    const active = meta ? meta.active !== false : raw.active !== false;
    const isLimited = tier === 'Limited';
    const isRetired = !active || tier === 'Retired';

    const unitValue = estimateUnitCardValue({ ...raw, holo }, meta);
    const totalCardMarketValue = unitValue * count;

    const ownership = resolveOwnershipForLevel({ ...raw, holo }, meta);
    if (!sharedHaveMap.has(levelKey)) {
      sharedHaveMap.set(levelKey, {
        n: ownership.total,
        h: ownership.holo,
        known: ownership.known,
      });
    }
    const have = sharedHaveMap.get(levelKey);
    const levelForScore = {
      value: meta?.value ?? raw.value ?? (TIER_BASE_VALUES[tier] ?? 0),
      active,
    };

    const beforeTotal = have.n;
    const beforeHolo = have.h;
    const beforePts = computeLevelScore(levelForScore, beforeTotal, beforeHolo);

    const deltaCopies = side === 'get' ? count : -count;
    have.n = Math.max(0, have.n + deltaCopies);
    if (holo) {
      have.h = Math.max(0, Math.min(have.n, have.h + deltaCopies));
    } else {
      have.h = Math.min(have.h, have.n);
    }
    const afterPts = computeLevelScore(levelForScore, have.n, have.h);
    const scoreDelta = afterPts - beforePts;

    let relationTag = 'unknown';
    let isLastCopy = false;
    let isLastHolo = false;
    if (have.known) {
      if (side === 'get') {
        if (beforeTotal === 0) {
          relationTag = 'new';
          newLevelCount++;
          if (holo) newHoloCount++;
        } else if (holo && beforeHolo === 0) {
          relationTag = 'new_holo';
          newHoloCount++;
        } else {
          relationTag = 'dupe';
          dupeCount += count;
        }
      } else {
        const givenTotals = sameSideLevelTotals.get(levelKey) || { total: count, holo: holo ? count : 0 };
        const leftTotal = ownership.total - givenTotals.total;
        const leftHolo = ownership.holo - givenTotals.holo;
        if (leftTotal <= 0) {
          relationTag = 'last_copy';
          isLastCopy = true;
          lastCopyCount++;
        } else if (holo && leftHolo <= 0) {
          relationTag = 'last_holo';
          isLastHolo = true;
          lastHoloCount++;
        } else {
          relationTag = 'spare';
        }
      }
    }

    const isFavorite = Boolean(
      raw.favorite || (holo ? ownership.favoriteHolo : ownership.favoriteNormal)
    );
    if (side === 'give' && isFavorite) {
      favoriteCount++;
    }

    const odds = computeOddsInfo({ holo }, meta, count);
    if (odds.nonDroppable || isLimited || isRetired) {
      nonDroppableCount += count;
    } else if (odds.expectedRollsTotal !== null) {
      expectedRollsTotal += odds.expectedRollsTotal;
      knownOddsCopies += count;
      if (odds.oneInCardRolls > rarestOneIn) {
        rarestOneIn = odds.oneInCardRolls;
        rarestCardName = String(meta?.name ?? raw.name ?? 'Unknown');
      }
    }

    const aredlRaw = Number(meta?.points ?? raw.points);
    const unitAredl =
      Number.isFinite(aredlRaw) && aredlRaw > 0 ? Math.round((aredlRaw / 10) * 10) / 10 : 0;
    const totalAredl = Math.round(unitAredl * count * 10) / 10;

    totalCopies += count;
    if (!seenLevels.has(levelKey)) {
      seenLevels.add(levelKey);
      uniqueLevels++;
    }
    if (holo) holoCount += count;
    tierCounts[tier] = (tierCounts[tier] || 0) + count;
    if (tierIdx > maxTierIndex) maxTierIndex = tierIdx;
    if (isRetired) retiredCount += count;
    if (isLimited) limitedCount += count;
    if (rank !== null && !isLimited && active) {
      rankSum += rank * count;
      rankWeightCount += count;
      if (bestRank === null || rank < bestRank) bestRank = rank;
      if (worstRank === null || rank > worstRank) worstRank = rank;
    }

    marketValue += totalCardMarketValue;
    scoreDeltaTotal += scoreDelta;
    aredlPointsTotal = Math.round((aredlPointsTotal + totalAredl) * 10) / 10;

    analyzedCards.push({
      id: levelId,
      name: String(meta?.name ?? raw.name ?? 'Unknown'),
      rank,
      tier,
      tierIndex: tierIdx,
      holo,
      count,
      active,
      isLimited,
      isRetired,
      isFavorite,
      unitMarketValue: unitValue,
      totalMarketValue: totalCardMarketValue,
      scoreDelta,
      ownershipTotal: ownership.known ? ownership.total : null,
      ownershipHolo: ownership.known ? ownership.holo : null,
      relationTag,
      isLastCopy,
      isLastHolo,
      aredlPoints: totalAredl,
      effectiveCardProb: odds.effectiveCardProb,
      oneInCardRolls: odds.oneInCardRolls,
      oneInPacks: odds.oneInPacks,
      expectedRollsTotal: odds.expectedRollsTotal,
      nonDroppable: odds.nonDroppable || isLimited || isRetired,
      rankMomentum: getLatestRankMomentum(meta),
    });
  }

  return {
    cards: analyzedCards,
    stats: {
      totalCopies,
      uniqueLevels,
      holoCount,
      tierCounts,
      maxTierIndex,
      maxTierName: maxTierIndex >= 0 ? CARD_TIERS[maxTierIndex] : (limitedCount > 0 ? 'Limited' : 'Retired'),
      marketValue,
      scoreDelta: scoreDeltaTotal,
      aredlPoints: aredlPointsTotal,
      avgRank: rankWeightCount > 0 ? Math.round(rankSum / rankWeightCount) : null,
      bestRank,
      worstRank,
      newLevelCount,
      newHoloCount,
      dupeCount,
      lastCopyCount,
      lastHoloCount,
      favoriteCount,
      retiredCount,
      limitedCount,
      nonDroppableCount,
      expectedRollsTotal: knownOddsCopies > 0 ? Math.round(expectedRollsTotal) : null,
      knownOddsCopies,
      rarestOneIn: rarestOneIn > 0 ? rarestOneIn : null,
      rarestCardName,
    },
  };
}

function resolveVerdictCode(scoreIndex) {
  if (scoreIndex >= 0.35) return VERDICT_CODES.BIG_W;
  if (scoreIndex >= 0.12) return VERDICT_CODES.W;
  if (scoreIndex >= 0.04) return VERDICT_CODES.SLIGHT_W;
  if (scoreIndex > -0.04) return VERDICT_CODES.FAIR;
  if (scoreIndex > -0.12) return VERDICT_CODES.SLIGHT_L;
  if (scoreIndex > -0.35) return VERDICT_CODES.L;
  return VERDICT_CODES.BIG_L;
}

/**
 * Performs deep quantitative analysis + "L or W" recommendation on any DemonGacha trade.
 */
export function analyzeTrade({
  trade = null,
  giveCards = null,
  getCards = null,
  levelsById = null,
  serverScore = null,
} = {}) {
  let rawGive = giveCards;
  let rawGet = getCards;

  if (!rawGive || !rawGet) {
    const incoming = Boolean(trade?.incoming);
    rawGive = rawGive ?? (incoming ? trade?.toGives : trade?.fromGives) ?? [];
    rawGet = rawGet ?? (incoming ? trade?.fromGives : trade?.toGives) ?? [];
  }

  const effectiveServerScore = serverScore ?? trade?.score ?? null;
  const sortedGive = sortCardsLikeSite(rawGive);
  const sortedGet = sortCardsLikeSite(rawGet);

  const sharedHaveMap = new Map();
  const giveAnalysis = analyzeOneSide(sortedGive, 'give', levelsById, sharedHaveMap);
  const getAnalysis = analyzeOneSide(sortedGet, 'get', levelsById, sharedHaveMap);

  const giveStats = giveAnalysis.stats;
  const getStats = getAnalysis.stats;

  // Prefer server's exact Card Value totals when present
  const authGiveValue =
    effectiveServerScore?.value && Number.isFinite(Number(effectiveServerScore.value.give))
      ? Number(effectiveServerScore.value.give)
      : giveStats.marketValue;
  const authGetValue =
    effectiveServerScore?.value && Number.isFinite(Number(effectiveServerScore.value.get))
      ? Number(effectiveServerScore.value.get)
      : getStats.marketValue;

  giveStats.authoritativeValue = authGiveValue;
  getStats.authoritativeValue = authGetValue;

  const loseScore =
    effectiveServerScore && Number.isFinite(Number(effectiveServerScore.lose))
      ? Number(effectiveServerScore.lose)
      : giveStats.scoreDelta;
  const gainScore =
    effectiveServerScore && Number.isFinite(Number(effectiveServerScore.gain))
      ? Number(effectiveServerScore.gain)
      : getStats.scoreDelta;
  const netScore =
    effectiveServerScore && Number.isFinite(Number(effectiveServerScore.net))
      ? Number(effectiveServerScore.net)
      : loseScore + gainScore;

  const valueDiff = authGetValue - authGiveValue;
  const valueRatio =
    authGiveValue > 0 ? authGetValue / authGiveValue : authGetValue > 0 ? null : 1;

  // 4-Pillar normalized indices in [-1, 1]
  const marketEdge =
    authGiveValue === 0 && authGetValue === 0
      ? 0
      : clamp(valueDiff / Math.max(authGiveValue, authGetValue, 300), -1, 1);

  const scoreEdge =
    loseScore === 0 && gainScore === 0
      ? 0
      : clamp(netScore / Math.max(Math.abs(loseScore) + Math.abs(gainScore), 500), -1, 1);

  let scarcityEdge = 0;
  let scarcityAvailable = false;
  if (
    giveStats.expectedRollsTotal !== null &&
    getStats.expectedRollsTotal !== null &&
    (giveStats.expectedRollsTotal > 0 || getStats.expectedRollsTotal > 0)
  ) {
    scarcityAvailable = true;
    scarcityEdge = clamp(
      (getStats.expectedRollsTotal - giveStats.expectedRollsTotal) /
        Math.max(giveStats.expectedRollsTotal, getStats.expectedRollsTotal, 50),
      -1,
      1
    );
  } else if (getStats.nonDroppableCount !== giveStats.nonDroppableCount) {
    scarcityAvailable = true;
    scarcityEdge = clamp(
      (getStats.nonDroppableCount - giveStats.nonDroppableCount) * 0.25,
      -0.6,
      0.6
    );
  }

  const tierDelta =
    (getStats.maxTierIndex >= 0 && giveStats.maxTierIndex >= 0
      ? getStats.maxTierIndex - giveStats.maxTierIndex
      : 0);

  const collectionRaw =
    (getStats.newLevelCount - giveStats.lastCopyCount) * 0.22 +
    (getStats.newHoloCount - giveStats.lastHoloCount) * 0.35 +
    tierDelta * 0.14 -
    giveStats.favoriteCount * 0.15 +
    (giveStats.retiredCount - getStats.retiredCount) * 0.08;
  const collectionEdge = clamp(collectionRaw, -1, 1);

  // Rebalance scarcity weight into market/score if odds were unavailable
  const weights = scarcityAvailable
    ? { market: 0.4, score: 0.3, scarcity: 0.2, collection: 0.1 }
    : { market: 0.5, score: 0.35, scarcity: 0.0, collection: 0.15 };

  let scoreIndex =
    weights.market * marketEdge +
    weights.score * scoreEdge +
    weights.scarcity * scarcityEdge +
    weights.collection * collectionEdge;

  // Hard sanity guards to prevent misleading W/L labels
  const severeValueLoss = authGiveValue >= 1_000 && authGetValue / authGiveValue < 0.7;
  const highTierDowngradeTrap =
    giveStats.maxTierIndex >= 5 &&
    getStats.maxTierIndex >= 0 &&
    giveStats.maxTierIndex - getStats.maxTierIndex >= 2 &&
    authGetValue < authGiveValue;

  if (severeValueLoss || highTierDowngradeTrap) {
    scoreIndex = Math.min(scoreIndex, -0.14);
  } else if (
    authGiveValue >= 1_000 &&
    authGetValue / authGiveValue >= 1.45 &&
    netScore >= 0
  ) {
    scoreIndex = Math.max(scoreIndex, 0.16);
  }

  if (giveStats.totalCopies === 0 && getStats.totalCopies === 0) {
    scoreIndex = 0;
  }

  // Keep small sub-50 value / sub-50 score trades from overreacting as BIG W/L
  if (
    Math.abs(valueDiff) <= 50 &&
    Math.abs(netScore) <= 50 &&
    !severeValueLoss &&
    !highTierDowngradeTrap
  ) {
    scoreIndex = clamp(scoreIndex, -0.1, 0.1);
  }

  const oneSided = effectiveServerScore?.oneSided ?? null;
  if (oneSided === 'you') {
    scoreIndex = Math.min(scoreIndex, -0.45);
  }

  const verdictCode = resolveVerdictCode(scoreIndex);
  const meterPercent = Math.round(clamp(50 + scoreIndex * 50, 0, 100));

  // Build prioritized, accurate alerts
  const alerts = [];

  if (oneSided === 'you') {
    alerts.push({
      severity: 'danger',
      code: 'ONE_SIDED_YOU',
      needValue: Number(effectiveServerScore?.value?.need ?? Math.ceil(authGiveValue * 0.5)),
    });
  } else if (oneSided === 'them') {
    alerts.push({
      severity: 'warn',
      code: 'ONE_SIDED_THEM',
      needValue: Number(effectiveServerScore?.value?.need ?? Math.ceil(authGetValue * 0.5)),
    });
  }

  if (highTierDowngradeTrap) {
    alerts.push({
      severity: 'danger',
      code: 'HIGH_TIER_DOWNGRADE',
      giveTier: giveStats.maxTierName,
      getTier: getStats.maxTierName,
    });
  } else if (severeValueLoss) {
    alerts.push({
      severity: 'danger',
      code: 'SEVERE_VALUE_LOSS',
      pctLoss: Math.round((1 - authGetValue / authGiveValue) * 100),
    });
  }

  if (giveStats.lastCopyCount > 0) {
    alerts.push({
      severity: 'warn',
      code: 'LOSING_LAST_COPY',
      count: giveStats.lastCopyCount,
    });
  }

  if (giveStats.lastHoloCount > 0) {
    alerts.push({
      severity: 'warn',
      code: 'LOSING_LAST_HOLO',
      count: giveStats.lastHoloCount,
    });
  }

  if (giveStats.favoriteCount > 0) {
    alerts.push({
      severity: 'warn',
      code: 'LOSING_FAVORITE',
      count: giveStats.favoriteCount,
    });
  }

  if (getStats.retiredCount > 0 && getStats.retiredCount > giveStats.retiredCount) {
    alerts.push({
      severity: 'warn',
      code: 'RECEIVING_RETIRED_ZERO_PTS',
      count: getStats.retiredCount,
    });
  }

  if (giveStats.nonDroppableCount > 0 && getStats.nonDroppableCount === 0) {
    alerts.push({
      severity: 'warn',
      code: 'GIVING_NON_DROPPABLE',
      count: giveStats.nonDroppableCount,
    });
  } else if (getStats.nonDroppableCount > 0 && giveStats.nonDroppableCount === 0) {
    alerts.push({
      severity: 'info',
      code: 'GETTING_NON_DROPPABLE',
      count: getStats.nonDroppableCount,
    });
  }

  if (
    giveStats.expectedRollsTotal &&
    getStats.expectedRollsTotal &&
    giveStats.expectedRollsTotal >= getStats.expectedRollsTotal * 2
  ) {
    alerts.push({
      severity: 'danger',
      code: 'SCARCITY_LOSS',
      ratio: Number((giveStats.expectedRollsTotal / Math.max(1, getStats.expectedRollsTotal)).toFixed(1)),
    });
  } else if (
    giveStats.expectedRollsTotal &&
    getStats.expectedRollsTotal &&
    getStats.expectedRollsTotal >= giveStats.expectedRollsTotal * 2
  ) {
    alerts.push({
      severity: 'good',
      code: 'SCARCITY_GAIN',
      ratio: Number((getStats.expectedRollsTotal / Math.max(1, giveStats.expectedRollsTotal)).toFixed(1)),
    });
  }

  if (valueDiff > 0 && netScore > 0) {
    alerts.push({
      severity: 'good',
      code: 'DOUBLE_WIN_VALUE_AND_SCORE',
      valueDiff,
      netScore,
    });
  } else if (netScore > 0 && valueDiff < -300) {
    alerts.push({
      severity: 'info',
      code: 'SCORE_UP_VALUE_DOWN',
      netScore,
      valueLoss: Math.abs(valueDiff),
    });
  }

  if (getStats.newLevelCount > 0 || getStats.newHoloCount > 0) {
    alerts.push({
      severity: 'good',
      code: 'COLLECTION_PROGRESS',
      newLevels: getStats.newLevelCount,
      newHolos: getStats.newHoloCount,
    });
  }

  // Note recent rank drops on incoming cards
  const droppingIncoming = getAnalysis.cards.filter(
    (c) => c.rankMomentum && c.rankMomentum.delta < -5
  ).length;
  if (droppingIncoming > 0) {
    alerts.push({
      severity: 'info',
      code: 'INCOMING_RANK_DROPPING',
      count: droppingIncoming,
    });
  }

  return {
    tradeId: trade?.id ?? null,
    status: trade?.status ?? 'draft',
    incoming: Boolean(trade?.incoming),
    verdict: {
      code: verdictCode,
      scoreIndex: Number(scoreIndex.toFixed(3)),
      meterPercent,
      blockedOneSided: oneSided,
      valueRatio: valueRatio === null ? null : Number(valueRatio.toFixed(2)),
    },
    give: giveAnalysis.stats,
    get: getAnalysis.stats,
    deltas: {
      cardValue: valueDiff,
      scoreLose: loseScore,
      scoreGain: gainScore,
      scoreNet: netScore,
      aredlPoints: Math.round((getStats.aredlPoints - giveStats.aredlPoints) * 10) / 10,
      expectedRolls:
        giveStats.expectedRollsTotal !== null && getStats.expectedRollsTotal !== null
          ? getStats.expectedRollsTotal - giveStats.expectedRollsTotal
          : null,
      totalCopies: getStats.totalCopies - giveStats.totalCopies,
      holos: getStats.holoCount - giveStats.holoCount,
      avgRank:
        getStats.avgRank !== null && giveStats.avgRank !== null
          ? giveStats.avgRank - getStats.avgRank
          : null,
    },
    pillars: {
      marketValue: { edge: Number(marketEdge.toFixed(3)), weight: weights.market },
      leaderboardScore: { edge: Number(scoreEdge.toFixed(3)), weight: weights.score },
      pullScarcity: {
        edge: Number(scarcityEdge.toFixed(3)),
        weight: weights.scarcity,
        available: scarcityAvailable,
      },
      collectionImpact: { edge: Number(collectionEdge.toFixed(3)), weight: weights.collection },
    },
    cards: {
      give: giveAnalysis.cards,
      get: getAnalysis.cards,
    },
    alerts,
  };
}