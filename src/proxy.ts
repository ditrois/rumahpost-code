import NextAuth from "next-auth";
import { NextResponse } from "next/server";

import { authConfig } from "@/lib/auth.config";

// Separate NextAuth instance from the database-backed application config:
// Proxy must stay lightweight and only needs to validate the JWT session.
const { auth } = NextAuth(authConfig);

export const proxy = auth((request) => {
  const { nextUrl } = request;
  const user = request.auth?.user;

  if (nextUrl.pathname.startsWith("/admin")) {
    if (!user) {
      return NextResponse.redirect(new URL("/masuk", nextUrl));
    }
    if (user.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", nextUrl));
    }
  }

  if (nextUrl.pathname.startsWith("/dashboard") && !user) {
    return NextResponse.redirect(new URL("/masuk", nextUrl));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*"],
};
