import {BASE_RATING} from '../domain/constants';
import {colors} from '../ui/palette';
import { AnimatedElement, createTextElement } from '../ui/elements';
import { PlayerStatus } from '../domain/models';
import { TeamSolo } from '../domain/enums';
import { getApplication } from '../app/runtime';
import { findRequired } from '../shared/collections';
import { StatGainRow, type UsedMiraclesCounter, createPlayerNameRow } from './status-widgets';
import { createPlayerStatusPanel } from './player-panels';
import type { PlayerStatusPanel } from './player-panels';
import {portraitBattle as mobileUi} from '../ui/mobile-layout';

type RosterView = 'stats' | 'miracles' | 'rating';

export class PlayerRoster extends AnimatedElement<HTMLDivElement> {
  miraclesCounter: UsedMiraclesCounter | null = null;
  view: RosterView = 'stats';
  constructor(
    public players: PlayerStatusPanel[],
    element: HTMLDivElement,
    public mobileLayout = false,
    private readonly nativeLayout = mobileLayout,
  ) {
    super(element);
  }
  renderPlayerStats(statuses: PlayerStatus[]): void {
    const count = statuses.length,
      gap = Math.trunc((360 - 40 * count) / (count + 1));
    for (const [index, status] of statuses.entries()) {
      const panel = createPlayerStatusPanel(status, this.mobileLayout, this.nativeLayout);
      panel.domElement.style.top = this.mobileLayout
        ? `${index * mobileUi.rosterRowStep}px`
        : `${gap + index * (40 + gap)}px`;
      if (this.mobileLayout) panel.setPosition(mobileUi.rosterLeft, null);
      this.domElement.append(panel.domElement);
      this.players.push(panel);
    }
    const current = this.findPlayerStatById(getApplication().userId);
    if (current === null) return;
    current.alias = null;
    for (const player of this.players) {
      const alias = player.alias;
      if (alias === null) continue;
      for (const row of [player.nameRow, player.usedMiracles!.headerWidget]) {
        row.alias = alias;
        const label = row.valueWidget;
        label.domElement.textContent = alias;
        label.applyTextStyle(this.mobileLayout ? 45 : 25, colors.brandBlue, true);
        label.fitFontSize(this.mobileLayout);
      }
    }
  }
  arrangePlayerRows(): void {
    if (!this.mobileLayout) return;
    const alive = this.players.filter(player => !player.dead);
    const defeated = this.players.filter(player => player.dead);
    const miraclesTop = alive.length * mobileUi.rosterRowStep + 5;
    for (const [index, player] of alive.entries()) player.setTop(index * mobileUi.rosterRowStep);
    this.miraclesCounter?.setTop(miraclesTop);
    const defeatedTop = miraclesTop + mobileUi.miraclesHeight + 10;
    for (const [index, player] of defeated.entries()) player.setTop(defeatedTop + index * mobileUi.rosterRowStep);
    this.setHeight(defeatedTop + (defeated.length ? defeated.length * mobileUi.rosterRowStep + 5 : 0));
  }

  showView(view: RosterView): void {
    this.view = view;
    for (const player of this.players) {
      const {usedMiracles, ratingGainRow} = player;
      usedMiracles?.dispose(0);
      ratingGainRow?.dispose(0);
      const row = view === 'miracles' ? usedMiracles : view === 'rating' ? ratingGainRow : null;
      player.outerContainer.domElement.style.visibility = row ? 'hidden' : '';
      if (row) player.domElement.append(row.domElement);
    }
  }

  updatePlayerStats(statuses: PlayerStatus[]): void {
    for (const status of statuses) {
      const panel = this.requirePlayer(status.id);
      panel.isBot = status.isBot;
      panel.refreshPlayerStatusColors();
    }
  }
  renderStatGain(statuses: PlayerStatus[]): void {
    for (const status of statuses) {
      const player = this.requirePlayer(status.id);
      if (player.ratingGainRow !== null) continue;
      const mobile = this.mobileLayout;
      const height = mobile ? 60 : 40;
      const rating = createTextElement('', height, mobile ? 285 : 180, null, mobile ? 120 : 90),
        gain = createTextElement('', height, mobile ? 410 : 270, null, mobile ? 90 : 60),
        name = createPlayerNameRow(status, mobile ? 510 : 340, mobile, this.nativeLayout),
        element = document.createElement('div'),
        row = new StatGainRow(name, rating, gain, element);
      row.applyElementStyles(element, height, null, null, mobile ? 510 : 390);
      element.classList.add('battle-rating-row');
      name.domElement.append(rating.domElement);
      name.domElement.append(gain.domElement);
      element.append(name.domElement);
      rating.domElement.textContent = String(BASE_RATING + status.rating);
      rating.applyTextStyle(mobile ? 50 : 25, colors.blue, true);
      const delta = status.ratingGain;
      gain.domElement.textContent = delta > 0 ? `+${delta}` : delta === 0 ? `±${delta}` : String(delta);
      gain.applyTextStyle(mobile ? 50 : 25, delta > 0 ? colors.greenBright : delta === 0 ? colors.text : colors.redDark, true);
      if (this.nativeLayout && status.dead) name.setDisabled();
      player.ratingGainRow = row;
    }
  }
  findPlayerStatById(userId: string | null): PlayerStatusPanel | null {
    return this.players.find(player => player.userId == userId) ?? null;
  }
  requirePlayer(id: number): PlayerStatusPanel {
    return findRequired(this.players, player => player.playerId === id);
  }
  getAlivePlayerStats(): PlayerStatusPanel[] {
    return this.players.filter(player => !player.dead);
  }
  getOpponentPlayerStats(player: PlayerStatusPanel | null): PlayerStatusPanel[] {
    return this.getAlivePlayerStats().filter(candidate => candidate.isOpponentStatusPanel(player!));
  }
  getWinningPlayerStats(): PlayerStatusPanel[] {
    const first = this.getAlivePlayerStats()[0];
    return first === undefined ? [] : first.team === TeamSolo ? [first] : this.players.filter(player => player.team === first.team);
  }
}
