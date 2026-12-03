import assert from 'node:assert/strict';
import test from 'node:test';

import { LOCALES, getLocaleStrings, normalizeLanguage, t } from '../src/core/i18n.js';

test('normalizeLanguage defaults to English and accepts pt', () => {
  assert.equal(normalizeLanguage(undefined), 'en');
  assert.equal(normalizeLanguage('fr'), 'en');
  assert.equal(normalizeLanguage('en'), 'en');
  assert.equal(normalizeLanguage('pt'), 'pt');
});

test('en and pt locales have identical keys and Extension/Extensão tab names', () => {
  const enKeys = Object.keys(LOCALES.en).sort();
  const ptKeys = Object.keys(LOCALES.pt).sort();
  assert.deepEqual(enKeys, ptKeys);

  const enStatusKeys = Object.keys(LOCALES.en.status).sort();
  const ptStatusKeys = Object.keys(LOCALES.pt.status).sort();
  assert.deepEqual(enStatusKeys, ptStatusKeys);

  assert.equal(getLocaleStrings('en').navTab, 'Extension');
  assert.equal(getLocaleStrings('pt').navTab, 'Extensão');
  assert.equal(t('en', 'bonusValue', { count: 3 }), '+3 bonus');
  assert.equal(t('pt', 'bonusValue', { count: 3 }), '+3 bônus');
});
