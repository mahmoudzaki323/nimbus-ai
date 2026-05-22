-- Drop deprecated Sequence and SequenceStep models (Phase 2 cleanup)
-- These were replaced by Workflow, TaskExecution, and Step models.

-- Drop deprecated indexes on captures table
DROP INDEX IF EXISTS "captures_user_task";
DROP INDEX IF EXISTS "captures_sequence";
DROP INDEX IF EXISTS "captures_user_processed";

-- Drop deprecated index on questions table
DROP INDEX IF EXISTS "questions_capture";

-- Remove captures -> sequences foreign key before dropping sequences table
ALTER TABLE "captures" DROP CONSTRAINT IF EXISTS "captures_sequence_id_fkey";

-- Remove deprecated sequence columns that reference sequences
ALTER TABLE "captures" DROP COLUMN IF EXISTS "sequence_id";
ALTER TABLE "api_usage" DROP COLUMN IF EXISTS "sequence_id";

-- Drop sequence_steps table first (depends on sequences)
DROP TABLE IF EXISTS "sequence_steps";

-- Drop sequences table
DROP TABLE IF EXISTS "sequences";

-- Remove deprecated columns from captures table
ALTER TABLE "captures" DROP COLUMN IF EXISTS "ocr_text";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "ui_elements";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "screen_state";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "app_category";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "processed_at";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "task_id";
ALTER TABLE "captures" DROP COLUMN IF EXISTS "position_in_sequence";

-- Remove deprecated columns from tasks table
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "intent";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "prerequisites";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "outcomes";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "app_contexts";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "url_patterns";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "is_reusable_pattern";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "first_occurrence";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "last_occurrence";

-- Remove deprecated columns from questions table
ALTER TABLE "questions" DROP COLUMN IF EXISTS "capture_id";
ALTER TABLE "questions" DROP COLUMN IF EXISTS "question_type";
