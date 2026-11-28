-- M7: configurable Test. Additive and non-destructive; existing rows keep NULLs,
-- which means CP-02 grading and no draft.

-- AlterTable
ALTER TABLE "exercise_sessions" ADD COLUMN     "answer_policy" JSONB,
ADD COLUMN     "draft_answer" TEXT,
ADD COLUMN     "draft_updated_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "study_sessions" ADD COLUMN     "finalize_token" VARCHAR(80),
ADD COLUMN     "finalized_at" TIMESTAMPTZ(6);

-- One effective finalization per Test: FINALIZING/FINALIZED always carry the token.
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_finalize_token_check"
  CHECK ("status" NOT IN ('FINALIZING', 'FINALIZED') OR "finalize_token" IS NOT NULL);

-- Drafts exist only on Test questions.
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_draft_check"
  CHECK ("draft_answer" IS NULL OR "study_session_id" IS NOT NULL);
