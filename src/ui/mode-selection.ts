import { firestoreDocument } from '../services/protocol';
import { subscribeToFirestoreDocument } from '../services/firebase';
import { createScreenBackground } from './assets';
import { DisposablePanel } from './decorative';
import { createColumn } from './widget-layout';
import { createFittedLabel, mobileButton, mobileSubmit, mobileTextField, mobileElement } from './mobile-controls';
import {surfaceSize, radius} from './theme';
import {colors} from './palette';
import { KeydownHandler, TextElement, createAnimatedContainer, createInteractiveElement, createTextElement, createTextInput } from './elements';
import { ActionCard, Card, applySurface, appendLabel } from './components';
import { allGameModes, GameMode, GameModePrivate } from '../domain/enums';
import { getApplication, getSettings, state } from '../app/runtime';
import {sounds, playSound} from '../services/audio';
import { replaceFirst, trimText } from '../shared/values';

const passwordLimit = 20;

export class ModeSelectionMenu extends DisposablePanel {
  mobileMenu!: HTMLDivElement;
  private unsubscribeUserCount?: () => void;

  constructor(private readonly modeCards: ModeCard[], element: HTMLDivElement) {
    super(element);
  }

  renderMenu(): void {
    this.domElement.append(createScreenBackground('menu').domElement);
    for (const mode of allGameModes) {
      const card = createModeCard(mode);
      card.domElement.style.left = '290px';
      card.domElement.style.top = `${20 + 210 * mode.index}px`;
      this.domElement.append(card.domElement);
      this.modeCards.push(card);
    }
    this.mobileMenu = createColumn(this.modeCards.map(card => card.mobileButton), 'center');
    this.mobileMenu.className = 'mobile-mode-tree';
    this.updateUserCounts(new Map());
    this.renderUserCount();
  }

  renderUserCount(): void {
    this.unsubscribeUserCount?.();
    this.unsubscribeUserCount = subscribeToFirestoreDocument(firestoreDocument.userCount, counts => this.updateUserCounts(counts));
  }

  private updateUserCounts(counts: Map<string, unknown>): void {
    for (const card of this.modeCards) {
      const value = counts.get(card.mode.key);
      const count = typeof value === 'number' && Number.isInteger(value) ? value : 0;
      const label = replaceFirst(state.translations.getMenuText('userCount'), '{{count}}', String(count));
      card.countLabel.domElement.textContent = card.mobileCount.textContent = label;
    }
  }

  override dispose(): void {
    this.unsubscribeUserCount?.();
    this.unsubscribeUserCount = undefined;
    this.disposeElement(0);
  }
}

export class ModeCard extends ActionCard {
  readonly mobileCount = mobileElement('span', 'mobile-mode-count');
  readonly mobileButton = mobileButton('mobile-mode-card', async () => {
    const menu = this.mobileButton.parentElement;
    if (!menu || menu.inert) return;
    menu.inert = true;
    try {
      await selectGameMode(this.mode);
    } finally {
      menu.inert = false;
    }
  });

  constructor(public mode: GameMode, public countLabel: TextElement, element: HTMLDivElement) {
    super(element);
  }
  renderModeCard(): void {
    const modeColors = [[colors.lavender, colors.brandBlue], [colors.brand, colors.mintLight], [colors.roseWhisper, colors.pink]][this.mode.index];
    if (!modeColors) throw new Error('Unknown game mode');
    const [background, foreground] = modeColors;
    this.applySurface({
      height: this.getHeight(), width: this.getWidth(), radius: radius.round,
      background,
      border: this.mode.index === 1 ? undefined : {width: 4, color: foreground},
      insetBorder: this.mode.index === 1 ? {width: 2, color: foreground, inset: 4} : undefined
    });
    const texts = state.translations;
    const name = texts.getModeNamesText(this.mode.key);
    const description = texts.modeDescriptions.get(this.mode.key) ?? '';
    const title = document.createElement('strong');
    title.dataset.fitText = '';
    title.textContent = name;
    this.mobileButton.dataset.mode = this.mode.key;
    this.mobileButton.append(title, this.mobileCount, createFittedLabel(description));
    this.appendLabel({
      text: name,
      height: 80, left: 15, top: 15, width: 470,
      size: 70, color: foreground, bold: true, fit: true
    });
    const countBackground = createAnimatedContainer(50, 10, 100, 480);
    applySurface(countBackground, {...surfaceSize.modeCount, left: 10, top: 100, background: foreground});
    this.countLabel.setBounds(50, 20, 0, 440);
    this.countLabel.domElement.style.textAlign = 'right';
    this.countLabel.applyNormalTextStyle(30, background);
    countBackground.domElement.append(this.countLabel.domElement);
    this.domElement.append(countBackground.domElement);
    this.appendLabel({
      text: description,
      height: 30, left: 15, top: 158, width: 470,
      size: 22, color: foreground
    });
    this.applyAction(() => selectGameMode(this.mode));
  }
}
export async function selectGameMode(mode: GameMode): Promise<null> {
  playSound(sounds.click);
  const application = getApplication();
  switch (mode.index) {
    case 0:
      await application.createRoomWithDefaults(mode);
      break;
    case 1: {
      if (application.mobileMenu.domElement.hidden) {
        const editor = createRoomPasswordEditor();
        application.createHomeDimmer(editor);
        editor.input.domElement.focus();
      } else {
        application.mobileMenu.showDialog(createMobileRoomPasswordEditor());
      }
      break;
    }
    default:
      application.openHomePage(mode);
  }
  return null;
}
export function createModeCard(mode: GameMode): ModeCard {
  const description = createTextElement('', null, null, null, null),
    element = document.createElement('div'),
    card = new ModeCard(mode, description, element);
  card.applySurface({...surfaceSize.modeCard});
  card.renderModeCard();
  return card;
}
export class RoomPasswordEditor extends Card {
  constructor(public input: KeydownHandler, element: HTMLDivElement) {
    super(element);
  }
  renderRoomPasswordEditor(): void {
    this.applySurface({height: this.getHeight(), width: this.getWidth(), radius: radius.large, background: colors.mintLight});
    const texts = state.translations;
    this.appendLabel({
      text: texts.getMenuText('roomPassword'),
      height: 30, left: 30, top: 40, width: 420,
      size: 25, color: colors.brand, bold: true, align: 'left'
    });
    this.input.setBorderRadius(radius.small);
    this.input.setBackgroundColor(colors.inputYellow);
    this.input.setBorder(2, colors.brand);
    this.input.applyNormalTextStyle(25, colors.brand);
    this.input.domElement.maxLength = passwordLimit;
    this.input.domElement.value = getSettings().roomPassword ?? '';
    this.input.setKeydownHandler(async key => {
      if (key === 'Enter') await this.submitRoomPasswordChange();
      return null;
    });
    this.domElement.append(this.input.domElement);
    const button = createInteractiveElement(100, 20, 150, 440);
    applySurface(button, {
      ...surfaceSize.action, left: 20, top: 150, radius: radius.large,
      background: colors.brand,
      insetBorder: {width: 2, color: colors.mintLight, inset: 4}
    });
    appendLabel(button, {
      text: texts.getMenuText('setRoomPassword'),
      height: 100, left: null, top: null, width: 440,
      size: 60, color: colors.mintLight, bold: true, fit: true
    });
    button.initializeClickable();
    button.setActionHandler(async () => {
      await this.submitRoomPasswordChange();
      return null;
    });
    this.domElement.append(button.domElement);
  }
  async submitRoomPasswordChange(): Promise<null> {
    const password = trimText(this.input.domElement.value);
    this.input.domElement.value = password;
    return submitRoomPassword(password);
  }
}

async function submitRoomPassword(password: string): Promise<null> {
  playSound(sounds.click);
  const settings = getSettings();
  settings.roomPassword = password;
  settings.saveSettings();
  return password.length === 0 ? null : await getApplication().createRoomWithPassword(GameModePrivate, password);
}

function createMobileRoomPasswordEditor(): HTMLFormElement {
  const form = mobileElement('form', 'mobile-password-form');
  form.setAttribute('role', 'dialog');
  const texts = state.translations;
  const caption = texts.getMenuText('roomPassword');
  form.setAttribute('aria-label', caption);
  const {label, input} = mobileTextField(caption, getSettings().roomPassword ?? '');

  const counter = document.createElement('small');
  // The native field counts extended grapheme clusters. HTML maxlength
  // would truncate UTF-16 code units before the input handler could run.
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
  let length = 0;
  let previous: {value: string; caret: number} | undefined;
  input.addEventListener('beforeinput', () => {
    previous = length === passwordLimit && input.selectionStart === input.selectionEnd
      ? {value: input.value, caret: input.selectionStart ?? input.value.length} : undefined;
  });
  const updateCounter = () => {
    const characters = segmenter ? segmenter.segment(input.value) : input.value;
    length = 0;
    let end = 0;
    for (const character of characters) {
      if (length === passwordLimit) {
        const caret = previous?.caret ?? Math.min(input.selectionStart ?? end, end);
        input.value = previous?.value ?? input.value.slice(0, end);
        input.setSelectionRange(caret, caret);
        break;
      }
      end += typeof character === 'string' ? character.length : character.segment.length;
      length++;
    }
    previous = undefined;
    counter.textContent = `${length}/${passwordLimit}`;
  };
  input.addEventListener('input', updateCounter);
  updateCounter();

  const submit = mobileSubmit(form, texts.getMenuText('setRoomPassword'), () => {
    input.value = trimText(input.value);
    updateCounter();
    return submitRoomPassword(input.value);
  });
  form.append(label, counter, submit);
  return form;
}
export function createRoomPasswordEditor(): RoomPasswordEditor {
  const input = createTextInput(35, 30, 80, 420),
    element = document.createElement('div'),
    editor = new RoomPasswordEditor(input, element);
  editor.applySurface({...surfaceSize.dialog});
  editor.renderRoomPasswordEditor();
  return editor;
}
