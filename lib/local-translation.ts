import type { Locale } from './i18n';

type Status = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type Options = { sourceLanguage: string; targetLanguage: string; signal?: AbortSignal };
type Model = { translate(text: string): Promise<string>; destroy(): void };
export type LocalAPIs = {
  Translator?: {
    availability(options: Options): Promise<Status>;
    create(options: Options & { monitor?: (m: EventTarget) => void }): Promise<Model>;
  };
  LanguageDetector?: {
    availability(): Promise<Status>;
    create(): Promise<{
      detect(input: string): Promise<{ detectedLanguage: string; confidence: number }[]>;
      destroy(): void;
    }>;
  };
};

// A conservative fallback for devices without a language detector. Leave ambiguous scripts untouched.
export function guessLanguage(text: string): string | undefined {
  const plain = text.replace(/https?:\/\/\S+|[@#]\S+/g, '');
  if (/[\uac00-\ud7af]/.test(plain)) return 'ko';
  if (/[\u3041-\u30ff]/.test(plain)) return 'ja';
  if (/\p{Script=Han}/u.test(plain)) return 'zh';
  if (/\b(?:the|you|your|how|what|why|this|that|with|for|can|to|and|make|made|best|my|we|new|of|from|in|is|are|an|without|it|will|our|don't|i)\b/i.test(plain)
    && /[A-Za-z]{2,}\s+[A-Za-z]+/.test(plain) && !/[^\p{ASCII}\p{P}\p{S}\s]/u.test(plain)) return 'en';
}

export class TranslationSession {
  readonly target: string;
  private readonly models = new Map<string, Promise<Model | undefined>>();
  private readonly memo = new Map<string, Promise<string>>();
  private readonly sources = new Map<string, Promise<string | undefined>>();
  private readonly listeners = new Set<() => void>();
  private readonly needed = new Set<string>();
  private detector?: Promise<Awaited<ReturnType<NonNullable<LocalAPIs['LanguageDetector']>['create']>> | undefined>;
  private readonly controller = new AbortController();
  private generation = 0;
  private disposed = false;
  paused = false;
  loading = '';
  progress = 0;
  failed = false;
  ready = false;
  revision = 0;

  constructor(code: Locale, private readonly apis: LocalAPIs) {
    this.target = code.split('-')[0];
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  version = () => this.generation;
  private notify(retranslate = false) {
    if (this.disposed) return;
    if (retranslate) this.revision++;
    this.generation++;
    this.listeners.forEach(listener => listener());
  }
  get pending() { return this.needed.values().next().value as string | undefined; }
  toggle() {
    this.paused = !this.paused;
    this.notify(true);
  }
  private async detect(text: string) {
    const api = this.apis.LanguageDetector;
    if (api) {
      try {
        this.detector ??= api.availability().then(status =>
          status === 'available' ? api.create() : undefined).catch(() => undefined);
        const model = await this.detector;
        if (model && !this.disposed) {
          const [best] = await model.detect(text.slice(0, 1800));
          if (best?.confidence >= 0.72 && best.detectedLanguage !== 'und')
            return best.detectedLanguage.split('-')[0];
        }
      } catch { /* The browser may have disabled its detector. */ }
    }
    return guessLanguage(text);
  }
  private async load(source: string, clicked: boolean): Promise<Model | undefined> {
    const api = this.apis.Translator;
    if (!api || this.disposed) return;
    try {
      const options = { sourceLanguage: source, targetLanguage: this.target };
      if (!clicked) {
        const status = await api.availability(options);
        if (status === 'unavailable' || this.disposed) return;
        if (status !== 'available') {
          this.needed.add(source);
          this.notify();
          return;
        }
      }
      const model = await api.create({
        ...options,
        signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(180000)]),
        monitor: events => events.addEventListener('downloadprogress', event => {
          if (!clicked) return;
          this.progress = Math.round(100 * (event as ProgressEvent).loaded);
          this.notify();
        }),
      });
      if (this.disposed) { model.destroy(); return; }
      this.ready = true;
      this.notify();
      return model;
    } catch {
      if (!this.disposed) { this.failed = true; this.notify(); }
    }
  }
  // Start create() directly in the click handler so downloads have explicit user activation.
  async download() {
    const source = this.pending;
    if (!source || this.loading || this.disposed) return;
    this.loading = source;
    this.failed = false;
    this.progress = 0;
    const task = this.load(source, true);
    this.models.set(source, task);
    this.notify();
    const result = await task;
    this.loading = '';
    if (result) {
      this.needed.delete(source);
      this.memo.clear();
    }
    this.notify(!!result);
  }
  private async convert(input: string) {
    try {
      const source = await this.sources.get(input);
      if (!source || source === this.target || this.disposed) return input;
      if (!this.models.has(source)) this.models.set(source, this.load(source, false));
      const model = await this.models.get(source);
      if (!model || this.disposed) return input;
      // Preserve paragraphs and split only for the browser's per-call input limit.
      const pieces = input.match(/[\s\S]{1,2400}(?:\n|[。！？.!?]\s|$)|[\s\S]{1,2400}/gu) ?? [];
      const output = [];
      for (const piece of pieces) {
        if (this.disposed) return input;
        const translated = await model.translate(piece);
        output.push(translated.trim() ? translated : piece);
      }
      return output.join('\n');
    } catch { this.failed = true; this.notify(); return input; }
  }
  translate(text: string) {
    if (!this.apis.Translator || this.disposed || this.paused || !text.trim() || text.length > 60000)
      return Promise.resolve(text);
    if (!this.memo.has(text)) {
      if (this.memo.size >= 400) this.memo.delete(this.memo.keys().next().value!);
      if (this.sources.size >= 400) this.sources.delete(this.sources.keys().next().value!);
      if (!this.sources.has(text)) this.sources.set(text, this.detect(text));
      this.memo.set(text, this.convert(text));
    }
    return this.memo.get(text)!;
  }
  dispose() {
    this.disposed = true;
    this.controller.abort();
    this.listeners.clear();
    this.models.forEach(model => void model.then(m => m?.destroy()));
    void this.detector?.then(model => model?.destroy());
    this.memo.clear();
    this.sources.clear();
  }
}
