import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export type GlobalRole = "PLAYER" | "PARTNER" | "ADMIN";

export interface SessionUser {
  userId: string;
  globalRole: GlobalRole;
  displayName: string;
  email?: string | null;
  lineUserId?: string | null;
  previewId?: string;
  previewExpiresAt?: number;
}

const SESSION_COOKIE = "courtbook_session";

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (process.env.COURTBOOK_PREVIEW === "1" && !secret) {
    throw new Error("AUTH_SECRET is required for CourtBook preview");
  }
  return new TextEncoder().encode(secret ?? "dev-only-insecure-secret-change-in-production-32ch");
}

export async function signSessionToken(payload: SessionUser): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(payload.previewExpiresAt ?? "7d")
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    const role = payload.globalRole;
    if (
      (role !== "PLAYER" && role !== "PARTNER" && role !== "ADMIN") ||
      typeof payload.userId !== "string" ||
      typeof payload.displayName !== "string"
    ) return null;

    const previewId = typeof payload.previewId === "string" && /^[a-f0-9]{32}$/.test(payload.previewId)
      ? payload.previewId
      : undefined;
    return {
      userId: payload.userId,
      globalRole: role,
      displayName: payload.displayName,
      previewId,
      previewExpiresAt: previewId ? payload.exp : undefined,
      email: payload.email ? String(payload.email) : null,
      lineUserId: payload.lineUserId ? String(payload.lineUserId) : null,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  let scopedUser = user;
  if (process.env.COURTBOOK_PREVIEW === "1" && !user.previewId) {
    const current = await getSessionUser();
    if (!current?.previewId || !current.previewExpiresAt) throw new Error("No active preview workspace");
    scopedUser = { ...user, previewId: current.previewId, previewExpiresAt: current.previewExpiresAt };
  }
  const token = await signSessionToken(scopedUser);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: scopedUser.previewExpiresAt
      ? Math.max(0, scopedUser.previewExpiresAt - Math.floor(Date.now() / 1000))
      : 60 * 60 * 24 * 7,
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
  const user = await verifySessionToken(token);
  if (process.env.COURTBOOK_PREVIEW === "1" && !user?.previewId) return null;
  return user;
}
