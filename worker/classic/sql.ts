/** What the parts of the archive need of its storage. Small enough for tests to hand in a database of their own. */
export interface Sql {
  exec<T extends Record<string, ArrayBuffer | string | number | null>>(query: string, ...values: (string | number | null)[]): { toArray(): T[] };
}

/** An answer that says no, in words for the player. */
export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type Raw = Record<string, unknown>;
export const isRaw = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isInt = (x: unknown, low: number, high: number): x is number => Number.isInteger(x) && (x as number) >= low && (x as number) <= high;
export const unclear = () => new Refusal(400, 'Bu istek anlaşılmadı.');
