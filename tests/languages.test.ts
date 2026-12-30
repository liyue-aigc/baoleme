import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { locales, translate } from '../lib/i18n';
import messages from '../lib/translations.json';
import { TranslationSession, guessLanguage, type LocalAPIs } from '../lib/local-translation';

test('Language packs preserve all interpolation slots and user-provided input', () => {
  for (const [key, values] of Object.entries(messages)) {
    assert.equal(values.length, 3);
    for (const value of values) {
      assert.ok(value.trim().length, key);
      assert.deepEqual(value.match(/\{\d+\}/g)?.sort(), key.match(/\{\d+\}/g)?.sort(), key);
    }
  }
  for (const file of ['components/creators.tsx', 'lib/creators.ts', 'components/controls.tsx', 'components/workbench.tsx', 'components/panels.tsx',
    'components/results.tsx', 'components/translation.tsx', 'lib/model.ts', 'lib/feed.ts', 'lib/metrics.ts',
    'lib/radar.ts', 'lib/browser.ts', 'lib/quota.ts']) {
    const contents = readFileSync(file, 'utf8');
    for (const [, , key] of contents.matchAll(/\btr\((["'])([^"']+)\1/g)) {
      assert.ok(Object.hasOwn(messages, key.trim()), file + ' ' + key);
    }
  }
  assert.equal(translate('en', '取消关注 {0}', '私有关键词'), 'Unfollow 私有关键词');
  assert.equal(translate('zh-CN', '放宽到 {0} 倍', 10), '放宽到 10 倍');
  assert.equal(new Set(locales.map(lang => translate(lang, '免费更新'))).size, 4);
});

test('Local translation keeps originals on unsupported devices or ambiguous text', async () => {
  assert.equal(guessLanguage('这是一个测试'), 'zh');
  assert.equal(guessLanguage('この動画を観る'), 'ja');
  assert.equal(guessLanguage('영상 보기'), 'ko');
  assert.equal(guessLanguage('How to create a short video'), 'en');
  assert.equal(guessLanguage('123 https://site.test'), undefined);
  const s = new TranslationSession('ja', {});
  assert.equal(await s.translate('这是测试'), '这是测试');
  s.dispose();
});

test('A downloadable pair needs a click. Reuse the model and restore originals on demand.', async () => {
  let made = 0, calls = 0, destroyed = 0;
  const apis: LocalAPIs = { Translator: {
    availability: async () => 'downloadable',
    create: async options => {
      assert.equal(options.targetLanguage, 'ja');
      assert.equal(options.sourceLanguage, 'en');
      made++;
      return { translate: async () => { calls++; return '動画の作り方'; }, destroy: () => { destroyed++; } };
    },
  }};
  const translator = new TranslationSession('ja', apis);
  const src = 'How to make a video';
  assert.equal(await translator.translate(src), src);
  assert.equal(made, 0);
  assert.equal(translator.pending, 'en');
  await translator.download();
  assert.equal(await translator.translate(src), '動画の作り方');
  assert.equal(await translator.translate(src), '動画の作り方');
  assert.equal(calls, 1);
  translator.toggle();
  assert.equal(await translator.translate(src), src);
  translator.toggle();
  assert.equal(await translator.translate('動画の作り方'), '動画の作り方');
  translator.dispose();
  await Promise.resolve();
  assert.equal(destroyed, 1);
});

test('Ready models translate automatically. Browser errors leave the input intact.', async () => {
  const model = new TranslationSession('ko', {
    Translator: { availability: async () => 'available', create: async () => ({
      async translate(text) { if (text.includes('error')) throw Error(); return '한국어'; }, destroy() {},
    }) },
  });
  assert.equal(await model.translate('How to start'), '한국어');
  assert.equal(await model.translate('How to test an error'), 'How to test an error');
  model.dispose();
});
