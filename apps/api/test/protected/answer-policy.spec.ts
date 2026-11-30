/**
 * M7 — per-question answer policy (research 08 §C3 acceptance vectors).
 */
import {
  buildAnswerPolicy,
  evaluateAnswer,
  evaluateWithPolicy,
  numericPinyinToMarked,
  acceptedAnswersFor,
  parseAnswerPolicy,
  type ExerciseInstance,
} from '../../src/modules/exercise/domain';

function instance(
  mode: ExerciseInstance['mode'],
  answer: string,
  format: ExerciseInstance['format'] = 'TYPING',
  options: string[] | null = null,
): ExerciseInstance {
  const field = mode === 'VI_TO_ZH' || mode === 'PINYIN_TO_ZH' ? 'meaning' : 'simplified';
  return {
    definition: { learningItemPublicId: 'i', mode, format },
    learningItemPublicId: 'i',
    mode,
    format,
    questionField: field as never,
    prompt: 'p',
    options,
    answer,
  };
}

describe('numeric pinyin conversion', () => {
  it.each([
    ['ni3 hao3', 'nǐ hǎo'],
    ['lv4', 'lǜ'],
    ['lu:4', 'lǜ'],
    ['xie4xie5', 'xièxie'],
    ['gou3', 'gǒu'],
    ['liu2', 'liú'],
    ['gui4', 'guì'],
    ['nǐ hǎo', 'nǐ hǎo'],
    // Syllabic nasals carry the tone on the nasal.
    ['n2', 'ń'],
    ['ng3', 'ňg'],
    ['hm4', 'hm̀'],
    ['m2', 'ḿ'],
    ['n1', 'n̄'],
    ['n5', 'n'],
  ])('%s → %s', (input, expected) => {
    expect(numericPinyinToMarked(input)).toBe(expected.normalize('NFC'));
  });
});

describe('answer policy grading (approved vectors)', () => {
  const pinyin = instance('ZH_TO_PINYIN', 'nǐ hǎo');
  const pinyinPolicy = buildAnswerPolicy({ field: 'pinyin', answerKey: 'nǐ hǎo' });

  it('pinyin: numeric input accepted, tones strict', () => {
    expect(evaluateWithPolicy(pinyin, pinyinPolicy, 'ni3 hao3').correct).toBe(true);
    expect(evaluateWithPolicy(pinyin, pinyinPolicy, 'Nǐ Hǎo').correct).toBe(true);
    expect(evaluateWithPolicy(pinyin, pinyinPolicy, 'ni hao').correct).toBe(false);
    expect(evaluateWithPolicy(pinyin, pinyinPolicy, 'ni2 hao3').correct).toBe(false);
    const en = buildAnswerPolicy({ field: 'pinyin', answerKey: 'ń' });
    expect(evaluateWithPolicy(instance('ZH_TO_PINYIN', 'ń'), en, 'n2').correct).toBe(true);
    expect(evaluateWithPolicy(instance('ZH_TO_PINYIN', 'ń'), en, 'n4').correct).toBe(false);
    const lv = buildAnswerPolicy({ field: 'pinyin', answerKey: 'lǜ' });
    expect(evaluateWithPolicy(instance('ZH_TO_PINYIN', 'lǜ'), lv, 'lv4').correct).toBe(true);
  });

  it('pinyin: IGNORE only when explicitly chosen', () => {
    const ignore = buildAnswerPolicy({ field: 'pinyin', answerKey: 'nǐ hǎo', tone: 'IGNORE' });
    expect(evaluateWithPolicy(pinyin, ignore, 'ni hao').correct).toBe(true);
  });

  it('Vietnamese keeps diacritics', () => {
    const vi = instance('ZH_TO_VI', 'xin chào');
    const policy = buildAnswerPolicy({ field: 'meaning', answerKey: 'xin chào' });
    const typed = { ...vi, mode: 'ZH_TO_VI' as const };
    expect(evaluateWithPolicy(typed, policy, 'Xin Chào').correct).toBe(true);
    expect(evaluateWithPolicy(typed, policy, 'xin chao').correct).toBe(false);
  });

  it('traditional only when ACCEPT_TRADITIONAL and the item has it', () => {
    const q = instance('VI_TO_ZH', '学生');
    const only = buildAnswerPolicy({ field: 'simplified', answerKey: '学生', traditional: '學生' });
    expect(evaluateWithPolicy(q, only, '學生').correct).toBe(false);
    const both = buildAnswerPolicy({
      field: 'simplified',
      answerKey: '学生',
      traditional: '學生',
      script: 'ACCEPT_TRADITIONAL',
    });
    expect(both.accepted).toEqual(['學生']);
    expect(evaluateWithPolicy(q, both, '學生').correct).toBe(true);
    expect(evaluateWithPolicy(q, both, '学生').correct).toBe(true);
  });

  it('multiple accepted answers; validated and deduplicated at issue time', () => {
    const policy = buildAnswerPolicy({
      field: 'meaning',
      answerKey: 'cảm ơn',
      accepted: ['cám ơn', 'Cảm ơn', 'cám ơn'],
    });
    expect(policy.accepted).toEqual(['cám ơn']);
    expect(evaluateWithPolicy(instance('ZH_TO_VI', 'cảm ơn'), policy, 'cám ơn').correct).toBe(true);
    expect(() =>
      buildAnswerPolicy({
        field: 'meaning',
        answerKey: 'a',
        accepted: Array(11)
          .fill(0)
          .map((_, i) => `x${i}`),
      }),
    ).toThrow();
    expect(() =>
      buildAnswerPolicy({ field: 'meaning', answerKey: 'a', accepted: ['x'.repeat(201)] }),
    ).toThrow();
    expect(() => buildAnswerPolicy({ field: 'meaning', answerKey: 'a', accepted: 'x' })).toThrow();
  });

  it('punctuation NORMALIZE maps full-width and drops trailing marks', () => {
    const q = instance('VI_TO_ZH', '你好！');
    const strict = buildAnswerPolicy({ field: 'simplified', answerKey: '你好！' });
    expect(evaluateWithPolicy(q, strict, '你好').correct).toBe(false);
    const loose = buildAnswerPolicy({
      field: 'simplified',
      answerKey: '你好！',
      punctuation: 'NORMALIZE',
    });
    expect(evaluateWithPolicy(q, loose, '你好').correct).toBe(true);
  });

  it('no policy = legacy grading byte-for-byte; MCQ keeps option membership', () => {
    const q = instance('VI_TO_ZH', '你好');
    for (const answer of ['你好', ' 你好 ', '妳好', ''])
      expect(evaluateWithPolicy(q, null, answer)).toEqual(evaluateAnswer(q, answer));
    const mcq = instance('ZH_TO_VI', 'xin chào', 'MULTIPLE_CHOICE', ['xin chào', 'cảm ơn']);
    const policy = buildAnswerPolicy({ field: 'meaning', answerKey: 'xin chào' });
    expect(evaluateWithPolicy(mcq, policy, 'cảm ơn')).toEqual(evaluateAnswer(mcq, 'cảm ơn'));
    expect(() => evaluateWithPolicy(mcq, policy, 'other')).toThrow();
  });

  it('persisted policy round-trips; unknown shapes fail closed', () => {
    const policy = buildAnswerPolicy({ field: 'pinyin', answerKey: 'nǐ' });
    expect(parseAnswerPolicy(JSON.parse(JSON.stringify(policy)))).toEqual(policy);
    expect(parseAnswerPolicy(null)).toBeNull();
    expect(() => parseAnswerPolicy({ version: 2 })).toThrow();
  });
});

describe('accepted answers are scoped to one answer field (review fix)', () => {
  it('selects the list of the question field only; a flat list is ignored', () => {
    const keyed = { meaning: ['chào bạn'], simplified: ['妳好'] };
    expect(acceptedAnswersFor(keyed, 'simplified')).toEqual(['妳好']);
    expect(acceptedAnswersFor(keyed, 'meaning')).toEqual(['chào bạn']);
    expect(acceptedAnswersFor(keyed, 'pinyin')).toBeUndefined();
    expect(acceptedAnswersFor(['chào bạn'], 'simplified')).toBeUndefined();
    expect(acceptedAnswersFor(undefined, 'meaning')).toBeUndefined();
    expect(() => acceptedAnswersFor('chào', 'meaning')).toThrow();
  });

  it('a Vietnamese alternative never grades a Chinese-characters question', () => {
    const accepted = acceptedAnswersFor({ meaning: ['chào bạn'] }, 'simplified');
    const policy = buildAnswerPolicy({ field: 'simplified', answerKey: '你好', accepted });
    expect(policy.accepted).toEqual([]);
    expect(evaluateWithPolicy(instance('VI_TO_ZH', '你好'), policy, 'chào bạn').correct).toBe(
      false,
    );
  });
});
