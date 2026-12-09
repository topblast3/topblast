import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (process.env.TOPBLAST_COMING_SOON !== "true") {
    return pathname === "/coming-soon"
      ? NextResponse.redirect(new URL("/", request.url))
      : NextResponse.next();
  }

  if (pathname === "/coming-soon") {
    return NextResponse.next({ headers: { "Cache-Control": "no-store" } });
  }
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Coming soon" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const destination = new URL("/coming-soon", request.url);
  const response = pathname === "/"
    ? NextResponse.rewrite(destination)
    : NextResponse.redirect(destination);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image$|topblast-logo-(?:64|192)\\.png$|fonts/).*)"],
};
