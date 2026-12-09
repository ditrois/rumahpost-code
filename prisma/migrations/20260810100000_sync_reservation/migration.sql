-- The idempotency row is now inserted BEFORE the sync runs, so it must be
-- able to exist without a response yet. Null response = still in progress.
ALTER TABLE "property_sync_requests" ALTER COLUMN "response" DROP NOT NULL;
