/** HANNGU-01: where the static Hán ngữ page asks to return after sign-in. */
export const HAN_NGU_RETURN = 'clp.hanngu.return';

/** Same-origin path into the static Hán ngữ page only; anything else is rejected. */
export function isHanNguReturn(value: string | null): value is string {
  return value !== null && /^\/han-ngu\/(?:#\/(?:[\w-]+(?:\/[\w-]+)*)?)?$/.test(value);
}

/** Reads and always clears the stored return path, so it never leaks into a later sign-in. */
export function takeHanNguReturn(storage: Pick<Storage, 'getItem' | 'removeItem'>): string | null {
  try {
    const value = storage.getItem(HAN_NGU_RETURN);
    storage.removeItem(HAN_NGU_RETURN);
    return isHanNguReturn(value) ? value : null;
  } catch {
    return null;
  }
}
