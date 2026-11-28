/**
 * M3 — minimal DICT06 against REAL PostgreSQL 17 (`clp_test` only).
 *
 * Exercises the real dictionary learner-visibility predicate (via the
 * DictionarySenseSourceAdapter), the real content composition transaction and
 * the `learning_item_sources` provenance table with RESTRICT foreign keys.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

import { classifyUrl } from '../../../../scripts/db/db-url.cjs';
import { getUrl } from '../../../../scripts/db/env.cjs';
import { ContentService } from '../../src/modules/content/application/content-service';
import { ContentConflictError, ContentNotFoundError } from '../../src/modules/content/domain';
import { PrismaContentRepository } from '../../src/modules/content/infrastructure/prisma-content.repository';
import { DictionaryRepository } from '../../src/modules/dictionary/repository';
import { DictionarySenseSourceAdapter } from '../../src/modules/dictionary/sense-source';
import { PrismaService } from '../../src/modules/foundation/prisma.service';

const TEST_URL = getUrl('test');
const target = TEST_URL ? classifyUrl(TEST_URL) : null;
const RUNNABLE = Boolean(target && target.database === 'clp_test' && target.isLocal);
const describeDb = RUNNABLE ? describe : describe.skip;

describeDb('M3 dictionary → lesson (PostgreSQL 17)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const db = prisma as unknown as PrismaService;
  const content = new ContentService({
    repository: new PrismaContentRepository(db),
    newPublicId: () => randomUUID(),
    dictionary: new DictionarySenseSourceAdapter(new DictionaryRepository(db)),
  });
  const cleanup: Array<() => Promise<unknown>> = [];
  const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  /** A learner-visible dictionary entry with one Vietnamese sense. */
  async function visibleEntry(actorId: string, chinese: string, vietnamese: string) {
    const s = tag();
    const source = await prisma.dictionarySource.create({
      data: {
        label: `M3 ${s}`,
        url: `https://example.invalid/m3/${s}`,
        rights: 'CONFIRMED',
        rightsEvidence: 'Synthetic M3 integration fixture (no real content).',
      },
    });
    const sourceCategory = await prisma.dictionarySourceCategory.create({
      data: { sourceId: source.id, label: 'M3', position: 0 },
    });
    const batch = await prisma.dictionaryImportBatch.create({
      data: {
        filename: `m3-${s}.json`,
        checksum: s,
        parserVersion: 'm3',
        normalizerVersion: 'm3',
        status: 'COMPLETED',
        summary: {},
        actorId,
      },
    });
    const entry = await prisma.dictionaryEntry.create({
      data: {
        chinese,
        pinyin: 'xuéxí',
        identityHash: `m3-entry-${s}`,
        pinyinKey: 'xuexi',
        pinyinCompact: 'xuexi',
        pinyinAlias: 'xuexi',
        publication: 'PUBLISHED',
        verification: 'VERIFIED',
        revision: 3,
      },
    });
    const sense = await prisma.dictionarySense.create({
      data: {
        entryId: entry.id,
        vietnamese,
        identityHash: `m3-sense-${s}`,
        vietnameseKey: vietnamese,
        englishKey: '',
      },
    });
    const item = await prisma.dictionaryImportItem.create({
      data: {
        batchId: batch.id,
        ordinal: 1,
        raw: {},
        flags: {},
        outcome: 'CREATED',
        senseId: sense.id,
      },
    });
    await prisma.dictionarySenseOrigin.create({
      data: { senseId: sense.id, sourceCategoryId: sourceCategory.id, importItemId: item.id },
    });
    const category = await prisma.dictionaryCategory.create({
      data: { slug: `m3-${s}`, label: 'M3', active: true },
    });
    await prisma.dictionaryEntryCategory.create({
      data: { entryId: entry.id, categoryId: category.id },
    });
    return { entry, sense };
  }

  async function teacherLesson() {
    const s = tag();
    const teacher = await prisma.user.create({
      data: { login: `m3-${s}`, loginNormalized: `m3-${s}`, state: 'ACTIVE' },
    });
    const course = await prisma.course.create({
      data: {
        slug: `m3-${s}`,
        title: 'Thư viện bộ từ',
        authorId: teacher.id,
        visibility: 'PUBLISHED',
      },
    });
    const unit = await prisma.unit.create({
      data: { slug: 'u', title: 'Bộ từ', courseId: course.id, visibility: 'PUBLISHED' },
    });
    const lesson = await prisma.lesson.create({
      data: { slug: 'l', title: 'Học tập', unitId: unit.id },
    });
    return { actor: { userId: teacher.id, roles: ['TEACHER'] as const }, teacher, lesson };
  }

  afterAll(async () => {
    for (const fn of cleanup.reverse()) await fn().catch(() => undefined);
    await prisma.$disconnect();
  });

  it('materializes a learner-visible sense with provenance; RESTRICT protects it', async () => {
    const { actor, teacher, lesson } = await teacherLesson();
    const { entry, sense } = await visibleEntry(teacher.id, '学习', 'học tập');
    const doc = await content.readLesson(actor, lesson.publicId);

    const result = await content.addDictionaryItems(actor, lesson.publicId, {
      revision: doc.revision,
      senses: [{ entryId: entry.publicId, senseId: sense.publicId, entryRevision: 3 }],
    });
    expect(result.added).toBe(1);
    expect(result.items[0]).toMatchObject({
      kind: 'VOCABULARY',
      simplified: '学习',
      pinyin: 'xuéxí',
      meaning: 'học tập',
    });

    const item = await prisma.learningItem.findUniqueOrThrow({
      where: { publicId: result.items[0].publicId },
    });
    const provenance = await prisma.learningItemSource.findUniqueOrThrow({
      where: { learningItemId: item.id },
    });
    expect(provenance).toMatchObject({
      dictionaryEntryId: entry.id,
      dictionarySenseId: sense.id,
      entryRevision: 3,
      createdById: teacher.id,
    });
    await expect(prisma.learningItem.delete({ where: { id: item.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(prisma.dictionarySense.delete({ where: { id: sense.id } })).rejects.toMatchObject({
      code: 'P2003',
    });

    // Later dictionary edits never change the frozen item.
    await prisma.dictionarySense.update({
      where: { id: sense.id },
      data: { vietnamese: 'học hành' },
    });
    expect((await prisma.learningItem.findUniqueOrThrow({ where: { id: item.id } })).meaning).toBe(
      'học tập',
    );

    cleanup.push(
      () => prisma.learningItemSource.deleteMany({ where: { createdById: teacher.id } }),
      () => prisma.lessonLearningItem.deleteMany({ where: { lessonId: lesson.id } }),
    );
  });

  it('refuses a sense that is not learner-visible and a stale entry revision', async () => {
    const { actor, teacher, lesson } = await teacherLesson();
    const visible = await visibleEntry(teacher.id, '老师', 'giáo viên');
    const hidden = await visibleEntry(teacher.id, '秘密', 'bí mật');
    await prisma.dictionaryEntry.update({
      where: { id: hidden.entry.id },
      data: { publication: 'INTERNAL' },
    });
    const doc = await content.readLesson(actor, lesson.publicId);

    await expect(
      content.addDictionaryItems(actor, lesson.publicId, {
        revision: doc.revision,
        senses: [
          { entryId: hidden.entry.publicId, senseId: hidden.sense.publicId, entryRevision: 3 },
        ],
      }),
    ).rejects.toBeInstanceOf(ContentNotFoundError);
    await expect(
      content.addDictionaryItems(actor, lesson.publicId, {
        revision: doc.revision,
        senses: [
          { entryId: visible.entry.publicId, senseId: visible.sense.publicId, entryRevision: 2 },
        ],
      }),
    ).rejects.toBeInstanceOf(ContentConflictError);
    expect(await prisma.lessonLearningItem.count({ where: { lessonId: lesson.id } })).toBe(0);
  });
});
