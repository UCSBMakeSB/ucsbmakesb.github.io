import { NextResponse } from "next/server";
import { isOasisHost } from "./lib/oasis-host";
import { createSupabaseProxyClient } from "./lib/supabase-proxy";

export async function proxy(request) {
  const hostname = (
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host") ||
    request.nextUrl.hostname
  )
    .toLowerCase()
    .replace(/:\d+$/, "");
  const pathname = request.nextUrl.pathname;
  const oasisHost = isOasisHost(hostname);
  const isSiteAuthPath =
    pathname === "/" ||
    pathname.startsWith("/portal") ||
    pathname.startsWith("/oasis");

  if (!oasisHost && !isSiteAuthPath) {
    return NextResponse.next({ request });
  }

  if (
    !oasisHost &&
    pathname === "/" &&
    request.nextUrl.searchParams.has("code")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  const isOasisApi =
    pathname === "/api" || pathname.startsWith("/api/");
  const isOasisStatic =
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/assets/") ||
    /\.[^/]+$/.test(pathname);
  const shouldRewriteOasisPage =
    oasisHost && !isOasisApi && !isOasisStatic;
  const response = shouldRewriteOasisPage
    ? NextResponse.rewrite(
        new URL(
          pathname === "/" ? "/oasis" : `/oasis${pathname}`,
          request.url,
        ),
      )
    : NextResponse.next({ request });
  const supabase = createSupabaseProxyClient(request, response);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && request.nextUrl.pathname.startsWith("/portal")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|assets/|.*\\.[^/]+$).*)"],
};
