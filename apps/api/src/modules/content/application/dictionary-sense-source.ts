/**
 * M3 (minimal DICT06) — content-side PORT for reading a dictionary sense that a
 * teacher wants to turn into learning content.
 *
 * Implemented by the dictionary module with its existing LEARNER visibility
 * predicate (published, verified, rights-confirmed, active category), so content
 * authoring never duplicates dictionary publication rules.
 */
export interface DictionarySenseSelection {
  readonly entryPublicId: string;
  readonly entryRevision: number;
  readonly sensePublicId: string;
}

/** The frozen values to materialize, pinned to the revision that was read. */
export interface DictionarySenseMaterial {
  readonly entryPublicId: string;
  readonly entryRevision: number;
  readonly sensePublicId: string;
  readonly chinese: string;
  readonly pinyin: string;
  readonly vietnamese: string | null;
}

export interface DictionarySenseSource {
  /**
   * Resolve every selection against CURRENT learner-visible dictionary data.
   * Returns one material per selection (same order), or `null` for a selection
   * that is not visible / not found / whose sense is not part of the entry.
   * The returned `entryRevision` is the CURRENT revision (callers compare it).
   */
  resolve(
    selections: readonly DictionarySenseSelection[],
  ): Promise<ReadonlyArray<DictionarySenseMaterial | null>>;
}

export const DICTIONARY_SENSE_SOURCE = Symbol('DICTIONARY_SENSE_SOURCE');
