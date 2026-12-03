/**
 * Pure rank-range auto-favorite rules for DemonGacha cards and holos.
 */

export const DEFAULT_FAV_MIN_RANK = 1;
export const DEFAULT_FAV_MAX_RANK = 150;
export const MAX_SUPPORTED_RANK = 100_000;

/**
 * Normalizes a [minRank, maxRank] pair into safe positive integers where min <= max.
 */
export function normalizeRankRange(
  rawMin,
  rawMax,
  fallbackMin = DEFAULT_FAV_MIN_RANK,
  fallbackMax = DEFAULT_FAV_MAX_RANK
) {
  const parsedMin = Math.floor(Number(rawMin));
  const parsedMax = Math.floor(Number(rawMax));

  const min =
    Number.isFinite(parsedMin) && parsedMin >= 1
      ? Math.min(MAX_SUPPORTED_RANK, parsedMin)
      : fallbackMin;

  const baseMax =
    Number.isFinite(parsedMax) && parsedMax >= 1
      ? Math.min(MAX_SUPPORTED_RANK, parsedMax)
      : fallbackMax;

  return {
    min,
    max: Math.max(min, baseMax),
  };
}

/**
 * Returns true if a card falls within the enabled general rank range or holo rank range.
 */
export function shouldAutoFavoriteCard(card, settings) {
  if (!card || typeof card !== 'object') {
    return false;
  }

  if (card.id === undefined || card.id === null || String(card.id) === '') {
    return false;
  }

  const rank = Number(card.rank);
  if (!Number.isInteger(rank) || rank < 1) {
    return false;
  }

  const normalRange = normalizeRankRange(settings?.autoFavMinRank, settings?.autoFavMaxRank);
  const holoRange = normalizeRankRange(settings?.autoFavHoloMinRank, settings?.autoFavHoloMaxRank);

  const matchesGeneral =
    Boolean(settings?.autoFavEnabled) &&
    rank >= normalRange.min &&
    rank <= normalRange.max;

  const matchesHolo =
    Boolean(card.holo) &&
    Boolean(settings?.autoFavHoloEnabled) &&
    rank >= holoRange.min &&
    rank <= holoRange.max;

  return matchesGeneral || matchesHolo;
}

/**
 * Extracts deduplicated favorite actions ({ levelId, holo, name, rank, tier }) for matching cards
 * that are not already marked as favorite.
 */
export function collectCardsToFavorite(cards, settings) {
  if (!Array.isArray(cards) || (!settings?.autoFavEnabled && !settings?.autoFavHoloEnabled)) {
    return [];
  }

  const seen = new Set();
  const targets = [];

  for (const card of cards) {
    if (card?.favorite) {
      continue;
    }
    if (!shouldAutoFavoriteCard(card, settings)) {
      continue;
    }
    const holo = Boolean(card.holo);
    const key = `${String(card.id)}:${holo ? '1' : '0'}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    targets.push({
      levelId: card.id,
      holo,
      name: String(card.name ?? 'Unknown'),
      rank: Number(card.rank),
      tier: String(card.tier ?? ''),
    });
  }

  return targets;
}
