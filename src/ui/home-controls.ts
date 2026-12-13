import {surfaceSize, radius} from './theme';
import {colors} from './palette';
import {BACK_ICON, SETTINGS_ICON} from './icons';
import { AnimatedElement, InteractiveElement, createAnimatedContainer, createImageContainer } from './elements';
import { ActionCard, applySurface, appendLabel } from './components';
import { DisposablePanel } from './decorative';
import { getApplication, state } from '../app/runtime';
import { GameModeDuel } from '../domain/enums';
import { useMobileLayout } from './mobile-layout';
import {sounds, playSound} from '../services/audio';
import { RoomController } from '../rooms/room-controller';
export class BackButton extends ActionCard {
  renderBackButton(): void {
    const background = createAnimatedContainer(24, 10, 3, 100);
    applySurface(background, {...surfaceSize.headerLabel, left: 10, top: 3, radius: radius.small, background: colors.mintLight});
    this.domElement.append(background.domElement);
    const icon = createImageContainer(BACK_ICON, 30, 45, null, 30);
    icon.domElement.style.color = colors.brand;
    this.domElement.append(icon.domElement);
    this.applyAction(() => this.navigateBack());
  }
  async navigateBack(): Promise<void> {
    playSound(sounds.click);
    const application = getApplication();
    if (application.referenceMenu.domElement.isConnected) {
      application.setReferenceMenuVisible(false);
      return;
    }
    if (application.banner !== null) {
      application.setHomeBanner(null);
      return;
    }
    if (application.dialog instanceof ScrollablePage) {
      application.showCreditsPage(false);
      return;
    }
    if (application.dialog instanceof RoomController) {
      const room = application.dialog,
        game = room.gamePage;
      if (game === null && room.mode === GameModeDuel && !useMobileLayout()) return;
      if (game !== null && game.showReconnectPromptIfNeeded()) return;
      await room.leaveCurrentRoom();
      return;
    }
    if (application.mode == null) application.setHomeTitle(null);
    application.openHomePage(null);
  }
}
export function createBackButton(): BackButton {
  const element = document.createElement('div'),
    button = new BackButton(element);
  button.applyElementStyles(element, 30, null, null, 120);
  element.classList.add('desktop-room-chrome');
  button.renderBackButton();
  return button;
}
export class SettingsButton extends ActionCard {
  renderSettingsButton(): void {
    const background = createAnimatedContainer(24, 10, 3, 180);
    applySurface(background, {...surfaceSize.headerButton, left: 10, top: 3, radius: radius.small, background: colors.mintLight});
    const icon = createImageContainer(SETTINGS_ICON, 24, 10, null, 24);
    icon.domElement.style.color = colors.brand;
    background.domElement.append(icon.domElement);
    appendLabel(background, {
      text: state.translations.getSettingsText('settings'),
      height: 24, left: 40, top: null, width: 100,
      size: 20, color: colors.brand, fit: true
    });
    this.domElement.append(background.domElement);
    this.applyAction(() => {
      playSound(sounds.click);
      const application = getApplication();
      if (application.referenceMenu.domElement.isConnected) {
        application.setReferenceMenuVisible(false);
        application.showCreditsPage(true);
      } else application.showCreditsPage(!(application.dialog instanceof ScrollablePage));
    });
  }
}
export function createSettingsButton(): SettingsButton {
  const element = document.createElement('div'),
    button = new SettingsButton(element);
  button.applyElementStyles(element, 30, 440, null, 200);
  button.renderSettingsButton();
  return button;
}
export class HomePageLayer extends DisposablePanel {
  constructor(public contentWidget: SettingsButton, element: HTMLDivElement) {
    super(element);
  }
  override dispose(_unused?: unknown): void {
    this.contentWidget.dispose(0);
    this.disposeElement(0);
  }
}
export class ScrollablePage extends HomePageLayer {}
export class HomeDialogLayer extends AnimatedElement<HTMLDivElement> {
  constructor(
    public contentWidget: InteractiveElement,
    public readonly content: AnimatedElement,
    private readonly stage: HTMLElement,
    element: HTMLDivElement,
  ) {
    super(element);
  }

  fit(width: number, height: number, maxScale: number): void {
    this.setSize(height, width);
    this.contentWidget.setSize(height, width);
    const contentWidth = this.content.getWidth();
    const contentHeight = this.content.getHeight();
    const scale = Math.min(maxScale, width / contentWidth, height / contentHeight);
    Object.assign(this.stage.style, {
      left: `${(width - contentWidth * scale) / 2}px`,
      top: `${(height - contentHeight * scale) / 2}px`,
      width: `${contentWidth}px`,
      height: `${contentHeight}px`,
      transform: `scale(${scale})`,
    });
  }
}
