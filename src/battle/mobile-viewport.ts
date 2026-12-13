import type { HomePage } from '../app/home-page';
import { state } from '../app/state';
import type { RoomController } from '../rooms/room-controller';
import { HomeDialogLayer } from '../ui/home-controls';
import { fitLabels, mobileElement } from '../ui/mobile-controls';
import { mobileBarHeight, mobileStageScale } from '../ui/mobile-layout';
import { colors } from '../ui/palette';
import { screen } from '../ui/theme';
import { AbandonGameDialog } from './action-panels';

const gfBadge = {height: 36, width: 140, widthWithLimit: 180, fontSize: 28, textTop: 1};
const desktopDialog = {width: screen.width, height: screen.height, scale: 1};

/** Size the shared home canvas for Battle and restore it on exit or desktop resize. */
export class BattleViewport {
  readonly dock = mobileElement('div', 'mobile-battle-dock');
  readonly name = mobileElement('span', 'mobile-footer-name');
  readonly title = mobileElement('span', 'mobile-battle-title');
  private dialogBounds: {width: number; height: number; scale: number} = desktopDialog;

  constructor() {
    this.dock.hidden = true;
    this.title.dataset.fitText = '';
  }

  fitDialog(dialog: HomeDialogLayer): void {
    const {width, height, scale} = this.dialogBounds;
    dialog.fit(width, height, scale);
  }

  refresh(home: HomePage, room: RoomController | null): void {
    const {domElement: canvasContent, header, footer: desktopFooter} = home;
    room?.mobilePrivateLobby?.mountFloatingMessages();
    const game = room?.gamePage;
    const banner = home.banner instanceof HomeDialogLayer ? home.banner : null;
    if (game && banner?.content instanceof AbandonGameDialog) banner.content.setLayout(game.mobileViewport);
    const canvas = canvasContent.parentElement;
    const footer = game?.mobileViewport
      ? room?.mobilePrivateLobby?.footer ?? (game.board.mobileLayout ? undefined : this.name)
      : undefined;
    this.dock.hidden = footer === undefined;
    if ((footer ?? null) !== this.dock.firstElementChild) {
      this.dock.replaceChildren(...(footer ? [footer] : []));
    }
    if (!game?.mobileViewport || canvas === null || room === null) {
      if (!canvasContent.classList.contains('mobile-battle-canvas')) return;
      canvasContent.classList.remove('mobile-battle-canvas', 'mobile-landscape-battle');
      home.setHeight(screen.homeHeight);
      header.setHeight(screen.desktopBarHeight);
      header.setElementBounds({width: screen.width, left: 0});
      desktopFooter.domElement.style.display = '';
      this.dialogBounds = desktopDialog;
      if (banner) {
        banner.setTop(screen.desktopBarHeight);
        this.fitDialog(banner);
      }
      if (room !== null) {
        room.setTop(screen.desktopBarHeight);
        room.setHeight(screen.height);
      }
      return;
    }

    const portrait = game.board.mobileLayout;
    if (!canvasContent.classList.contains('mobile-battle-canvas')) canvas.scrollTop = 0;
    canvasContent.classList.add('mobile-battle-canvas');
    canvasContent.classList.toggle('mobile-landscape-battle', !portrait);
    const {clientWidth: width, clientHeight: height} = canvas;
    if (!width || !height) return;
    const viewportBodyHeight = Math.max(1, height - mobileBarHeight);
    const scale = mobileStageScale(width, viewportBodyHeight, !portrait);
    const headerHeight = mobileBarHeight / scale;
    this.title.textContent = home.mode ? state.translations.getModeNamesText(home.mode.key) : '';
    const bodyHeight = viewportBodyHeight / scale;
    const headerWidth = width / scale;
    const headerLeft = (screen.width - headerWidth) / 2;
    canvasContent.style.setProperty('--room-header-left', `${headerLeft}px`);
    canvasContent.style.setProperty('--room-header-width', `${headerWidth}px`);
    canvasContent.style.setProperty('--room-header-height', `${headerHeight}px`);
    canvasContent.style.setProperty('--room-scale', String(scale));
    home.setHeight(headerHeight + bodyHeight);
    header.setHeight(headerHeight);
    header.setElementBounds({width: headerWidth, left: headerLeft});
    this.dialogBounds = {width: headerWidth, height: bodyHeight, scale: portrait ? 1 : 1 / scale};
    if (banner) this.fitDialog(banner);
    desktopFooter.domElement.style.display = 'none';
    room.setTop(headerHeight);
    room.setHeight(bodyHeight);
    const stageTop = portrait ? 0 : (bodyHeight - screen.height) / 2;
    game.setTop(stageTop);
    if (portrait) game.setHeight(bodyHeight);
    for (const backdrop of [game.turnMessage, game.fogOverlay]) {
      backdrop.setPosition(portrait ? 0 : headerLeft, -stageTop);
      backdrop.setSize(bodyHeight, headerWidth);
    }
    const badge = game.tiebreakBadge;
    badge.domElement.style.borderRadius = `${gfBadge.height / 2 / scale}px`;
    const badgeWidth = badge.maxCount === null ? gfBadge.width : gfBadge.widthWithLimit;
    canvasContent.style.setProperty('--room-badge-width', `${badgeWidth / scale}px`);
    badge.setSize(gfBadge.height / scale, badgeWidth / scale);
    badge.countLabel.setSize(badge.getHeight(), badge.getWidth());
    badge.countLabel.applyTextStyle(gfBadge.fontSize / scale, colors.orangeDark, true);
    badge.countLabel.setTop(gfBadge.textTop / scale);
    badge.setPosition((headerWidth - badge.getWidth()) / 2, (headerHeight - badge.getHeight()) / 2);
    if (!portrait) fitLabels(header.domElement);
    if (footer === this.name) fitLabels(this.dock);
  }
}
