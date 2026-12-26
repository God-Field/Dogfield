import {
  allCurses,
  Curse,
  CurseCold,
  CurseFever,
  CurseFlash,
  CurseFog,
} from '../domain/enums';
import {defaultRules, type Disease} from '../domain/rules';

/** Curses removable by mild curse removal effects. */
export const mildCurses: ReadonlySet<Curse> = new Set([
  CurseCold,
  CurseFever,
  CurseFog,
  CurseFlash,
]);

const mildCurseKeys: ReadonlySet<string> = new Set(
  [...mildCurses].map((curse) => curse.key),
);

export function isMildCurse(curseName: string): boolean {
  return mildCurseKeys.has(curseName)
    || allCurses.some((curse) => curse.mild && curse.key === curseName);
}

/** Diseases share the single visible status slot in the original UI. */
export function isVisibleStatusEffect(curse: Curse, diseases: readonly Disease[] = defaultRules.diseases): boolean {
  return diseases.some(disease => disease.id === curse.key);
}

export function findVisibleStatusEffect(curses: Iterable<Curse>, diseases?: readonly Disease[]): Curse | null {
  for (const curse of curses) if (isVisibleStatusEffect(curse, diseases)) return curse;
  return null;
}

export function hasStatusEffect(curses: Iterable<Curse>, curse: Curse): boolean {
  for (const existing of curses) if (existing === curse) return true;
  return false;
}
