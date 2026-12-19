// The rule-change watcher: once a day, fetch the DGCA PDF that data/car-m-iv.json was built from, hash it, and
// record whether it is the same file. It records and nothing else. It never edits the rules file, never
// changes an answer and sends nothing anywhere (no email). A hash says "the same file" or "a different file",
// never that the rules are correct: the owner still has to read a changed PDF.
//
// The record (one DynamoDB item, docId "car-m-iv") holds only public facts about a public file:
//   status               same | changed | unreachable | bad_response
//   checkedAt            when this check ran (the server's clock)
//   expectedSha256       the hash in the rules file this deploy was built with
//   sha256, bytes        what the last valid PDF hashed to and weighed
//   lastSuccessAt        the last time a valid PDF came back
//   changedAt            when a different file was first seen (only while the status is "changed")
//   consecutiveFailures  how many checks in a row got no valid PDF

import { createHash } from "node:crypto";
import { json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";

export const WATCH_DOC_ID = "car-m-iv";
export const WATCH_STATUSES = ["same", "changed", "unreachable", "bad_response"] as const;
export type WatchStatus = (typeof WATCH_STATUSES)[number];

/** A real CAR PDF is about 285 KB. Anything outside this range is not it. */
export const MIN_PDF_BYTES = 50_000;
export const MAX_PDF_BYTES = 5_000_000;
export const FETCH_TIMEOUT_MS = 40_000;
/** A plain name for what this is. It does not pretend to be a browser or a person. */
export const USER_AGENT = "praapya-rule-watch/1 (one request a day for one public PDF)";

export interface WatchRecord {
  docId: string;
  status: WatchStatus;
  checkedAt: string;
  expectedSha256: string;
  sha256?: string;
  bytes?: number;
  lastSuccessAt?: string;
  changedAt?: string;
  consecutiveFailures: number;
}

export interface WatchStore {
  get(docId: string): Promise<WatchRecord | null>;
  put(record: WatchRecord): Promise<void>;
}

export interface WatchDeps {
  store: WatchStore;
  /** The address of the PDF, from the rules file's source_url. */
  url: string;
  /** The hash the rules file records for that PDF (source_pdf_sha256). */
  expectedSha256: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
}

const HASH = /^[0-9a-f]{64}$/;
export const isSha256 = (s: unknown): s is string => typeof s === "string" && HASH.test(s);

type Fetched = { kind: "pdf"; bytes: Uint8Array } | { kind: "bad_response" } | { kind: "unreachable" };

/** Reads at most `max` bytes. Returns null when the body is larger, without reading the rest. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) {
    const all = new Uint8Array(await res.arrayBuffer());
    return all.length > max ? null : all;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Fetches the address and decides whether what came back is a PDF of a believable size. */
export async function fetchPdf(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<Fetched> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/pdf" }, signal: controller.signal });
    } catch {
      return { kind: "unreachable" };
    }
    // A 200 error page or a captcha must never look like a rule change, so anything that is not a PDF is a bad response.
    if (res.status !== 200) return { kind: "bad_response" };
    if (!(res.headers.get("content-type") ?? "").toLowerCase().includes("application/pdf")) return { kind: "bad_response" };
    let bytes: Uint8Array | null;
    try {
      bytes = await readCapped(res, MAX_PDF_BYTES);
    } catch {
      return { kind: "unreachable" }; // the connection broke or timed out part-way
    }
    if (!bytes || bytes.length < MIN_PDF_BYTES) return { kind: "bad_response" };
    if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") return { kind: "bad_response" };
    return { kind: "pdf", bytes };
  } finally {
    clearTimeout(timer);
  }
}

/** One check: fetch, compare, write the record, return it. A failed fetch is a result, not an exception; a failed write throws. */
export async function runCheck(deps: WatchDeps): Promise<WatchRecord> {
  if (!isSha256(deps.expectedSha256)) throw new Error("expectedSha256 must be a SHA-256 in lower-case hex");
  const fetchImpl = deps.fetchImpl ?? fetch;
  const checkedAt = (deps.now?.() ?? new Date()).toISOString();
  const previous = await deps.store.get(WATCH_DOC_ID);
  const got = await fetchPdf(deps.url, fetchImpl, deps.timeoutMs ?? FETCH_TIMEOUT_MS);

  let record: WatchRecord;
  if (got.kind === "pdf") {
    const sha256 = createHash("sha256").update(got.bytes).digest("hex");
    const status: WatchStatus = sha256 === deps.expectedSha256 ? "same" : "changed";
    // changedAt is when this different file was first seen, so it is kept while the same different file keeps coming back.
    const stillSameChange = status === "changed" && previous?.status === "changed" && previous.sha256 === sha256 && previous.changedAt;
    record = {
      docId: WATCH_DOC_ID,
      status,
      checkedAt,
      expectedSha256: deps.expectedSha256,
      sha256,
      bytes: got.bytes.length,
      lastSuccessAt: checkedAt,
      ...(status === "changed" ? { changedAt: stillSameChange ? previous!.changedAt! : checkedAt } : {}),
      consecutiveFailures: 0,
    };
  } else {
    // No valid PDF this time: say so, and keep what the last valid one told us.
    record = {
      docId: WATCH_DOC_ID,
      status: got.kind,
      checkedAt,
      expectedSha256: deps.expectedSha256,
      ...(previous?.sha256 ? { sha256: previous.sha256 } : {}),
      ...(previous?.bytes !== undefined ? { bytes: previous.bytes } : {}),
      ...(previous?.lastSuccessAt ? { lastSuccessAt: previous.lastSuccessAt } : {}),
      ...(previous?.changedAt ? { changedAt: previous.changedAt } : {}),
      consecutiveFailures: (previous?.consecutiveFailures ?? 0) + 1,
    };
  }
  await deps.store.put(record);
  return record;
}

// ---- read side: what the page may see ------------------------------------------------------------

/** The fields the public status endpoint returns. A public file's hash and size are not sensitive. */
export const STATUS_FIELDS = ["status", "checkedAt", "lastSuccessAt", "sha256", "expectedSha256", "bytes"] as const;

export function publicView(r: WatchRecord): Partial<Pick<WatchRecord, (typeof STATUS_FIELDS)[number]>> {
  return Object.fromEntries(STATUS_FIELDS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
}

export function ruleStatusHandler({ store }: { store: WatchStore }) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "GET") return json(405, { error: "GET only" });
    let record: WatchRecord | null;
    try {
      record = await store.get(WATCH_DOC_ID);
    } catch {
      return json(502, { error: "the record could not be read" });
    }
    if (!record) return json(404, { error: "no check has run yet" });
    return json(200, publicView(record));
  };
}

// ---- DynamoDB ------------------------------------------------------------------------------------

type Attr = { S?: string; N?: string };
type Item = Record<string, Attr>;

/** The parts of the AWS SDK that are used, so a test can supply a fake. */
export interface WatchSdk {
  DynamoDBClient: new (config: { region: string }) => { send(cmd: unknown): Promise<{ Item?: Item }> };
  PutItemCommand: new (input: Record<string, unknown>) => unknown;
  GetItemCommand: new (input: Record<string, unknown>) => unknown;
}

export function toItem(r: WatchRecord): Item {
  return {
    docId: { S: r.docId },
    status: { S: r.status },
    checkedAt: { S: r.checkedAt },
    expectedSha256: { S: r.expectedSha256 },
    ...(r.sha256 ? { sha256: { S: r.sha256 } } : {}),
    ...(r.bytes !== undefined ? { bytes: { N: String(r.bytes) } } : {}),
    ...(r.lastSuccessAt ? { lastSuccessAt: { S: r.lastSuccessAt } } : {}),
    ...(r.changedAt ? { changedAt: { S: r.changedAt } } : {}),
    consecutiveFailures: { N: String(r.consecutiveFailures) },
  };
}

export function fromItem(i: Item): WatchRecord | null {
  const s = (k: string) => i[k]?.S;
  const status = s("status");
  if (!s("docId") || !status || !(WATCH_STATUSES as readonly string[]).includes(status) || !s("checkedAt") || !isSha256(s("expectedSha256"))) return null;
  const failures = Number(i.consecutiveFailures?.N ?? 0);
  const bytes = i.bytes?.N === undefined ? undefined : Number(i.bytes.N);
  return {
    docId: s("docId")!,
    status: status as WatchStatus,
    checkedAt: s("checkedAt")!,
    expectedSha256: s("expectedSha256")!,
    ...(isSha256(s("sha256")) ? { sha256: s("sha256")! } : {}),
    ...(bytes !== undefined && Number.isFinite(bytes) ? { bytes } : {}),
    ...(s("lastSuccessAt") ? { lastSuccessAt: s("lastSuccessAt")! } : {}),
    ...(s("changedAt") ? { changedAt: s("changedAt")! } : {}),
    consecutiveFailures: Number.isFinite(failures) ? failures : 0,
  };
}

/** The real table. The SDK is loaded on first use; the Lambda runtime already has it. */
export function dynamoWatchStore(table: string, load: () => Promise<WatchSdk> = () => import("@aws-sdk/client-dynamodb") as unknown as Promise<WatchSdk>): WatchStore {
  let client: InstanceType<WatchSdk["DynamoDBClient"]> | undefined;
  const sdk = async () => {
    const m = await load();
    client ??= new m.DynamoDBClient({ region: "us-east-1" });
    return { m, client };
  };
  return {
    async get(docId) {
      const { m, client } = await sdk();
      const out = await client.send(new m.GetItemCommand({ TableName: table, Key: { docId: { S: docId } }, ConsistentRead: true }));
      return out.Item ? fromItem(out.Item) : null;
    },
    async put(record) {
      const { m, client } = await sdk();
      await client.send(new m.PutItemCommand({ TableName: table, Item: toItem(record) }));
    },
  };
}
