import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { emptyForm, type Form, type FormKey, type Sources } from "../lib/form";
import { emptyLadder, type LadderState } from "../lib/ladder";
import type { ParsedMessage } from "../lib/parseMessage";

/** A replay passenger: not a real person, so nothing can be sent for them. */
export interface SampleRef {
  dayId: string;
  passengerId: string;
}

interface ClaimState {
  message: string;
  parsed: ParsedMessage | null;
  form: Form;
  sources: Sources;
  name: string;
  ladder: LadderState;
  /** The id of this claim's record on Raasta's server (the ladder), or "" if there is none. Not personal: a random key. */
  serverClaimId: string;
  sample: SampleRef | null;
  savedAt: string;
}

interface ClaimValue extends Omit<ClaimState, "savedAt"> {
  setMessage: (m: string) => void;
  begin: (message: string, parsed: ParsedMessage, form: Form, sources: Sources, sample?: SampleRef) => void;
  setField: <K extends FormKey>(key: K, value: Form[K]) => void;
  setName: (n: string) => void;
  setLadder: (update: (l: LadderState) => LadderState) => void;
  setServerClaimId: (id: string) => void;
}

/** Claims live on the passenger's device for 60 days, then are dropped. No account, no server. */
const KEY = "raasta.claim.v2";
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const blank: ClaimState = { message: "", parsed: null, form: emptyForm, sources: {}, name: "", ladder: emptyLadder, serverClaimId: "", sample: null, savedAt: "" };

function load(): ClaimState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = { ...blank, ...(JSON.parse(raw) as Partial<ClaimState>) };
      const age = Date.now() - Date.parse(saved.savedAt);
      if (Number.isFinite(age) && age <= MAX_AGE_MS) return saved;
      localStorage.removeItem(KEY);
    }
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
      localStorage.setItem(KEY, JSON.stringify({ ...state, savedAt: new Date().toISOString() }));
    } catch {
      /* ignore */
    }
  }, [state]);

  const setMessage = useCallback((message: string) => setState((s) => ({ ...s, message })), []);
  const begin = useCallback<ClaimValue["begin"]>(
    (message, parsed, form, sources, sample) => setState((s) => ({ ...s, message, parsed, form, sources, sample: sample ?? null, ladder: emptyLadder, serverClaimId: "" })),
    [],
  );
  const setField = useCallback<ClaimValue["setField"]>((key, value) => {
    setState((s) => {
      const sources = { ...s.sources };
      if (String(value) === "") delete sources[key];
      else sources[key] = "entered";
      return { ...s, form: { ...s.form, [key]: value }, sources };
    });
  }, []);
  const setName = useCallback((name: string) => setState((s) => ({ ...s, name })), []);
  const setLadder = useCallback<ClaimValue["setLadder"]>((update) => setState((s) => ({ ...s, ladder: update(s.ladder) })), []);

  const setServerClaimId = useCallback((serverClaimId: string) => setState((s) => ({ ...s, serverClaimId })), []);

  const value = useMemo<ClaimValue>(() => ({ ...state, setMessage, begin, setField, setName, setLadder, setServerClaimId }), [state, setMessage, begin, setField, setName, setLadder, setServerClaimId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClaim(): ClaimValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useClaim outside ClaimProvider");
  return v;
}
