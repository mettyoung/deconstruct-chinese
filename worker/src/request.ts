export const MAX_TEXT_LENGTH = 1000;

export interface TranslateRequest {
  mode: "stream" | "full";
  text: string;
  toEnglish: boolean;
  useSimplified: boolean;
  includeGrammarNote: boolean;
}

export type ParseResult =
  | { ok: true; value: TranslateRequest }
  | { ok: false; code: "invalid_request" | "text_too_long" };

const FIELDS = new Set(["mode", "text", "toEnglish", "useSimplified", "includeGrammarNote"]);
const INVALID: ParseResult = { ok: false, code: "invalid_request" };

/** Unknown fields are refused, so a caller can't pass a model or prompt and think it worked. */
export function parseRequest(body: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return INVALID;
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return INVALID;
  if (Object.keys(json).some((key) => !FIELDS.has(key))) return INVALID;

  const { mode, text, toEnglish, useSimplified, includeGrammarNote } = json as Record<string, unknown>;
  if (mode !== "stream" && mode !== "full") return INVALID;
  if (typeof text !== "string" || text.trim() === "") return INVALID;
  if (typeof toEnglish !== "boolean" || typeof useSimplified !== "boolean") return INVALID;
  if (typeof includeGrammarNote !== "boolean") return INVALID;
  if (text.length > MAX_TEXT_LENGTH) return { ok: false, code: "text_too_long" };

  return { ok: true, value: { mode, text, toEnglish, useSimplified, includeGrammarNote } };
}
