import { mobileSoundButton, createFittedLabel, mobileDialog, mobileElement, whileDisabled } from './mobile-controls';
import { state } from '../app/state';
import { getSettings } from '../app/runtime';
import { allLanguages } from '../domain/enums';
import { playSound, sounds } from '../services/audio';
import { LANGUAGE_ICON } from './icons';
import { createVolumeRow } from './mobile-volume';
import type { MobileMainMenu } from './mobile-main-menu';

function button(label: string, style: string, action: () => void) {
  return mobileSoundButton(style, action, createFittedLabel(label));
}

function link(label: string, href: string): HTMLAnchorElement {
  const element = mobileElement('a', 'mobile-settings-action');
  element.append(createFittedLabel(label));
  element.href = href;
  element.target = '_blank';
  element.rel = 'noopener';
  element.addEventListener('click', () => playSound(sounds.click));
  return element;
}

function textPair(label: string, detail: string, style: string): HTMLElement {
  const element = mobileElement('div', style);
  const title = document.createElement('span');
  title.textContent = label;
  const value = document.createElement('span');
  value.textContent = detail;
  element.append(title, value);
  return element;
}

export function createMobileSettings(shell: MobileMainMenu, deleteAccount: () => Promise<unknown>): HTMLElement {
  const texts = state.translations;
  const screen = mobileElement('section', 'mobile-settings-screen');
  const languageLabel = texts.getSettingsText('language');
  const language = button(languageLabel, 'mobile-settings-control mobile-settings-language', () => {
    const panel = mobileDialog('mobile-settings-language-panel', languageLabel);
    const languages = [...allLanguages].sort((a, b) => a.key.localeCompare(b.key));
    for (const option of languages) {
      const name = texts.langNames.get(option.key) ?? option.key;
      panel.append(button(name, 'mobile-settings-action', () => {
        const settings = getSettings();
        settings.language = option;
        settings.saveSettings();
        if (option === state.language) {
          shell.closeDialog();
          return;
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('lang');
        window.history.replaceState({mobileSettings: true}, '', url);
        window.location.reload();
      }));
    }
    shell.showDialog(panel);
  });
  language.insertAdjacentHTML('afterbegin', LANGUAGE_ICON);
  const titleCard = mobileElement('div', 'mobile-settings-version');
  const title = document.createElement('span');
  title.textContent = texts.getAppText('title');
  titleCard.append(title);
  const store = link('Google Play', 'https://play.google.com/store/apps/details?id=net.godfield');
  store.classList.add('mobile-settings-store');
  screen.append(createVolumeRow(), language, titleCard, store);

  const credit = (key: string, major = false) => textPair(
    texts.getSettingsText(key),
    texts.getSettingsText(`${key}Credit`),
    major ? 'mobile-settings-credit major' : 'mobile-settings-credit',
  );
  const design = credit('design', true);
  design.classList.add('mobile-settings-design');
  const author = link('X @guuji', 'https://x.com/guuji');
  author.classList.add('mobile-settings-author');
  screen.append(design, author, credit('art', true));
  for (const key of ['soundMaterials', 'ptTranslation', 'zhHansTranslation', 'frTranslation', 'zhHantTranslation',
    'koTranslation', 'ruTranslation', 'esTranslation', 'trTranslation']) screen.append(credit(key));

  const privacy = link(texts.getSettingsText('privacyPolicy'), 'https://godfield.net/privacy');
  privacy.classList.add('mobile-settings-privacy');
  const deletionLabel = texts.getSettingsText('deleteAccount');
  const deletion = button(deletionLabel, 'mobile-settings-action mobile-settings-delete', () => {
    const panel = mobileDialog('mobile-settings-delete-panel', deletionLabel);
    const heading = document.createElement('strong');
    heading.append(createFittedLabel(deletionLabel));
    const confirm = button(texts.getSettingsText('delete'), 'mobile-settings-action', () =>
      whileDisabled(confirm, async () => {
        await deleteAccount();
        shell.closeDialog();
      }));
    panel.append(heading, confirm);
    shell.showDialog(panel);
  });
  screen.append(privacy, deletion);
  return screen;
}
