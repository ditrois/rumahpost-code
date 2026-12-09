import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

export function isGoogleAuthConfigured(): boolean {
  return Boolean(
    process.env.AUTH_GOOGLE_ID?.trim() &&
      process.env.AUTH_GOOGLE_SECRET?.trim(),
  );
}

/**
 * Edge-safe Auth.js config: no database imports so it can back the
 * middleware. The full config (adapter + Credentials provider) lives in
 * `src/lib/auth.ts`.
 */
export const authConfig = {
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/masuk" },
  providers: isGoogleAuthConfigured()
    ? [Google({ allowDangerousEmailAccountLinking: false })]
    : [],
  callbacks: {
    jwt({ token, user, trigger, session }) {
      if (user?.id) {
        token.id = user.id;
        token.role = user.role;
        token.hasProfile = user.hasProfile ?? false;
      }
      if (trigger === "update" && session?.user?.hasProfile === true) {
        token.hasProfile = true;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id;
      session.user.role = token.role;
      session.user.hasProfile = token.hasProfile;
      return session;
    },
  },
} satisfies NextAuthConfig;
