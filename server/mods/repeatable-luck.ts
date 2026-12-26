import { createHash } from 'node:crypto';
import { Random } from '../random.ts';
import type { Game } from '../types.ts';

export interface Luck { seed: number; counts: Record<string, number> }

/**
 * Luck that can happen twice. Each number only depends on a seed, on what is drawn, for whom,
 * and on how often that was drawn before. The seed is a secret of the mod in the game.
 */
export class RepeatableLuck extends Random {
  /** With `isShared`, the first card is the same for everybody, the second one too, and so on. */
  constructor(private readonly game: Game, private readonly mod: string, protected readonly usual: Random, private readonly isShared = false) { super(); }

  override value(label: string): number {
    const { game, mod } = this, [kind, player = game.attackTurnPlayerId] = label.split(':');
    // What bots decide is not luck.
    if (kind.startsWith('bot')) return this.usual.value(label);
    const { seed, counts } = ((game.secrets ??= {})[mod] ??= { seed: this.usual.value(mod), counts: {} }) as Luck;
    const key = `${kind}:${player}`, count = counts[key] = (counts[key] ?? 0) + 1;
    return createHash('sha256').update(`${seed}:${this.isShared ? kind : key}:${count}`).digest().readUInt32BE() / 2 ** 32;
  }
}
