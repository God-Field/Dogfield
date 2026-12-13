import {ActionCard, Card} from './components';
import {createImageContainer} from './elements';
import {radius, screen, surfaceSize} from './theme';
import {colors} from './palette';
import {FullScreenPanel, MessageBar} from './decorative';

export function createFullScreenPanel(): FullScreenPanel {
  const element = document.createElement('div');
  const panel = new FullScreenPanel(element);
  panel.applySurface({height: screen.desktopBarHeight, width: screen.width, background: colors.brand});
  return panel;
}

export class BarButton extends ActionCard {
  renderButton(left: number, iconMarkup: string, text: string, action: () => unknown, fit = true): void {
    this.applySurface({height: screen.desktopBarHeight, left, width: 200});
    const background = new Card(document.createElement('div'));
    background.applySurface({...surfaceSize.headerButton, left: 10, top: 3, radius: radius.small, background: colors.mintLight});
    const icon = createImageContainer(iconMarkup, 24, 10, null, 24);
    icon.domElement.style.color = colors.brand;
    background.domElement.append(icon.domElement);
    background.appendLabel({text, height: 24, left: 40, top: null, width: 100, size: 20, color: colors.brand, fit});
    this.domElement.append(background.domElement);
    this.applyAction(action);
  }
}

export function createMessageBar(input: string, isEnabled: boolean, nativeMobile = false): MessageBar {
  const width = nativeMobile ? 500 : isEnabled ? 380 : 480;
  const inset = nativeMobile ? 25 : 10;
  const element = document.createElement('div');
  const messageBar = new MessageBar(element);
  messageBar.renderCard({
    height: 90, width, radius: nativeMobile ? 30 : radius.large,
    background: colors.creamYellow,
    border: {width: nativeMobile ? 5 : 4, color: colors.tan},
    label: {
      text: input, height: 90, left: inset, top: null, width: width - inset * 2,
      size: nativeMobile ? 70 : 60, color: colors.text, bold: true, fit: true
    }
  });
  messageBar.initializeClickable();
  return messageBar;
}
