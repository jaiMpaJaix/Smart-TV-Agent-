import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import {
  isMaintenanceModeEnabled,
  MAINTENANCE_MESSAGE,
} from "@/lib/maintenance";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

type CookieToSet = {
  name: string;
  value: string;
  options: CookieOptions;
};

const PROTECTED_PREFIXES = ["/dashboard", "/remote"];
const PUBLIC_BYPASS_PATHS = new Set(["/tv", "/hp", "/api/app/version"]);
const MAINTENANCE_STATIC_ALLOW = new Set([
  "/manifest.json",
  "/sw.js",
  "/api/app/version",
]);

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function updateSupabaseSession(
  request: NextRequest
): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (isMaintenanceModeEnabled()) {
    if (
      MAINTENANCE_STATIC_ALLOW.has(pathname) ||
      pathname.startsWith("/icons/")
    ) {
      return NextResponse.next({ request });
    }

    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          maintenance: true,
          error: MAINTENANCE_MESSAGE,
          message: MAINTENANCE_MESSAGE,
        },
        {
          status: 503,
          headers: {
            "Retry-After": "3600",
            "Cache-Control": "no-store",
          },
        }
      );
    }

    if (pathname === "/maintenance") {
      const res = NextResponse.next({ request });
      res.headers.set("Cache-Control", "no-store");
      return res;
    }

    const maintenanceUrl = request.nextUrl.clone();
    maintenanceUrl.pathname = "/maintenance";
    maintenanceUrl.search = "";
    const redirectRes = NextResponse.redirect(maintenanceUrl, 307);
    redirectRes.headers.set("Cache-Control", "no-store");
    return redirectRes;
  }

  // If Maintenance Mode is OFF and a user refreshes /maintenance, send them back to /
  if (pathname === "/maintenance") {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl, 307);
  }

  if (PUBLIC_BYPASS_PATHS.has(pathname)) {
    return NextResponse.next({ request });
  }
  const env = getPublicSupabaseEnv();

  if (!env) {
    if (isProtectedPath(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("error", "supabase_not_configured");
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isVerifiedUser = Boolean(user && user.email_confirmed_at);

  if (!isVerifiedUser && isProtectedPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    if (user && !user.email_confirmed_at) {
      url.searchParams.set("error", "email_not_confirmed");
    }
    return NextResponse.redirect(url);
  }

  if (isVerifiedUser && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return response;
}
