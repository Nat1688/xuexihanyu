import { DictionaryRepository } from '../../src/modules/dictionary/repository';

/**
 * DICT-OPEN-01: signed-in learners see every PUBLISHED or INTERNAL entry,
 * verified or not; DRAFT/ARCHIVED entries and DENIED sources stay hidden.
 * The SQL is checked here; the real-stack harness checks it on PostgreSQL.
 */
type Fragment = { sql: string };
const predicate = (internal: boolean) =>
  (
    new DictionaryRepository({} as never) as unknown as {
      visibility(internal: boolean): Fragment;
    }
  )
    .visibility(internal)
    .sql.replace(/\s+/gu, ' ');

describe('DICT-OPEN-01 learner dictionary visibility', () => {
  const learner = predicate(false);
  it('serves published and internal entries without requiring verification', () => {
    expect(learner).toContain("e.publication IN ('PUBLISHED','INTERNAL')");
    expect(learner).not.toMatch(/verification/u);
  });
  it('keeps draft/archived entries hidden', () => {
    expect(learner).not.toMatch(/DRAFT|ARCHIVED/u);
  });
  it('still withdraws entries of a DENIED source but no longer needs CONFIRMED', () => {
    expect(learner).toContain("ds.rights='DENIED'");
    expect(learner).not.toContain('CONFIRMED');
  });
  it('still requires a provenance origin and an active category', () => {
    expect(learner).toContain('dictionary_sense_origins');
    expect(learner).toContain('active_categories');
  });
  it('leaves the ADMIN management view unrestricted', () => {
    expect(predicate(true)).toBe('TRUE');
  });
});
