import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/setup", "/api/health"];
// Browser-extension endpoints authenticate with a bearer token in the route handler, not the session cookie.
const TOKEN_AUTH = ["/api/extension/status", "/api/extension/capture", "/api/extension/autofill", "/api/extension/auto-apply"];

/**
 * First line of defence. Full session validation happens in pages/actions (requireAuth).
 * Optionally also requires the Tailscale identity header that `tailscale serve` adds,
 * so only the named tailnet user can reach the app at all.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/api/health") return NextResponse.next();
  const owners = (process.env.JOBS_TAILSCALE_USERS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (owners.length) {
    const login = req.headers.get("tailscale-user-login")?.toLowerCase();
    if (!login || !owners.includes(login)) return new NextResponse("Forbidden", { status: 403 });
  }
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (TOKEN_AUTH.includes(pathname)) return NextResponse.next();
  if (!req.cookies.get("jobs_session")) {
    if (pathname.startsWith("/api/")) return new NextResponse("Unauthorised", { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico|manifest.webmanifest).*)"],
};
