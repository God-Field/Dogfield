import type {HomePage} from '../app/home-page';
import {getSettings, state} from '../app/runtime';
import {sounds, playSound} from '../services/audio';
import {getUserNameWidth} from '../shared/text';
import {Timestamp} from '../shared/timestamp';
import {trimText} from '../shared/values';
import {createScreenBackground, createStoreBadge} from './assets';
import {StoreBadges} from './decorative';
import {createImageElement, createLinkElement} from './elements';
import {createSettingsButton, HomePageLayer} from './home-controls';
import {mobileElement} from './mobile-controls';
import {desktopTextForm, mobileTextForm, shareInputValue, type TextForm} from './text-form';
import {screen, timestampWindow} from './theme';
import {createColumn, createSizedBox} from './widget-layout';

const maxNameWidth = 18;

async function submitName(application: HomePage, input: string) {
  const settings = getSettings();
  playSound(sounds.click);
  let name = trimText(input);
  while (getUserNameWidth(name) > maxNameWidth) {
    const characters = Array.from(name);
    if (!characters.length) break;
    characters.pop();
    name = characters.join('');
  }
  if (name !== settings.userName) {
    settings.userName = name;
    settings.clearRoomHistorySettings();
    settings.saveSettings();
  }
  if (name.length === 0) return;
  await application.ensureFirebaseUser();
  application.setHomeTitle(name);
  application.submitAccountAction();
  application.preloadGameAssets();
  const previous = settings.lastGameUpdatedAt,
    threshold = new Timestamp(Date.now(), 0, false).addMicroseconds(-timestampWindow.restore),
    canRestore = previous !== null && threshold.isBefore(previous);
  const mode = canRestore ? settings.lastMode : null,
    roomId = canRestore ? settings.lastRoomId : null;
  settings.clearRoomHistorySettings();
  settings.saveSettings();
  if (mode !== null && roomId !== null) application.isRestoringRoom = true;
  application.renderHomePage(mode, roomId);
}

export function createHome(application: HomePage) {
  const texts = state.translations;
  let submitting = false;
  const fields: TextForm = {
    caption: texts.getHomeText('userName'),
    action: texts.getHomeText('setUserName'),
    value: getSettings().userName ?? '',
    desktopLimit: maxNameWidth,
    async submit(input) {
      if (submitting) return;
      submitting = true;
      editor.panel.domElement.style.pointerEvents = 'none';
      try {
        await submitName(application, input.value);
      } finally {
        submitting = false;
        editor.panel.domElement.style.pointerEvents = '';
      }
    },
  };
  const editor = desktopTextForm(fields, 'home');
  const settings = createSettingsButton(),
    element = document.createElement('div'),
    desktop = new HomePageLayer(settings, element);
  desktop.applyElementStyles(element, screen.height, null, screen.desktopBarHeight, screen.width);
  element.append(createScreenBackground('home').domElement);
  const logoWidth = 590;
  const logoHeight = 190;
  const logo = createImageElement('logo', logoHeight, logoWidth).domElement;
  logo.style.left = '240px';
  logo.style.top = '90px';
  element.append(logo);
  element.append(editor.panel.domElement);
  const badges = document.createElement('div');
  new StoreBadges(badges).applyElementStyles(badges, 100, 320, 530, 440);
  const apple = createLinkElement(`https://apps.apple.com/${state.language.getLanguageCode()}/app/id1536427424?l=${state.language.key}`, 70, null, 10, 180).domElement;
  apple.append(createStoreBadge('app-store', state.language.key, 180).domElement);
  badges.append(apple);
  const google = createLinkElement(`https://play.google.com/store/apps/details?id=net.godfield&hl=${state.language.key}`, 70, 240, 10, 200).domElement;
  google.append(createStoreBadge('google-play', state.language.key, 200).domElement);
  badges.append(google);
  element.append(badges);
  application.footer.domElement.append(settings.domElement);

  const mobileLogo = mobileElement('img', 'mobile-home-logo');
  mobileLogo.src = logo.src;
  mobileLogo.alt = texts.getAppText('title');
  mobileLogo.width = logoWidth;
  mobileLogo.height = logoHeight;
  mobileLogo.draggable = false;
  const {form, input, label, submit} = mobileTextForm(fields, 'mobile-home-form');
  input.enterKeyHint = 'go';
  shareInputValue(editor.input, input);
  form.append(createColumn([label, submit], 'end'));
  const formBox = mobileElement('div', 'mobile-home-form-box');
  formBox.append(form);
  const gap = createSizedBox({height: 100});
  gap.className = 'mobile-home-gap';
  const mobile = createColumn([mobileLogo, gap, formBox], 'center');
  mobile.className = 'mobile-home-tree';
  return {desktop, mobile};
}
