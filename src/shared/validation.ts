import { MAX_WS_MESSAGE_BYTES, type ClientMessage } from "./types.ts";

// Unambiguous uppercase alphanumeric characters (excludes 0, O, 1, I).
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export function isValidRoomCode(value: unknown): value is string {
  return typeof value === "string" && ROOM_CODE_REGEX.test(value);
}

export function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 6; i++) {
    const idx = (bytes[i] ?? 0) % ROOM_CODE_ALPHABET.length;
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function sanitizePlayerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Strip ASCII control characters, zero-width chars, and collapse whitespace.
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 1 || cleaned.length > 16) return null;
  return cleaned;
}

export function parseClientMessage(raw: string): ClientMessage | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const byteLength = new TextEncoder().encode(raw).byteLength;
  if (byteLength > MAX_WS_MESSAGE_BYTES) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const msg = parsed as Record<string, unknown>;
  switch (msg.type) {
    case "join": {
      const name = sanitizePlayerName(msg.name);
      if (!name) return null;
      return { type: "join", name };
    }
    case "start": {
      const exactFinish =
        typeof msg.exactFinish === "boolean" ? msg.exactFinish : undefined;
      const rollSixBonus =
        typeof msg.rollSixBonus === "boolean" ? msg.rollSixBonus : undefined;
      return { type: "start", exactFinish, rollSixBonus };
    }
    case "roll":
      return { type: "roll" };
    case "rematch":
      return { type: "rematch" };
    case "leave":
      return { type: "leave" };
    case "ping":
      return { type: "ping" };
    default:
      return null;
  }
}
