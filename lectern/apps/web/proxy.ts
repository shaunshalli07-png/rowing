import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Runs for presenter pages and presenter API routes only. Participant routes
// (/j, /r, /api/join, /api/s) are left out on purpose: they never use
// Supabase Auth and must stay as cheap as possible.
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { response, userId } = await updateSession(request);
  const { pathname } = request.nextUrl;

  if (!userId && pathname.startsWith("/app")) {
    return redirectWithCookies(request, response, "/sign-in");
  }
  if (userId && pathname === "/sign-in") {
    return redirectWithCookies(request, response, "/app");
  }
  return response;
}

function redirectWithCookies(request: NextRequest, from: NextResponse, to: string): NextResponse {
  const redirect = NextResponse.redirect(new URL(to, request.url));
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export const config = {
  matcher: ["/app/:path*", "/sign-in", "/api/((?!s/|join).*)"],
};
