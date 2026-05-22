-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settings" JSONB,
    "subscription" JSONB,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "captures" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "timestamp" BIGINT NOT NULL,
    "screenshot_url" TEXT,
    "screenshot_hash" VARCHAR(64),
    "active_app" JSONB,
    "active_url" TEXT,
    "trigger_type" VARCHAR(50),
    "mouse_position" JSONB,
    "keyboard_modifiers" JSONB,
    "screen_dimensions" JSONB,
    "ocr_text" TEXT,
    "ui_elements" JSONB,
    "screen_state" VARCHAR(50),
    "app_category" VARCHAR(50),
    "processed_at" TIMESTAMPTZ,
    "sequence_id" UUID,
    "task_id" UUID,
    "position_in_sequence" INTEGER,

    CONSTRAINT "captures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "parent_task_id" UUID,
    "first_occurrence" TIMESTAMPTZ,
    "last_occurrence" TIMESTAMPTZ,
    "occurrence_count" INTEGER NOT NULL DEFAULT 1,
    "app_contexts" JSONB,
    "url_patterns" JSONB,
    "intent" TEXT,
    "prerequisites" JSONB,
    "outcomes" JSONB,
    "is_reusable_pattern" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION,
    "user_verified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequences" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "step_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequence_steps" (
    "id" UUID NOT NULL,
    "sequence_id" UUID NOT NULL,
    "capture_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "action" JSONB NOT NULL,
    "intent" TEXT,
    "reasoning" TEXT,
    "expected_before" TEXT,
    "expected_after" TEXT,
    "alternative_targets" JSONB,
    "skip_conditions" JSONB,

    CONSTRAINT "sequence_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "capture_id" UUID,
    "question_type" VARCHAR(50) NOT NULL,
    "question_text" TEXT NOT NULL,
    "suggested_answers" JSONB,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "answer" TEXT,
    "answered_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_usage" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "service" VARCHAR(50) NOT NULL,
    "operation" VARCHAR(100) NOT NULL,
    "model" VARCHAR(100) NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "total_tokens" INTEGER NOT NULL,
    "cost_cents" INTEGER NOT NULL,
    "sequence_id" UUID,
    "capture_count" INTEGER,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "error_message" TEXT,
    "latency_ms" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "key_prefix" VARCHAR(12) NOT NULL,
    "key_hash" VARCHAR(128) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ,
    "expires_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "captures_user_timestamp" ON "captures"("user_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "captures_user_task" ON "captures"("user_id", "task_id");

-- CreateIndex
CREATE INDEX "captures_sequence" ON "captures"("sequence_id");

-- CreateIndex
CREATE INDEX "captures_hash" ON "captures"("screenshot_hash");

-- CreateIndex
CREATE INDEX "captures_user_processed" ON "captures"("user_id", "processed_at");

-- CreateIndex
CREATE INDEX "tasks_user" ON "tasks"("user_id");

-- CreateIndex
CREATE INDEX "tasks_parent" ON "tasks"("parent_task_id");

-- CreateIndex
CREATE INDEX "tasks_user_name" ON "tasks"("user_id", "name");

-- CreateIndex
CREATE INDEX "sequences_task" ON "sequences"("task_id");

-- CreateIndex
CREATE INDEX "sequences_user" ON "sequences"("user_id");

-- CreateIndex
CREATE INDEX "sequences_user_started" ON "sequences"("user_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "sequence_steps_capture" ON "sequence_steps"("capture_id");

-- CreateIndex
CREATE UNIQUE INDEX "sequence_steps_sequence_id_position_key" ON "sequence_steps"("sequence_id", "position");

-- CreateIndex
CREATE INDEX "questions_user_status" ON "questions"("user_id", "status");

-- CreateIndex
CREATE INDEX "questions_user_created" ON "questions"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "questions_capture" ON "questions"("capture_id");

-- CreateIndex
CREATE INDEX "api_usage_user_created" ON "api_usage"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "api_usage_user_service" ON "api_usage"("user_id", "service");

-- CreateIndex
CREATE INDEX "api_keys_user_status" ON "api_keys"("user_id", "status");

-- CreateIndex
CREATE INDEX "api_keys_hash" ON "api_keys"("key_hash");

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_sequence_id_fkey" FOREIGN KEY ("sequence_id") REFERENCES "sequences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_task_id_fkey" FOREIGN KEY ("parent_task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequence_steps" ADD CONSTRAINT "sequence_steps_sequence_id_fkey" FOREIGN KEY ("sequence_id") REFERENCES "sequences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequence_steps" ADD CONSTRAINT "sequence_steps_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "captures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "captures"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
