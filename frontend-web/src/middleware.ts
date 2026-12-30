import { NextRequest, NextResponse } from "next/server";

const LOCALES = ["en", "km"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const seg = pathname.split("/")[1];
  if (LOCALES.includes(seg)) {
    const url = req.nextUrl.clone();
    url.pathname = pathname.slice(seg.length + 1) || "/";
    const res = NextResponse.rewrite(url);
    res.cookies.set("home_bmc_web_locale", seg, { path: "/" });
    return res;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next|favicon.ico|onlyoffice|storage).*)"],
};
