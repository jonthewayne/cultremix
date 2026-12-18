import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import betterAuthTest from "@convex-dev/better-auth/test";
import { api } from "../../convex/_generated/api";
import { newTest } from "./setup";

// Phone sign-in used to finish on another device by keeping a magic link on the phone attempt,
// which the public status query handed to whoever held the attempt ID. A stranger could get a
// victim's sign-in link that way, so the path was removed (December 17, 2026).

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.stubEnv("AUTH_PHONE_ENABLED", "true");
  vi.stubEnv("SITE_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-test-secret-test-secret");
});
afterEach(() => vi.unstubAllEnvs());

describe("phone sign-in and magic links", () => {
  it("never hands out a magic link through a phone attempt", async () => {
    const t = newTest();
    betterAuthTest.register(t);
    const attemptId = await t.run((ctx) =>
      ctx.db.insert("phoneVerificationAttempts", { phone: "+14155552671", redirect: "/", status: "consumed", expiresAtMs: Date.now() + 60_000 }),
    );
    const callbackURL = `/verify-phone?crossDevice=true&phoneAttemptId=${attemptId}`;
    // Someone else's email, and the phone's own placeholder account (which a stranger who saw the
    // attempt verified could ask for).
    for (const email of ["victim@example.com", "+14155552671@phone.local.test"]) {
      const response = await t.fetch("/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email, callbackURL }),
      });
      expect(response.status).toBe(200);
    }
    const row = await t.run((ctx) => ctx.db.get("phoneVerificationAttempts", attemptId));
    expect(row).toMatchObject({ status: "consumed" });
    expect(row?.crossDeviceMagicLinkUrl).toBeUndefined();
  });

  it("never returns a link kept on an attempt from before the fix", async () => {
    const t = newTest();
    const attemptId = await t.run((ctx) =>
      ctx.db.insert("phoneVerificationAttempts", {
        phone: "+14155552671",
        redirect: "/",
        status: "verified",
        expiresAtMs: Date.now() + 60_000,
        crossDeviceMagicLinkUrl: "https://cultremix.test/api/auth/magic-link/verify?token=t",
      }),
    );
    const status = await t.query(api.phoneVerification.getPhoneAuthAttemptStatus, { attemptId });
    expect(status).not.toBeNull();
    expect(JSON.stringify(status)).not.toContain("magic-link");
  });
});
