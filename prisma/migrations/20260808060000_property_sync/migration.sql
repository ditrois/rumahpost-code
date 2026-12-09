-- ditrois/property sync (issue #63).
CREATE TABLE "property_connections" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "source_user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_sync_at" TIMESTAMP(3),
    "last_error" TEXT,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "property_connections_pkey" PRIMARY KEY ("id")
);

-- One property user to one RumahPost agent, enforced on BOTH sides so a
-- reconnect can never create a parallel connection.
CREATE UNIQUE INDEX "property_connections_agent_id_key" ON "property_connections"("agent_id");
CREATE UNIQUE INDEX "property_connections_source_user_id_key" ON "property_connections"("source_user_id");
CREATE UNIQUE INDEX "property_connections_token_hash_key" ON "property_connections"("token_hash");

ALTER TABLE "property_connections" ADD CONSTRAINT "property_connections_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "property_auth_codes" (
    "id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "source_user_id" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "property_auth_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "property_auth_codes_code_hash_key" ON "property_auth_codes"("code_hash");
CREATE INDEX "property_auth_codes_expires_at_idx" ON "property_auth_codes"("expires_at");

ALTER TABLE "property_auth_codes" ADD CONSTRAINT "property_auth_codes_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "property_sync_requests" (
    "id" TEXT NOT NULL,
    "connection_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "body_hash" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "property_sync_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "property_sync_requests_connection_id_idempotency_key_key"
    ON "property_sync_requests"("connection_id", "idempotency_key");
CREATE INDEX "property_sync_requests_created_at_idx" ON "property_sync_requests"("created_at");

ALTER TABLE "property_sync_requests" ADD CONSTRAINT "property_sync_requests_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "property_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Source identity on the listing. Null for hand-created and ZIP-imported
-- listings, which sync must never touch.
ALTER TABLE "listings"
    ADD COLUMN "source_system" TEXT,
    ADD COLUMN "source_property_id" TEXT;

-- Upsert key, scoped to the agent so one source property reaching two
-- accounts cannot collide. NULLs are distinct in Postgres, so this does not
-- constrain the hand-created listings that leave both columns null.
CREATE UNIQUE INDEX "listings_agent_id_source_system_source_property_id_key"
    ON "listings"("agent_id", "source_system", "source_property_id");
