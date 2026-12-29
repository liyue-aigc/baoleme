import messages from './translations.json';

export const locales = ['zh-CN', 'en', 'ja', 'ko'] as const;
export type Locale = (typeof locales)[number];
export const languageNames: Record<Locale, string> = {
  'zh-CN': '简体中文', en: 'English', ja: '日本語', ko: '한국어',
};
let current: Locale = 'zh-CN';
export function locale(): Locale {
  return current;
}

// Only invoked in the client after hydration. The server always renders Simplified Chinese.
export function activateLocale(value: string): Locale {
  if (typeof document !== 'undefined') {
    current = locales.find(code => code === value) ?? 'zh-CN';
    document.documentElement.lang = current;
    document.title = '爆了么 · ' + tr('低粉爆款与钩子拆解台');
  }
  return current;
}

const dictionary: Record<string, string[]> = messages;
export function translate(code: Locale, source: string, ...values: (string | number)[]) {
  const key = source.trim();
  let text = source;
  if (code !== 'zh-CN') {
    const index = locales.indexOf(code) - 1;
    if (Object.hasOwn(dictionary, key)) {
      text = source.replace(key, () => dictionary[key][index]);
    } else if (/^(Monid 暂不可用（HTTP |任务未成功（)/.test(source)) {
      text = source.replace(/^(Monid 暂不可用（HTTP|任务未成功（)/, part => dictionary[part][index]).replace('）。', ')');
    }
  }
  return text.replace(/\{(\d+)\}/g, (raw, i) => values[Number(i)]?.toString() ?? raw);
}

export const tr = (source: string, ...values: (string | number)[]) =>
  translate(current, source, ...values);
