-- Discount codes for subscription purchases (issue #64).
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED');
CREATE TYPE "DiscountAppliesTo" AS ENUM ('NEW', 'RENEWAL', 'BOTH');

CREATE TABLE "discount_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" INTEGER NOT NULL,
    "max_discount_idr" INTEGER,
    "plan_id" TEXT,
    "applies_to" "DiscountAppliesTo" NOT NULL DEFAULT 'BOTH',
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "max_redemptions" INTEGER,
    "max_per_agent" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "discount_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discount_codes_code_key" ON "discount_codes"("code");

ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "discount_redemptions" (
    "id" TEXT NOT NULL,
    "discount_code_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "discount_idr" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "discount_redemptions_pkey" PRIMARY KEY ("id")
);

-- One redemption per payment. This UNIQUE is the concurrency guard: two
-- requests racing for the last remaining use both insert and exactly one
-- survives, which counting-then-inserting could not guarantee.
CREATE UNIQUE INDEX "discount_redemptions_payment_id_key" ON "discount_redemptions"("payment_id");
CREATE INDEX "discount_redemptions_discount_code_id_agent_id_idx"
    ON "discount_redemptions"("discount_code_id", "agent_id");

ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_discount_code_id_fkey"
    FOREIGN KEY ("discount_code_id") REFERENCES "discount_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_payment_id_fkey"
    FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Price snapshot on the payment, so later edits to a code cannot rewrite
-- what an existing transaction was worth. Existing rows paid full price.
ALTER TABLE "payments"
    ADD COLUMN "base_price_idr" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "discount_idr" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "discount_code" TEXT;

UPDATE "payments" SET "base_price_idr" = "amount_idr" - "unique_code"
WHERE "base_price_idr" = 0;
