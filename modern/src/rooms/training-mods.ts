import {
  changesOf, enabledMods, GameModeTraining, getSettings, loadedMods, modOfMode, withChanges, type GameMode, type RoomChoice,
} from '../platform';

/* Training starts with the mods of last time. */
const isTraining = (mode: GameMode) => mode.index === GameModeTraining.index;
const defaultMods = (mode: GameMode) => enabledMods(loadedMods(), modOfMode(mode.key));

export function rememberMods(mode: GameMode, choice: RoomChoice): void {
  if (!isTraining(mode)) return;
  const saved = getSettings();
  saved.trainingMods = changesOf(loadedMods(), defaultMods(mode), choice);
  saved.saveSettings();
}

/** What to ask the server for, or null where its defaults count. */
export function rememberedMods(mode: GameMode): RoomChoice | null {
  const {trainingMods} = getSettings();
  return trainingMods && isTraining(mode) ? withChanges(loadedMods(), defaultMods(mode), trainingMods) : null;
}
