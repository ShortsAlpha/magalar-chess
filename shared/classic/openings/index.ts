import { Pos, sq } from '../pos';
import type { PieceType } from '../types';
import { NAMES, TREE } from './table';

/** Which positions are known theory, and what they are called. Loaded on demand: it is the largest file of the review. */
export interface Book {
  has(key: string): boolean;
  /** The name given to exactly this position. */
  name(key: string): { eco: string; name: string } | null;
}

let book: Book | null = null;
export function openBook(): Book {
  if (book) return book;
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const code = Object.fromEntries([...DIGITS].map((c, i) => [c, i])) as Record<string, number>;
  const names = NAMES.split('|');
  const known = new Map<string, number>([[Pos.from('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').key(), -1]]);
  const path = [Pos.from('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')];
  let named = 0;
  for (let i = 0; i < TREE.length;) {
    if (TREE[i] === ')') { path.pop(); i++; continue; }
    const from = code[TREE[i]!]!, to = code[TREE[i + 1]!]!;
    i += 2;
    let promo = '';
    if (TREE[i] === '=') { promo = TREE[i + 1] as PieceType; i += 2; }
    const pos = path.at(-1)!;
    const next = pos.play(pos.move(sq(from) + sq(to) + promo)!);
    path.push(next);
    const key = next.key();
    if (TREE[i] === '!') { known.set(key, named++); i++; } else if (!known.has(key)) known.set(key, -1);
  }
  book = {
    has: (key) => known.has(key),
    name: (key) => {
      const n = known.get(key) ?? -1;
      return n < 0 ? null : { eco: names[n]!.slice(0, 3), name: names[n]!.slice(3) };
    },
  };
  return book;
}
