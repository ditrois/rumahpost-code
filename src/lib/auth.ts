import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { authConfig } from "@/lib/auth.config";
import { authorizeCredentials } from "@/lib/credentials-authorize";
import { db } from "@/lib/db";

export {
  authorizeCredentials,
  GoogleOnlyAccountError,
  RateLimitedLoginError,
  SuspendedAccountError,
} from "@/lib/credentials-authorize";

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(db),
  providers: [
    ...authConfig.providers,
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: authorizeCredentials,
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    // Suspended users cannot start a NEW session via Google (credentials are
    // rejected in authorize), and existing sessions lose their reach: every
    // agent server action re-checks User.suspendedAt via requireAgent
    // (src/lib/agent-guard.ts) and the autopost worker fails suspended
    // agents' jobs. The JWT itself is not revoked — it just no longer grants
    // anything beyond public pages.
    async signIn({ user, account }) {
      if (account?.provider === "google" && user.email) {
        const existing = await db.user.findUnique({
          where: { email: user.email },
          select: { suspendedAt: true },
        });
        if (existing?.suspendedAt) return false;
      }
      return true;
    },
    // Token creation always runs in the Node.js runtime, so this override may
    // touch the DB (for OAuth sign-ins, where `user` is the adapter user
    // without `hasProfile`). Middleware keeps using the DB-free callback from
    // authConfig for reads.
    async jwt({ token, user, trigger, session }) {
      if (user?.id) {
        token.id = user.id;
        token.role = user.role;
        token.hasProfile =
          user.hasProfile ??
          (await db.agentProfile.count({ where: { userId: user.id } })) > 0;
      }
      if (trigger === "update" && session?.user?.hasProfile === true) {
        token.hasProfile = true;
      }
      return token;
    },
  },
});
