import crypto from "node:crypto";

const TOKEN_VERSION = "v1";
const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function getTicketSigningSecret(): string {
  const secret = process.env.TICKET_SIGNING_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("TICKET_SIGNING_SECRET must be set in production.");
    }
    return "dev-only-festpass-ticket-signing-secret";
  }
  return secret;
}

function computeSignature(ticketId: string): string {
  return crypto
    .createHmac("sha256", getTicketSigningSecret())
    .update(`${TOKEN_VERSION}.${ticketId}`)
    .digest("base64url");
}

/**
 * Generates an unforgeable QR payload: `v1.<ticketId>.<hmac_sha256_base64url>`
 */
export function signTicketToken(ticketId: string): string {
  const sig = computeSignature(ticketId);
  return `${TOKEN_VERSION}.${ticketId}.${sig}`;
}

/**
 * Constant-time verification of a scanned QR token.
 */
export function verifyTicketToken(qrToken: string): {
  valid: boolean;
  ticketId?: string;
} {
  const trimmed = qrToken.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 3) {
    return { valid: false };
  }
  const [version, ticketId, providedSig] = parts;
  if (version !== TOKEN_VERSION || !ticketId || !providedSig) {
    return { valid: false };
  }
  // UUID sanity check
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      ticketId
    )
  ) {
    return { valid: false };
  }

  const expectedSig = computeSignature(ticketId);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length) {
    return { valid: false };
  }
  if (!crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }
  return { valid: true, ticketId };
}

export function generateTicketCode(seatLabel: string): string {
  let suffix = "";
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `AURA26-${seatLabel}-${suffix}`;
}

export function generateBookingRef(): string {
  let suffix = "";
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `FP-${suffix}`;
}
