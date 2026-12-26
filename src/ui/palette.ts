import {Guardian, ItemElement, Curse, CurseHell, CurseHeaven, allItemElements as allItemElements} from '../domain/enums';
import {argumentError} from '../shared/values';
import type {ItemDefinition} from '../domain/models';

export const colors = {
  ink: '#111111',
  text: '#4f4f4f',
  neutral: '#eeeeee',
  steel: '#6688aa',
  green: '#00aa00',
  greenDark: '#008800',
  cyan: '#00aaee',
  violet: '#6666ff',
  purple: '#aa55cc',
  coral: '#ff6666',
  orange: '#ff9900',
  gold: '#eebb00',
  magenta: '#ff3399',
  yellow: '#c5c500',
  mintLight: '#eeffee',
  cream: '#ffffee',
  magentaPale: '#ffeeff',
  roseTint: '#eeaaaa',
  goldBorder: '#bbbb77',
} as const;

const guardianColors = [
  colors.coral,
  colors.violet,
  colors.orange,
  colors.steel,
  colors.yellow,
  colors.purple,
  colors.cyan,
  colors.greenDark,
  colors.roseTint,
  colors.goldBorder
];
const curseColors = [
  colors.steel,
  colors.coral,
  colors.text,
  colors.text,
  colors.violet,
  colors.yellow,
  colors.orange,
  colors.purple
];

export const guardianColor = (guardian: Guardian): string | null => guardian.color ?? guardianColors[guardian.index] ?? null;
export function elementColor(element: ItemElement | null | undefined): string | null {
  if (element == null) return colors.text;
  if (element.color) return element.color;
  const index = allItemElements.indexOf(element);
  return index < 0 ? null : guardianColors[index];
}
export const curseColor = (curse: Curse): string | null => curse.color ?? curseColors[curse.index] ?? null;

export const itemCommandElementColor = (item: ItemDefinition): string | null => item.guardian != null ? guardianColor(item.guardian) : elementColor(item.element);
export function curseTextColor(curse: Curse): string | null {
  if (curse === CurseHell) return colors.ink;
  if (curse === CurseHeaven) return colors.neutral;
  return curseColor(curse);
}
interface ResponseStyle {
  text: string;
  background: string;
}

const responseStyles: ReadonlyMap<string, ResponseStyle> = new Map([
  ['bounce', {text: colors.gold, background: colors.cream}],
  ['reflect', {text: colors.magenta, background: colors.magentaPale}],
  ['block', {text: colors.green, background: colors.mintLight}],
]);

function requireResponseStyle(command: string): ResponseStyle {
  const style = responseStyles.get(command);
  if (style === undefined) {
    throw argumentError('null');
  }
  return style;
}

export const responseTextColor = (command: string): string => requireResponseStyle(command).text;
export const responseBackgroundColor = (command: string): string => requireResponseStyle(command).background;
