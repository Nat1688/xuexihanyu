-- M2c — historical-retention safeguard (independent-review R8).
--
-- exercise_sessions (immutable question snapshots) and answer_submissions (graded
-- answers) are assessment history. Their foreign keys previously used ON DELETE
-- CASCADE, so deleting a learner, lesson or learning item would silently erase
-- that history. Switch them to ON DELETE RESTRICT.
--
-- Non-destructive: constraints are dropped and re-added in one migration; no row,
-- column or index changes. No application code path deletes these parents today.
-- Ordering: placed after the DEFERRED, unapplied 20261126100000_dictionary_internal_sources
-- (DICT-IMPORT), which only touches dictionary_sources; the two are independent.
-- DropForeignKey
ALTER TABLE "exercise_sessions" DROP CONSTRAINT "exercise_sessions_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "exercise_sessions" DROP CONSTRAINT "exercise_sessions_lesson_id_fkey";

-- DropForeignKey
ALTER TABLE "exercise_sessions" DROP CONSTRAINT "exercise_sessions_learning_item_id_fkey";

-- DropForeignKey
ALTER TABLE "answer_submissions" DROP CONSTRAINT "answer_submissions_exercise_session_id_fkey";

-- AddForeignKey
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_learning_item_id_fkey" FOREIGN KEY ("learning_item_id") REFERENCES "learning_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answer_submissions" ADD CONSTRAINT "answer_submissions_exercise_session_id_fkey" FOREIGN KEY ("exercise_session_id") REFERENCES "exercise_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

