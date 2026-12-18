import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { defaultRules, type Decision, type Facts } from "../../../rules";
import { DECIDE_URL, decideRemote, type Source } from "../lib/decideRemote";
import { evaluate } from "../lib/form";
import { useClaim } from "./claim";

/**
 * The decision for the claim on screen, and which engine answered. The engine in the browser answers at
 * once, so the page never waits. Where a /decide URL is set, the same facts go to the server too, and when it
 * answers, its decision is used and the label says so. If the server cannot be reached (offline, an error,
 * a different rules version) the browser's answer stays and the label says that. Both engines are the same
 * code, and a test requires identical answers.
 */
interface Evaluation {
  facts: Facts;
  decision: Decision;
  source: Source;
}

const Ctx = createContext<Map<string, Decision> | null>(null);
const FailedCtx = createContext<Set<string> | null>(null);

const DEBOUNCE_MS = 500;

export function EvaluationProvider({ children }: { children: ReactNode }) {
  const { form } = useClaim();
  const local = useMemo(() => evaluate(form), [form]);
  const facts = local.facts;
  // Only complete facts are sent: while the form is still being filled in, the browser's engine says what
  // is missing, and nothing leaves the page.
  const complete = local.decision.status === "ok";
  const key = useMemo(() => JSON.stringify(facts), [facts]);
  // What the server said for each set of facts, and the ones it failed on. State, so a screen re-renders.
  const [answers, setAnswers] = useState<Map<string, Decision>>(() => new Map());
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!DECIDE_URL || !complete || seen.current.has(key)) return;
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        if (!online) {
          setFailed((f) => new Set(f).add(key));
          return;
        }
        seen.current.add(key);
        decideRemote(DECIDE_URL!, facts, defaultRules, { signal: controller.signal }).then(
          (d) => setAnswers((m) => new Map(m).set(key, d)),
          () => {
            if (controller.signal.aborted) {
              seen.current.delete(key); // moved on before it answered: ask again if the facts come back
              return;
            }
            setFailed((f) => new Set(f).add(key));
          },
        );
      },
      DEBOUNCE_MS,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, facts, complete]);

  return (
    <Ctx.Provider value={answers}>
      <FailedCtx.Provider value={failed}>{children}</FailedCtx.Provider>
    </Ctx.Provider>
  );
}

export function useEvaluation(): Evaluation {
  const answers = useContext(Ctx);
  const failed = useContext(FailedCtx);
  const { form } = useClaim();
  const local = useMemo(() => evaluate(form), [form]);
  const key = useMemo(() => JSON.stringify(local.facts), [local.facts]);
  const remote = answers?.get(key);
  if (remote) return { facts: local.facts, decision: remote, source: "server" };
  return { facts: local.facts, decision: local.decision, source: DECIDE_URL && failed?.has(key) ? "fallback" : "browser" };
}
