import {radius, screen} from '../ui/theme';
import {colors} from '../ui/palette';
import {createTextElement} from '../ui/elements';
import {createItemReferenceMenu, createReferenceButton} from '../reference/menu';
import {createVolumeControl} from '../ui/audio-controls';
import {TextAlignmentLeft} from '../domain/enums';
import {createFullScreenPanel} from '../ui/panels';
import {HomePage} from './home-page';
import {registerApplication} from './runtime';
import {state} from './state';
import {BACK_ICON, REFERENCE_ICON} from '../ui/icons';
import {createMobileIconButton} from '../ui/mobile-controls';

export function createHomePage(): HomePage {
  const header = createFullScreenPanel();
  const footer = createFullScreenPanel();
  const title = createTextElement('', 24, 130, 4, 330);
  const subtitle = createTextElement('', screen.desktopBarHeight, 10, null, 200);
  const reference = createItemReferenceMenu();
  const element = document.createElement('div');
  const homePage = new HomePage(header, footer, title, subtitle, reference, element);
  homePage.applyElementStyles(element, screen.homeHeight, null, null, screen.width);
  title.setBorderRadius(radius.small);
  title.setBackgroundColor(colors.brand);
  title.setTextAlignment(TextAlignmentLeft);
  title.applyTextStyle(22, colors.mintLight, true);
  header.append(title);
  const desktopReference = createReferenceButton();
  title.domElement.classList.add('desktop-room-chrome');
  desktopReference.domElement.classList.add('desktop-room-chrome');
  header.append(desktopReference);
  header.domElement.classList.add('room-canvas-header');
  const battleNavigation = document.createElement('div');
  battleNavigation.className = 'mobile-room-navigation';
  battleNavigation.append(
    createMobileIconButton('mobile-room-back', 'Back', BACK_ICON, () => homePage.navigateMobileBack()),
    createMobileIconButton('mobile-room-reference', state.translations.getReferenceText('reference'), REFERENCE_ICON, () => homePage.toggleReferenceMenu()),
    homePage.battleViewport.title,
  );
  header.domElement.append(battleNavigation);
  homePage.append(header);
  footer.setTop(screen.desktopBarHeight + screen.height);
  subtitle.applyNormalTextStyle(20, colors.mintLight);
  footer.append(subtitle);
  footer.append(createVolumeControl());
  homePage.append(footer);
  registerApplication(homePage);
  return homePage;
}
