-- Backfill the posting cadence for subscription plans that already existed
-- before 20260806034559_posting_scheduler added these columns.
--
-- Why a separate migration is needed at all: the columns were added as
-- NOT NULL DEFAULT 1, so every pre-existing row collapsed to 1 post/day and
-- 1 post per listing per week — erasing the difference between Basic, Pro and
-- Premium. Re-running the seed does NOT fix this: seedPlans() upserts with
-- `update: {}`, so it only ever sets these fields on CREATE.
--
-- Values mirror prisma/seed-plans.ts. Basic is already 1/1, so it is omitted.
UPDATE "subscription_plans" SET "posts_per_day" = 3, "max_posts_per_listing_per_week" = 2 WHERE "code" = 'pro';
UPDATE "subscription_plans" SET "posts_per_day" = 5, "max_posts_per_listing_per_week" = 3 WHERE "code" = 'premium';
