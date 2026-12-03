/**
 * Pure parser and expiration helpers for DemonGacha Holiday Presents (reindeer /api/holiday/gift).
 */

/**
 * Normalizes GET /api/holiday/gift response payload.
 * Returns null if no gift is currently active.
 */
export function normalizeGiftState(raw) {
  const gift = raw && typeof raw === 'object' && 'gift' in raw ? raw.gift : raw;
  if (!gift || typeof gift !== 'object') {
    return null;
  }

  const slot =
    gift.slot !== undefined && gift.slot !== null && String(gift.slot) !== ''
      ? String(gift.slot)
      : null;

  if (!slot) {
    return null;
  }

  const spot = Number(gift.spot);
  const until = Number(gift.until);

  return {
    slot,
    spot: Number.isFinite(spot) ? Math.min(1, Math.max(0, spot)) : 0.5,
    until: Number.isFinite(until) && until > 0 ? until : null,
  };
}

/**
 * Returns true when a normalized gift is still claimable against server time.
 */
export function isGiftClaimable(gift, nowMs = Date.now(), clockOffsetMs = 0) {
  if (!gift) {
    return false;
  }
  if (gift.until === null) {
    return true;
  }
  const serverTime = nowMs + (Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0);
  // Allow a small 2s clock skew grace so boundary spawns aren't skipped prematurely
  return gift.until + 2_000 > serverTime;
}
