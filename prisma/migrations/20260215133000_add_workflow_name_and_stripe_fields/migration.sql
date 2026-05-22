-- Align migration history with schema fields currently used by the app:
-- - workflows.name
-- - users stripe subscription metadata

ALTER TABLE "workflows"
ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);

ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "stripe_customer_id" VARCHAR(255),
ADD COLUMN IF NOT EXISTS "stripe_subscription_id" VARCHAR(255),
ADD COLUMN IF NOT EXISTS "subscription_updated_at" TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS "users_stripe_customer_id_key"
ON "users"("stripe_customer_id");
