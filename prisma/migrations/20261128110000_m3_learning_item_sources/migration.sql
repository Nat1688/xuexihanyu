-- M3 (minimal DICT06): provenance of LearningItems materialized from dictionary senses.
-- Additive: one new table, indexes and RESTRICT foreign keys; no existing table changes.
-- Ordered after the deferred 20261126100000_dictionary_internal_sources (only touches
-- dictionary_sources) and after M2c.
-- CreateTable
CREATE TABLE "learning_item_sources" (
    "id" UUID NOT NULL,
    "learning_item_id" UUID NOT NULL,
    "dictionary_entry_id" UUID NOT NULL,
    "entry_revision" INTEGER NOT NULL,
    "dictionary_sense_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_item_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "learning_item_sources_learning_item_id_key" ON "learning_item_sources"("learning_item_id");

-- CreateIndex
CREATE INDEX "learning_item_sources_dictionary_sense_id_entry_revision_cr_idx" ON "learning_item_sources"("dictionary_sense_id", "entry_revision", "created_by_id");

-- CreateIndex
CREATE INDEX "learning_item_sources_dictionary_entry_id_idx" ON "learning_item_sources"("dictionary_entry_id");

-- AddForeignKey
ALTER TABLE "learning_item_sources" ADD CONSTRAINT "learning_item_sources_learning_item_id_fkey" FOREIGN KEY ("learning_item_id") REFERENCES "learning_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_item_sources" ADD CONSTRAINT "learning_item_sources_dictionary_entry_id_fkey" FOREIGN KEY ("dictionary_entry_id") REFERENCES "dictionary_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_item_sources" ADD CONSTRAINT "learning_item_sources_dictionary_sense_id_fkey" FOREIGN KEY ("dictionary_sense_id") REFERENCES "dictionary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_item_sources" ADD CONSTRAINT "learning_item_sources_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

