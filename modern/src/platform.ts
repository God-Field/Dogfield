/**
 * Everything the client takes from the rest of the repository. None of it draws
 * anything: rules, data, translations, server calls, saved settings and sound.
 */
import {signal} from '@preact/signals';
import {state} from '../../src/app/state';
import {currentSetup as readSetup, isModOn as readModOn, modSettings as readSettings, playerChoice as readChoice} from '../../src/mods';
import * as palette from '../../src/ui/palette';
import type {RoomChoice, RoomSetup} from '../../src/domain/mod-content';
import type {ItemDefinition, ItemSlot} from '../../src/domain/models';
export {getSettings} from '../../src/app/settings';
export {state} from '../../src/app/state';
export {loadTranslations} from '../../src/i18n/load';
export {
  AbandonedRequestError, callCloudFunction, closeNetworkRequests, deleteFirebaseUser, getFirebaseUserId, initializeFirebase,
  getFirebaseIdToken, loadFirestoreDocument, signInAnonymously, subscribeToFirestoreDocument,
} from '../../src/services/firebase';
export {cloudFunction, firestoreDocument, roomAction} from '../../src/services/protocol';
export {
  applyMuteSetting, initializeVolumeControls, maxVolume, playSound, preloadAllSounds, preloadSound, setSoundSource, sounds, type SoundName,
  volumeStep, volumeSteps,
} from '../../src/services/audio';
export * from '../../src/domain/enums';
export * from '../../src/domain/constants';
export {Timestamp} from '../../src/shared/timestamp';
export {getUserNameWidth} from '../../src/shared/text';
export {isInteger, randomIndex, replaceFirst, trimText} from '../../src/shared/values';
export * as icons from '../../src/ui/icons';
export {decodeLobbyState, decodePlayerStatus} from '../../src/domain/decode';
export {
  ChatMessage, ItemSlot, type AttackCommand, type BattleEvent, type GameState, type ItemDefinition, type PlayerStatus, type RoomPlayer, type RoomState, type RoomUser,
} from '../../src/domain/models';
export {
  categoryNotes, curseDescription, curseGroups, guardianRows, highlightElements, itemGroups, itemRate, referenceNote, shownElements,
} from '../../src/reference/catalog';
export {
  addsMode, areModsOff, chooseMenuMode, choosePlayerMods, enterRoomSetup, loadedMods, menuModes, modOfMode, modText, optionalModes, originalModes, reloadIfModsChanged,
} from '../../src/mods';
export {changesOf, enabledMods, modCategories, withChanges, type ModInfo, type ModSetting, type RoomChoice, type RoomSetup} from '../../src/domain/mod-content';
export {asMap, toInteropObject} from '../../src/shared/collections';

export {
  changeCp, changeHp, changeMp, isStatTransferEnabled, transferStat, type StatValues,
} from '../../src/engine/stats';
export {findVisibleStatusEffect, isVisibleStatusEffect} from '../../src/engine/status-effects';
export {calculateAttackDamage, calculateMpCost, getAttackElement, getSharedElement} from '../../src/engine/calculations';
export {
  canApplyCommand, getCommandDiscardMode, hasAttackValue, isDiscardOrSaleCommand, removalActions, validateItemAction,
  type CommandSelectionContext,
} from '../../src/engine/validation';
export {createCommandPayload} from '../../src/engine/battle-engine';
export {guardianColor, responseBackgroundColor, responseTextColor} from '../../src/ui/palette';

/** The color of plain text is a token here, so that styles can change it. */
const themed = <Of>(colorOf: (of: Of) => string | null) => (of: Of): string | null => {
  const color = colorOf(of);
  return color === palette.colors.text ? 'var(--text)' : color;
};
export const elementColor = themed(palette.elementColor), itemColor = themed(palette.itemCommandElementColor);
export const curseColor = themed(palette.curseColor), curseTextColor = themed(palette.curseTextColor);

/** Texts and rules change with the mods of a room. Whatever reads them while it is drawn follows by itself. */
for (const name of ['translations', 'rules'] as const) {
  const current = signal<unknown>(state[name]);
  Object.defineProperty(state, name, {get: () => current.value, set: next => { current.value = next; }});
}

/** The mods that are on in the current room, with their settings. Views follow it like the rules. */
export function currentSetup(): RoomSetup {
  void state.rules;
  return readSetup();
}

/** The texts change with every choice of mods, so whatever reads these follows it. */
const following = <Args extends unknown[], Value>(read: (...args: Args) => Value) => (...args: Args): Value => {
  void state.translations;
  return read(...args);
};
export const isModOn = following(readModOn), modSettings = following(readSettings);
/** The mods that the player turned on for the own interface. */
export const playerChoice: () => RoomChoice = following(readChoice);

/** The catalog numbers its items from one. */
export function itemModel(id: number): ItemDefinition {
  const model = state.itemModels[id - 1];
  if (!model) throw new Error(`No item ${id}`);
  return model;
}
/** What the owner of a card takes it for. */
export const slotModel = (slot: ItemSlot): ItemDefinition => itemModel(slot.fakeModelId || slot.modelId);
