import { opacity, duration } from '../ui/theme';
import { AnimatedElement } from '../ui/elements';
import { EasingEaseIn, GameModeDuel, CurseFog, CurseFlash, TeamSolo, Side, SideLeft, SideRight } from '../domain/enums';
import { GameState, ItemSlot } from '../domain/models';
import { assertPresent, indexError, invalidState, UNSET, uninitialized } from '../shared/values';
import { getApplication, state } from '../app/runtime';
import { RoomController } from '../rooms/room-controller';
import { TurnController } from './turn-controller';
import { CommandRules } from './command-rules';
import { createCombatCounterDetails } from './item-details';
import { createItemCommand, ItemActionPanel, ItemCommandOverlay } from './item-commands';
import { PlayerRoster } from './player-roster';
import type { PlayerStatusPanel } from './player-panels';
import { AbandonGameDialog, resetGame } from './action-panels';
import { createRatingBadge } from './status-widgets';
import type { TiebreakBadge } from '../ui/stat-widgets';
import type { BattleBoard } from './board';
import type { BattleEffects } from './effects';
import { createMessageBar } from '../ui/panels';
import {mobileBattleLayout, portraitBattle, mobileResultActionPosition, useMobileLayout} from '../ui/mobile-layout';

export class GamePageController extends AnimatedElement<HTMLDivElement> {
  readonly mobileViewport = useMobileLayout();
  turnController: TurnController | typeof UNSET = UNSET;
  commandRules: CommandRules | typeof UNSET = UNSET;
  turnOverlay: AnimatedElement | null = null;
  resetButton: ReturnType<typeof createMessageBar> | null = null;
  ratingBadge: ReturnType<typeof createRatingBadge> | null = null;
  updateCount = 0;
  isOver = false;

  constructor(
    public turnMessage: AnimatedElement,
    public fogOverlay: AnimatedElement,
    public tiebreakBadge: TiebreakBadge,
    public board: BattleBoard,
    public effects: BattleEffects,
    public commandOverlay: ItemCommandOverlay,
    public playerRoster: PlayerRoster,
    public itemPanel: ItemActionPanel,
    private readonly scrollContent: HTMLDivElement | null,
    element: HTMLDivElement,
  ) {
    super(element);
  }
  override dispose(_unused?: unknown): void {
    this.tiebreakBadge.dispose(0);
    this.commandOverlay.hideItemCommandOverlay();
    this.disposeElement(0);
  }
  applyUpdate(game: GameState): void {
    const updateCount = game.updateCount;
    if (updateCount < this.updateCount) return;
    const stats = this.playerRoster, players = game.players;
    stats.updatePlayerStats(players);
    if (updateCount === this.updateCount) return;
    const application = getApplication(), isOver = game.isOver;
    if (isOver && application.mode === GameModeDuel) stats.renderStatGain(players);
    if (!application.isRestoringRoom) {
      if (updateCount === this.updateCount + 1 && game.events.length !== 0) {
        this.updateCount = updateCount;
        const events = this.turnController;
        if (events === UNSET) uninitialized('eventHandler');
        void events.enqueueTurnEvent(game.events);
        return;
      }
      if (this.updateCount > 0) {
        window.location.reload();
        return;
      }
    }
    this.updateCount = updateCount;
    this.tiebreakBadge.updateTiebreak(game.gf);
    application.header.domElement.append(this.tiebreakBadge.domElement);
    if (this.tiebreakBadge.isTiebreakComplete()) this.turnMessage.domElement.style.visibility = '';
    const count = players.length;
    for (const player of players) {
      stats.requirePlayer(player.id).updatePlayerStatus(player);
      if (players.length !== count) invalidState(players);
    }
    this.mountHandAndRoster();
    const self = stats.findPlayerStatById(getApplication().userId);
    if (self !== null) {
      if (self.curseIcons.has(CurseFog) && !self.dead && !isOver) {
        this.fogOverlay.setOpacity(opacity.visible);
        const visible = stats.getAlivePlayerStats(), length = visible.length, team = self.team;
        for (const player of visible) {
          if (player.team === TeamSolo && player !== self || player.team !== team) player.setCurrentTurnHighlight(true);
          if (visible.length !== length) invalidState(visible);
        }
      }
      const player = players.find(player => player.id === self.playerId);
      if (!player) throw new Error('No element');
      this.itemPanel.replaceItemSlots(player.items);
      this.itemPanel.repositionItemSlots();
    }
    this.refreshPlayerRosterLayout();
    if (isOver) {
      this.showGameEnding();
      return;
    }
    const board = this.board, attack = game.attack;
    board.clearBattleBoard(0);
    if (attack === null) { board.setPlayerBoardBadgeWithoutAnimation(board.isReversed ? SideRight : SideLeft, stats.requirePlayer(game.attackTurnPlayerId)); }
    else {
      board.renderAttackModifiers(attack, stats.requirePlayer(attack.playerId));
      if (attack.targetPlayerId > 0) {
        this.resolveActiveTarget(stats.requirePlayer(attack.targetPlayerId));
        const boughtId = attack.buyingItemModelId;
        if (boughtId > 0) {
          const side = board.isReversed ? SideLeft : SideRight;
          board.addPlayerSideItemWithoutAnimation(side, null);
          const index = boughtId - 1;
          if (!(index < state.itemModels.length)) return indexError(state.itemModels, index);
          board.addPlayerSideItemWithoutAnimation(side, createCombatCounterDetails(state.itemModels[index]));
          board.animatePlayerSideItemsDefault(side);
        }
      }
    }
    this.renderCurrentCommand();
  }
  mountHandAndRoster(): void {
    const container = this.scrollContent ?? this.domElement;
    container.append(this.playerRoster.domElement, this.itemPanel.domElement);
  }
  refreshPlayerRosterLayout(): void {
    if (!this.scrollContent) return;
    this.playerRoster.setTop(this.itemPanel.getTop() + this.itemPanel.getHeight() + portraitBattle.itemPanelGap);
    this.playerRoster.arrangePlayerRows();
    const height = this.playerRoster.getTop() + this.playerRoster.getHeight() + portraitBattle.rosterBottomGap;
    this.scrollContent.style.height = `${height}px`;
  }
  async showTurnMessage(isOpening: boolean): Promise<null> {
    this.turnMessage.domElement.style.visibility = '';
    const radius = this.mobileViewport ? Math.hypot(this.turnMessage.getWidth(), this.turnMessage.getHeight()) / 2 : 640;
    await this.turnMessage.animateCircleClip(EasingEaseIn, isOpening ? duration.normal : duration.message, radius);
    return null;
  }
  hideTurnMessage(): Promise<null> { return this.showTurnMessage(false); }
  async animateTransition(isFog: boolean): Promise<null> {
    if (isFog) {
      await this.fogOverlay.fadeIn(duration.normal, EasingEaseIn);
    } else {
      await this.fogOverlay.fadeOut(duration.normal, EasingEaseIn);
    }
    return null;
  }
  getCurrentTurnPlayer(): PlayerStatusPanel | null {
    const board = this.board, active = board.isReversed ? SideRight : SideLeft;
    return board.findPlayer(active === SideLeft ? SideRight : SideLeft) ?? board.findPlayer(active);
  }
  getPlayerSide(player: PlayerStatusPanel | null): Side | null {
    const board = this.board, active = board.isReversed ? SideRight : SideLeft, opposite = active === SideLeft ? SideRight : SideLeft;
    if (player === board.findPlayer(opposite)) return opposite;
    if (player === board.findPlayer(active)) return active;
    return null;
  }
  resolveActiveTarget(player: PlayerStatusPanel): void {
    const board = this.board, active = board.isReversed ? SideRight : SideLeft;
    if (player === board.findPlayer(active)) board.setTargetDirectionIndicator(active);
    else {
      const opposite = active === SideLeft ? SideRight : SideLeft;
      board.setPlayerBoardBadgeWithoutAnimation(opposite, player);
      board.setTargetDirectionIndicator(opposite);
    }
  }
  renderCurrentCommand(): void {
    const board = this.board, active = board.isReversed ? SideRight : SideLeft, opposite = active === SideLeft ? SideRight : SideLeft;
    let turnPlayer: PlayerStatusPanel | null;
    if (board.findPlayer(opposite) === null) turnPlayer = board.findPlayer(active);
    else if (board.getPlayerSideItemList(opposite).length === 0) {
      turnPlayer = board.findPlayer(opposite);
      assertPresent(turnPlayer);
      if (turnPlayer.curseIcons.has(CurseFlash) && turnPlayer.turnHighlight === null) board.renderFlashEffect(opposite);
    } else turnPlayer = board.findPlayer(active);
    assertPresent(turnPlayer);
    const application = getApplication();
    this.itemPanel.clearItemActionControl();
    if (turnPlayer !== this.playerRoster.findPlayerStatById(application.userId)) {
      this.commandOverlay.showItemCommandOverlayForSlot(turnPlayer);
      return;
    }
    this.commandOverlay.showItemCommandOverlay();
    if (board.findPlayer(opposite) === null) {
      const command = this.requiredCommandRules;
      command.selectedItems.length = 0;
      command.isDefending = false;
      command.setItemActionControl(command.page.board.isReversed ? SideRight : SideLeft);
      command.renderCommandPanels();
      const room = application.dialog instanceof RoomController ? application.dialog : null;
      assertPresent(room);
      assertPresent(room.gamePage);
      const item = createItemCommand(
        new ItemSlot(0, room.gamePage.tiebreakBadge.isTiebreakComplete() ? 2 : 1, 0, false),
        this.itemPanel.mobileLayout,
        this.mobileViewport,
      );
      this.itemPanel.selectedItemCommand = item;
      item.domElement.classList.remove('battle-hand-slot', 'battle-hand-item');
      item.domElement.classList.add('battle-trade-control');
      if (this.mobileViewport) {
        const {left, top} = mobileBattleLayout(board.mobileLayout).tradeControl;
        item.setPosition(left, top);
        this.domElement.append(item.domElement);
      } else {
        item.setPosition(656, 0);
        this.itemPanel.domElement.append(item.domElement);
      }
      this.itemPanel.renderSelectedCommand();
      const players = this.playerRoster.getAlivePlayerStats(), length = players.length;
      for (const player of players) {
        player.setPlayerSelectionHighlight(true);
        if (players.length !== length) invalidState(players);
      }
    } else if (board.getPlayerSideItemList(opposite).length === 0) {
      const command = this.requiredCommandRules;
      command.selectedItems.length = 0;
      command.isDefending = true;
      command.setItemActionControl(command.page.board.isReversed ? SideLeft : SideRight);
      command.renderCommandPanels();
      this.itemPanel.renderSelectedCommand();
    } else {
      board.renderGuardianArtwork(null);
      board.clearPlayerSideItems(active);
      this.requiredCommandRules.setPlayerTargetControl(active);
    }
  }
  private get requiredCommandRules(): CommandRules {
    const command = this.commandRules;
    if (command === UNSET) uninitialized('command');
    return command;
  }
  showTurnOverlay(overlay: AnimatedElement): () => void {
    this.turnOverlay?.dispose(0);
    this.turnOverlay = overlay;
    overlay.domElement.classList.add('battle-item-details');
    if (this.board.mobileLayout) {
      overlay.setPosition(105, 275);
      const scale = Math.min(450 / overlay.getWidth(), 135 / overlay.getHeight());
      overlay.domElement.style.transformOrigin = 'top left';
      overlay.domElement.style.transform = `translate(${(450 - overlay.getWidth() * scale) / 2}px, ${(135 - overlay.getHeight() * scale) / 2}px) scale(${scale})`;
    } else {
      overlay.setPosition(770, this.mobileViewport ? 445 : 420);
    }
    this.domElement.append(overlay.domElement);
    return () => {
      if (this.turnOverlay !== overlay) return;
      overlay.dispose(0);
      this.turnOverlay = null;
    };
  }
  showReconnectPromptIfNeeded(): boolean {
    if (!this.isOver) {
      const application = getApplication(), self = this.playerRoster.findPlayerStatById(application.userId);
      if (self !== null && !self.dead) {
        const dialog = new AbandonGameDialog(document.createElement('div'));
        dialog.setLayout(this.mobileViewport);
        application.createHomeDimmer(dialog);
        return true;
      }
    }
    return false;
  }
  showGameEnding(): void {
    this.isOver = true;
    if (this.mobileViewport) {
      this.turnOverlay?.dispose(0);
      this.turnOverlay = null;
      const rules = this.requiredCommandRules;
      rules.setItemActionControl(null);
      rules.setCommandTargetControl(null);
      rules.setPlayerTargetControl(null);
      this.itemPanel.clearItemActionControl();
      rules.selectedItems.length = 0;
      for (const item of this.itemPanel.items) {
        item.isSelectable = false;
        item.setItemCommandHighlight(false);
      }
      for (const player of this.playerRoster.players) player.setPlayerSelectionHighlight(false);
    }
    this.board.renderGameEnding();
    this.showResetGameConfirmation();
  }
  showResetGameConfirmation(): void {
    const application = getApplication(), room = application.dialog instanceof RoomController ? application.dialog : null;
    assertPresent(room);
    const mobile = this.mobileViewport;
    const position = mobile ? mobileResultActionPosition(this.board.mobileLayout) : {left: 100, top: 340};
    if (application.mode === GameModeDuel) {
      if (this.ratingBadge !== null) return;
      const rating = createRatingBadge(mobile);
      rating.setPosition(position.left, position.top);
      this.ratingBadge = rating;
      this.domElement.append(rating.domElement);
    } else {
      if (application.userId !== (room.users.length === 0 ? null : room.users[0].userId)) return;
      if (this.resetButton === null) {
        const reset = createMessageBar(state.translations.getGameText('resetGame'), false, mobile);
        reset.setPosition(position.left, position.top);
        this.resetButton = reset;
        reset.setActionHandler(resetGame(room));
        this.domElement.append(reset.domElement);
      }
    }
  }
}
