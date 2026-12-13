import { state } from '../app/state';
import { allGameModes } from '../domain/enums';
import { selectGameMode } from './mode-selection';
import type { UserNameEditor } from './name-editor';
import { createColumn, createSizedBox } from './widget-layout';
import { createFittedLabel, mobileButton, mobileElement, mobileSubmit, mobileTextField } from './mobile-controls';

export function createMobileHome(editor: UserNameEditor): HTMLDivElement {
  const texts = state.translations;
  const logo = mobileElement('img', 'mobile-home-logo');
  logo.src = '/images/logo.webp';
  logo.alt = texts.getAppText('title');
  logo.width = 590;
  logo.height = 190;
  logo.draggable = false;

  const desktopInput = editor.input.domElement;
  const {label, input} = mobileTextField(texts.getHomeText('userName'), desktopInput.value);
  input.enterKeyHint = 'go';
  input.addEventListener('input', () => {
    if (desktopInput.value !== input.value) desktopInput.value = input.value;
  });
  desktopInput.addEventListener('input', () => {
    if (input.value !== desktopInput.value) input.value = desktopInput.value;
  });
  const form = mobileElement('form', 'mobile-home-form');
  const submit = mobileSubmit(form, texts.getHomeText('setUserName'), () => editor.submitUserNameChange(input.value));
  form.append(createColumn([label, submit], 'end'));
  const formBox = mobileElement('div', 'mobile-home-form-box');
  formBox.append(form);
  const gap = createSizedBox({height: 100});
  gap.className = 'mobile-home-gap';
  const home = createColumn([logo, gap, formBox], 'center');
  home.className = 'mobile-home-tree';
  return home;
}

export function createMobileModeMenu(): {element: HTMLDivElement; counts: HTMLSpanElement[]} {
  const texts = state.translations;
  const counts: HTMLSpanElement[] = [];
  const cards = allGameModes.map(mode => {
    const title = document.createElement('strong');
    title.dataset.fitText = '';
    title.textContent = texts.getModeNamesText(mode.key);
    const count = mobileElement('span', 'mobile-mode-count');
    counts.push(count);
    const button = mobileButton('mobile-mode-card', async () => {
      if (element.inert) return;
      element.inert = true;
      try {
        await selectGameMode(mode);
      } finally {
        element.inert = false;
      }
    });
    button.dataset.mode = mode.key;
    button.append(title, count, createFittedLabel(texts.modeDescriptions.get(mode.key) ?? ''));
    return button;
  });
  const element = createColumn(cards, 'center');
  element.className = 'mobile-mode-tree';
  return {element, counts};
}
