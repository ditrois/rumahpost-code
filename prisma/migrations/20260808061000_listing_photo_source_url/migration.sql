-- Lets a re-sync skip photos whose upstream URL is unchanged, so a daily
-- full sync of untouched properties costs no bandwidth.
ALTER TABLE "listing_photos" ADD COLUMN "source_url" TEXT;
