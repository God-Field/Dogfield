import {surfaceSize, radius, layer, opacity, duration} from '../ui/theme';
import {TRIANGLE_ICON, SQUARE_ICON, CIRCLE_ICON, MIRACLES_ICON} from '../ui/icons';
import { AnimatedElement, TextElement, createImageContainer, createTextElement } from '../ui/elements';
import { ActionCard, Card } from '../ui/components';
import { ItemImage } from '../ui/decorative';
import { getApplication, state } from '../app/runtime';
import { PlayerStatus, ItemDefinition } from '../domain/models';
import { Team, Curse, Guardian, CurseFog, CurseFlash, CurseDream, CurseDarkcloud, allTeams } from '../domain/enums';
import {colors, teamBackgroundColor, teamBorderColor} from '../ui/palette';
import { createItemArtwork, createCurseArtwork, createGuardianArtwork } from '../ui/assets';
import { RoomController } from '../rooms/room-controller';
import {sounds, playSound} from '../services/audio';
import { createCurseMediumIcon, createGuardianMediumIcon, createCombatCounterDetails } from './item-details';
function getGamePage() {
  const room = getApplication().dialog;
  if (!(room instanceof RoomController) || room.gamePage === null) throw new Error('No active battle');
  return room.gamePage;
}
export class PlayerNameRow extends Card {
  alias: string | null = null;
  constructor(public valueWidget: TextElement, element: HTMLDivElement) {
    super(element);
  }
  setDisabled(): void {
    this.valueWidget.domElement.style.color = colors.text;
    this.valueWidget.setOpacity(opacity.disabled);
  }
}
export function createPlayerNameRow(player: PlayerStatus, width: number, mobile = false, native = mobile): PlayerNameRow {
  const value = createTextElement('', null, null, null, null),
    element = document.createElement('div'),
    row = new PlayerNameRow(value, element);
  row.applySurface({
    height: mobile ? 60 : 40, width,
    corners: {topLeft: mobile ? 30 : 20, bottomLeft: mobile ? 30 : 20},
    background: teamBackgroundColor(player.team),
    border: {width: 1, color: teamBorderColor(player.team)!}
  });
  const icon = createSmallTeamIcon(player.team, mobile ? 30 : 20);
  icon.domElement.style.left = mobile ? '9px' : '7px';
  icon.setTop((row.getHeight() - icon.getHeight()) / 2);
  icon.domElement.style.zIndex = layer.raised;
  element.append(icon.domElement);
  // The app's landscape rows are its portrait rows at two-thirds size.
  const scale = mobile ? 1 : 2 / 3;
  if (native) value.setHeightLeftWidth(60 * scale, 39 * scale, 210 * scale);
  else value.setHeightLeftWidth(40, 30, 135);
  value.domElement.textContent = player.name;
  value.applyTextStyle(native ? 45 * scale : 25, player.userId === null ? colors.indigo : colors.brand, true);
  if (native) value.domElement.style.whiteSpace = 'nowrap';
  value.fitFontSize(native);
  element.append(value.domElement);
  return row;
}
export class StatGainRow extends AnimatedElement<HTMLDivElement> {
  constructor(public nameRow: PlayerNameRow, public ratingLabel: TextElement, public gainLabel: TextElement, element: HTMLDivElement) {
    super(element);
  }
}
export class CurseIcon extends AnimatedElement<HTMLDivElement> {
  renderCurseIcon(curse: Curse, mobile = false): void {
    const left = curse === CurseFog ? 223 : curse === CurseFlash ? 252 : curse === CurseDream ? 281 : curse === CurseDarkcloud ? 310 : 194;
    this.domElement.style.left = `${left * (mobile ? 1.5 : 1)}px`;
    this.domElement.style.top = mobile ? '36px' : '24px';
    const image = createCurseArtwork(curse, 'small');
    if (mobile) image.setSize(image.getHeight() * 1.5, image.getWidth() * 1.5);
    this.setSize(image.getHeight(), image.getWidth());
    this.domElement.append(image.domElement);
    this.setDetailPreviewHandler(() => getGamePage().showTurnOverlay(createCurseMediumIcon(curse)));
  }
}
export function createCurseIconWidget(curse: Curse, mobile = false): CurseIcon {
  const element = document.createElement('div'),
    icon = new CurseIcon(element);
  icon.applyElementStyles(element, null, null, null, null);
  icon.renderCurseIcon(curse, mobile);
  return icon;
}
export class GuardianIcon extends AnimatedElement<HTMLDivElement> {
  constructor(public guardian: Guardian, element: HTMLDivElement) {
    super(element);
  }
  renderGuardianIcon(_guardian: Guardian, mobile = false): void {
    this.domElement.style.left = mobile ? '510px' : '340px';
    const image = createGuardianArtwork(this.guardian, 'small');
    if (mobile) image.setSize(image.getHeight() * 1.5, image.getWidth() * 1.5);
    this.setSize(image.getHeight(), image.getWidth());
    this.domElement.append(image.domElement);
    this.setDetailPreviewHandler(() => getGamePage().showTurnOverlay(createGuardianMediumIcon(this.guardian)));
  }
}
export function createGuardianIconWidget(guardian: Guardian, mobile = false): GuardianIcon {
  const element = document.createElement('div'),
    icon = new GuardianIcon(guardian, element);
  icon.applyElementStyles(element, null, null, null, null);
  icon.renderGuardianIcon(guardian, mobile);
  return icon;
}
export class ElementBadge extends AnimatedElement<HTMLDivElement> {
  constructor(public model: ItemDefinition, element: HTMLDivElement) {
    super(element);
  }
  // Here `element` is the item model. Use `domElement` for the HTML node.
  override get element(): ItemDefinition {
    return this.model;
  }
  override set element(value: ItemDefinition) {
    this.model = value;
  }
  renderElementBadge(_model: ItemDefinition): void {
    const artwork = createItemArtwork(this.model);
    artwork.setSize(this.getHeight(), this.getWidth());
    this.domElement.append(artwork.domElement);
    this.setDetailPreviewHandler(() => getGamePage().showTurnOverlay(createCombatCounterDetails(this.model)));
  }
}
export function createElementBadge(model: ItemDefinition, mobile = false): ElementBadge {
  const element = document.createElement('div'),
    badge = new ElementBadge(model, element);
  badge.applyElementStyles(element, mobile ? 60 : 40, null, null, mobile ? 60 : 40);
  badge.renderElementBadge(model);
  return badge;
}
export class UsedMiraclesCounter extends ActionCard {
  renderUsedMiraclesCounter(mobile: boolean, native: boolean): void {
    this.domElement.classList.add('battle-miracles-action');
    const scale = mobile ? 1.5 : 1;
    const height = surfaceSize.usedMiracles.height * scale, width = surfaceSize.usedMiracles.width * scale;
    this.applySurface({
      height, width, left: 90, top: 360, radius: radius.medium * scale,
      background: colors.neutral,
      border: native ? undefined : {width: 2, color: colors.slate}
    });
    if (native) this.domElement.style.boxShadow = `inset 0 0 0 ${3 * scale}px ${colors.slate}`;
    const iconSize = native ? 32 * scale : 30;
    const icon = createImageContainer(MIRACLES_ICON, iconSize, native ? 12 * scale : 10, (height - iconSize) / 2, iconSize);
    icon.domElement.style.color = colors.slate;
    this.domElement.append(icon.domElement);
    const label = this.appendLabel({
      text: state.translations.getGameText('usedMiracles'),
      height, left: native ? 48 * scale : 50, top: null, width: native ? 194 * scale : 190,
      size: 30 * scale, color: colors.slate, align: 'left', fit: !native, nowrap: native
    });
    if (native) label.fitFontSize(true);
    this.applyAction(() => {
      playSound(sounds.click);
      const roster = getGamePage().playerRoster;
      roster.showView(roster.view === 'miracles' ? 'stats' : 'miracles');
    });
  }
}
export function createUsedMiraclesCounter(mobile: boolean, native: boolean): UsedMiraclesCounter {
  const element = document.createElement('div'),
    button = new UsedMiraclesCounter(element);
  button.renderUsedMiraclesCounter(mobile, native);
  return button;
}
export class RatingBadge extends ActionCard {
  renderRatingBadge(mobile = false): void {
    this.domElement.classList.add('battle-rating-action');
    this.applySurface({
      ...surfaceSize.ratingBadge, width: mobile ? 500 : surfaceSize.ratingBadge.width, radius: mobile ? 30 : radius.large,
      background: colors.lavender,
      border: {width: mobile ? 5 : 4, color: colors.blue}
    });
    this.appendLabel({
      text: state.translations.getDuelText('rating'),
      height: this.getHeight(), left: 10, top: null, width: this.getWidth() - 20,
      size: mobile ? 70 : 60, color: colors.blue, bold: true, fit: true
    });
    this.applyAction(() => {
      playSound(sounds.click);
      const roster = getGamePage().playerRoster;
      roster.showView(roster.view === 'rating' ? 'stats' : 'rating');
    });
  }
}
export function createRatingBadge(mobile = false): RatingBadge {
  const element = document.createElement('div'),
    button = new RatingBadge(element);
  button.renderRatingBadge(mobile);
  return button;
}
export class TeamIconRenderer extends AnimatedElement<HTMLDivElement> {
  renderTeamIcon(team: Team, large: boolean, smallSize = 20): void {
    const size = large ? 60 : smallSize;
    this.domElement.style.width = `${size}px`;
    this.domElement.style.height = `${this.getWidth()}px`;
    this.domElement.style.pointerEvents = 'none';
    const color = teamBorderColor(team);
    if (!allTeams.some((knownTeam) => knownTeam.index === team.index)) return;
    const square = team.index >= 3,
      width = team.index === 3 ? size >= 60 ? size - 10 : Math.round(size * 0.9) : size,
      offset = team.index === 3 ? Math.trunc((this.getWidth() - width) / 2) : null;
    const image = createImageContainer(team.index === 0 ? CIRCLE_ICON : square ? SQUARE_ICON : TRIANGLE_ICON, width, offset, offset, width);
    image.domElement.style.color = color!;
    if (team.index === 2) {
      image.rotateElement(180);
    } else if (team.index === 3) {
      image.rotateElement(45);
    }
    this.domElement.append(image.domElement);
  }
}
export class SmallTeamIcon extends TeamIconRenderer {}
export class LargeTeamIcon extends TeamIconRenderer {}
export function createSmallTeamIcon(team: Team, size = 20): SmallTeamIcon {
  const element = document.createElement('div'),
    icon = new SmallTeamIcon(element);
  icon.applyElementStyles(element, null, null, null, null);
  icon.domElement.className = 'battle-team-icon';
  icon.renderTeamIcon(team, false, size);
  return icon;
}
export function createItemImage(name: string, team: Team, isCurrentPlayer: boolean, isBot: boolean, mobile = false): ItemImage {
  const element = document.createElement('div'),
    row = new ItemImage(element);
  row.applySurface({
    ...surfaceSize.itemRow, height: mobile ? 40 : surfaceSize.itemRow.height, radius: mobile ? 20 : radius.badge,
    background: teamBackgroundColor(team),
    border: mobile ? undefined : {width: 1, color: teamBorderColor(team)!}
  });
  if (mobile) element.style.boxShadow = `inset 0 0 0 2px ${teamBorderColor(team)}`;
  const icon = createSmallTeamIcon(team, mobile ? 30 : 20);
  icon.setPosition(7, (row.getHeight() - icon.getHeight()) / 2);
  element.append(icon.domElement);
  const label = row.appendLabel({
    text: name,
    height: mobile ? 40 : 30, left: mobile ? 42 : 30, top: null, width: mobile ? 196 : 220,
    size: mobile ? 30 : 20, color: isBot ? colors.indigo : isCurrentPlayer ? colors.brandBlue : colors.brand,
    bold: true, fit: !mobile, nowrap: mobile
  });
  if (mobile) label.fitFontSize(true);
  return row;
}
export class LoadingDots extends AnimatedElement<HTMLDivElement> {
  constructor(public dots: TextElement, element: HTMLDivElement) {
    super(element);
  }
  async animateLoadingDots(): Promise<null> {
    for (let second = 0; second < 10; second++) {
      if (second >= 2) {
        this.domElement.style.visibility = '';
        this.dots.domElement.style.visibility = second % 2 === 0 ? '' : 'hidden';
      }
      await this.animateAsync(duration.long);
    }
    return null;
  }
}
