import {
  CARD_TIERS,
  LEGENDARY_MIN_TIER_INDEX,
  LIMITS,
  TIER_EMBED_COLORS,
} from './constants.js';
import { getLocaleStrings, normalizeLanguage, t } from './i18n.js';

const ALLOWED_DISCORD_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);

const WEBHOOK_PATH_RE = /^\/api(?:\/v\d+)?\/webhooks\/(\d{17,22})\/([A-Za-z0-9_-]{20,})$/;

const CANONICAL_TIER_BY_LOWER = new Map(
  CARD_TIERS.map((tier, index) => [tier.toLowerCase(), { tier, index }])
);

/**
 * Validates and canonicalizes a Discord webhook URL.
 * Empty input is valid and disables notifications.
 */
export function validateDiscordWebhookUrl(rawUrl, lang = 'en') {
  const locale = normalizeLanguage(lang);
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: t(locale, 'webhookInvalidUrl'),
    };
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_DISCORD_HOSTS.has(parsed.hostname)) {
    return {
      ok: false,
      error: t(locale, 'webhookInvalidHost'),
    };
  }

  const match = WEBHOOK_PATH_RE.exec(parsed.pathname);
  if (!match) {
    return {
      ok: false,
      error: t(locale, 'webhookInvalidPath'),
    };
  }

  const [, webhookId, webhookToken] = match;
  const threadId = parsed.searchParams.get('thread_id');
  if (threadId !== null && !/^\d{17,22}$/.test(threadId)) {
    return {
      ok: false,
      error: t(locale, 'webhookInvalidThread'),
    };
  }

  const canonical = new URL(`https://${parsed.hostname}/api/webhooks/${webhookId}/${webhookToken}`);
  if (threadId) {
    canonical.searchParams.set('thread_id', threadId);
  }

  return { ok: true, normalized: canonical.toString() };
}

/**
 * Masks the secret token of a Discord webhook URL for safe display in page contexts.
 */
export function maskDiscordWebhookUrl(rawUrl, lang = 'en') {
  const locale = normalizeLanguage(lang);
  const check = validateDiscordWebhookUrl(rawUrl, locale);
  if (!check.ok || !check.normalized) {
    return '';
  }
  const parsed = new URL(check.normalized);
  const parts = parsed.pathname.split('/');
  const token = parts[parts.length - 1] || '';
  const suffix = token.length >= 4 ? token.slice(-4) : '****';
  return t(locale, 'webhookActiveMask', { suffix });
}

/**
 * Returns the canonical tier index (0..6) for standard DemonGacha tiers, or -1 if unknown/special.
 */
export function getTierIndex(tier) {
  const entry = CANONICAL_TIER_BY_LOWER.get(String(tier ?? '').trim().toLowerCase());
  return entry ? entry.index : -1;
}

/**
 * Returns canonical tier name ('Legendary', 'Mythic', 'Apex', etc.) or the trimmed input.
 */
export function getCanonicalTier(tier) {
  const entry = CANONICAL_TIER_BY_LOWER.get(String(tier ?? '').trim().toLowerCase());
  return entry ? entry.tier : String(tier ?? '').trim();
}

/**
 * Returns true if the card is Legendary, Mythic, or Apex (tier index >= 4).
 */
export function isLegendaryOrAbove(card) {
  return getTierIndex(card?.tier) >= LEGENDARY_MIN_TIER_INDEX;
}

/**
 * Filters cards to Legendary+ and sorts highest rarity first (tier desc, holo desc, rank asc).
 */
export function filterLegendaryCards(cards) {
  if (!Array.isArray(cards)) {
    return [];
  }

  return cards
    .filter((card) => isLegendaryOrAbove(card))
    .sort((a, b) => {
      const tierDiff = getTierIndex(b.tier) - getTierIndex(a.tier);
      if (tierDiff !== 0) return tierDiff;
      if (Boolean(b.holo) !== Boolean(a.holo)) return b.holo ? 1 : -1;
      const rankA = a.rank ?? Number.MAX_SAFE_INTEGER;
      const rankB = b.rank ?? Number.MAX_SAFE_INTEGER;
      return rankA - rankB;
    });
}

function formatOneIn(probability, lang) {
  if (!Number.isFinite(probability) || probability <= 0) {
    return null;
  }
  const strings = getLocaleStrings(lang);
  const denom = Math.round(1 / probability);
  return t(lang, 'discordOddsValue', {
    denom: denom.toLocaleString(strings.localeTag),
  });
}

function buildCardEmbed(card, username, lang = 'en') {
  const locale = normalizeLanguage(lang);
  const tier = getCanonicalTier(card.tier) || 'Legendary';
  const color = TIER_EMBED_COLORS[tier] ?? TIER_EMBED_COLORS.Legendary;
  const holoSuffix = card.holo ? ' (HOLO)' : '';
  const prefix = tier === 'Apex' ? '🌈' : tier === 'Mythic' ? '🔥' : '⭐';

  const fields = [
    { name: t(locale, 'discordTierField'), value: tier.toUpperCase(), inline: true },
  ];

  if (card.rank !== null && card.rank !== undefined) {
    fields.push({ name: t(locale, 'discordRankField'), value: `#${card.rank}`, inline: true });
  }

  fields.push({
    name: t(locale, 'discordVariantField'),
    value: card.holo ? t(locale, 'discordVariantHolo') : t(locale, 'discordVariantNormal'),
    inline: true,
  });

  const statusLabel = card.isNewHolo
    ? t(locale, 'discordStatusNewHolo')
    : card.isNew
      ? t(locale, 'discordStatusNew')
      : t(locale, 'discordStatusDup');
  fields.push({ name: t(locale, 'discordStatusField'), value: statusLabel, inline: true });

  const odds = formatOneIn(card.p, locale);
  if (odds) {
    fields.push({ name: t(locale, 'discordOddsField'), value: odds, inline: true });
  }

  if (card.verifier || card.creator) {
    const details = [];
    if (card.creator) details.push(t(locale, 'discordBy', { creator: card.creator }));
    if (card.verifier) details.push(t(locale, 'discordVerifiedBy', { verifier: card.verifier }));
    fields.push({
      name: t(locale, 'discordDetailsField'),
      value: details.join(' • '),
      inline: false,
    });
  }

  const embed = {
    title: `${prefix} [${tier.toUpperCase()}] ${card.name}${holoSuffix}`,
    color,
    fields,
    footer: {
      text: username ? `DemonGacha Auto • @${username}` : 'DemonGacha Auto',
    },
    timestamp: new Date(card.timestamp || Date.now()).toISOString(),
  };

  if (typeof card.thumb === 'string' && card.thumb.startsWith('https://')) {
    embed.thumbnail = { url: card.thumb };
  }

  return embed;
}

/**
 * Builds one or more Discord webhook payloads (chunked to max 10 embeds each).
 */
export function buildDiscordPullPayloads(cards, username, lang = 'en') {
  const locale = normalizeLanguage(lang);
  const highTier = filterLegendaryCards(cards);
  if (highTier.length === 0) {
    return [];
  }

  const payloads = [];
  const maxPerMsg = LIMITS.DISCORD_MAX_EMBEDS_PER_MESSAGE;

  for (let i = 0; i < highTier.length; i += maxPerMsg) {
    const chunk = highTier.slice(i, i + maxPerMsg);
    const topTier = getCanonicalTier(chunk[0].tier).toUpperCase();
    const content =
      i === 0
        ? chunk.length === 1 && highTier.length === 1
          ? t(locale, 'discordSinglePull', { tier: topTier })
          : t(locale, 'discordMultiPull', { count: highTier.length })
        : undefined;

    payloads.push({
      ...(content ? { content } : {}),
      embeds: chunk.map((card) => buildCardEmbed(card, username, locale)),
    });
  }

  return payloads;
}

/**
 * Builds a clean test payload for the "Test" button.
 */
export function buildDiscordTestPayload(username, lang = 'en') {
  const locale = normalizeLanguage(lang);
  return {
    content: t(locale, 'discordTestContent'),
    embeds: [
      {
        title: t(locale, 'discordTestTitle'),
        description: t(locale, 'discordTestDesc'),
        color: TIER_EMBED_COLORS.Legendary,
        footer: {
          text: username ? `DemonGacha Auto • @${username}` : 'DemonGacha Auto',
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Posts one JSON payload to a validated Discord webhook URL.
 * Never logs the webhook token.
 */
export async function postDiscordWebhook(webhookUrl, payload, fetchImpl = fetch, lang = 'en') {
  const locale = normalizeLanguage(lang);
  const check = validateDiscordWebhookUrl(webhookUrl, locale);
  if (!check.ok || !check.normalized) {
    return {
      ok: false,
      status: 0,
      message: check.error || t(locale, 'webhookNotConfigured'),
    };
  }

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), LIMITS.DISCORD_TIMEOUT_MS);

  try {
    const response = await fetchImpl(check.normalized, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (response.ok) {
      return { ok: true, status: response.status };
    }

    if (response.status === 401 || response.status === 404) {
      return {
        ok: false,
        status: response.status,
        message: t(locale, 'webhookInvalidOrDeleted', { status: response.status }),
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        message: t(locale, 'webhookRateLimited'),
      };
    }

    return {
      ok: false,
      status: response.status,
      message: t(locale, 'webhookHttpError', { status: response.status }),
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      message: isTimeout ? t(locale, 'webhookTimeout') : t(locale, 'webhookNetworkErr'),
    };
  } finally {
    clearTimeout(timerId);
  }
}
