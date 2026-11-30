/**
 * Per-question answer policy (M7; research `independent-review-response/08` Part C).
 *
 * A policy is VALIDATED and SNAPSHOTTED into the question when it is issued
 * (`exercise_sessions.answer_policy`), so later edits to an item never change how
 * an issued question is graded, and regrading from the snapshot is reproducible.
 * A question without a policy (every CP-05 / M4 question) is graded exactly as
 * before by {@link evaluateAnswer}.
 *
 * Rules (approved):
 *   - pinyin: tone-sensitive by default (STRICT); numeric input (`ni3 hao3`,
 *     `lv4`) is converted to tone marks BEFORE comparing; tone 5/0 = neutral;
 *     IGNORE only when explicitly chosen.
 *   - simplified: never folded; traditional is accepted ONLY when the policy is
 *     ACCEPT_TRADITIONAL and the item's own traditional form was snapshotted
 *     into `accepted` (no automatic conversion tables).
 *   - meaning (Vietnamese): lowercase, diacritics preserved, no fuzzy matching.
 *   - punctuation: STRICT, or NORMALIZE (full-width → half-width, then drop
 *     trailing punctuation).
 *   - `accepted`: up to 10 extra answers, each ≤ 200 chars, NFC, deduplicated.
 */
import { ContentValidationError } from '../../content/domain/content-errors';
import { evaluateAnswer, type EvaluationResult } from './evaluation';
import { type ExerciseInstance } from './exercise-definition';
import { answerFieldOf } from './exercise-mode';
import { normalizeForField } from './normalization';

export const ANSWER_POLICY_VERSION = 1;
export const ACCEPTED_MAX = 10;
export const ACCEPTED_MAX_LENGTH = 200;

export type PolicyField = 'simplified' | 'pinyin' | 'meaning';

export interface AnswerPolicy {
  readonly version: 1;
  readonly field: PolicyField;
  readonly tone: 'STRICT' | 'IGNORE';
  readonly pinyinInput: readonly ('MARKS' | 'NUMERIC')[];
  readonly accepted: readonly string[];
  readonly script: 'SIMPLIFIED_ONLY' | 'ACCEPT_TRADITIONAL';
  readonly punctuation: 'STRICT' | 'NORMALIZE';
  readonly weight: number;
}

export interface AnswerPolicyInput {
  readonly field: PolicyField;
  readonly answerKey: string;
  /** Extra accepted answers for this field (see {@link acceptedAnswersFor}). */
  readonly accepted?: unknown;
  /** The item's own traditional form (used only with ACCEPT_TRADITIONAL). */
  readonly traditional?: string | null;
  readonly script?: 'SIMPLIFIED_ONLY' | 'ACCEPT_TRADITIONAL';
  readonly tone?: 'STRICT' | 'IGNORE';
  readonly punctuation?: 'STRICT' | 'NORMALIZE';
  readonly weight?: number;
}

/**
 * Select the extra accepted answers that belong to ONE answer field.
 *
 * `learning_items.reference.acceptedAnswers` must be keyed by field, e.g.
 * `{ "meaning": ["xin chào"], "simplified": ["妳好"] }`. A flat list does not say
 * which field it belongs to (a Vietnamese meaning would otherwise be accepted as
 * the answer to a Chinese-characters question), so it is ignored: fail closed to
 * the answer key alone.
 */
export function acceptedAnswersFor(raw: unknown, field: PolicyField): unknown {
  if (raw === null || raw === undefined || Array.isArray(raw)) return undefined;
  if (typeof raw !== 'object')
    throw new ContentValidationError('acceptedAnswers', 'must be keyed by answer field');
  return (raw as Record<string, unknown>)[field];
}

const TONE_MARKS: Readonly<Record<string, readonly string[]>> = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

/** Combining macron, acute, caron, grave (tones 1–4). */
const NASAL_TONE_MARKS: readonly string[] = ['\u0304', '\u0301', '\u030C', '\u0300'];

/** Place a tone mark on one numeric syllable (`hao3` → `hǎo`, `lv4` → `lǜ`). */
function markSyllable(syllable: string): string {
  const match = /^([a-zü:]+?)([0-5])$/iu.exec(syllable);
  if (!match) return syllable;
  const letters = match[1].replace(/u:/giu, 'ü').replace(/v/giu, 'ü');
  const tone = Number(match[2]);
  if (tone === 0 || tone === 5) return letters;
  const lower = letters.toLowerCase();
  let index = -1;
  if (lower.includes('a')) index = lower.indexOf('a');
  else if (lower.includes('e')) index = lower.indexOf('e');
  else if (lower.includes('ou')) index = lower.indexOf('o');
  else {
    for (let i = lower.length - 1; i >= 0; i -= 1) {
      if ('aeiouü'.includes(lower[i])) {
        index = i;
        break;
      }
    }
  }
  if (index < 0) {
    // Syllabic nasals (n, ng, m, hm, hng: `n2` → `ń`, `m4` → `m̀`) carry the mark
    // on the nasal itself; NFC composes it where a precomposed letter exists.
    const nasal = /^h?(m|ng?)$/iu.exec(letters);
    if (!nasal) return letters;
    const at = letters.length - nasal[1].length;
    return (
      letters.slice(0, at + 1) +
      NASAL_TONE_MARKS[tone - 1] +
      letters.slice(at + 1)
    ).normalize('NFC');
  }
  const vowel = lower[index];
  const marked = TONE_MARKS[vowel]?.[tone - 1];
  if (!marked) return letters;
  return letters.slice(0, index) + marked + letters.slice(index + 1);
}

/** Convert numeric pinyin to tone marks; already-marked syllables are kept. */
export function numericPinyinToMarked(value: string): string {
  return value
    .normalize('NFC')
    .split(/(\s+)/u)
    .map((part) => (/\s/u.test(part) ? part : part.replace(/[a-zü:]+[0-5]/giu, markSyllable)))
    .join('')
    .normalize('NFC');
}

const FULL_TO_HALF: Readonly<Record<string, string>> = {
  '，': ',',
  '。': '.',
  '！': '!',
  '？': '?',
  '：': ':',
  '；': ';',
};

function normalizePunctuation(value: string): string {
  let out = '';
  for (const ch of value) out += FULL_TO_HALF[ch] ?? ch;
  return out.replace(/[,.!?:;]+$/u, '').trim();
}

/** Validate and snapshot a policy at issue time (fails closed on bad input). */
export function buildAnswerPolicy(input: AnswerPolicyInput): AnswerPolicy {
  const raw = input.accepted ?? [];
  if (!Array.isArray(raw)) throw new ContentValidationError('acceptedAnswers', 'must be a list');
  const candidates = raw.map((value) => {
    if (typeof value !== 'string' || value.trim() === '' || [...value].length > ACCEPTED_MAX_LENGTH)
      throw new ContentValidationError('acceptedAnswers', 'contains an invalid answer');
    return value.normalize('NFC').trim();
  });
  const script = input.script ?? 'SIMPLIFIED_ONLY';
  if (
    input.field === 'simplified' &&
    script === 'ACCEPT_TRADITIONAL' &&
    typeof input.traditional === 'string' &&
    input.traditional.trim()
  ) {
    candidates.push(input.traditional.normalize('NFC').trim());
  }
  const keyNorm = normalizeForField(input.field, input.answerKey);
  const seen = new Set<string>([keyNorm]);
  const accepted: string[] = [];
  for (const value of candidates) {
    const norm = normalizeForField(input.field, value);
    if (seen.has(norm)) continue;
    seen.add(norm);
    accepted.push(value);
  }
  if (accepted.length > ACCEPTED_MAX)
    throw new ContentValidationError('acceptedAnswers', 'has too many answers');
  const weight = input.weight ?? 1;
  if (!Number.isInteger(weight) || weight < 1 || weight > 10)
    throw new ContentValidationError('weight', 'is invalid');
  return Object.freeze({
    version: 1,
    field: input.field,
    tone: input.tone ?? 'STRICT',
    pinyinInput: Object.freeze(['MARKS', 'NUMERIC'] as const),
    accepted: Object.freeze(accepted),
    script,
    punctuation: input.punctuation ?? 'STRICT',
    weight,
  });
}

/** Defensive parse of a persisted policy; unknown shapes fail closed. */
export function parseAnswerPolicy(value: unknown): AnswerPolicy | null {
  if (value === null || value === undefined) return null;
  const v = value as Partial<AnswerPolicy>;
  if (
    v.version !== 1 ||
    !['simplified', 'pinyin', 'meaning'].includes(String(v.field)) ||
    !Array.isArray(v.accepted) ||
    !Array.isArray(v.pinyinInput) ||
    !['STRICT', 'IGNORE'].includes(String(v.tone)) ||
    !['SIMPLIFIED_ONLY', 'ACCEPT_TRADITIONAL'].includes(String(v.script)) ||
    !['STRICT', 'NORMALIZE'].includes(String(v.punctuation)) ||
    typeof v.weight !== 'number'
  )
    throw new Error('invalid answer policy');
  return v as AnswerPolicy;
}

function canonical(policy: AnswerPolicy, value: string): string {
  let text = value.normalize('NFC');
  if (policy.field === 'pinyin' && policy.pinyinInput.includes('NUMERIC'))
    text = numericPinyinToMarked(text);
  let norm = normalizeForField(policy.field, text, {
    tonePolicy: policy.tone === 'IGNORE' ? 'TONE_INSENSITIVE' : 'TONE_STRICT',
  });
  if (policy.punctuation === 'NORMALIZE') norm = normalizePunctuation(norm);
  return norm;
}

/**
 * Grade a submission. Without a policy this IS {@link evaluateAnswer}. With a
 * policy, TYPING answers match the key or any accepted answer under the field
 * rules; MULTIPLE_CHOICE keeps option-membership grading.
 */
export function evaluateWithPolicy(
  instance: ExerciseInstance,
  policy: AnswerPolicy | null,
  submitted: unknown,
): EvaluationResult {
  if (!policy || instance.format === 'MULTIPLE_CHOICE') return evaluateAnswer(instance, submitted);
  if (typeof submitted !== 'string') throw new ContentValidationError('answer', 'must be a string');
  if (policy.field !== answerFieldOf(instance.mode))
    throw new ContentValidationError('answerPolicy', 'does not match the question');
  const received = canonical(policy, submitted);
  const expected = canonical(policy, instance.answer);
  const correct =
    received.length > 0 &&
    [instance.answer, ...policy.accepted].some(
      (candidate) => canonical(policy, candidate) === received,
    );
  return {
    correct,
    expected,
    received: normalizeForField(policy.field, submitted),
    feedback: correct ? 'CORRECT' : 'INCORRECT',
  };
}
