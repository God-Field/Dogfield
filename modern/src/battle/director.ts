import {
  asMap, calculateMpCost, CategoryArmor, CategoryDevils, CategoryMiracles, CurseDarkcloud, CurseDream, CurseFlash,
  CurseFog, decodePlayerStatus, isInteger, itemModel, playSound, slotModel, sounds, state, type BattleEvent, type ItemDefinition, type ItemSlot, type PlayerStatus,
} from '../platform';
import {playEvent} from '../mods/registry';
import type {Battle} from './battle';
import type {CardFace} from './board';
import type {Fighter} from './fighters';
import {attackPanel, defensePanel} from './panels';
import {LEFT, RIGHT, type Side} from './sides';
import {ms} from './timing';

/** Acts whose cards stay hidden while the prophet is behind fog. */
const quietActs = new Set(['exchange', 'boostHP', 'boostMP', 'boostCP', 'removeMildCurses', 'removeAllCurses', 'setGuardian']);
/** Attacks that pick their victim themselves, so that fog on the attacker hides nothing. */
const undirectedActs = new Set(['attackSomebody', 'danger']);

const devilSounds: Record<string, (amount: number) => [sound: string, duration: number]> = {
  dealDamage: amount => amount === 10 ? [sounds.devilToDealDamage1, 750]
    : amount === 20 ? [sounds.devilToDealDamage2, 1000] : [sounds.devilToDealDamage3, 1250],
  removeSomething: () => [sounds.devilToRemoveSomething, ms.display],
  boostSomething: () => [sounds.devilToBoostSomething, ms.display],
};

const isDream = (slot: ItemSlot) => slot.fakeModelId !== 0;
const faceOf = (slot: ItemSlot, details: Partial<CardFace> = {}): CardFace => ({model: slotModel(slot), disguised: isDream(slot), ...details});

/**
 * Plays the events of a battle: what happens in which order, how long each step
 * takes and which sound it makes. Nothing here knows how a battle is drawn.
 */
export class Director {
  constructor(private readonly battle: Battle) {}

  /** One entry for every event the server can send. */
  private readonly acts: Record<string, (event: BattleEvent) => Promise<void> | void> = {
    startGame: event => this.start(event),
    gift: event => this.gift(event),
    useDevilItem: event => this.useDevil(event),
    advanceGF: event => this.nextTurn(event),
    attackByGuardian: event => this.attackByGuardian(event),
    useAttackItems: event => this.attack(event),
    pray: event => this.pray(event),
    discard: () => this.discard(false),
    sacrifice: () => this.discard(true),
    phenomenon: event => this.phenomenon(event),
    useDefenseItems: event => this.defend(event),
    nextAttack: event => this.nextAttack(event),
    setTargetPlayer: event => this.target(event),
    hit: event => this.hit(event),
    miss: event => { this.board.aimAt(this.fighter(event)); return this.effects.outcome('miss'); },
    danger: () => this.wait(ms.message),
    attractDanger: event => this.attractDanger(event),
    bounce: event => this.bounce(event),
    reflect: () => this.reflect(),
    block: () => this.effects.word('block', this.side),
    safe: () => { if (!this.board.isAttackHidden) return this.effects.word('safe', this.side); },
    exchange: event => this.exchange(event),
    sell: event => this.sell(event),
    buy: event => this.offer(event),
    canNotBuy: event => this.cannotBuy(event),
    setBought: event => this.answerOffer(event),
    addItem: event => this.addItem(event),
    dealDamage: event => this.damage(event),
    dealDarkDamage: () => this.darkDamage(),
    boostHP: event => this.boost(event, 'hp'),
    setHPOfEverybody: event => this.alive.forEach(fighter => fighter.setHp(event.hp)),
    boostMP: event => this.boost(event, 'mp'),
    boostCP: event => this.boostCp(event),
    boostCPOfEverybody: event => this.boostEverybodysCp(event),
    collectCPOfEverybody: event => this.collectCp(event),
    takeCP: event => this.takeCp(event),
    addCurse: event => this.addCurse(event),
    setCurseOfEverybody: event => this.curseEverybody(event),
    disease: event => this.disease(event),
    upgradeDisease: event => this.worsenDisease(event),
    upgradeHeaven: event => this.beside(this.fighter(event), side => this.effects.heaven(event.natural, side, event.curse)),
    removeCurses: event => this.removeCurses(event),
    confuseEverybody: () => this.alive.forEach(fighter => { fighter.confusion.value += state.rules.confusionTurns; }),
    setGuardian: event => this.setGuardian(event),
    setGuardianOfEverybody: event => this.alive.forEach((fighter, index) => { fighter.guardian.value = event.guardians[index]; }),
    removeGuardian: event => this.removeGuardian(event),
    removeItems: event => this.removeItems(event),
    removeUsedMiracles: event => this.removeItems(event, true),
    removeSomething: event => this.removeSomething(event),
    redraw: () => this.effects.redraw(this.side),
    replaceItems: event => this.replaceItems(event),
    selfCurse: event => { playSound(sounds.selfCurse); return this.board.cardsOn(this.side)[event.index].pulse(); },
    counterAttack: event => { playSound(sounds.counterAttack); return this.board.cardsOn(this.side)[event.index].pulse(); },
    revive: event => this.revive(event),
    die: event => this.die(event),
    attackDyingly: event => this.attackDyingly(event),
    endGame: () => this.endGame(),
    syncPlayer: event => this.sync(event),
    join: event => this.join(event),
    leave: event => this.battle.fighters.remove(event.playerId),
  };

  async play(event: BattleEvent): Promise<void> {
    const run = () => playEvent(event, this.battle, async () => this.acts[event.action]?.(event));
    // Mods can name the prophet that an event is about.
    const shown = event.data.get('shownPlayerId');
    await (isInteger(shown) ? this.showing(this.battle.fighters.get(shown), run) : run());
  }

  // Short names for what most events talk about.
  private get board() { return this.battle.board; }
  private get hand() { return this.battle.hand; }
  private get effects() { return this.battle.effects; }
  private get self() { return this.battle.self; }
  private get alive() { return this.battle.fighters.alive; }
  /** The side of the affected prophet, and that prophet. */
  private get side(): Side { return this.board.affectedSide; }
  private get affected(): Fighter { return this.board.fighterOn(this.side)!; }
  private get attacker(): Fighter { return this.board.fighterOn(this.board.attackSide)!; }
  private get isAlone(): boolean { return this.board.fighterOn(this.board.targetSide) === null; }
  private wait(duration: number) { return this.battle.clock.wait(duration); }
  private fighter({playerId}: BattleEvent): Fighter { return playerId === 0 ? this.affected : this.battle.fighters.get(playerId); }
  /** Runs an effect on the side of a prophet. Mods also affect prophets who are not on the board. */
  private async beside(fighter: Fighter, run: (side: Side) => unknown): Promise<void> {
    const side = this.board.sideOf(fighter);
    await (side === null ? this.showing(fighter, () => run(this.board.targetSide)) : run(side));
  }
  /** Makes somebody the affected prophet for a moment, in the place of the target. An attack that waits for an answer returns afterwards. */
  private async showing(fighter: Fighter, run: () => unknown): Promise<void> {
    const {board} = this, side = board.targetSide;
    const shown = fighter === board.fighterOn(board.attackSide) ? null : fighter;
    if (shown === board.fighterOn(side)) return void await run();
    const restore = board.remember();
    board.setBadge(side, shown);
    await run();
    restore();
  }

  // The course of a battle

  private async start({data}: BattleEvent): Promise<void> {
    await this.wait(ms.normal);
    playSound(sounds.startGame);
    this.battle.doomCount.value = 0;
    this.board.banner.value = 'opening';
    // Sent only when a mod changes the usual start.
    const players = data.get('players'), itemCount = data.get('itemCount');
    for (const player of Array.isArray(players) ? players.map(asMap).map(decodePlayerStatus) : []) this.battle.fighters.find(player.id)?.load(player);
    if (this.self) this.hand.prepare(isInteger(itemCount) ? itemCount : undefined);
    this.battle.hasStarted.value = true;
    await this.wait(ms.display);
  }
  private async gift(event: BattleEvent): Promise<void> {
    if (this.fighter(event) !== this.self) return;
    const slot = event.item!;
    await this.hand.receive(slot, () => playSound(sounds.gift));
    if (!this.hand.hasEmptyPlace && slotModel(slot).category !== CategoryDevils) this.hand.arrange();
  }
  private async useDevil(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event), slot = event.item!, model = slotModel(slot);
    this.board.clear();
    await this.wait(ms.normal);
    const [sound, duration] = devilSounds[model.ability]?.(model.abilityValue) ?? [null, 0];
    if (sound) playSound(sound);
    this.board.setBadge(RIGHT, fighter);
    this.board.addCard(RIGHT, {model});
    if (fighter === this.self) this.hand.find(slot.id).isChosen.value = true;
    await this.wait(duration);
    if (fighter === this.self) this.hand.settle(slot.id);
  }
  private async nextTurn(event: BattleEvent): Promise<void> {
    const {board, battle} = this, {doomCount, doomLimit} = battle;
    board.clear();
    if (doomLimit === 1 && doomCount.value === 0) await battle.darken(ms.normal);
    else await this.wait(ms.normal);
    doomCount.value++;
    if (doomCount.value === doomLimit && doomLimit !== 1) {
      playSound(sounds.tiebreak);
      board.banner.value = 'apocalypse';
      await battle.darken(ms.message);
      await this.wait(ms.normal);
      board.clear();
      await this.wait(ms.normal);
    }
    const fighter = this.battle.fighters.get(event.playerId);
    board.setBadge(board.attackSide, fighter);
    if (fighter.confusion.value > 0) return this.effects.confusion();
    if (fighter !== this.self) playSound(sounds.turnPlayer);
    if (fighter.isBot.value) await this.wait(ms.normal);
  }
  private async endGame(): Promise<void> {
    this.board.clear();
    for (const fighter of this.alive) fighter.confusion.value = 0;
    if (this.battle.fog.value === 'on') await this.battle.fadeFog(false);
    else await this.wait(ms.normal);
    playSound(this.alive.length ? sounds.winGame : sounds.drawGame);
    this.battle.end();
  }

  // Attacking

  private async attack({items: slots}: BattleEvent): Promise<void> {
    const {board, hand} = this, side = board.attackSide, fighter = this.attacker;
    const isConfusedSelf = fighter === this.self && fighter.confusion.value > 0;
    if (!slots.length) {
      playSound(sounds.useNoItems);
      board.setPanel(side, attackPanel([]));
      await this.wait(ms.normal);
      if (isConfusedSelf) hand.add();
    } else {
      const first = itemModel(slots[0].modelId);
      const isHidden = fighter.isHidden && first.category !== CategoryMiracles && quietActs.has(first.ability);
      const models: ItemDefinition[] = [];
      for (const slot of slots) {
        playSound(sounds.selectItem);
        models.push(slotModel(slot));
        board.addCard(side, faceOf(slot), isHidden);
        board.setPanel(side, attackPanel(models));
        if (!isHidden && isConfusedSelf) hand.find(slot.id).isChosen.value = true;
        if (isDream(slot)) {
          await this.wakeCard(side, slot);
          models[models.length - 1] = itemModel(slot.modelId);
          board.setPanel(side, attackPanel(models));
        }
        await this.wait(ms.normal);
      }
      if (isHidden) await this.wait(ms.normal);
      fighter.changeMp(-calculateMpCost(models));
      const [{ability}] = models;
      if (ability === 'discard' || ability === 'sacrifice') fighter.removeUsedMiracles(slots);
      else if (ability !== 'sell') fighter.addUsedMiracles(slots);
      if (ability === 'atkBy2xMP') await this.spendAllMp(models);
      if (isConfusedSelf) {
        hand.trade.value = null;
        hand.settle(slots[0].id);
        hand.arrange();
      }
    }
    if (fighter.confusion.value > 0) fighter.confusion.value--;
  }
  private async attackByGuardian({attack}: BattleEvent): Promise<void> {
    const {board} = this, {playerId, itemModelIds, guardian} = attack!;
    board.clear();
    await this.wait(ms.normal);
    const side = board.attackSide, fighter = this.battle.fighters.get(playerId);
    board.setBadge(side, fighter);
    await this.effects.guardian('attacks', guardian!, LEFT);
    board.guardian.value = fighter.guardian.value;
    board.keepRoomForGuardian(side, itemModelIds.length);
    const models: ItemDefinition[] = [];
    for (const id of itemModelIds) {
      playSound(sounds.selectItem);
      models.push(itemModel(id));
      board.addCard(side, {model: itemModel(id)});
      board.setPanel(side, attackPanel(models));
      await this.wait(ms.normal);
    }
    if (models[0].ability === 'atkBy2xMP') await this.spendAllMp(models);
  }
  private async attackDyingly({attack, item}: BattleEvent): Promise<void> {
    const {board, hand} = this, {playerId, attack: damage, hitRate} = attack!, slot = item!;
    board.clear();
    await this.wait(ms.normal);
    playSound(sounds.attackDyingly);
    const side = board.attackSide, fighter = this.battle.fighters.get(playerId);
    const isWrong = isDream(slot) && slot.modelId !== slot.fakeModelId;
    const shown = isWrong ? {damage: 0, hitRate: 0} : {damage, hitRate};
    board.setBadge(side, fighter);
    board.addCard(side, faceOf(slot, shown));
    board.setPanel(side, attackPanel([slotModel(slot)], {attack: shown.damage, hitRate: shown.hitRate}));
    if (fighter === this.self) hand.find(slot.id).isChosen.value = true;
    await this.wait(ms.display);
    if (isDream(slot)) {
      await this.wakeCard(side, slot, {damage, hitRate});
      board.setPanel(side, attackPanel([itemModel(slot.modelId)], {attack: damage, hitRate}));
    }
    if (fighter === this.self) {
      hand.settle();
      hand.arrange();
    } else if (this.self?.dead.value) hand.arrange();
    await this.wait(ms.normal);
  }
  private async spendAllMp(models: readonly ItemDefinition[]): Promise<void> {
    const {board, attacker} = this, side = board.attackSide, attack = state.rules.mpAttackMultiplier * attacker.stats.value.mp;
    await this.wait(ms.normal);
    playSound(sounds.atkBy2xMp);
    await board.cardsOn(side).find(card => card.model)!.showDamage(attack);
    board.setPanel(side, attackPanel(models, {attack}));
    await this.wait(ms.normal);
    attacker.setMp(0);
  }
  private async pray({overflowItem}: BattleEvent): Promise<void> {
    await this.effects.word('pray', LEFT);
    await this.loseOverflow(LEFT, overflowItem, true);
  }
  private async discard(isOffering: boolean): Promise<void> {
    const {board} = this, side = board.attackSide;
    await this.wait(ms.normal);
    await this.removeRest(side, isOffering);
  }
  private async phenomenon({itemModelId}: BattleEvent): Promise<void> {
    const {board} = this, side = board.attackSide, model = itemModel(itemModelId);
    await this.wait(ms.message);
    playSound(sounds.phenomenon);
    if (board.guardian.value) board.setCards(side, board.cardsOn(side).slice(1));
    board.addCard(side, {model});
    board.setPanel(side, attackPanel(board.modelsOn(side)));
    await this.wait(ms.message);
  }
  private nextAttack({attack}: BattleEvent): Promise<void> {
    this.board.load(attack!, this.battle.fighters.get(attack!.playerId));
    return this.wait(ms.normal);
  }
  private async target(event: BattleEvent): Promise<void> {
    const {board, attacker} = this, fighter = this.fighter(event);
    board.aimAt(fighter);
    if (!this.isAlone) for (const card of board.cardsOn(board.attackSide)) await card.uncover();
    const models = board.modelsOn(board.attackSide);
    const isGuess = !attacker.isHidden && attacker.has(CurseFog) && !board.guardian.value && fighter.isEnemyOf(attacker)
      && this.battle.fighters.enemiesOf(attacker).length >= 2 && models[0].category !== CategoryArmor
      && !undirectedActs.has(models[0].ability) && !models.some(({ability}) => ability === 'attackEveryEnemy');
    if (isGuess) {
      playSound(sounds.fog);
      await board.uncoverBadge(this.side);
    } else this.announceTarget(fighter);
    if (this.isAlone) await this.wait(ms.normal);
    else await this.waitForDefense(fighter);
  }
  /** A target who is asked to defend hears the sound of their own turn instead. */
  private announceTarget(fighter: Fighter): void {
    if (this.isAlone || fighter.dead.value || fighter !== this.self) playSound(sounds.targetPlayer);
  }
  private async hit(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event), {self} = this;
    this.board.aimAt(fighter);
    const isBlind = self !== null && !self.dead.value && self.has(CurseFog) && fighter.isEnemyOf(self);
    await this.effects.outcome(fighter.has(CurseDarkcloud) && !isBlind ? 'darkcloud' : 'hit');
    await this.waitForDefense(fighter);
  }
  /** Leaves a moment to see the attack when nobody has to decide. */
  private async waitForDefense(fighter: Fighter): Promise<void> {
    if (!fighter.dead.value && !fighter.isBot.value) return;
    if (fighter.has(CurseFlash) && !fighter.isHidden) this.board.flash.value = this.side;
    await this.wait(ms.normal);
  }

  // Defending

  private async defend({items: slots}: BattleEvent): Promise<void> {
    const {board, side} = this;
    if (!slots.length) {
      playSound(sounds.useNoItems);
      board.setPanel(side, defensePanel([], board.attack));
      return this.wait(ms.normal);
    }
    const models: ItemDefinition[] = [];
    const attackers = board.modelsOn(board.attackSide);
    for (const slot of slots) {
      playSound(sounds.selectItem);
      const model = slotModel(slot);
      board.addCard(side, faceOf(slot));
      if (model.ability === 'filterAtkElement') {
        if (isDream(slot)) await this.wakeCard(side, slot);
        const {attack, hitRate} = board.attack;
        board.setPanel(board.attackSide, attackPanel(attackers, {isFiltered: true, attack, hitRate}));
      } else {
        models.push(model);
        board.setPanel(side, defensePanel(models, board.attack));
        if (isDream(slot)) {
          await this.wakeCard(side, slot);
          models[models.length - 1] = itemModel(slot.modelId);
          board.setPanel(side, defensePanel(models, board.attack));
        }
      }
      await this.wait(ms.normal);
    }
    this.affected.changeMp(-calculateMpCost(models));
    this.affected.addUsedMiracles(slots);
  }
  private async bounce(event: BattleEvent): Promise<void> {
    const {board} = this, fighter = this.battle.fighters.get(event.playerId);
    await this.effects.word('bounce', this.side);
    await board.turnAround();
    board.aimAt(fighter);
    if (this.isAlone || fighter !== this.self) playSound(sounds.targetPlayer);
    if (this.isAlone) await this.wait(ms.normal);
    else await this.waitForDefense(fighter);
  }
  private async reflect(): Promise<void> {
    const {board} = this, fighter = this.attacker;
    await this.effects.word('reflect', this.side);
    await board.turnAround();
    board.aimAt(fighter);
    if (fighter.dead.value || fighter !== this.self) playSound(sounds.targetPlayer);
    await this.waitForDefense(fighter);
  }
  private async attractDanger(event: BattleEvent): Promise<void> {
    const {board} = this, fighter = this.fighter(event), slot = event.item!;
    playSound(sounds.attractDanger);
    board.aimAt(fighter);
    const {side} = this;
    if (board.guardian.value) board.setCards(side, board.cardsOn(side).slice(1));
    board.addCard(side, faceOf(slot));
    await this.useOwnCard(fighter, side, slot);
  }
  private revive(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event);
    return this.beside(fighter, side => this.reviveOn(side, fighter, event.item!));
  }
  private async reviveOn(side: Side, fighter: Fighter, slot: ItemSlot): Promise<void> {
    const {board} = this;
    if (side === board.attackSide) board.guardian.value = null;
    else board.flash.value = null;
    board.clearSide(side);
    await this.wait(ms.normal);
    playSound(sounds.revive);
    board.addCard(side, faceOf(slot));
    await this.useOwnCard(fighter, side, slot);
  }
  /** A card that works by itself leaves the hand of its owner. */
  private async useOwnCard(fighter: Fighter, side: Side, slot: ItemSlot): Promise<void> {
    const {hand} = this, isOwn = fighter === this.self;
    if (isOwn) hand.find(slot.id).isChosen.value = true;
    await this.wait(ms.normal);
    if (isDream(slot)) await this.wakeCard(side, slot);
    await this.wait(ms.normal);
    if (!isOwn) return;
    hand.settle();
    hand.arrange();
  }

  // Trading

  private async exchange({hp, mp, cp}: BattleEvent): Promise<void> {
    const {attacker} = this;
    if (!this.board.isAttackHidden) await this.effects.exchange(attacker.team, attacker.stats.value, {hp, mp, cp});
    attacker.stats.value = {hp, mp, cp};
  }
  private async sell({item, overflowItem}: BattleEvent): Promise<void> {
    const {board} = this, slot = item!, model = slotModel(slot);
    board.setCards(board.attackSide, board.cardsOn(board.attackSide).slice(0, -1));
    if (this.isAlone) await this.effects.sale(model, LEFT, LEFT);
    else {
      board.flash.value = null;
      await this.effects.sale(model, board.attackSide, this.side, board.guardian.value !== null);
    }
    this.affected.changeCp(-model.price);
    this.attacker.changeCp(model.price);
    await this.loseOverflow(this.side, overflowItem);
    await this.takeInHand(this.affected, slot);
  }
  private async offer({item}: BattleEvent): Promise<void> {
    const {board, side} = this;
    if (!this.isAlone) {
      board.flash.value = null;
      board.clearSide(side);
      board.addCard(side, null);
    }
    await this.showLoss(side, [item!]);
  }
  private async cannotBuy({item}: BattleEvent): Promise<void> {
    if (this.isAlone) {
      await this.wait(ms.normal);
      await this.effects.word('safe', this.side);
    } else await this.effects.word('poor', this.board.attackSide);
    await this.takeInHand(this.affected, item!);
  }
  private async answerOffer({item, bought, overflowItem}: BattleEvent): Promise<void> {
    const {board} = this, slot = item!, side = board.attackSide, buyer = this.attacker, seller = this.affected;
    board.guardian.value = null;
    board.setCards(side, []);
    await this.wait(ms.normal);
    await this.effects.purchase(bought, side);
    if (bought) {
      const model = slotModel(slot);
      board.setCards(this.side, []);
      await this.effects.sale(model, this.side, side);
      buyer.changeCp(-model.price);
      seller.changeCp(model.price);
      await this.loseOverflow(side, overflowItem);
    }
    await this.takeInHand(bought ? buyer : seller, slot);
  }
  private async addItem({item, overflowItem}: BattleEvent): Promise<void> {
    const {board} = this, slot = item!, side = board.attackSide;
    await this.wait(ms.normal);
    board.guardian.value = null;
    board.setCards(side, []);
    playSound(sounds.addItem);
    await this.effects.item(slotModel(slot), LEFT, LEFT, true);
    await this.loseOverflow(side, overflowItem);
    await this.takeInHand(this.attacker, slot);
  }
  private async takeInHand(fighter: Fighter, slot: ItemSlot): Promise<void> {
    if (fighter !== this.self) return;
    this.hand.add(slot);
    this.hand.arrange();
    await this.wait(ms.normal);
  }
  private async takeCp({cp}: BattleEvent): Promise<void> {
    const {board} = this;
    // The coins come from the target, also when the attack has turned around.
    await this.effects.coins(cp, board.targetSide, board.attackSide);
    this.affected.changeCp(-cp);
    this.attacker.changeCp(cp);
  }
  private collectCp(event: BattleEvent): void {
    let sum = 0;
    for (const fighter of this.alive) {
      sum += fighter.stats.value.cp;
      fighter.stats.value = {...fighter.stats.value, cp: 0};
    }
    this.battle.fighters.get(event.playerId).changeCp(sum);
  }

  // Damage and help

  private async damage(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event);
    await this.beside(fighter, side => this.effects.damage(event.damage, side));
    fighter.changeHp(-event.damage);
  }
  private async darkDamage(): Promise<void> {
    const {affected} = this;
    await this.effects.darkDamage(affected.stats.value.hp, this.side);
    affected.setHp(0);
  }
  private async boost(event: BattleEvent, stat: 'hp' | 'mp'): Promise<void> {
    const fighter = this.fighter(event), amount = event[stat];
    if (!this.board.isAttackHidden) await this.beside(fighter, side => this.effects.stat(stat, amount, side));
    if (stat === 'hp') fighter.changeHp(amount);
    else fighter.changeMp(amount);
  }
  private async boostCp({cp}: BattleEvent): Promise<void> {
    if (!this.board.isAttackHidden) await this.effects.stat('cp', cp, this.side);
    this.affected.changeCp(cp);
  }
  private async boostEverybodysCp({cp}: BattleEvent): Promise<void> {
    playSound(sounds.boostCp);
    await this.wait(ms.long);
    for (const fighter of this.alive) fighter.changeCp(cp);
  }

  // Curses

  private async addCurse(event: BattleEvent): Promise<void> {
    const curse = event.curse!, {affected} = this;
    await this.effects.curse(curse, this.side);
    affected.addCurse(curse);
    if (curse === CurseFog && affected === this.self && !affected.dead.value) await this.battle.setFog(true);
  }
  private async curseEverybody(event: BattleEvent): Promise<void> {
    const curse = event.curse!;
    for (const fighter of this.alive) fighter.addCurse(curse);
    if (curse === CurseFog && this.self && !this.self.dead.value) await this.battle.setFog(true);
  }
  private async disease(event: BattleEvent): Promise<void> {
    const {board} = this, fighter = this.fighter(event);
    let side = board.sideOf(fighter);
    if (side === null) {
      board.clear();
      await this.wait(ms.normal);
      side = LEFT;
      board.setBadge(side, fighter);
    } else {
      if (side === this.side) board.flash.value = null;
      board.clearSide(side);
    }
    await this.effects.disease(fighter.disease!, side);
  }
  private async worsenDisease(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event);
    await this.beside(fighter, side => this.effects.diseaseWorse(fighter.disease!, event.curse!, event.natural, side));
    fighter.addCurse(event.curse!);
  }
  private async removeCurses({curses}: BattleEvent): Promise<void> {
    const {self} = this;
    if (!this.board.isAttackHidden) await this.effects.cursesRemoved(curses, this.side);
    const {affected} = this, wasDreaming = self?.has(CurseDream) ?? false;
    for (const curse of curses) affected.removeCurse(curse);
    if (curses.includes(CurseDream)) this.battle.timer.waking.add(affected);
    if (affected !== self) return;
    if (curses.includes(CurseFog)) await this.battle.setFog(false);
    if (curses.includes(CurseDream) && wasDreaming) await this.hand.wake();
  }

  // Guardians

  private async setGuardian({guardian}: BattleEvent): Promise<void> {
    if (!this.board.isAttackHidden) await this.effects.guardian('arrives', guardian!, this.side);
    this.affected.guardian.value = guardian;
  }
  private async removeGuardian(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event);
    if (!fighter.isHidden) await this.beside(fighter, side => this.effects.guardian('leaves', fighter.guardian.value!, side));
    fighter.guardian.value = null;
  }

  // Losing cards

  /** Used miracles go from behind the card that removes them. */
  private async removeItems({items}: BattleEvent, areUsed = false): Promise<void> {
    const {board, side} = this;
    board.flash.value = null;
    board.clearSide(side);
    if (areUsed) board.addCard(side, null);
    if (this.isAlone) await this.wait(ms.normal);
    await this.showLoss(side, items);
    if (areUsed) this.affected.removeUsedMiracles(items);
    await this.wait(ms.normal);
    const models = board.modelsOn(side);
    board.setCards(side, []);
    await this.effects.removal(areUsed ? [null, ...models] : models, side);
  }
  private async removeSomething({items}: BattleEvent): Promise<void> {
    await this.showLoss(RIGHT, items);
    this.affected.removeUsedMiracles(items);
    await this.wait(ms.normal);
    await this.removeRest(RIGHT);
  }
  private async replaceItems(event: BattleEvent): Promise<void> {
    const fighter = this.fighter(event);
    fighter.usedMiracles.value = [];
    if (fighter !== this.self) return;
    this.hand.replace(event.items);
    this.hand.arrange();
    await this.wait(ms.normal);
  }
  /** All cards but the first fall away, or rise as an offering. */
  private removeRest(side: Side, isOffering = false): Promise<void> {
    const models = this.board.modelsOn(side);
    this.board.keepFirst(side);
    return this.effects.removal([null, ...models.slice(1)], side, isOffering);
  }
  /** Shows cards that leave a hand. */
  private async showLoss(side: Side, slots: readonly ItemSlot[], leavesPlace = false): Promise<void> {
    const {board, hand} = this, isOwn = board.fighterOn(side) === this.self;
    for (const slot of slots) {
      playSound(sounds.showRemovedItem);
      board.addCard(side, faceOf(slot));
      if (isOwn) hand.remove(hand.find(slot.id));
      if (isDream(slot)) await this.wakeCard(side, slot);
      await this.wait(ms.normal);
    }
    if (!isOwn) return;
    if (leavesPlace) hand.add();
    hand.arrange(true);
  }
  /** A full hand gives up a card for a new one. */
  private async loseOverflow(side: Side, slot: ItemSlot | null, leavesPlace = false): Promise<void> {
    if (!slot) return;
    const {board} = this;
    await this.wait(ms.normal);
    board.addCard(side, null);
    await this.showLoss(side, [slot], leavesPlace);
    board.setCards(side, []);
    await this.effects.removal([null, itemModel(slot.modelId)], side);
    board.fighterOn(side)!.removeUsedMiracles([slot]);
  }
  /** The last card turns out to be another one than its owner dreamed. */
  private async wakeCard(side: Side, slot: ItemSlot, details: Partial<CardFace> = {}): Promise<void> {
    await this.wait(ms.normal);
    playSound(sounds.dream);
    await this.board.cardsOn(side).at(-1)!.change({model: itemModel(slot.modelId), ...details}, true);
  }

  private async die(event: BattleEvent): Promise<void> {
    const {board} = this, fighter = this.fighter(event), side = board.sideOf(fighter);
    if (fighter.isHidden) {
      void this.battle.hide(fighter, false);
      if (side !== null) for (const card of board.cardsOn(side)) await card.uncover();
    }
    await this.beside(fighter, side => this.effects.death(side));
    fighter.die();
    if (fighter !== this.self) return;
    this.hand.arrange();
    if (this.battle.fog.value === 'on') await this.battle.setFog(false);
  }

  /** Mods send this after a change that no other event describes. */
  private async sync({data, itemModelId}: BattleEvent): Promise<void> {
    const player = decodePlayerStatus(asMap(data.get('player'))), fighter = this.battle.fighters.get(player.id);
    const {hp, mp, cp} = player, before = fighter.stats.value;
    if (itemModelId > 0) await this.beside(fighter, side => this.effects.item(itemModel(itemModelId), side, side, true));
    if (hp !== before.hp || mp !== before.mp || cp !== before.cp) {
      await this.beside(fighter, () => this.effects.exchange(fighter.team, before, {hp, mp, cp}));
    }
    fighter.load(player);
    await this.loadSelf(fighter, player);
  }
  /** Mods can let somebody into a battle that is going on. */
  private async join({data}: BattleEvent): Promise<void> {
    const {battle} = this, player = decodePlayerStatus(asMap(data.get('player'))), fighter = battle.fighters.add(player);
    if (battle.fog.value === 'on' && this.self && fighter.isEnemyOf(this.self)) fighter.fog.value = 'closed';
    playSound(sounds.makeEntry);
    fighter.isJoining.value = true;
    await this.wait(ms.normal);
    fighter.isJoining.value = false;
    await this.loadSelf(fighter, player);
  }
  private async loadSelf(fighter: Fighter, player: PlayerStatus): Promise<void> {
    if (fighter !== this.self || fighter.dead.value) return;
    this.hand.load(player.items);
    await this.battle.setFog(fighter.has(CurseFog));
  }
}
