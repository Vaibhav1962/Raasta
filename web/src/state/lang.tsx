import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type Strings } from "../strings/en";
import { hi } from "../strings/hi";

import type { Lang } from "../lib/format";
export type { Lang };

interface LangValue {
  lang: Lang;
  s: Strings;
  toggle: () => void;
  setLang: (l: Lang) => void;
}

const LangContext = createContext<LangValue | null>(null);
const KEY = "praapya.lang";

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "hi") return saved;
  } catch {
    /* storage can be blocked; the page works without it */
  }
  // Nothing chosen yet: the browser's own language. A Hindi browser gets Hindi; everything else gets English.
  const browser = (typeof navigator !== "undefined" ? (navigator.languages?.[0] ?? navigator.language ?? "") : "").toLowerCase();
  return browser.startsWith("hi") ? "hi" : "en";
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initial);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const toggle = useCallback(() => setLang((l) => (l === "en" ? "hi" : "en")), []);
  const value = useMemo<LangValue>(() => ({ lang, s: lang === "en" ? en : hi, toggle, setLang }), [lang, toggle]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangValue {
  const v = useContext(LangContext);
  if (!v) throw new Error("useLang outside LangProvider");
  return v;
}
