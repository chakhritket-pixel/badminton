import { NextRequest, NextResponse } from "next/server";

const restrictedPreviewPaths = [
  "/admin",
  "/owner",
  "/liff",
  "/api/auth/liff",
  "/api/auth/register",
  "/api/cron",
  "/api/v1/admin",
  "/api/v1/owner",
];

export async function middleware(request: NextRequest) {
  if (process.env.COURTBOOK_PREVIEW !== "1") return NextResponse.next();

  const password = process.env.COURTBOOK_PREVIEW_PASSWORD;
  if (!password || password.length < 16) {
    return new NextResponse("CourtBook Preview is not configured", { status: 503 });
  }

  const expected = `Basic ${btoa(`friends:${password}`)}`;
  const supplied = request.headers.get("authorization") ?? "";
  let difference = supplied.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    difference |= (supplied.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  if (difference !== 0) {
    return new NextResponse("CourtBook Friends Preview", {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Basic realm="CourtBook Friends Preview"',
        "Cache-Control": "private, no-store",
      },
    });
  }

  const { pathname } = request.nextUrl;
  if (restrictedPreviewPaths.some(path => pathname === path || pathname.startsWith(`${path}/`))) {
    return new NextResponse("This feature is unavailable in the booking preview.", { status: 404 });
  }

  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
