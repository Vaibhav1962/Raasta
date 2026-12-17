import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { emptyForm, type Form, type FormKey, type Sources } from "../lib/form";
import type { ParsedMessage } from "../lib/parseMessage";

interface ClaimState {
  message: string;
  parsed: ParsedMessage | null;
  form: Form;
  sources: Sources;
  name: string;
}

interface ClaimValue extends ClaimState {
  setMessage: (m: string) => void;
  begin: (message: string, parsed: ParsedMessage, form: Form, sources: Sources) => void;
  setField: <K extends FormKey>(key: K, value: Form[K]) => void;
  setName: (n: string) => void;
}

const KEY = "raasta.claim";
const blank: ClaimState = { message: "", parsed: null, form: emptyForm, sources: {}, name: "" };

function load(): ClaimState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return { ...blank, ...(JSON.parse(raw) as Partial<ClaimState>) };
  } catch {
    /* storage can be blocked or hold something old; start clean */
  }
  return blank;
}

const Ctx = createContext<ClaimValue | null>(null);

export function ClaimProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ClaimState>(load);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [state]);

  const setMessage = useCallback((message: string) => setState((s) => ({ ...s, message })), []);
  const begin = useCallback<ClaimValue["begin"]>((message, parsed, form, sources) => setState((s) => ({ ...s, message, parsed, form, sources })), []);
  const setField = useCallback<ClaimValue["setField"]>((key, value) => {
    setState((s) => {
      const sources = { ...s.sources };
      if (String(value) === "") delete sources[key];
      else sources[key] = "entered";
      return { ...s, form: { ...s.form, [key]: value }, sources };
    });
  }, []);
  const setName = useCallback((name: string) => setState((s) => ({ ...s, name })), []);

  const value = useMemo<ClaimValue>(() => ({ ...state, setMessage, begin, setField, setName }), [state, setMessage, begin, setField, setName]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClaim(): ClaimValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useClaim outside ClaimProvider");
  return v;
}
