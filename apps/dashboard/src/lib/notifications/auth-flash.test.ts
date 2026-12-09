import { describe, expect, it } from "vitest";
import {
  AUTH_NOTIFICATION_FLASH_TTL_SECONDS,
  createAuthNotificationFlash,
  readAuthNotificationFlash,
} from "./auth-flash";

describe("authentication notification flash", () => {
  it("accepts a signed login event only with the callback session token", () => {
    const now = 1_800_000_000_000;
    const flash = createAuthNotificationFlash("validated-access-token", now);

    expect(
      readAuthNotificationFlash(flash.value, "validated-access-token", now),
    ).toMatchObject({
      eventCode: "AUTH_LOGIN_COMPLETED",
      eventId: flash.eventId,
    });
    expect(
      readAuthNotificationFlash(flash.value, "different-token", now),
    ).toBeNull();
  });

  it("rejects expired and modified flash values", () => {
    const now = 1_800_000_000_000;
    const flash = createAuthNotificationFlash("validated-access-token", now);
    const modified = flash.value.replace(
      "AUTH_LOGIN_COMPLETED",
      "AUTH_LOGIN_FAILED",
    );

    expect(
      readAuthNotificationFlash(
        flash.value,
        "validated-access-token",
        now + AUTH_NOTIFICATION_FLASH_TTL_SECONDS * 1000,
      ),
    ).toBeNull();
    expect(
      readAuthNotificationFlash(modified, "validated-access-token", now),
    ).toBeNull();
  });
});
