import type { FaceId } from '@shared';
import type { Kv } from './chat';

/** Who has chosen which character, by player id. The lobby owns the list. */
export type FaceList = Record<string, FaceId>;

/**
 * A room's own copy: the lobby sends a new one whenever somebody changes, and a room asks for it whenever somebody comes in.
 * Kept in storage because rooms sleep, written only when it has changed.
 */
export class Faces {
  private list: FaceList;
  private readonly kv: Kv;

  constructor(kv: Kv) {
    this.kv = kv;
    this.list = kv.get<FaceList>('faces') ?? {};
  }

  of(player: string): FaceId | null {
    return this.list[player] ?? null;
  }

  /** Whether anything is different now. */
  take(list: FaceList): boolean {
    const text = (x: FaceList) => JSON.stringify(Object.entries(x).sort());
    if (text(list) === text(this.list)) return false;
    this.list = list;
    this.kv.put('faces', list);
    return true;
  }
}
