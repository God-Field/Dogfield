import {computed, signal} from '@preact/signals';
import type {ComponentChildren} from 'preact';
import type {GameMode} from '../platform';

/** Where the player is. Everything the shell shows follows from these signals. */
export type Page =
  | {name: 'home'}
  | {name: 'menu'}
  | {name: 'settings'}
  | {name: 'credits'}
  | {name: 'duel'; mode: GameMode}
  | {name: 'room'; mode: GameMode; roomId: string}
  /** A screen of a mod. It belongs to a mode, or another page opened it, which Back returns to. */
  | {name: 'mod'; mod: string; screen: string; mode?: GameMode | null; props?: object; from?: Page};

export interface Dialog {
  label: string;
  content: () => ComponentChildren;
  /** Opening and closing the Bible brings this dialog back instead of closing it. */
  keepUnderBible?: boolean;
}

export const page = signal<Page>({name: 'home'});
export const userName = signal<string | null>(null);
export const bibleOpen = signal(false);
export const dialog = signal<Dialog | null>(null);
/** A room restored after a reload tolerates that it may no longer exist. */
export const isRestoringRoom = signal(false);

/** The mode of the room, or of the queue in front of it. */
export const mode = computed(() => ('mode' in page.value && page.value.mode) || null);
