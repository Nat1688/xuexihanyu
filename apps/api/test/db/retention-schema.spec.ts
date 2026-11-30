/**
 * M2c — historical-retention schema gate (no database needed).
 *
 * Question snapshots (exercise_sessions) and graded answers (answer_submissions)
 * are assessment history. Their parent foreign keys must be ON DELETE RESTRICT,
 * declared both in the Prisma schema and in the M2c migration, and the deferred
 * DICT-IMPORT migration must sort BEFORE M2c (ordering contract).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../../../..');
const SCHEMA = fs.readFileSync(path.join(ROOT, 'prisma/schema.prisma'), 'utf8');
const MIGRATIONS = path.join(ROOT, 'prisma/migrations');
const M2C = '20261128100000_m2c_history_retention';
const DEFERRED_DICT_IMPORT = '20261126100000_dictionary_internal_sources';

function modelBlock(name: string): string {
  const match = SCHEMA.match(new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`));
  if (!match) throw new Error(`model ${name} not found`);
  return match[0];
}

describe('M2c historical-retention safeguards', () => {
  it.each([
    ['AnswerSession', 'actor'],
    ['AnswerSession', 'lesson'],
    ['AnswerSession', 'learningItem'],
    ['AnswerSubmission', 'exerciseSession'],
  ])('%s.%s is onDelete: Restrict in schema.prisma', (model, field) => {
    const line = modelBlock(model)
      .split('\n')
      .find((l) => new RegExp(`^\\s*${field}\\s`).test(l));
    expect(line).toMatch(/onDelete: Restrict/);
  });

  it('the M2c migration re-creates exactly the four constraints with ON DELETE RESTRICT', () => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, M2C, 'migration.sql'), 'utf8');
    const added = sql.match(/ADD CONSTRAINT "[^"]+"[^;]+;/g) ?? [];
    expect(added).toHaveLength(4);
    for (const stmt of added) expect(stmt).toMatch(/ON DELETE RESTRICT/);
    for (const name of [
      'exercise_sessions_actor_id_fkey',
      'exercise_sessions_lesson_id_fkey',
      'exercise_sessions_learning_item_id_fkey',
      'answer_submissions_exercise_session_id_fkey',
    ]) {
      expect(sql).toContain(`DROP CONSTRAINT "${name}"`);
      expect(sql).toContain(`ADD CONSTRAINT "${name}"`);
    }
    // Non-destructive: no table/column/row removal.
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN)|DELETE\s+FROM|TRUNCATE/i);
  });

  it('orders M2c after the deferred DICT-IMPORT migration (which is not shipped on this branch)', () => {
    expect(M2C > DEFERRED_DICT_IMPORT).toBe(true);
    expect(fs.existsSync(path.join(MIGRATIONS, DEFERRED_DICT_IMPORT))).toBe(false);
    const dirs = fs
      .readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    // Every migration from M2c on sorts after the deferred DICT-IMPORT migration.
    expect(dirs).toContain(M2C);
    for (const dir of dirs.slice(dirs.indexOf(M2C))) expect(dir > DEFERRED_DICT_IMPORT).toBe(true);
  });
});
