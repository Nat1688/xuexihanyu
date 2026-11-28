-- M4 — StudySession orchestration (Learn now, Test in M7).
-- Additive: two enums, one table, two NULLABLE columns + one unique index on
-- exercise_sessions (legacy rows keep NULL), RESTRICT foreign keys only.
-- Ordered after the deferred 20261126100000_dictionary_internal_sources, M2c and M3.
-- CreateEnum
CREATE TYPE "StudySessionKind" AS ENUM ('LEARN', 'TEST');

-- CreateEnum
CREATE TYPE "StudySessionStatus" AS ENUM ('ACTIVE', 'FINALIZING', 'FINALIZED', 'COMPLETED', 'ABANDONED');

-- AlterTable
ALTER TABLE "exercise_sessions" ADD COLUMN     "position" INTEGER,
ADD COLUMN     "study_session_id" UUID;

-- CreateTable
CREATE TABLE "study_sessions" (
    "id" UUID NOT NULL,
    "public_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "assignment_id" UUID,
    "kind" "StudySessionKind" NOT NULL,
    "status" "StudySessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "config" JSONB NOT NULL,
    "item_snapshot" JSONB NOT NULL,
    "seed" VARCHAR(80) NOT NULL,
    "state" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "study_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "study_sessions_public_id_key" ON "study_sessions"("public_id");

-- CreateIndex
CREATE INDEX "study_sessions_actor_id_created_at_idx" ON "study_sessions"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "study_sessions_actor_id_lesson_id_kind_status_idx" ON "study_sessions"("actor_id", "lesson_id", "kind", "status");

-- CreateIndex
CREATE INDEX "study_sessions_lesson_id_idx" ON "study_sessions"("lesson_id");

-- CreateIndex
CREATE INDEX "study_sessions_assignment_id_idx" ON "study_sessions"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "exercise_sessions_study_session_id_position_key" ON "exercise_sessions"("study_session_id", "position");

-- AddForeignKey
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_study_session_id_fkey" FOREIGN KEY ("study_session_id") REFERENCES "study_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "lesson_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

