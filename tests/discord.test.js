import assert from 'node:assert/strict';
import test from 'node:test';

import { TIER_EMBED_COLORS } from '../src/core/constants.js';
import {
  buildDiscordPullPayloads,
  buildDiscordTestPayload,
  filterLegendaryCards,
  isLegendaryOrAbove,
  maskDiscordWebhookUrl,
  postDiscordWebhook,
  validateDiscordWebhookUrl,
} from '../src/core/discord.js';

const VALID_TOKEN = 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-';
const VALID_URL = `https://discord.com/api/webhooks/123456789012345678/${VALID_TOKEN}`;

test('validateDiscordWebhookUrl accepts valid Discord webhooks and rejects untrusted/malformed URLs', () => {
  assert.deepEqual(validateDiscordWebhookUrl(''), { ok: true, normalized: '' });
  assert.deepEqual(validateDiscordWebhookUrl('   '), { ok: true, normalized: '' });

  assert.deepEqual(validateDiscordWebhookUrl(VALID_URL), {
    ok: true,
    normalized: VALID_URL,
  });

  // Versioned endpoint normalizes to canonical /api/webhooks/
  const v10 = `https://canary.discord.com/api/v10/webhooks/123456789012345678/${VALID_TOKEN}?thread_id=987654321098765432`;
  assert.deepEqual(validateDiscordWebhookUrl(v10), {
    ok: true,
    normalized: `https://canary.discord.com/api/webhooks/123456789012345678/${VALID_TOKEN}?thread_id=987654321098765432`,
  });

  assert.equal(validateDiscordWebhookUrl('http://discord.com/api/webhooks/123456789012345678/' + VALID_TOKEN).ok, false);
  assert.equal(validateDiscordWebhookUrl('https://evil.example/api/webhooks/123456789012345678/' + VALID_TOKEN).ok, false);
  assert.equal(validateDiscordWebhookUrl('https://discord.com/api/webhooks/123/short').ok, false);
  assert.equal(validateDiscordWebhookUrl(VALID_URL + '?thread_id=not-a-number').ok, false);
  assert.equal(validateDiscordWebhookUrl('not a url').ok, false);

  assert.equal(maskDiscordWebhookUrl(''), '');
  assert.equal(maskDiscordWebhookUrl(VALID_URL), 'Webhook active (••••89_-)');
  assert.equal(maskDiscordWebhookUrl(VALID_URL, 'pt'), 'Webhook ativo (••••89_-)');
});

test('isLegendaryOrAbove matches exactly Legendary, Mythic, and Apex', () => {
  for (const low of ['Common', 'Uncommon', 'Rare', 'Epic', 'Limited', 'Retired', '']) {
    assert.equal(isLegendaryOrAbove({ tier: low }), false, `expected ${low} to be below Legendary`);
  }

  for (const high of ['Legendary', 'legendary', 'Mythic', 'MYTHIC', 'Apex', 'apex']) {
    assert.equal(isLegendaryOrAbove({ tier: high }), true, `expected ${high} to be Legendary+`);
  }
});

test('filterLegendaryCards filters and sorts Apex > Mythic > Legendary, holo first, rank asc', () => {
  const cards = [
    { name: 'Common One', tier: 'Common', rank: 900, holo: true },
    { name: 'Epic One', tier: 'Epic', rank: 200, holo: false },
    { name: 'Leg B', tier: 'Legendary', rank: 80, holo: false },
    { name: 'Leg A Holo', tier: 'Legendary', rank: 90, holo: true },
    { name: 'Apex Top', tier: 'Apex', rank: 1, holo: false },
    { name: 'Mythic Two', tier: 'Mythic', rank: 20, holo: false },
    { name: 'Mythic One', tier: 'Mythic', rank: 12, holo: false },
    { name: 'Limited Special', tier: 'Limited', rank: null, holo: true },
  ];

  const filtered = filterLegendaryCards(cards);
  assert.deepEqual(
    filtered.map((c) => c.name),
    ['Apex Top', 'Mythic One', 'Mythic Two', 'Leg A Holo', 'Leg B']
  );
});

test('buildDiscordPullPayloads creates formatted embeds and chunks above 10 cards', () => {
  const single = buildDiscordPullPayloads(
    [
      {
        name: 'Tidal Wave',
        tier: 'Apex',
        rank: 1,
        holo: true,
        isNew: true,
        isNewHolo: true,
        p: 0.0005,
        thumb: 'https://i.ytimg.com/vi/abc/mqdefault.jpg',
        creator: 'OniLink',
        verifier: 'Zoink',
        timestamp: 1_700_000_000_000,
      },
      { name: 'Ignore Me', tier: 'Rare', rank: 400, holo: false },
    ],
    'shinjoiak'
  );

  assert.equal(single.length, 1);
  assert.equal(single[0].embeds.length, 1);
  const embed = single[0].embeds[0];
  assert.match(embed.title, /\[APEX\] Tidal Wave \(HOLO\)/);
  assert.equal(embed.color, TIER_EMBED_COLORS.Apex);
  assert.equal(embed.thumbnail.url, 'https://i.ytimg.com/vi/abc/mqdefault.jpg');
  assert.equal(embed.footer.text, 'DemonGacha Auto • @shinjoiak');
  assert.ok(embed.fields.some((f) => f.name === 'Status' && f.value === '✦ NEW HOLO'));
  assert.ok(embed.fields.some((f) => f.name === 'Odds' && f.value.includes('2,000')));

  // Portuguese variant check
  const ptPayloads = buildDiscordPullPayloads(
    [{ name: 'Tidal Wave', tier: 'Apex', rank: 1, holo: true, isNew: true, isNewHolo: true, p: 0.0005 }],
    'shinjoiak',
    'pt'
  );
  assert.ok(ptPayloads[0].embeds[0].fields.some((f) => f.name === 'Chance' && f.value.includes('2.000')));

  // Chunking > 10 embeds
  const many = Array.from({ length: 12 }, (_, i) => ({
    name: `Legend ${i}`,
    tier: 'Legendary',
    rank: 50 + i,
    holo: false,
    timestamp: 1_700_000_000_000,
  }));
  const chunks = buildDiscordPullPayloads(many, 'shinjoiak');
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].embeds.length, 10);
  assert.equal(chunks[1].embeds.length, 2);
});

test('postDiscordWebhook handles 204 success and 404/429 errors cleanly', async () => {
  let calledUrl = '';
  const okRes = await postDiscordWebhook(
    VALID_URL,
    buildDiscordTestPayload('shinjoiak'),
    async (url) => {
      calledUrl = url;
      return { ok: true, status: 204 };
    }
  );
  assert.equal(okRes.ok, true);
  assert.equal(calledUrl, VALID_URL);

  const notFound = await postDiscordWebhook(
    VALID_URL,
    buildDiscordTestPayload('shinjoiak'),
    async () => ({ ok: false, status: 404 })
  );
  assert.equal(notFound.ok, false);
  assert.equal(notFound.status, 404);
  assert.match(notFound.message, /404/);

  const rateLimited = await postDiscordWebhook(
    VALID_URL,
    buildDiscordTestPayload('shinjoiak'),
    async () => ({ ok: false, status: 429 })
  );
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.status, 429);
});
