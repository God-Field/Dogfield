import {defaultRules, type Rules} from '../domain/rules';

export interface StatValues {
  hp: number;
  mp: number;
  cp: number;
}

export type StatLimits = Pick<Rules, 'maxHp' | 'maxMp' | 'maxCp'>;

export function clampStat(value: number, maximum: number = defaultRules.maxHp): number {
  if (value < 0) return 0;
  if (value > maximum) return maximum;
  return value;
}

export function changeHp(hp: number, amount: number, {maxHp}: StatLimits = defaultRules): Pick<StatValues, 'hp'> {
  return {hp: clampStat(hp + amount, maxHp)};
}

/** A negative MP change cascades into HP, matching the original display rules. */
export function changeMp(hp: number, mp: number, amount: number, limits: StatLimits = defaultRules): Pick<StatValues, 'hp' | 'mp'> {
  const next = mp + amount;
  if (next < 0) return {hp: clampStat(hp + next, limits.maxHp), mp: 0};
  return {hp, mp: clampStat(next, limits.maxMp)};
}

/** A negative CP change cascades through MP into HP. */
export function changeCp(hp: number, mp: number, cp: number, amount: number, limits: StatLimits = defaultRules): StatValues {
  const next = cp + amount;
  if (next < 0) {
    const afterMp = changeMp(hp, mp, next, limits);
    return {hp: afterMp.hp, mp: afterMp.mp, cp: 0};
  }
  return {hp, mp, cp: clampStat(next, limits.maxCp)};
}

/** Moves points between HP and another training stat, stopping at bounds. */
export interface StatTransfer {
  hp: number;
  target: number;
}

export function transferStat(
  hp: number, target: number, amount: number, maxHp: number = defaultRules.maxHp, maxTarget: number = defaultRules.maxMp,
): StatTransfer {
  const moved = amount > 0
    ? Math.max(0, Math.min(amount, hp, maxTarget - target))
    : -Math.max(0, Math.min(-amount, target, maxHp - hp));
  return {hp: hp - moved, target: target + moved};
}

export function isStatTransferEnabled(
  hp: number, target: number, amount: number, maxHp: number = defaultRules.maxHp, maxTarget: number = defaultRules.maxMp,
): boolean {
  return !(amount > 0 && (hp <= 0 || target >= maxTarget)
    || amount < 0 && (target <= 0 || hp >= maxHp));
}
