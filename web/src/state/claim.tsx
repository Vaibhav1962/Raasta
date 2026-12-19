import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { emptyForm, type Form, type FormKey, type Sources } from "../lib/form";
import { emptyLadder, type LadderState } from "../lib/ladder";
import type { ParsedMessage } from "../lib/parseMessage";
import { KEY, bare, clearClaim, loadClaim, toStored, type ClaimState, type SampleRef } from "../lib/store";

export type { SampleRef };

interface ClaimValue extends Omit<ClaimState, "savedAt"> {
  setMessage: (m: string) => void;
  begin: (message: string, parsed: ParsedMessage, form: Form, sources: Sources, sample?: SampleRef) => void;
  setField: <K extends FormKey>(key: K, value: Form[K]) => void;
  setName: (n: string) => void;
  setLadder: (update: (l: LadderState) => LadderState) => void;
  setServerClaimId: (id: string) => void;
  /** The pasted message is no longer needed (a claim was sent): empty the box and drop what was read from it. */
  clearDraft: () => void;
  /** "Clear my data": everything this page keeps about a claim, in memory and on the device. */
  clearAll: () => void;
}

// What is kept on the device, and for how long, is lib/store.ts. The pasted message is never written there.
const blank: ClaimState = { message: "", parsed: null, form: emptyForm, sources: {}, name: "", ladder: emptyLadder, serverClaimId: "", sample: null, savedAt: "" };

const Ctx = createContext<ClaimValue | null>(null);

export function ClaimProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ClaimState>(() => loadClaim(localStorage, blank));
  // Opening the page is not a change: only a change writes, so the retention runs from the last real one.
  const loaded = useRef(state);

  useEffect(() => {
    if (state === loaded.current) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(toStored(state, new Date())));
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
  const clearDraft = useCallback(() => setState((s) => ({ ...s, message: "", parsed: bare(s.parsed) })), []);
  const clearAll = useCallback(() => {
    clearClaim(localStorage);
    loaded.current = blank;
    setState(blank);
  }, []);

  const value = useMemo<ClaimValue>(
    () => ({ ...state, setMessage, begin, setField, setName, setLadder, setServerClaimId, clearDraft, clearAll }),
    [state, setMessage, begin, setField, setName, setLadder, setServerClaimId, clearDraft, clearAll],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClaim(): ClaimValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useClaim outside ClaimProvider");
  return v;
}
