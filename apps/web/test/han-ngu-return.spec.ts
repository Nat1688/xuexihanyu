import { HAN_NGU_RETURN, isHanNguReturn, takeHanNguReturn } from '../src/home/han-ngu-return';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('HANNGU-01 sign-in return path', () => {
  it.each([
    '/han-ngu/',
    '/han-ngu/#/',
    '/han-ngu/#/q2/b6',
    '/han-ngu/#/q1/b3/learn',
    '/han-ngu/#/khau-ngu',
  ])('accepts %s', (value) => expect(isHanNguReturn(value)).toBe(true));

  it.each([
    null,
    '',
    '/',
    '//evil.example/han-ngu/',
    'https://evil.example/han-ngu/',
    '/han-ngu',
    '/han-ngu/x',
    '/han-ngu/#/../admin',
    '/han-ngu/#/q1/b1?x=1',
    '/han-ngu/#//evil',
    '/han-ngu/#/q1\b1',
    'javascript:alert(1)',
  ])('rejects %p', (value) => expect(isHanNguReturn(value)).toBe(false));

  it('always clears the stored value, valid or not', () => {
    const ok = memory({ [HAN_NGU_RETURN]: '/han-ngu/#/q1/b1' });
    expect(takeHanNguReturn(ok)).toBe('/han-ngu/#/q1/b1');
    expect(ok.data.has(HAN_NGU_RETURN)).toBe(false);
    const bad = memory({ [HAN_NGU_RETURN]: '//evil.example' });
    expect(takeHanNguReturn(bad)).toBeNull();
    expect(bad.data.has(HAN_NGU_RETURN)).toBe(false);
    expect(takeHanNguReturn(memory())).toBeNull();
  });

  it('treats unavailable storage as no return', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {},
    };
    expect(takeHanNguReturn(broken)).toBeNull();
  });
});
