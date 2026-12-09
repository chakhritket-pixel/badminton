import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export type GlobalRole = "PLAYER" | "PARTNER" | "ADMIN";

export interface SessionUser {
  userId: string;
  globalRole: GlobalRole;
  displayName: string;
  email?: string | null;
  lineUserId?: string | null;
}

const SESSION_COOKIE = "courtbook_session";

function getSecretKey(): Uint8Array {
  const secret =
    process.env.AUTH_SECRET ?? "dev-only-insecure-secret-change-in-production-32ch";
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionUser): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    return {
      userId: String(payload.userId),
      globalRole: payload.globalRole as GlobalRole,
      displayName: String(payload.displayName),
      email: payload.email ? String(payload.email) : null,
      lineUserId: payload.lineUserId ? String(payload.lineUserId) : null,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await signSessionToken(user);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}
