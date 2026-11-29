/** M8 — class × item lesson report aggregation (pure). */
import { buildLessonReport } from '../../src/modules/teacher/domain/lesson-report';

const S1 = 'student-1';
const S2 = 'student-2';
const OUT = 'outsider';
const items = ['i1', 'i2', 'i3'].map((id) => ({
  itemPublicId: id,
  simplified: id,
  pinyin: null,
  meaning: id,
}));
const students = [
  { studentPublicId: S1, login: 's1' },
  { studentPublicId: S2, login: 's2' },
];
const ev = (s: string, i: string, c: number, x: number, ac = 0, ax = 0) => ({
  studentPublicId: s,
  itemPublicId: i,
  correct: c,
  incorrect: x,
  assessmentCorrect: ac,
  assessmentIncorrect: ax,
});

describe('M8 lesson report', () => {
  const report = buildLessonReport({
    students,
    items,
    evidence: [
      ev(S1, 'i1', 4, 0),
      ev(S2, 'i1', 3, 1, 1, 0),
      ev(S1, 'i2', 1, 3, 0, 2),
      ev(S2, 'i3', 2, 0),
      ev(OUT, 'i1', 0, 50), // outside the roster: ignored
    ],
    mastery: [
      { studentPublicId: S1, itemPublicId: 'i1', state: 'MASTERED' },
      { studentPublicId: S2, itemPublicId: 'i1', state: 'FAMILIAR' },
      { studentPublicId: S1, itemPublicId: 'i2', state: 'LEARNING' },
      { studentPublicId: OUT, itemPublicId: 'i2', state: 'MASTERED' },
    ],
    activities: [
      { studentPublicId: S1, activity: 'LEARN', completed: true },
      { studentPublicId: S1, activity: 'TEST', completed: true },
      { studentPublicId: S2, activity: 'TEST', completed: false },
    ],
    tests: [
      { studentPublicId: S1, correct: 1, total: 4, finalizedAt: new Date('2026-11-01T00:00:00Z') },
      { studentPublicId: S1, correct: 3, total: 4, finalizedAt: new Date('2026-11-02T00:00:00Z') },
    ],
  });

  it('per-student mastery treats missing projections as NEW and ignores outsiders', () => {
    const s1 = report.students.find((s) => s.studentId === S1)!;
    expect(s1.mastery).toEqual({ NEW: 1, LEARNING: 1, FAMILIAR: 0, MASTERED: 1, items: 3 });
    expect(s1.attempts).toBe(8);
    expect(s1.accuracy).toBe(0.625);
    expect(s1.learn).toEqual({ assigned: 1, completed: 1 });
    expect(s1.test.latest).toMatchObject({ correct: 3, total: 4, percent: 75 });
    expect(s1.test.best).toBe(75);
    const s2 = report.students.find((s) => s.studentId === S2)!;
    expect(s2.test).toMatchObject({ assigned: 1, completed: 0, latest: null, best: null });
    expect(report.matrix.some((m) => m.studentId === OUT)).toBe(false);
  });

  it('per-item accuracy, assessment accuracy and the weak rule', () => {
    const [i1, i2, i3] = report.items;
    expect(i1).toMatchObject({ attempts: 8, correct: 7, accuracy: 0.875, weak: false });
    expect(i1.assessmentAccuracy).toBe(1);
    expect(i1.mastery).toEqual({ NEW: 0, LEARNING: 0, FAMILIAR: 1, MASTERED: 1 });
    expect(i2).toMatchObject({ attempts: 4, correct: 1, accuracy: 0.25, weak: true });
    expect(i2.assessmentAttempts).toBe(2);
    expect(i3).toMatchObject({ attempts: 2, weak: false }); // too few answers to judge
  });

  it('flags an item where half the students who studied it lapsed and are still NEW/LEARNING', () => {
    const r = buildLessonReport({
      students,
      items: [items[0]],
      evidence: [ev(S1, 'i1', 3, 1), ev(S2, 'i1', 3, 0)],
      mastery: [
        { studentPublicId: S1, itemPublicId: 'i1', state: 'LEARNING' },
        { studentPublicId: S2, itemPublicId: 'i1', state: 'FAMILIAR' },
      ],
      activities: [],
      tests: [],
    });
    expect(r.items[0]).toMatchObject({ accuracy: 0.857, weak: true });
  });

  it('does not flag an item right after a perfect Learn session (rule v2: one credit)', () => {
    const r = buildLessonReport({
      students,
      items: [items[0]],
      evidence: [ev(S1, 'i1', 2, 0), ev(S2, 'i1', 2, 0)],
      mastery: [
        { studentPublicId: S1, itemPublicId: 'i1', state: 'LEARNING' },
        { studentPublicId: S2, itemPublicId: 'i1', state: 'LEARNING' },
      ],
      activities: [],
      tests: [],
    });
    expect(r.items[0]).toMatchObject({ accuracy: 1, weak: false });
  });

  it('counts assigned Tests whose time ran out before submission', () => {
    const r = buildLessonReport({
      students,
      items,
      evidence: [],
      mastery: [],
      activities: [
        { studentPublicId: S1, activity: 'TEST', completed: false, expired: true },
        { studentPublicId: S2, activity: 'TEST', completed: false },
      ],
      tests: [],
    });
    expect(r.students[0].test).toMatchObject({ assigned: 1, completed: 0, expired: 1 });
    expect(r.students[1].test).toMatchObject({ assigned: 1, completed: 0, expired: 0 });
  });
});
