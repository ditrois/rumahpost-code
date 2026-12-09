import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import {
  bearerToken,
  connectionForToken,
  SOURCE_SYSTEM,
} from "@/lib/property-sync/connection";

// Revokes the connection and archives everything it synced.
//
// Archived, never deleted: the posting history is what the agent's stats are
// built from, and disconnecting an integration should not erase what it
// already published.

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const token = bearerToken(request.headers.get("authorization"));
  const connection = token ? await connectionForToken(token) : null;
  if (!connection) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const archived = await db.listing.updateMany({
    where: {
      agentId: connection.agentId,
      sourceSystem: SOURCE_SYSTEM,
      status: { not: "ARCHIVED" },
    },
    data: { status: "ARCHIVED" },
  });

  await db.propertyConnection.update({
    where: { id: connection.id },
    data: { revokedAt: new Date() },
  });

  return NextResponse.json({ disconnected: true, archived: archived.count });
}
