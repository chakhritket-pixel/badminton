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

export function middleware(request: NextRequest) {
  if (process.env.COURTBOOK_PREVIEW !== "1") return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (restrictedPreviewPaths.some(path => pathname === path || pathname.startsWith(`${path}/`))) {
    return new NextResponse("This feature is unavailable in the booking preview.", { status: 404 });
  }

  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
