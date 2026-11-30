/**
 * M3 — Study Set from the dictionary (minimal DICT06) — application contract.
 *
 * A teacher turns learner-visible dictionary senses into FROZEN VOCABULARY items
 * of their lesson, with provenance pinned to the entry revision they saw.
 */
import { ContentService } from '../../src/modules/content/application/content-service';
import {
  type DictionarySenseMaterial,
  type DictionarySenseSelection,
  type DictionarySenseSource,
} from '../../src/modules/content/application/dictionary-sense-source';
import {
  type ContentActor,
  ContentConflictError,
  ContentNotFoundError,
  ContentValidationError,
} from '../../src/modules/content/domain';
import { ForbiddenError } from '../../src/modules/identity/application/auth-errors';
import { FakeContentRepository } from '../support/fake-content-repository';

const owner: ContentActor = { userId: 'owner', roles: ['TEACHER'] };
const stranger: ContentActor = { userId: 'other', roles: ['TEACHER'] };
const student: ContentActor = { userId: 'student', roles: ['STUDENT'] };

const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HIDDEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

class FakeDictionary implements DictionarySenseSource {
  revision = 3;
  calls = 0;
  rows = new Map<string, Omit<DictionarySenseMaterial, 'entryRevision'>>([
    [
      S1,
      {
        entryPublicId: E1,
        sensePublicId: S1,
        chinese: '学习',
        pinyin: 'xuéxí',
        vietnamese: 'học tập',
      },
    ],
    [
      S2,
      {
        entryPublicId: E2,
        sensePublicId: S2,
        chinese: '老师',
        pinyin: 'lǎoshī',
        vietnamese: ' giáo viên ',
      },
    ],
  ]);
  async resolve(selections: readonly DictionarySenseSelection[]) {
    this.calls += 1;
    return selections.map((s) => {
      const row = this.rows.get(s.sensePublicId);
      return row && row.entryPublicId === s.entryPublicId
        ? { ...row, entryRevision: this.revision }
        : null;
    });
  }
}

async function setup() {
  const repo = new FakeContentRepository();
  const dictionary = new FakeDictionary();
  let n = 0;
  const service = new ContentService({
    repository: repo,
    newPublicId: () => `gen-${String(++n).padStart(4, '0')}`,
    dictionary,
  });
  const course = await service.createCourse(owner, {
    title: 'Thư viện bộ từ',
    slug: 'lib',
    visibility: 'PUBLISHED',
  });
  const unit = await service.createUnit(owner, course.publicId, {
    title: 'Bộ từ',
    slug: 'u',
    visibility: 'PUBLISHED',
  });
  const lesson = await service.createLesson(owner, unit.publicId, {
    title: 'Nghề nghiệp',
    slug: 'l',
  });
  const doc = await service.readLesson(owner, lesson.publicId);
  return { repo, dictionary, service, lesson, revision: doc.revision };
}

const pick = (entryId: string, senseId: string, entryRevision = 3) => ({
  entryId,
  senseId,
  entryRevision,
});

describe('M3 add dictionary senses to a lesson', () => {
  it('materializes frozen VOCABULARY items with provenance in one composition write', async () => {
    const { service, repo, lesson, revision } = await setup();
    const result = await service.addDictionaryItems(owner, lesson.publicId, {
      revision,
      senses: [pick(E1, S1), pick(E2, S2)],
    });
    expect(result.added).toBe(2);
    expect(result.items.map((i) => [i.kind, i.simplified, i.pinyin, i.meaning])).toEqual([
      ['VOCABULARY', '学习', 'xuéxí', 'học tập'],
      ['VOCABULARY', '老师', 'lǎoshī', 'giáo viên'],
    ]);
    expect(repo.compositionWrites).toBe(1);
    expect(repo.sources).toEqual([
      {
        itemPublicId: result.items[0].publicId,
        entryPublicId: E1,
        entryRevision: 3,
        sensePublicId: S1,
        createdById: 'owner',
      },
      {
        itemPublicId: result.items[1].publicId,
        entryPublicId: E2,
        entryRevision: 3,
        sensePublicId: S2,
        createdById: 'owner',
      },
    ]);
    expect(result.revision).not.toBe(revision);
  });

  it('skips senses already in the lesson and reuses the same item identity across lessons', async () => {
    const { service, repo, lesson, revision } = await setup();
    const first = await service.addDictionaryItems(owner, lesson.publicId, {
      revision,
      senses: [pick(E1, S1)],
    });
    const again = await service.addDictionaryItems(owner, lesson.publicId, {
      revision: first.revision,
      senses: [pick(E1, S1)],
    });
    expect(again).toMatchObject({ added: 0, skipped: 1 });
    expect(repo.compositionWrites).toBe(1); // no-op does not rewrite the lesson

    const course2 = await service.createCourse(owner, {
      title: 'Khác',
      slug: 'c2',
      visibility: 'PUBLISHED',
    });
    const unit2 = await service.createUnit(owner, course2.publicId, {
      title: 'U2',
      slug: 'u2',
      visibility: 'PUBLISHED',
    });
    const lesson2 = await service.createLesson(owner, unit2.publicId, { title: 'L2', slug: 'l2' });
    const doc2 = await service.readLesson(owner, lesson2.publicId);
    const other = await service.addDictionaryItems(owner, lesson2.publicId, {
      revision: doc2.revision,
      senses: [pick(E1, S1)],
    });
    expect(other.items[0].publicId).toBe(first.items[0].publicId); // shared identity → shared mastery
    expect(repo.sources).toHaveLength(1);
  });

  it('creates a NEW frozen item when the dictionary entry revision changed (old item untouched)', async () => {
    const { service, dictionary, repo, lesson, revision } = await setup();
    const first = await service.addDictionaryItems(owner, lesson.publicId, {
      revision,
      senses: [pick(E1, S1)],
    });
    dictionary.revision = 4;
    dictionary.rows.set(S1, { ...dictionary.rows.get(S1)!, vietnamese: 'học, học tập' });
    const second = await service.addDictionaryItems(owner, lesson.publicId, {
      revision: first.revision,
      senses: [pick(E1, S1, 4)],
    });
    expect(second.items).toHaveLength(2);
    expect(second.items[1].meaning).toBe('học, học tập');
    expect((await repo.findItemByPublicId(first.items[0].publicId))?.meaning).toBe('học tập');
  });

  it('rejects a stale entry revision (409) and a stale lesson revision (409) without writing', async () => {
    const { service, repo, lesson, revision } = await setup();
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, { revision, senses: [pick(E1, S1, 2)] }),
    ).rejects.toBeInstanceOf(ContentConflictError);
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, {
        revision: 'stale',
        senses: [pick(E1, S1)],
      }),
    ).rejects.toBeInstanceOf(ContentConflictError);
    expect(repo.compositionWrites).toBe(0);
  });

  it('refuses hidden/unknown senses, mismatched entries and senses without Vietnamese meaning', async () => {
    const { service, dictionary, lesson, revision } = await setup();
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, { revision, senses: [pick(E1, HIDDEN)] }),
    ).rejects.toBeInstanceOf(ContentNotFoundError);
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, { revision, senses: [pick(E2, S1)] }),
    ).rejects.toBeInstanceOf(ContentNotFoundError);
    dictionary.rows.set(S2, { ...dictionary.rows.get(S2)!, vietnamese: '  ' });
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, { revision, senses: [pick(E2, S2)] }),
    ).rejects.toBeInstanceOf(ContentValidationError);
  });

  it('validates the selection shape before reading the dictionary', async () => {
    const { service, dictionary, lesson, revision } = await setup();
    for (const senses of [
      [],
      'x',
      [pick('nope', S1)],
      [pick(E1, S1), pick(E1, S1)],
      [{ ...pick(E1, S1), entryRevision: 0 }],
    ]) {
      await expect(
        service.addDictionaryItems(owner, lesson.publicId, { revision, senses }),
      ).rejects.toBeInstanceOf(ContentValidationError);
    }
    const tooMany = Array.from({ length: 51 }, (_v, i) =>
      pick(E1, `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`),
    );
    await expect(
      service.addDictionaryItems(owner, lesson.publicId, { revision, senses: tooMany }),
    ).rejects.toBeInstanceOf(ContentValidationError);
    expect(dictionary.calls).toBe(0);
  });

  it('enforces lesson authorship server-side', async () => {
    const { service, lesson, revision } = await setup();
    await expect(
      service.addDictionaryItems(stranger, lesson.publicId, { revision, senses: [pick(E1, S1)] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      service.addDictionaryItems(student, lesson.publicId, { revision, senses: [pick(E1, S1)] }),
    ).rejects.toBeInstanceOf(ContentNotFoundError); // DRAFT lesson is invisible to students
  });
});
