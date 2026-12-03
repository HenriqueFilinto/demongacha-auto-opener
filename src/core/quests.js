/**
 * Pure parser and claimability helpers for DemonGacha Holiday Quests (/api/holiday).
 */

/**
 * Normalizes GET /api/holiday response into a compact summary object.
 * Returns null if payload is missing or malformed.
 */
export function normalizeQuestState(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  let readyFromStages = 0;
  let completedStages = 0;
  let totalStages = 0;

  if (Array.isArray(raw.quests)) {
    for (const quest of raw.quests) {
      if (!quest || typeof quest !== 'object' || quest.locked) {
        continue;
      }
      if (!Array.isArray(quest.stages)) {
        continue;
      }
      for (const stage of quest.stages) {
        if (!stage || typeof stage !== 'object') continue;
        totalStages++;
        if (stage.done) {
          completedStages++;
          if (!stage.claimed) {
            readyFromStages++;
          }
        }
      }
    }
  }

  const rawReady = Number(raw.ready);
  const ready = Number.isFinite(rawReady) ? Math.max(0, Math.floor(rawReady)) : readyFromStages;

  const rawClaimUntil = Number(raw.claimUntil);

  return {
    name: raw.name ? String(raw.name) : 'Quests',
    open: Boolean(raw.open),
    live: Boolean(raw.live),
    ready,
    completedStages,
    totalStages,
    claimUntil: Number.isFinite(rawClaimUntil) && rawClaimUntil > 0 ? rawClaimUntil : null,
  };
}

/**
 * Matches app.js claimability condition: event is open and at least 1 completed stage is unclaimed.
 */
export function shouldClaimQuests(questState) {
  return Boolean(questState && questState.open && questState.ready > 0);
}
