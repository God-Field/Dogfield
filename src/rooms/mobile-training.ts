import { mobileSoundButton, createFittedLabel, mobileElement, whileDisabled } from '../ui/mobile-controls';
import { getSettings, state } from '../app/runtime';
import { MAX_PLAYERS, MIN_PLAYERS } from '../domain/constants';
import type { MobileMainMenu } from '../ui/mobile-main-menu';
import { createMobileGfBadge, openMobileTiebreakPicker, createPicker } from './mobile-pickers';
import type { RoomController } from './room-controller';
import { type TrainingLobbyPanel, startTrainingGame } from './training-lobby';

export function createMobileTrainingLobby(shell: MobileMainMenu, room: RoomController, training: TrainingLobbyPanel): HTMLElement {
  const texts = state.translations;
  const element = mobileElement('section', 'mobile-training-screen');
  const updatePlayerCount = () => {
    players.textContent = texts.getTrainingText('playerCount').replace('{{count}}', String(training.playerCount.count));
  };
  const players = mobileSoundButton('mobile-training-count', () => {
    const panel = createPicker(texts.getTrainingText('players'), 'mobile-training-picker');
    const list = mobileElement('div', 'mobile-training-grid');
    for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
      const label = texts.getTrainingText('countOption').replace('{{count}}', String(count));
      list.append(mobileSoundButton('mobile-training-option', () => {
        training.playerCount.renderPlayerCount(count);
        const settings = getSettings();
        settings.trainingPlayerCount = count === MIN_PLAYERS ? null : count;
        settings.saveSettings();
        updatePlayerCount();
        shell.closeDialog();
      }, label));
    }
    panel.append(list);
    shell.showDialog(panel);
  });
  updatePlayerCount();
  const summary = createMobileGfBadge(training.tiebreak.selectedGf);
  const apocalypse = mobileSoundButton('mobile-training-apocalypse', () => {
    openMobileTiebreakPicker(shell, value => {
      training.tiebreak.updateTiebreak(value);
      const settings = getSettings();
      settings.trainingTiebreakGF = value;
      settings.saveSettings();
      apocalypse.lastChild?.replaceWith(createMobileGfBadge(value));
    });
  }, texts.getPrivateText('tiebreak'));
  apocalypse.append(summary);
  const start = mobileSoundButton('mobile-room-start', () =>
    whileDisabled(start, () => startTrainingGame(room, training.playerCount.count, training.tiebreak.selectedGf)), createFittedLabel(texts.getPrivateText('startGame')));
  element.append(players, apocalypse, start);
  return element;
}
