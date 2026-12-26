import {signal} from '@preact/signals';
import {
  CategoryMiracles, changeCp, changeHp, changeMp, findVisibleStatusEffect, isVisibleStatusEffect, slotModel,
  state, TeamSolo,
  type Curse, type Guardian, type ItemDefinition, type ItemSlot, type PlayerStatus, type StatValues, type Team,
} from '../platform';

/** Whether a prophet is behind fog, and the moments in between. */
export type Fog = 'clear' | 'closing' | 'closed' | 'opening';

/** One prophet as this player sees them right now. Events change the values one after another. */
export class Fighter {
  readonly id: number;
  readonly userId: string | null;
  readonly name: string;
  readonly team: Team;
  /** In a duel the other prophet stays unknown behind this name until the ratings are shown. */
  readonly alias: string | null;
  /** A person whose place a bot has taken. */
  readonly isBot = signal(false);
  readonly stats = signal<StatValues>({hp: state.rules.startingHp, mp: state.rules.startingMp, cp: state.rules.startingCp});
  readonly dead = signal(false);
  readonly curses = signal<readonly Curse[]>([]);
  readonly guardian = signal<Guardian | null>(null);
  readonly confusion = signal(0);
  readonly usedMiracles = signal<readonly ItemDefinition[]>([]);
  readonly fog = signal<Fog>('clear');
  readonly rating = signal<{rating: number; gain: number} | null>(null);
  /** Coming into a battle that is going on. */
  readonly isJoining = signal(false);

  constructor(player: PlayerStatus, showsAlias: boolean) {
    this.id = player.id;
    this.userId = player.userId;
    this.name = player.name;
    this.team = player.team;
    this.alias = showsAlias ? player.alias : null;
  }

  get shownName(): string { return this.alias ?? this.name; }
  get isHidden(): boolean { return this.fog.value !== 'clear'; }

  isEnemyOf(other: Fighter): boolean {
    return this.team === TeamSolo && this !== other || this.team !== other.team;
  }
  /** Takes over everything a snapshot says, for example after a reload. */
  load(player: PlayerStatus): void {
    this.curses.value = [];
    this.stats.value = {hp: player.hp, mp: player.mp, cp: player.cp};
    for (const curse of player.curses.values()) this.addCurse(curse);
    this.guardian.value = player.guardian;
    this.confusion.value = Math.max(0, player.confusionCount);
    this.usedMiracles.value = sortById(player.items.filter(slot => slot.used).map(slotModel));
    if (player.dead) this.die();
  }

  setHp(hp: number): void { this.stats.value = {...this.stats.value, hp}; }
  setMp(mp: number): void { this.stats.value = {...this.stats.value, mp}; }
  changeHp(amount: number): void {
    const {hp, ...rest} = this.stats.value;
    this.stats.value = {...rest, ...changeHp(hp, amount, state.rules)};
  }
  changeMp(amount: number): void {
    const {hp, mp, cp} = this.stats.value;
    this.stats.value = {cp, ...changeMp(hp, mp, amount, state.rules)};
  }
  changeCp(amount: number): void {
    const {hp, mp, cp} = this.stats.value;
    this.stats.value = {...changeCp(hp, mp, cp, amount, state.rules)};
  }

  has(curse: Curse): boolean { return this.curses.value.includes(curse); }
  /** The stage of the disease, of which there is only one at a time. */
  get disease(): Curse | null { return findVisibleStatusEffect(this.curses.value, state.rules.diseases); }
  addCurse(curse: Curse): void {
    const kept = isVisibleStatusEffect(curse, state.rules.diseases) ? this.curses.value.filter(other => other !== this.disease) : this.curses.value;
    if (!kept.includes(curse)) this.curses.value = [...kept, curse];
  }
  removeCurse(curse: Curse): void { this.curses.value = this.curses.value.filter(other => other !== curse); }

  addUsedMiracles(slots: readonly ItemSlot[]): void {
    const added = slots.filter(slot => !slot.used).map(slotModel).filter(model => model.category === CategoryMiracles);
    if (added.length) this.usedMiracles.value = sortById([...this.usedMiracles.value, ...added]);
  }
  removeUsedMiracles(slots: readonly ItemSlot[]): void {
    const kept = [...this.usedMiracles.value];
    for (const slot of slots) if (slot.used) {
      const index = kept.indexOf(slotModel(slot));
      if (index >= 0) kept.splice(index, 1);
    }
    this.usedMiracles.value = kept;
  }
  die(): void {
    this.dead.value = true;
    this.confusion.value = 0;
  }
}

const sortById = (models: ItemDefinition[]) => models.sort((a, b) => a.id - b.id);

/** Everyone in the battle, in the order of the room. Mods can let others join later. */
export class Fighters {
  private readonly list = signal<readonly Fighter[]>([]);

  constructor(players: readonly PlayerStatus[], private readonly userId: string | null) {
    const isPlaying = players.some(player => player.userId === userId);
    this.list.value = players.map(player => new Fighter(player, isPlaying && player.userId !== userId));
  }
  get all(): readonly Fighter[] { return this.list.value; }
  /** The player's own prophet. Null for someone who only watches. */
  get self(): Fighter | null { return this.all.find(fighter => fighter.userId === this.userId) ?? null; }
  find(id: number): Fighter | undefined { return this.all.find(fighter => fighter.id === id); }
  get(id: number): Fighter {
    const fighter = this.find(id);
    if (!fighter) throw new Error(`No prophet ${id}`);
    return fighter;
  }
  add(player: PlayerStatus): Fighter {
    const fighter = new Fighter(player, this.self !== null && player.userId !== this.userId);
    fighter.isBot.value = player.isBot;
    fighter.load(player);
    this.list.value = [...this.all, fighter];
    return fighter;
  }
  remove(id: number): void { this.list.value = this.all.filter(fighter => fighter.id !== id); }
  get alive(): Fighter[] { return this.all.filter(fighter => !fighter.dead.value); }
  enemiesOf(fighter: Fighter): Fighter[] { return this.alive.filter(other => other.isEnemyOf(fighter)); }
  /** Dead members of a winning team win too. */
  get winners(): Fighter[] {
    const [survivor] = this.alive;
    return !survivor ? [] : survivor.team === TeamSolo ? [survivor] : this.all.filter(fighter => fighter.team === survivor.team);
  }
}
