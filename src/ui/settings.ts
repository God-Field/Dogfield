import type {HomePage} from '../app/home-page';
import {getSettings, state} from '../app/runtime';
import {allLanguages} from '../domain/enums';
import {playSound, sounds} from '../services/audio';
import {ActionCard, Card} from './components';
import {ChangeHandler, GameElement, createAnimatedContainer, createImageContainer} from './elements';
import {createSettingsButton, ScrollablePage} from './home-controls';
import {LANGUAGE_ICON} from './icons';
import {createFittedLabel, mobileDialog, mobileElement, mobileSoundButton, whileDisabled} from './mobile-controls';
import {colors} from './palette';
import {surfaceSize, radius, screen} from './theme';

function mobileLink(text: string, href: string, style: string) {
  const link = mobileElement('a', 'mobile-settings-action ' + style);
  link.append(createFittedLabel(text));
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  link.addEventListener('click', () => playSound(sounds.click));
  return link;
}

function desktopAction(text: string, width: number = surfaceSize.settingsAction.width) {
  const height = surfaceSize.settingsAction.height;
  return new ActionCard(document.createElement('div')).renderCard({
    height, width, radius: radius.small, background: colors.leaf,
    insetBorder: {width: 1, color: colors.cream, inset: 2},
    label: {text, height, left: 10, top: null, width: width - 20, size: 25, color: colors.cream, fit: true}
  });
}

function desktopLink(text: string, href: string, width?: number) {
  const button = desktopAction(text, width);
  button.initializeClickable();
  const anchor = document.createElement('a');
  anchor.href = href;
  new GameElement(anchor).applyElementStyles(anchor, button.getHeight(), null, null, button.getWidth());
  anchor.style.borderRadius = 'inherit';
  button.interactionOverlay!.domElement.append(anchor);
  return button;
}

function languageControls(app: HomePage) {
  const texts = state.translations;
  const label = texts.getSettingsText('language');
  const languages = allLanguages.map(language => ({language, name: texts.langNames.get(language.key)}));
  const select = document.createElement('select');
  const dropdown = new ChangeHandler(select);
  dropdown.applyElementStyles(select, 40, 440, 50, 200);
  dropdown.setBackgroundColor(colors.inputYellow);
  dropdown.setBorderRadius(radius.small);
  dropdown.applyNormalTextStyle(25, colors.brand);
  dropdown.setBorder(2, colors.olive);
  select.setAttribute('aria-label', label);
  for (const {language, name} of languages) select.add(new Option(name ?? '', language.key));
  select.value = state.language.key;
  dropdown.setChangeHandler(() => {
    if (select.value !== state.language.key) window.location.href = `/?lang=${select.value}`;
  });
  const icon = createImageContainer(LANGUAGE_ICON, 40, 390, 50, 40).domElement;
  icon.style.color = colors.olive;

  const sortedLanguages = [...languages].sort((a, b) => a.language.key.localeCompare(b.language.key));
  const mobile = mobileSoundButton('mobile-settings-control mobile-settings-language', () => {
    const panel = mobileDialog('mobile-settings-language-panel', label);
    for (const {language, name} of sortedLanguages) {
      panel.append(mobileSoundButton('mobile-settings-action', () => {
        const settings = getSettings();
        settings.language = language;
        settings.saveSettings();
        if (language === state.language) return app.mobileMenu.closeDialog();
        const url = new URL(window.location.href);
        url.searchParams.delete('lang');
        window.history.replaceState({mobileSettings: true}, '', url);
        window.location.reload();
      }, createFittedLabel(name ?? language.key)));
    }
    app.mobileMenu.showDialog(panel);
  }, createFittedLabel(label));
  mobile.insertAdjacentHTML('afterbegin', LANGUAGE_ICON);
  return {icon, select, mobile};
}

function deleteAccountControls(app: HomePage) {
  const title = state.translations.getSettingsText('deleteAccount');
  const label = state.translations.getSettingsText('delete');
  const confirm = async (dismiss: () => void) => {
    await app.deleteFirebaseUser();
    dismiss();
  };
  const desktop = desktopAction(title).applyAction(() => {
    playSound(sounds.click);
    const dialog = new Card(document.createElement('div'));
    dialog.applySurface({...surfaceSize.dialog, radius: radius.large, background: colors.roseWhisper});
    dialog.appendLabel({
      text: title, height: 70, left: 10, top: 40, width: 460,
      size: 60, color: colors.red, bold: true, fit: true
    });
    const button = new ActionCard(document.createElement('div')).renderCard({
      ...surfaceSize.action, left: 20, top: 150, radius: radius.large, background: colors.red,
      insetBorder: {width: 2, color: colors.roseWhisper, inset: 4},
      label: {text: label, height: 100, left: 10, top: null, width: 420, size: 60, color: colors.roseWhisper, bold: true, fit: true}
    });
    button.applyAction(() => {
      playSound(sounds.click);
      return confirm(() => app.setHomeBanner(null));
    });
    dialog.domElement.append(button.domElement);
    app.createHomeDimmer(dialog);
  });
  const mobile = mobileSoundButton('mobile-settings-action mobile-settings-delete', () => {
    const dialog = mobileDialog('mobile-settings-delete-panel', title);
    const heading = document.createElement('strong');
    heading.append(createFittedLabel(title));
    const button = mobileSoundButton('mobile-settings-action', () =>
      whileDisabled(button, () => confirm(() => app.mobileMenu.closeDialog())), createFittedLabel(label));
    dialog.append(heading, button);
    app.mobileMenu.showDialog(dialog);
  }, createFittedLabel(title));
  return {desktop, mobile};
}

export function createSettings(app: HomePage) {
  const texts = state.translations;
  const settings = createSettingsButton();
  const desktop = new ScrollablePage(settings, document.createElement('div'));
  desktop.applyElementStyles(desktop.domElement, screen.height, null, screen.desktopBarHeight, screen.width);
  desktop.domElement.style.overflowY = 'scroll';
  desktop.setBackgroundColor(colors.cream);
  app.footer.domElement.append(settings.domElement);
  const mobile = mobileElement('section', 'mobile-settings-screen');
  const language = languageControls(app);
  desktop.domElement.append(language.icon, language.select);
  mobile.append(app.volumeControl.mobile.row, language.mobile);

  // Desktop uses positioned rows. Mobile lays out the same content in document order.
  const credits = createAnimatedContainer(null, null, 200, screen.width);
  desktop.domElement.append(credits.domElement);
  let top = 0;
  function append(row: Card | ActionCard, mobileRow: HTMLElement, gap: number) {
    row.setPosition((screen.width - row.getWidth()) / 2, top);
    credits.domElement.append(row.domElement);
    mobile.append(mobileRow);
    top += row.getHeight() + gap;
  }

  function link(text: string, href: string, style: string, width?: number, mobileHref = href) {
    append(desktopLink(text, href, width), mobileLink(text, mobileHref, style), 40);
  }

  function credit(key: string, major = false, gap = 20) {
    const heading = texts.getSettingsText(key);
    const value = texts.getSettingsText(key + 'Credit');
    const width = screen.width;
    const height = major ? 40 : 30;
    const row = new Card(document.createElement('div')).applySurface({height: major ? 90 : 60, width});
    row.appendLabel({text: heading, height, left: null, top: null, width, size: major ? 30 : 20, color: colors.leaf, fit: true});
    row.appendLabel({text: value, height: major ? 50 : 30, left: null, top: height, width, size: major ? 40 : 24, color: colors.leaf, bold: true, fit: true});
    const pair = mobileElement('div', 'mobile-settings-credit');
    if (major) pair.classList.add('major');
    if (key === 'design') pair.classList.add('mobile-settings-design');
    pair.append(mobileElement('span', '', heading), mobileElement('span', '', value));
    append(row, pair, gap);
  }

  const title = texts.getAppText('title');
  const header = new Card(document.createElement('div')).renderCard({
    ...surfaceSize.settingsHeader, radius: radius.medium, insetBorder: {width: 2, color: colors.leaf, inset: 2},
    label: {text: title, height: 80, left: 10, top: null, width: 380, size: 30, color: colors.leaf, bold: true, fit: true}
  });
  const titleCard = mobileElement('div', 'mobile-settings-version');
  titleCard.append(mobileElement('span', '', title));
  append(header, titleCard, 40);
  mobile.append(mobileLink('Google Play', 'https://play.google.com/store/apps/details?id=net.godfield', 'mobile-settings-store'));

  credit('design', true, 0);
  link('X @guuji', 'https://x.com/guuji', 'mobile-settings-author', 200);
  credit('art', true, 30);
  for (const key of ['soundMaterials', 'ptTranslation', 'zhHansTranslation', 'frTranslation', 'zhHantTranslation',
    'koTranslation', 'ruTranslation', 'esTranslation', 'trTranslation']) credit(key);

  top += 20;
  link(texts.getSettingsText('privacyPolicy'), '/privacy', 'mobile-settings-privacy', surfaceSize.settingsAction.width, 'https://godfield.net/privacy');
  const deletion = deleteAccountControls(app);
  append(deletion.desktop, deletion.mobile, 40);
  credits.setHeight(top);
  return {desktop, mobile};
}
