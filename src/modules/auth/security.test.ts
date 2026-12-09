import { describe, expect, it } from "vitest";
import { decryptSensitive, encryptSensitive } from "./crypto";
import { generateTotpCode, generateTotpSecret, verifyTotpCode } from "./totp";

describe("Auth Security (AES-256-GCM & TOTP 2FA)", () => {
  it("encrypts and decrypts sensitive KYC/bank data accurately", () => {
    const bankAccount = "123-4-56789-0";
    const encrypted = encryptSensitive(bankAccount);
    expect(encrypted).not.toContain(bankAccount);
    expect(decryptSensitive(encrypted)).toBe(bankAccount);
  });

  it("generates and verifies 6-digit RFC 6238 TOTP codes", () => {
    const secret = generateTotpSecret();
    const fixedTime = 1_765_160_000_000;
    const code = generateTotpCode(secret, fixedTime);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, fixedTime)).toBe(true);
    expect(verifyTotpCode(secret, "000000", 0, fixedTime)).toBe(false);
  });
});
