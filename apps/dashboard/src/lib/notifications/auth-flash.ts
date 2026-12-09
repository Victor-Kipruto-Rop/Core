import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const AUTH_NOTIFICATION_FLASH_COOKIE = "dp_auth_notification";
export const AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX = `${AUTH_NOTIFICATION_FLASH_COOKIE}_`;
export const AUTH_NOTIFICATION_FLASH_PATH = "/api/auth/notifications/consume";
export const AUTH_NOTIFICATION_FLASH_TTL_SECONDS = 60;

export type AuthNotificationFlash = {
  eventCode: "AUTH_LOGIN_COMPLETED";
  eventId: string;
};

type SignedFlash = AuthNotificationFlash & {
  expiresAt: number;
  signature: string;
};

export function authNotificationFlashCookieName(
  eventId: string,
): string | null {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    eventId,
  )
    ? `${AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX}${eventId}`
    : null;
}

function signFlash(
  accessToken: string,
  eventCode: AuthNotificationFlash["eventCode"],
  eventId: string,
  expiresAt: number,
) {
  return createHmac("sha256", accessToken)
    .update(`${eventCode}:${eventId}:${expiresAt}`)
    .digest("base64url");
}

export function createAuthNotificationFlash(
  accessToken: string,
  now = Date.now(),
): { cookieName: string; eventId: string; value: string } {
  const eventCode = "AUTH_LOGIN_COMPLETED";
  const eventId = randomUUID();
  const expiresAt = now + AUTH_NOTIFICATION_FLASH_TTL_SECONDS * 1000;
  const flash: SignedFlash = {
    eventCode,
    eventId,
    expiresAt,
    signature: signFlash(accessToken, eventCode, eventId, expiresAt),
  };
  const cookieName = authNotificationFlashCookieName(eventId);
  if (!cookieName)
    throw new Error("Generated notification flash ID is invalid.");
  return { cookieName, eventId, value: JSON.stringify(flash) };
}

export function readAuthNotificationFlash(
  value: string | undefined,
  accessToken: string | undefined,
  now = Date.now(),
): AuthNotificationFlash | null {
  if (!value || !accessToken) return null;

  let flash: unknown;
  try {
    flash = JSON.parse(value);
  } catch {
    return null;
  }
  if (
    typeof flash !== "object" ||
    flash === null ||
    !("eventCode" in flash) ||
    flash.eventCode !== "AUTH_LOGIN_COMPLETED" ||
    !("eventId" in flash) ||
    typeof flash.eventId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      flash.eventId,
    ) ||
    !("expiresAt" in flash) ||
    typeof flash.expiresAt !== "number" ||
    flash.expiresAt <= now ||
    flash.expiresAt > now + AUTH_NOTIFICATION_FLASH_TTL_SECONDS * 1000 ||
    !("signature" in flash) ||
    typeof flash.signature !== "string"
  ) {
    return null;
  }

  const expected = Buffer.from(
    signFlash(accessToken, flash.eventCode, flash.eventId, flash.expiresAt),
  );
  const received = Buffer.from(flash.signature);
  if (
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  ) {
    return null;
  }

  return {
    eventCode: flash.eventCode,
    eventId: flash.eventId,
  };
}
