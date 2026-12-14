import {getSettings, state} from '../app/runtime';
import type {HomePage} from '../app/home-page';
import {MAX_PLAYERS, MIN_PLAYERS} from '../domain/constants';
import {playSound, sounds} from '../services/audio';
import {roomAction} from '../services/protocol';
import {ActionCard, Card} from '../ui/components';
import {PlayerCountOption} from '../ui/decorative';
import {createAnimatedContainer} from '../ui/elements';
import {createFittedLabel, createPicker, mobileElement, mobileSoundButton, whileDisabled} from '../ui/mobile-controls';
import {colors} from '../ui/palette';
import {createMessageBar} from '../ui/panels';
import {surfaceSize, radius, screen} from '../ui/theme';
import type {RoomController} from './room-controller';
import {createDrawTiebreakPanel, createMobileGfBadge, createTiebreakPanel, openMobileTiebreakPicker} from './tiebreak-controls';

function playerCountOptions() {
  const title = state.translations.getTrainingText('players');
  const template = state.translations.getTrainingText('countOption');
  const options = Array.from({length: MAX_PLAYERS - MIN_PLAYERS + 1}, (_, index) => {
    const count = MIN_PLAYERS + index;
    return {count, label: template.replace('{{count}}', String(count))};
  });
  return {title, options};
}

function createPlayerCountPanel(select: (count: number) => void): Card {
  const {title, options} = playerCountOptions();
  const panel = new Card(document.createElement('div'));
  panel.applySurface({...surfaceSize.menuPanel, left: 300, radius: radius.large, background: colors.lavender});
  panel.appendLabel({
    text: title, height: 60, left: 10, top: 25, width: 460,
    size: 50, color: colors.brandBlue, bold: true, fit: true
  });
  for (const {count, label} of options) {
    const index = count - 1; // The desktop grid leaves the one-player slot empty.
    const option = new PlayerCountOption(document.createElement('div'));
    option.renderCard({
      ...surfaceSize.playerOption, left: 20 + index % 3 * 150, top: 100 + Math.floor(index / 3) * 90,
      radius: radius.medium, background: colors.brandBlue,
      label: {
        text: label, height: 70, left: 10, top: null, width: 120,
        size: 50, color: colors.lavender, bold: true, fit: true
      }
    });
    option.applyAction(() => {
      playSound(sounds.click);
      select(count);
    });
    panel.domElement.append(option.domElement);
  }
  return panel;
}

export function createTrainingLobby(room: RoomController, application: HomePage) {
  const settings = getSettings();
  const texts = state.translations;
  const shell = application.mobileMenu;
  const panel = createAnimatedContainer(screen.height, null, null, screen.width);
  const mobile = mobileElement('section', 'mobile-training-screen');
  const players = new ActionCard(document.createElement('div'));
  players.applySurface({
    ...surfaceSize.playerCountButton, left: 240, top: 150, radius: radius.large,
    background: colors.lavender, border: {width: 4, color: colors.brandBlue}
  });
  const countLabel = players.appendLabel({
    text: '', height: 100, left: 10, top: null, width: 580, size: 65, color: colors.brandBlue, bold: true
  });
  players.applyAction(() => {
    playSound(sounds.click);
    application.createHomeDimmer(createPlayerCountPanel(count => {
      application.setHomeBanner(null);
      selectCount(count);
    }));
  });
  const mobileCount = document.createTextNode('');
  const mobilePlayers = mobileSoundButton('mobile-training-count', () => {
    const {title, options} = playerCountOptions();
    const picker = createPicker(title, 'mobile-training-picker');
    const list = mobileElement('div', 'mobile-training-grid');
    for (const {count, label} of options) {
      list.append(mobileSoundButton('mobile-training-option', () => {
        selectCount(count);
        shell.closeDialog();
      }, label));
    }
    picker.append(list);
    shell.showDialog(picker, {keepUnderBible: true});
  }, mobileCount);

  const tiebreak = createDrawTiebreakPanel();
  tiebreak.setPosition(440, 300);
  tiebreak.setActionHandler(() => {
    playSound(sounds.click);
    application.createHomeDimmer(createTiebreakPanel(selectTiebreak));
  });
  const mobileTiebreak = mobileSoundButton('mobile-training-apocalypse', () =>
    openMobileTiebreakPicker(shell, selectTiebreak), texts.getPrivateText('tiebreak'));

  function refreshCount() {
    const count = settings.trainingPlayerCount ?? MIN_PLAYERS;
    countLabel.domElement.textContent = mobileCount.textContent = texts.getTrainingText('playerCount').replace('{{count}}', String(count));
  }
  function refreshTiebreak() {
    tiebreak.updateTiebreak(settings.trainingTiebreakGF);
    mobileTiebreak.querySelector('.mobile-gf-choice')?.remove();
    mobileTiebreak.append(createMobileGfBadge(settings.trainingTiebreakGF));
  }
  function selectCount(count: number) {
    settings.trainingPlayerCount = count === MIN_PLAYERS ? null : count;
    settings.saveSettings();
    refreshCount();
  }
  function selectTiebreak(gf: number | null) {
    if (gf === settings.trainingTiebreakGF) return;
    settings.trainingTiebreakGF = gf;
    settings.saveSettings();
    refreshTiebreak();
  }
  refreshCount();
  refreshTiebreak();

  const startGame = () => room.sendRoomActionWithPayload(roomAction.startGame, new Map<string, unknown>([
    ['lang', state.language.key], ['playerCount', settings.trainingPlayerCount ?? MIN_PLAYERS], ['gf', settings.trainingTiebreakGF],
  ]));
  const title = texts.getPrivateText('startGame');
  const start = createMessageBar(title, false);
  start.setPosition(300, 420);
  start.setActionHandler(() => {
    playSound(sounds.click);
    return startGame();
  });
  const mobileStart = mobileSoundButton('mobile-room-start', () => whileDisabled(mobileStart, startGame), createFittedLabel(title));
  panel.domElement.append(players.domElement, tiebreak.domElement, start.domElement);
  mobile.append(mobilePlayers, mobileTiebreak, mobileStart);
  return {panel, mobile};
}
