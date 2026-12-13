import {radius, screen} from './theme';
import {colors} from './palette';
import {FullScreenPanel, MessageBar} from './decorative';

export function createFullScreenPanel(): FullScreenPanel {
  const element = document.createElement('div');
  const panel = new FullScreenPanel(element);
  panel.applySurface({height: screen.desktopBarHeight, width: screen.width, background: colors.brand});
  return panel;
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
