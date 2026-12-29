import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import { TranslationSession, type LocalAPIs } from '@/lib/local-translation';
import { locale, tr, type Locale } from '@/lib/i18n';

const Session = createContext<TranslationSession | undefined>(undefined);
const noop = () => () => {};
const zero = () => 0;
export function ReadingLanguage({ code, active, children }: {
  code: Locale; active: boolean; children: ReactNode;
}) {
  const [session, set] = useState<TranslationSession>();
  useEffect(() => {
    const browser = window as unknown as LocalAPIs;
    if (!active || !browser.Translator) { set(undefined); return; }
    const translator = new TranslationSession(code, browser);
    set(translator);
    return () => translator.dispose();
  }, [code, active]);
  return <Session.Provider value={active ? session : undefined}>{children}</Session.Provider>;
}
export function PostText({ text }: { text: string }) {
  const session = useContext(Session);
  const version = useSyncExternalStore(session?.subscribe ?? noop, () => session?.revision ?? 0, zero);
  const [result, set] = useState<{ text: string; value: string; session: TranslationSession }>();
  useEffect(() => {
    let live = true;
    if (session && !session.paused)
      void session.translate(text).then(value => { if (live) set({ text, value, session }); });
    return () => { live = false; };
  }, [session, text, version]);
  return session && !session.paused && session === result?.session && result.text === text
    ? result.value : text;
}
export function TranslationControls() {
  const session = useContext(Session);
  useSyncExternalStore(session?.subscribe ?? noop, session?.version ?? zero, zero);
  if (!session || !(session.pending || session.ready || session.failed)) return null;
  const language = new Intl.DisplayNames([locale()], { type: 'language' });
  return (
    <div className="translation-tools">
      <Languages size={16} aria-hidden="true" />
      <span>{tr('本机翻译')}</span>
      {session.ready && <button type="button" onClick={() => session.toggle()}>
        {session.paused ? tr('显示译文') : tr('显示原文')}
      </button>}
      {!session.paused && session.pending && (
        <button type="button" disabled={!!session.loading} onClick={() => void session.download()}>
          {language.of(session.pending)} → {language.of(session.target)} · {session.loading
            ? (session.progress ? session.progress + '%' : tr('翻译中…'))
            : tr('下载语言包并翻译')}
        </button>
      )}
      <small role="status">{session.failed ? tr('翻译不可用，已保留原文。') : session.ready
        ? tr('译文仅供参考，复制与分析使用原文。') : tr('翻译使用浏览器本机语言包，首次使用可能需要下载。')}</small>
    </div>
  );
}
