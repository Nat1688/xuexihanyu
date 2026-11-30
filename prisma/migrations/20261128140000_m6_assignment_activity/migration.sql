-- M6: activity- and cycle-aware lesson assignments (approved: option (b)).
-- Non-destructive: existing rows become activity_kind = 'LESSON', cycle = 1, so
-- the old (class, student, lesson) uniqueness still holds for LESSON assignments.

-- CreateEnum
CREATE TYPE "AssignmentActivityKind" AS ENUM ('LESSON', 'LEARN', 'TEST');

-- AlterTable
ALTER TABLE "lesson_assignments" ADD COLUMN     "activity_config" JSONB,
ADD COLUMN     "activity_kind" "AssignmentActivityKind" NOT NULL DEFAULT 'LESSON',
ADD COLUMN     "cycle" INTEGER NOT NULL DEFAULT 1;

-- Cycle numbers start at 1; LESSON assignments are never repeated.
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_cycle_check"
  CHECK ("cycle" >= 1 AND ("activity_kind" <> 'LESSON' OR "cycle" = 1));

-- DropIndex
DROP INDEX "lesson_assignments_class_id_student_id_lesson_id_key";

-- CreateIndex
CREATE UNIQUE INDEX "lesson_assignments_activity_cycle_key" ON "lesson_assignments"("class_id", "student_id", "lesson_id", "activity_kind", "cycle");
