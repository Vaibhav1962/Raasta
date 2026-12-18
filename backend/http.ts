// What every function behind a Lambda function URL shares. A function URL hands the function a "payload
// version 2.0" event and takes back a status, headers and a body. Nothing here logs: a request body can
// hold what a passenger typed, so no body, header or error message is ever written out.

export interface FunctionUrlEvent {
  requestContext?: { http?: { method?: string } };
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface FunctionUrlResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export const json = (statusCode: number, value: unknown): FunctionUrlResult => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(value),
});

export const methodOf = (event: FunctionUrlEvent): string => (event.requestContext?.http?.method ?? "").toUpperCase();

/** The request body as text, whatever way the URL delivered it. */
export function bodyOf(event: FunctionUrlEvent): string {
  const b = event.body ?? "";
  return event.isBase64Encoded ? Buffer.from(b, "base64").toString("utf8") : b;
}

/** Bytes, not characters: Hindi takes three bytes a letter. */
export const byteLength = (s: string): number => Buffer.byteLength(s, "utf8");
