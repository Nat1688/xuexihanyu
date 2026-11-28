import { compositionRevision } from './lesson-revision';
/**
 * Content application service (CP-01).
 *
 * Orchestrates the teacher-managed content use-cases over the
 * {@link ContentRepository} port: author the hierarchy (course/unit/lesson),
 * author reusable Chinese learning items and associate items with lessons. It
 * owns NO HTTP or persistence detail, and it enforces the CP-01 contracts:
 *
 *   - EVERY authoring mutation is authorized server-side via
 *     {@link assertCanMutateContent}/{@link assertCanCreateContent} against the
 *     caller's CURRENT roles (TEACHER own-only; ADMIN any).
 *   - Hierarchy writes validate ordering/slug/title and reject slug collisions
 *     within the parent scope (`ContentConflictError`).
 *   - Items are validated for their Chinese kind-specific fields and never
 *     collapse into a generic term/definition.
 *   - Reads are deterministic and filtered by the server-side read policy
 *     (students see only PUBLISHED content).
 *
 * Forbidden here (CP-01): exercise generation/evaluation, learning events,
 * mastery/review, media storage/upload, import/export or AI.
 */
import {
  type ContentVisibility,
  type ContentActor,
  type LearningItemKind,
  type HierarchyNode,
  type LearningItem,
  ContentValidationError,
  ContentConflictError,
  ContentNotFoundError,
  assertCanCreateContent,
  assertCanMutateContent,
  canReadContent,
  filterReadable,
  makeHierarchyNode,
  makeLearningItem,
} from '../domain';

import {
  type ContentRepository,
  type StoredItem,
  type StoredNode,
  type CreateNodeInput,
  type ItemSourceInput,
} from './content-repository';
import {
  type DictionarySenseSelection,
  type DictionarySenseSource,
} from './dictionary-sense-source';

/** M3: maximum dictionary senses added per request (lesson total stays ≤ 100). */
export const MAX_DICTIONARY_SELECTIONS = 50;
const MAX_LESSON_ITEMS = 100;
const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** M3: validate the untrusted selection list (shape only; dictionary rules are checked later). */
export function parseDictionarySelections(raw: unknown): DictionarySenseSelection[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DICTIONARY_SELECTIONS)
    throw new ContentValidationError(
      'senses',
      `must be an array of 1–${MAX_DICTIONARY_SELECTIONS} selections`,
    );
  const seen = new Set<string>();
  return raw.map((value: unknown) => {
    const v = (value ?? {}) as Record<string, unknown>;
    if (
      typeof v.entryId !== 'string' ||
      !PUBLIC_ID.test(v.entryId) ||
      typeof v.senseId !== 'string' ||
      !PUBLIC_ID.test(v.senseId) ||
      typeof v.entryRevision !== 'number' ||
      !Number.isInteger(v.entryRevision) ||
      v.entryRevision < 1
    )
      throw new ContentValidationError('senses', 'invalid selection');
    if (seen.has(v.senseId)) throw new ContentValidationError('senses', 'duplicate sense');
    seen.add(v.senseId);
    return { entryPublicId: v.entryId, entryRevision: v.entryRevision, sensePublicId: v.senseId };
  });
}

/** Dependencies for the content service. */
export interface ContentServiceDeps {
  readonly repository: ContentRepository;
  /** M3: dictionary sense reader (learner-visible data only). Optional for legacy wiring/tests. */
  readonly dictionary?: DictionarySenseSource;
  /** Fresh public id generator for authored nodes/items (deterministic in tests). */
  readonly newPublicId: () => string;
}

/** Authored input for a hierarchy node (untrusted/shape-validated in domain). */
export interface NodeDraft {
  slug: unknown;
  title: unknown;
  description?: unknown;
  visibility?: unknown;
  position?: unknown;
}

/** Authored input for a learning item. */
export interface ItemDraft {
  kind: unknown;
  simplified?: unknown;
  traditional?: unknown;
  pinyin?: unknown;
  meaning?: unknown;
  hskLevel?: unknown;
  reference?: unknown;
}

export class ContentService {
  constructor(private readonly deps: ContentServiceDeps) {}

  // --- hierarchy: courses ------------------------------------------------

  /** Author a COURSE. Requires an authoring role (TEACHER/ADMIN). */
  async createCourse(actor: ContentActor, draft: NodeDraft): Promise<HierarchyNode> {
    assertCanCreateContent(actor);
    const node = makeHierarchyNode({
      ...draft,
      publicId: this.deps.newPublicId(),
      authorId: actor.userId,
    });
    const existing = await this.deps.repository.findCourseBySlug(node.slug);
    if (existing) {
      throw new ContentConflictError(`a course with slug "${node.slug}" already exists`);
    }
    return toNode(await this.deps.repository.createCourse(toCreateInput(node)));
  }

  // --- hierarchy: units --------------------------------------------------

  /** Author a UNIT under a course. Requires an authoring role. */
  async createUnit(
    actor: ContentActor,
    coursePublicId: string,
    draft: NodeDraft,
  ): Promise<HierarchyNode> {
    assertCanCreateContent(actor);
    const course = await this.deps.repository.findCourseByPublicId(coursePublicId);
    if (!course) throw new ContentNotFoundError('course');
    assertCanMutateContent(actor, course.authorId);

    const node = makeHierarchyNode({
      ...draft,
      publicId: this.deps.newPublicId(),
      authorId: course.authorId,
    });
    const existing = await this.deps.repository.findUnitByCourseAndSlug(coursePublicId, node.slug);
    if (existing) {
      throw new ContentConflictError(
        `a unit with slug "${node.slug}" already exists in this course`,
      );
    }
    return toNode(await this.deps.repository.createUnit(coursePublicId, toCreateInput(node)));
  }

  // --- hierarchy: lessons ------------------------------------------------

  /** Author a LESSON under a unit. Requires an authoring role. */
  async createLesson(
    actor: ContentActor,
    unitPublicId: string,
    draft: NodeDraft,
  ): Promise<HierarchyNode> {
    assertCanCreateContent(actor);
    const unit = await this.deps.repository.findUnitByPublicId(unitPublicId);
    if (!unit) throw new ContentNotFoundError('unit');
    assertCanMutateContent(actor, unit.authorId);

    const node = makeHierarchyNode({
      ...draft,
      publicId: this.deps.newPublicId(),
      authorId: unit.authorId,
    });
    const existing = await this.deps.repository.findLessonByUnitAndSlug(unitPublicId, node.slug);
    if (existing) {
      throw new ContentConflictError(
        `a lesson with slug "${node.slug}" already exists in this unit`,
      );
    }
    return toNode(await this.deps.repository.createLesson(unitPublicId, toCreateInput(node)));
  }

  // --- learning items ----------------------------------------------------

  /** Author a reusable learning item. Requires an authoring role. */
  async createItem(actor: ContentActor, draft: ItemDraft): Promise<LearningItem> {
    assertCanCreateContent(actor);
    const item = makeLearningItem({
      ...draft,
      publicId: this.deps.newPublicId(),
      authorId: actor.userId,
    });
    return toItem(await this.deps.repository.createItem(toItemCreateInput(item)));
  }

  /**
   * Associate a reusable item with a lesson at an ordered position. AUTHORING
   * mutation: authorized against the LESSON's authorship (the lesson is the
   * teacher-managed content being augmented).
   */
  async attachItemToLesson(
    actor: ContentActor,
    lessonPublicId: string,
    itemPublicId: string,
    position: unknown,
  ): Promise<void> {
    const lesson = await this.deps.repository.findLessonByPublicId(lessonPublicId);
    if (!lesson) throw new ContentNotFoundError('lesson');
    assertCanMutateContent(actor, lesson.authorId);

    const item = await this.deps.repository.findItemByPublicId(itemPublicId);
    if (!item) throw new ContentNotFoundError('learning item');

    const ordered = makeHierarchyNode({
      publicId: lesson.publicId,
      authorId: lesson.authorId,
      slug: lesson.slug,
      title: lesson.title,
      position: position === undefined || position === null ? 0 : position,
    });

    await this.deps.repository.attachItemToLesson(lessonPublicId, itemPublicId, ordered.position);
  }

  async readLesson(actor: ContentActor, publicId: string) {
    const value = await this.deps.repository.readComposition(publicId);
    if (!value || !canReadContent(value.lesson.visibility, actor.roles))
      throw new ContentNotFoundError('lesson');
    return {
      lesson: toNode(value.lesson),
      items: value.items.map(toItem),
      revision: compositionRevision(value),
    };
  }

  /**
   * M3 (minimal DICT06): append dictionary senses to a lesson as FROZEN
   * VOCABULARY learning items with provenance.
   *
   * - Authorization and the optimistic lesson revision follow `saveLesson`.
   * - Each sense must be learner-visible NOW and its entry revision must equal
   *   the revision the teacher saw (else 409: reload the dictionary).
   * - An item this teacher already materialized from the same sense+revision is
   *   reused (shared identity, shared mastery); otherwise a new item is created.
   * - Senses already present in the lesson are skipped; the lesson stays ≤ 100 items.
   * - The composition and provenance are written in ONE transaction.
   */
  async addDictionaryItems(
    actor: ContentActor,
    lessonPublicId: string,
    draft: { revision?: unknown; senses?: unknown },
  ) {
    if (!this.deps.dictionary) throw new ContentNotFoundError('dictionary');
    const current = await this.readLesson(actor, lessonPublicId);
    assertCanMutateContent(actor, current.lesson.authorId);
    if (typeof draft.revision !== 'string' || draft.revision !== current.revision)
      throw new ContentConflictError('lesson changed; reload before saving');
    const selections = parseDictionarySelections(draft.senses);
    const materials = await this.deps.dictionary.resolve(selections);

    const present = new Set(current.items.map((item) => item.publicId));
    const added: StoredItem[] = [];
    const sources: ItemSourceInput[] = [];
    let skipped = 0;
    for (const [index, selection] of selections.entries()) {
      const material = materials[index];
      if (!material) throw new ContentNotFoundError('dictionary sense');
      if (material.entryRevision !== selection.entryRevision)
        throw new ContentConflictError('dictionary entry changed; reload before adding');
      const meaning = material.vietnamese?.trim();
      if (!meaning) throw new ContentValidationError('senses', 'sense has no Vietnamese meaning');
      const reused = await this.deps.repository.findMaterializedItem(
        material.sensePublicId,
        material.entryRevision,
        actor.userId,
      );
      const item =
        reused ??
        (makeLearningItem({
          kind: 'VOCABULARY',
          simplified: material.chinese,
          pinyin: material.pinyin,
          meaning,
          publicId: this.deps.newPublicId(),
          authorId: actor.userId,
        }) as StoredItem);
      if (present.has(item.publicId)) {
        skipped += 1;
        continue;
      }
      present.add(item.publicId);
      added.push(item);
      if (!reused)
        sources.push({
          itemPublicId: item.publicId,
          entryPublicId: material.entryPublicId,
          entryRevision: material.entryRevision,
          sensePublicId: material.sensePublicId,
          createdById: actor.userId,
        });
    }
    if (current.items.length + added.length > MAX_LESSON_ITEMS)
      throw new ContentValidationError('items', `a lesson holds at most ${MAX_LESSON_ITEMS} items`);
    if (added.length) {
      const node = makeHierarchyNode({
        ...current.lesson,
        publicId: lessonPublicId,
      });
      await this.deps.repository.saveComposition({
        node,
        items: [...current.items, ...added],
        expectedRevision: current.revision,
        sources,
      });
    }
    return { ...(await this.readLesson(actor, lessonPublicId)), added: added.length, skipped };
  }

  async editCourse(actor: ContentActor, publicId: string, draft: NodeDraft) {
    const course = await this.deps.repository.findCourseByPublicId(publicId);
    if (!course) throw new ContentNotFoundError('course');
    assertCanMutateContent(actor, course.authorId);
    const node = makeHierarchyNode({
      ...draft,
      slug: course.slug,
      position: course.position,
      publicId,
      authorId: course.authorId,
    });
    await this.deps.repository.updateCourse(node);
    return node;
  }

  async saveLesson(
    actor: ContentActor,
    publicId: string,
    draft: NodeDraft & { items?: unknown; revision?: unknown },
  ) {
    const current = await this.readLesson(actor, publicId);
    assertCanMutateContent(actor, current.lesson.authorId);
    if (draft.revision !== undefined && draft.revision !== current.revision)
      throw new ContentConflictError('lesson changed; reload before saving');
    if (!Array.isArray(draft.items) || draft.items.length > 100)
      throw new ContentValidationError('items', 'must be an array of at most 100 items');
    const node = makeHierarchyNode({
      ...draft,
      slug: current.lesson.slug,
      position: current.lesson.position,
      publicId,
      authorId: current.lesson.authorId,
    });
    const items = draft.items.map((raw: unknown) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new ContentValidationError('items', 'invalid item');
      const input = raw as ItemDraft & { publicId?: string };
      const validated = makeLearningItem({
        ...input,
        publicId: this.deps.newPublicId(),
        authorId: actor.userId,
      });
      const previous = current.items.find((item) => item.publicId === input.publicId);
      // Preserve unchanged identities/mastery. Changed content gets a new identity;
      // shared source items, historical exercises and evidence never get overwritten.
      const fields = [
        'kind',
        'simplified',
        'traditional',
        'pinyin',
        'meaning',
        'hskLevel',
        'reference',
      ] as const;
      return previous &&
        fields.every((key) => JSON.stringify(previous[key]) === JSON.stringify(validated[key]))
        ? { ...validated, publicId: previous.publicId, authorId: previous.authorId }
        : validated;
    });
    if (new Set(items.map((item) => item.publicId)).size !== items.length)
      throw new ContentValidationError('items', 'duplicate item');
    if (node.visibility === 'PUBLISHED' && !items.length)
      throw new ContentValidationError('items', 'published lesson needs content');
    await this.deps.repository.saveComposition({ node, items, expectedRevision: current.revision });
    return this.readLesson(actor, publicId);
  }

  // --- deterministic reads -----------------------------------------------

  /** List courses the actor may read (students: PUBLISHED only). */
  async listCourses(actor: ContentActor): Promise<HierarchyNode[]> {
    const courses = await this.deps.repository.listCourses();
    return filterReadable(courses, actor.roles).map(toNode);
  }

  /** List units of a course the actor may read, or null when the course is hidden. */
  async listUnits(actor: ContentActor, coursePublicId: string): Promise<HierarchyNode[] | null> {
    const course = await this.deps.repository.findCourseByPublicId(coursePublicId);
    if (!course) throw new ContentNotFoundError('course');
    if (!canReadContent(course.visibility, actor.roles)) return null;
    const units = await this.deps.repository.listUnitsByCourse(coursePublicId);
    return filterReadable(units, actor.roles).map(toNode);
  }

  /** List lessons of a unit the actor may read, or null when the unit is hidden. */
  async listLessons(actor: ContentActor, unitPublicId: string): Promise<HierarchyNode[] | null> {
    const unit = await this.deps.repository.findUnitByPublicId(unitPublicId);
    if (!unit) throw new ContentNotFoundError('unit');
    if (!canReadContent(unit.visibility, actor.roles)) return null;
    const lessons = await this.deps.repository.listLessonsByUnit(unitPublicId);
    return filterReadable(lessons, actor.roles).map(toNode);
  }

  /** List items of a given kind (authoring view; requires an authoring role). */
  async listItemsByKind(actor: ContentActor, kind: LearningItemKind): Promise<LearningItem[]> {
    assertCanCreateContent(actor);
    const items = await this.deps.repository.listItemsByKind(kind);
    return items.map(toItem);
  }

  /**
   * Deterministically list a lesson's associated items ordered by position.
   * A student may only read a PUBLISHED lesson.
   */
  async listLessonItems(
    actor: ContentActor,
    lessonPublicId: string,
  ): Promise<Array<{ learningItemPublicId: string; position: number }> | null> {
    const lesson = await this.deps.repository.findLessonByPublicId(lessonPublicId);
    if (!lesson) throw new ContentNotFoundError('lesson');
    if (!canReadContent(lesson.visibility, actor.roles)) return null;
    const rows = await this.deps.repository.listItemsByLesson(lessonPublicId);
    return [...rows]
      .sort((a, b) => a.position - b.position)
      .map((r) => ({ learningItemPublicId: r.learningItemPublicId, position: r.position }));
  }
}

// --- mapping helpers -------------------------------------------------------

function toCreateInput(node: HierarchyNode): CreateNodeInput {
  return {
    publicId: node.publicId,
    slug: node.slug,
    title: node.title,
    description: node.description,
    visibility: node.visibility,
    position: node.position,
    authorId: node.authorId,
  };
}

function toItemCreateInput(item: LearningItem): Parameters<ContentRepository['createItem']>[0] {
  return {
    publicId: item.publicId,
    kind: item.kind,
    simplified: item.simplified,
    traditional: item.traditional,
    pinyin: item.pinyin,
    meaning: item.meaning,
    hskLevel: item.hskLevel,
    reference: item.reference,
    authorId: item.authorId,
  };
}

function toNode(stored: StoredNode): HierarchyNode {
  return Object.freeze({
    publicId: stored.publicId,
    slug: stored.slug,
    title: stored.title,
    description: stored.description,
    visibility: stored.visibility as ContentVisibility,
    position: stored.position,
    authorId: stored.authorId,
  });
}

function toItem(stored: StoredItem): LearningItem {
  return Object.freeze({
    publicId: stored.publicId,
    kind: stored.kind,
    simplified: stored.simplified,
    traditional: stored.traditional,
    pinyin: stored.pinyin,
    meaning: stored.meaning,
    hskLevel: stored.hskLevel,
    reference: stored.reference,
    authorId: stored.authorId,
  });
}
