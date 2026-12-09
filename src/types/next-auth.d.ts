import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";
import type {} from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      /**
       * Whether an AgentProfile exists for this user. Both AGENT and ADMIN
       * need one to use agent features. Set at sign-in; may be stale until
       * refreshed — the dashboard layout re-checks the DB when false.
       */
      hasProfile: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    role: Role;
    hasProfile?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: Role;
    hasProfile: boolean;
  }
}
