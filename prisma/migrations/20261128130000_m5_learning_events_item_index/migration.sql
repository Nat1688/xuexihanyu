-- M5 (O2): item-scoped mastery refold reads one (actor, item) history in fold order.
-- Additive, non-destructive.
-- CreateIndex
CREATE INDEX "learning_events_actor_id_learning_item_id_occurred_at_id_idx" ON "learning_events"("actor_id", "learning_item_id", "occurred_at", "id");
