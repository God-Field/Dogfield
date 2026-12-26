import {allCurses, allGuardians, allItemElements, state} from '../platform';
import type {ItemDefinition} from '../../../src/domain/models';
import type {Curse, Guardian, ItemElement} from '../../../src/domain/enums';

const image = (path: string): string => `/images/${path}.webp`;

export const screenImage = (name: 'home' | 'menu' | 'room' | 'fog' | 'tiebreak'): string => image(`screens/${name}`);
export const itemImage = (item: ItemDefinition): string => item.imageName.startsWith('/')
  ? item.imageName : image(`items/${item.shownCategory.key}/${item.imageName}`);
export const hiddenItemImage = image('items/fake');
export const elementImage = (element: ItemElement): string => image(`elements/${element.key}`);
export const curseImage = (curse: Curse, size: 'small' | 'medium'): string => image(`curses/${size}/${curse.key}`);
export const guardianImage = (guardian: Guardian, size: 'small' | 'medium' | 'large'): string => image(`guardians/${size}/${guardian.key}`);

const preload = (source: string): void => { new Image().src = source; };

export function preloadScreens(): void {
  for (const name of ['home', 'menu', 'room', 'fog', 'tiebreak'] as const) preload(screenImage(name));
}
export function preloadGameArtwork(): void {
  state.itemModels.map(itemImage).forEach(preload);
  preload(hiddenItemImage);
  allItemElements.map(elementImage).forEach(preload);
  for (const size of ['small', 'medium'] as const) allCurses.forEach(curse => preload(curseImage(curse, size)));
  for (const size of ['small', 'medium', 'large'] as const) allGuardians.forEach(guardian => preload(guardianImage(guardian, size)));
}
