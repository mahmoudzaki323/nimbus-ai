/*
  Warnings:

  - Added the required column `updated_at` to the `tasks` table without a default value. This is not possible if the table is not empty.
  - Made the column `description` on table `tasks` required. This step will fail if there are existing NULL values in that column.
  - Made the column `confidence` on table `tasks` required. This step will fail if there are existing NULL values in that column.

*/
-- DropIndex
DROP INDEX "api_usage_user_service";

-- DropIndex
DROP INDEX "questions_user_created";

-- DropIndex
DROP INDEX "tasks_user";

-- AlterTable
ALTER TABLE "api_usage" ADD COLUMN     "source" VARCHAR(50) NOT NULL DEFAULT 'desktop',
ADD COLUMN     "workflow_id" UUID,
ALTER COLUMN "service" SET DEFAULT 'grok',
ALTER COLUMN "model" SET DEFAULT 'grok-4-1-fast',
ALTER COLUMN "cost_cents" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "captures" ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "position" INTEGER,
ADD COLUMN     "workflow_id" UUID;

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "analysis_id" UUID,
ADD COLUMN     "workflow_id" UUID,
ALTER COLUMN "question_type" DROP NOT NULL;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "first_seen_at" TIMESTAMPTZ,
ADD COLUMN     "last_seen_at" TIMESTAMPTZ,
ADD COLUMN     "updated_at" TIMESTAMPTZ NOT NULL,
ALTER COLUMN "description" SET NOT NULL,
ALTER COLUMN "description" SET DEFAULT '',
ALTER COLUMN "occurrence_count" SET DEFAULT 0,
ALTER COLUMN "confidence" SET NOT NULL,
ALTER COLUMN "confidence" SET DEFAULT 0.0;

-- CreateTable
CREATE TABLE "workflows" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'recording',
    "started_at" TIMESTAMPTZ NOT NULL,
    "ended_at" TIMESTAMPTZ,
    "capture_count" INTEGER NOT NULL DEFAULT 0,
    "analysis_count" INTEGER NOT NULL DEFAULT 0,
    "total_tokens_used" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analyses" (
    "id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "capture_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "raw_response" TEXT NOT NULL,
    "understanding" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "understanding_changed" BOOLEAN NOT NULL DEFAULT false,
    "input_context" JSONB NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "tokens_used" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platforms" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "identifiers" JSONB NOT NULL,
    "knowledge" TEXT NOT NULL DEFAULT '',
    "first_seen_at" TIMESTAMPTZ NOT NULL,
    "last_seen_at" TIMESTAMPTZ NOT NULL,
    "workflow_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platforms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_platforms" (
    "task_id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,

    CONSTRAINT "task_platforms_pkey" PRIMARY KEY ("task_id","platform_id")
);

-- CreateTable
CREATE TABLE "task_executions" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "start_position" INTEGER NOT NULL,
    "end_position" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL,
    "ended_at" TIMESTAMPTZ NOT NULL,
    "context" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_execution_platforms" (
    "task_execution_id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,

    CONSTRAINT "task_execution_platforms_pkey" PRIMARY KEY ("task_execution_id","platform_id")
);

-- CreateTable
CREATE TABLE "steps" (
    "id" UUID NOT NULL,
    "task_execution_id" UUID NOT NULL,
    "capture_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflows_user_started" ON "workflows"("user_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "workflows_user_status" ON "workflows"("user_id", "status");

-- CreateIndex
CREATE INDEX "analyses_workflow_position" ON "analyses"("workflow_id", "position");

-- CreateIndex
CREATE INDEX "analyses_capture" ON "analyses"("capture_id");

-- CreateIndex
CREATE INDEX "platforms_user" ON "platforms"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "platforms_user_id_name_key" ON "platforms"("user_id", "name");

-- CreateIndex
CREATE INDEX "task_executions_task_started" ON "task_executions"("task_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "task_executions_workflow" ON "task_executions"("workflow_id");

-- CreateIndex
CREATE INDEX "task_executions_user" ON "task_executions"("user_id");

-- CreateIndex
CREATE INDEX "steps_execution_position" ON "steps"("task_execution_id", "position");

-- CreateIndex
CREATE INDEX "steps_capture" ON "steps"("capture_id");

-- CreateIndex
CREATE INDEX "api_usage_workflow" ON "api_usage"("workflow_id");

-- CreateIndex
CREATE INDEX "captures_workflow_position" ON "captures"("workflow_id", "position");

-- CreateIndex
CREATE INDEX "questions_workflow" ON "questions"("workflow_id");

-- CreateIndex
CREATE INDEX "questions_analysis" ON "questions"("analysis_id");

-- CreateIndex
CREATE INDEX "tasks_user_last_seen" ON "tasks"("user_id", "last_seen_at" DESC);

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captures" ADD CONSTRAINT "captures_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "captures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platforms" ADD CONSTRAINT "platforms_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_platforms" ADD CONSTRAINT "task_platforms_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_platforms" ADD CONSTRAINT "task_platforms_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_executions" ADD CONSTRAINT "task_executions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_executions" ADD CONSTRAINT "task_executions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_executions" ADD CONSTRAINT "task_executions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_execution_platforms" ADD CONSTRAINT "task_execution_platforms_task_execution_id_fkey" FOREIGN KEY ("task_execution_id") REFERENCES "task_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_execution_platforms" ADD CONSTRAINT "task_execution_platforms_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "steps" ADD CONSTRAINT "steps_task_execution_id_fkey" FOREIGN KEY ("task_execution_id") REFERENCES "task_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "steps" ADD CONSTRAINT "steps_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "captures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE SET NULL ON UPDATE CASCADE;
