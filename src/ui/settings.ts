import { mobileSoundButton, createFittedLabel, mobileDialog, mobileElement, whileDisabled } from './mobile-controls';
import { getApplication, getSettings, state } from '../app/runtime';
import { allLanguages } from '../domain/enums';
import { playSound, sounds } from '../services/audio';
import { LANGUAGE_ICON } from './icons';
import { createVolumeRow } from './mobile-volume';
import type { MobileMainMenu } from './mobile-main-menu';

import {surfaceSize, radius, screen} from './theme';
import {colors} from './palette';
import {AnimatedElement, ChangeHandler, GameElement, createImageContainer, createInteractiveElement} from './elements';
import {ActionCard, Card, applySurface, appendLabel} from './components';
import {LanguageOption, SettingsContent} from './decorative';
import {createSettingsButton, ScrollablePage} from './home-controls';

const author = {label: 'X @guuji', url: 'https://x.com/guuji'};
const creditKeys = ['soundMaterials', 'ptTranslation', 'zhHansTranslation', 'frTranslation', 'zhHantTranslation',
  'koTranslation', 'ruTranslation', 'esTranslation', 'trTranslation'];

function creditText(key: string) {
  const texts = state.translations;
  return {heading: texts.getSettingsText(key), credit: texts.getSettingsText(key + 'Credit')};
}

class LanguageDropdown extends ChangeHandler {
  renderLanguageDropdown(): void {
    this.setBorderRadius(radius.small);
    this.applyNormalTextStyle(25, colors.brand);
    this.setBorder(2, colors.olive);
    for (const language of allLanguages) {
      const option = document.createElement('option');
      option.value = language.key;
      option.text = state.translations.langNames.get(language.key) ?? '';
      this.domElement.add(option);
    }
    this.domElement.value = state.language.key;
    this.setChangeHandler(() => {
      if (this.domElement.value !== state.language.key) {
        getApplication();
        window.location.href = `/?lang=${this.domElement.value}`;
      }
    });
  }
}
function createLanguageDropdown(): LanguageDropdown {
  const element = document.createElement('select'),
    dropdown = new LanguageDropdown(element);
  dropdown.applyElementStyles(element, 40, 440, null, 200);
  dropdown.setBackgroundColor(colors.inputYellow);
  dropdown.renderLanguageDropdown();
  return dropdown;
}
function creditRow(key: string, major = false): Card {
  const {heading, credit} = creditText(key);
  const row = new Card(document.createElement('div'));
  const width = screen.width;
  const height = major ? 40 : 30;
  row.applySurface({height: major ? 90 : 60, width});
  row.appendLabel({text: heading, height, left: null, top: null, width, size: major ? 30 : 20, color: colors.leaf, fit: true});
  row.appendLabel({text: credit, height: major ? 50 : 30, left: null, top: height, width, size: major ? 40 : 24, color: colors.leaf, bold: true, fit: true});
  return row;
}
function createSettingsLink(caption: string, url: string, width: number): LanguageOption {
  const element = document.createElement('div'),
    button = new LanguageOption(element);
  button.renderCard({
    height: 40, width, radius: radius.small,
    background: colors.leaf,
    insetBorder: {width: 1, color: colors.cream, inset: 2},
    label: {
      text: caption, height: 40, left: 10, top: null, width: width - 20,
      size: 25, color: colors.cream, fit: true
    }
  });
  button.initializeClickable();
  const anchor = document.createElement('a');
  anchor.href = url;
  new GameElement(anchor).applyElementStyles(anchor, button.getHeight(), null, null, button.getWidth());
  for (const corner of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'] as const) anchor.style[corner] = element.style[corner] || '0px';
  button.interactionOverlay!.domElement.append(anchor);
  return button;
}
class DeleteAccountAction extends ActionCard {
  renderDeleteAccountAction(): void {
    this.renderCard({
      ...surfaceSize.settingsAction, radius: radius.small,
      background: colors.leaf,
      insetBorder: {width: 1, color: colors.cream, inset: 2},
      label: {
        text: state.translations.getSettingsText('deleteAccount'),
        height: 40, left: 10, top: null, width: 380,
        size: 25, color: colors.cream, fit: true
      }
    });
    this.applyAction(() => {
      playSound(sounds.click);
      getApplication().createHomeDimmer(createDeleteAccountConfirmation());
    });
  }
}
function createDeleteAccountAction(): DeleteAccountAction {
  const element = document.createElement('div'),
    button = new DeleteAccountAction(element);
  button.renderDeleteAccountAction();
  return button;
}
class DeleteAccountConfirmation extends Card {
  confirmDeleteAccount(): void {
    this.applySurface({...surfaceSize.dialog, radius: radius.large, background: colors.roseWhisper});
    this.appendLabel({
      text: state.translations.getSettingsText('deleteAccount'),
      height: 70, left: 10, top: 40, width: 460,
      size: 60, color: colors.red, bold: true, fit: true
    });
    const button = createInteractiveElement(100, 20, 150, 440);
    applySurface(button, {
      ...surfaceSize.action, left: 20, top: 150, radius: radius.large,
      background: colors.red,
      insetBorder: {width: 2, color: colors.roseWhisper, inset: 4}
    });
    appendLabel(button, {
      text: state.translations.getSettingsText('delete'),
      height: 100, left: 10, top: null, width: 420,
      size: 60, color: colors.roseWhisper, bold: true, fit: true
    });
    button.initializeClickable();
    button.setActionHandler(async () => {
      playSound(sounds.click);
      const application = getApplication();
      await application.deleteFirebaseUser();
      application.setHomeBanner(null);
      return null;
    });
    this.domElement.append(button.domElement);
  }
}
function createDeleteAccountConfirmation(): DeleteAccountConfirmation {
  const element = document.createElement('div'),
    dialog = new DeleteAccountConfirmation(element);
  dialog.confirmDeleteAccount();
  return dialog;
}
class CreditsPage extends AnimatedElement<HTMLDivElement> {
  renderCreditsPage(): void {
    const texts = state.translations,
      element = document.createElement('div'),
      header = new SettingsContent(element);
    header.applySurface({...surfaceSize.settingsHeader, left: 340, radius: radius.medium, insetBorder: {width: 2, color: colors.leaf, inset: 2}});
    header.appendLabel({
      text: texts.getAppText('title'),
      height: 80, left: 10, top: null, width: 380,
      size: 30, color: colors.leaf, bold: true, fit: true
    });
    element.style.top = '0px';
    this.domElement.append(element);
    const design = creditRow('design', true);
    design.domElement.style.top = '120px';
    this.domElement.append(design.domElement);
    const authorLink = createSettingsLink(author.label, author.url, 200);
    authorLink.domElement.style.left = '440px';
    authorLink.domElement.style.top = '210px';
    this.domElement.append(authorLink.domElement);
    const art = creditRow('art', true);
    art.domElement.style.top = '290px';
    this.domElement.append(art.domElement);
    let top = 410;
    for (const key of creditKeys) {
      const row = creditRow(key);
      row.domElement.style.top = `${top}px`;
      this.domElement.append(row.domElement);
      top += 80;
    }
    top += 20;
    const privacy = createSettingsLink(texts.getSettingsText('privacyPolicy'), '/privacy', 400);
    privacy.domElement.style.left = '340px';
    privacy.domElement.style.top = `${top}px`;
    this.domElement.append(privacy.domElement);
    top += 80;
    const deletion = createDeleteAccountAction();
    deletion.domElement.style.left = '340px';
    deletion.domElement.style.top = `${top}px`;
    this.domElement.append(deletion.domElement);
    this.domElement.style.height = `${top + 80}px`;
  }
}

export function createDesktopSettings(footer: HTMLElement) {
  const settings = createSettingsButton(),
    element = document.createElement('div'),
    panel = new ScrollablePage(settings, element);
  panel.applyElementStyles(element, screen.height, null, screen.desktopBarHeight, screen.width);
  element.style.overflowY = 'scroll';
  panel.setBackgroundColor(colors.cream);
  const icon = createImageContainer(LANGUAGE_ICON, 40, 390, 50, 40).domElement;
  icon.style.color = colors.olive;
  element.append(icon);
  const languages = createLanguageDropdown().domElement;
  languages.style.top = '50px';
  element.append(languages);
  const creditsElement = document.createElement('div'),
    credits = new CreditsPage(creditsElement);
  credits.applyElementStyles(creditsElement, null, null, null, screen.width);
  credits.renderCreditsPage();
  creditsElement.style.top = '200px';
  element.append(creditsElement);
  footer.append(settings.domElement);
  return panel;
}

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

  const credit = (key: string, major = false) => {
    const {heading, credit} = creditText(key);
    return textPair(heading, credit, major ? 'mobile-settings-credit major' : 'mobile-settings-credit');
  };
  const design = credit('design', true);
  design.classList.add('mobile-settings-design');
  const authorLink = link(author.label, author.url);
  authorLink.classList.add('mobile-settings-author');
  screen.append(design, authorLink, credit('art', true));
  for (const key of creditKeys) screen.append(credit(key));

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
