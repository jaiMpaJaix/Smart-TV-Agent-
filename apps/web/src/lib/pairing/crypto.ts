import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

// Unambiguous uppercase alphanumeric set (excludes 0, O, 1, I, L for living-room TV legibility)
const PAIRING_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const PAIRING_CODE_LENGTH = 6;
const HANDOFF_KDF_SALT = "auracast:pairing-handoff:v1";

export function generatePairingCode(): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let raw = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i += 1) {
    const byte = bytes[i] ?? 0;
    const char = PAIRING_ALPHABET[byte % PAIRING_ALPHABET.length] ?? "A";
    raw += char;
  }
  return `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;
}

export function normalizePairingCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length !== PAIRING_CODE_LENGTH) {
    return null;
  }

  for (const ch of cleaned) {
    if (!PAIRING_ALPHABET.includes(ch)) {
      return null;
    }
  }

  return `${cleaned.slice(0, 3)}-${cleaned.slice(3, 6)}`;
}

export function generateSecretToken(): string {
  return randomBytes(32).toString("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function deriveHandoffKey(masterSecret: string): Buffer {
  return createHash("sha256")
    .update(`${HANDOFF_KDF_SALT}:${masterSecret}`, "utf8")
    .digest();
}

export function encryptHandoffSecret(
  plaintext: string,
  masterSecret: string
): string {
  const key = deriveHandoffKey(masterSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptHandoffSecret(
  encoded: string,
  masterSecret: string
): string | null {
  const parts = encoded.split(".");
  if (parts.length !== 3) return null;

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) return null;

  try {
    const key = deriveHandoffKey(masterSecret);
    const iv = Buffer.from(ivB64, "base64url");
    const authTag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(dataB64, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}
