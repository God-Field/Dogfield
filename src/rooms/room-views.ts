import {surfaceSize, radius, opacity, screen, duration} from '../ui/theme';
import {colors} from '../ui/palette';
import {LOCK_ICON} from '../ui/icons';
import {
  createAnimatedContainer,
  createImageContainer,
  createTextElement,
  runScheduledCallback,
} from '../ui/elements';
import {BattleBoard} from '../battle/board';
import {BattleEffects} from '../battle/effects';
import {CommandRules} from '../battle/command-rules';
import {GamePageController} from '../battle/game-page';
import {ItemActionPanel, ItemCommandOverlay} from '../battle/item-commands';
import {PlayerRoster} from '../battle/player-roster';
import {TurnController} from '../battle/turn-controller';
import {LoadingDots, createUsedMiraclesCounter} from '../battle/status-widgets';
import {createTiebreakBadge} from '../ui/stat-widgets';
import {createChatPanel} from '../chat/chat';
import {LobbyUserList, RoomLockDialog, RoomLockToggle} from './lobby-controls';
import {createMatchmakingPage} from './matchmaking-page';
import {createTrainingLobbyPanel} from './training-lobby';
import type {GameState, RoomState} from '../domain/models';
import {first} from '../shared/collections';
import {notNull, UNSET} from '../shared/values';
import {createScreenBackground} from '../ui/assets';
import {RoomController} from './room-controller';
import type {HomePage} from '../app/home-page';
import {getApplication} from '../app/runtime';
import {desktopBattle, mobileBattleLayout, portraitBattle, useMobileLayout, usePortraitBattle} from '../ui/mobile-layout';
import {createMobileTrainingLobby} from './mobile-training';
import {createMobileDuelWaiting} from './mobile-duel';
import {MobilePrivateLobby} from './mobile-private';

// Training choices come from local settings. Keep the same view across the
// first snapshot, but only enable it once the server confirms membership.
export function prepareTrainingLobby(room: RoomController, application: HomePage) {
  const panel = createTrainingLobbyPanel();
  const mobile = createMobileTrainingLobby(application.mobileMenu, room, panel);
  mobile.inert = true;
  room.trainingLobby = {panel, mobile};
  return room.trainingLobby;
}

export function renderLobbyView(room: RoomController, lobby: RoomState, application: HomePage): boolean {
  room.latestGame = null;
  if (room.gamePage) {
    room.mobilePrivateLobby?.dismissFooterView();
    room.mobilePrivateLobby = null;
    room.gamePage.dispose(0);
    room.gamePage = null;
  }

  switch (room.mode.index) {
    case 0: {
      const prepared = room.trainingLobby;
      const {panel, mobile} = prepared ?? prepareTrainingLobby(room, application);
      if (!prepared) application.mobileMenu.setPage('training', mobile);
      if (!panel.domElement.parentElement) room.domElement.append(panel.domElement);
      mobile.inert = false;
      return true;
    }
    case 1:
      if (room.matchmakingPage === null) {
        room.matchmakingPage = createMatchmakingPage();
        room.matchmakingPage.renderMatchmakingTeams(lobby, true);
        room.domElement.append(room.matchmakingPage.domElement);
      } else {
        room.matchmakingPage.updateMatchmakingTeams(lobby);
      }
      if (room.mobilePrivateLobby === null) {
        const mobile = new MobilePrivateLobby(room, room.matchmakingPage, application);
        room.mobilePrivateLobby = mobile;
        application.mobileMenu.setPage('private', mobile.element, mobile.footer, () => mobile.dismissFooterView());
      }
      room.mobilePrivateLobby.update(lobby);
      return true;
    case 2:
      if (room.loadingIndicator === null) {
        createRoomLoadingIndicator(room, application);
        application.mobileMenu.setPage('matching', createMobileDuelWaiting());
      }
      return false;
    default:
      return true;
  }
}

export function renderGameView(room: RoomController, game: GameState, resumeStartedAt: number | null = null): GamePageController {
  room.latestGame = game;
  if (room.trainingLobby !== null || room.matchmakingPage !== null || room.loadingIndicator !== null) {
    getApplication().mobileMenu.setPage(null);
    room.mobilePrivateLobby?.dismissFooterView();
  }
  room.trainingLobby?.panel.dispose(0);
  room.trainingLobby = null;
  room.matchmakingPage?.dispose(0);
  room.matchmakingPage = null;
  room.loadingIndicator?.dispose(0);
  room.loadingIndicator = null;

  const gamePage = room.gamePage ?? createGamePage(room, game, resumeStartedAt);
  gamePage.applyUpdate(game);
  return gamePage;
}

export function renderPrivateRoomControls(room: RoomController, lobby: RoomState, application: HomePage): void {
  room.userList?.dispose(0);
  const listElement = document.createElement('div');
  const lobbyUsers = new LobbyUserList(listElement);
  lobbyUsers.applyElementStyles(listElement, 132, 825, 528, 245);
  lobbyUsers.renderUsers(room.users);
  room.userList = lobbyUsers;
  room.domElement.append(listElement);

  if (room.lockToggle === null) {
    room.lockToggle = createRoomLockToggle(application);
  }
  room.lockToggle.updateLockState(lobby.isLocked);
  if (application.userId === first(room.users).userId) {
    room.lockToggle.enableLockControl();
  }

  if (room.chatPanel === null) {
    room.chatPanel = createChatPanel();
    application.footer.domElement.append(room.chatPanel.domElement);
  }
  room.chatPanel.refreshTeamChatSubscription();
  if (room.gamePage) {
    room.mobilePrivateLobby ??= new MobilePrivateLobby(room, null, application);
    room.mobilePrivateLobby.update(lobby);
  }
}

export function createRoomTimeout(room: RoomController, application: HomePage): () => Promise<null> {
  return async () => {
    await room.animateAsync(duration.roomTimeout);
    if (application.dialog === room && room.gamePage === null) {
      if (useMobileLayout()) await room.leaveCurrentRoom();
      else application.openHomePage(room.mode);
    }
    return null;
  };
}

function createRoomLoadingIndicator(room: RoomController, application: HomePage): void {
  const label = createTextElement('...', 100, null, null, 600);
  const element = document.createElement('div');
  const dots = new LoadingDots(label, element);
  dots.applyElementStyles(element, surfaceSize.playerCountButton.height, 240, 280, surfaceSize.playerCountButton.width);
  dots.setBorderRadius(radius.large);
  dots.setBackgroundColor(colors.pink);
  label.applyTextStyle(70, colors.roseWhisper, true);
  label.fitFontSize();
  element.append(label.domElement);
  element.style.visibility = 'hidden';
  runScheduledCallback(dots.animateLoadingDots());
  room.loadingIndicator = dots;
  room.domElement.append(element);
  runScheduledCallback(createRoomTimeout(room, application)());
}

function createRoomLockToggle(application: HomePage): RoomLockToggle {
  const icon = createImageContainer(LOCK_ICON, 26, 2, 2, 26);
  icon.domElement.style.color = colors.mintLight;
  const dialogElement = document.createElement('div');
  const dialog = new RoomLockDialog(dialogElement);
  dialog.applyElementStyles(dialogElement, surfaceSize.dialog.height, null, null, surfaceSize.dialog.width);
  dialog.setBorderRadius(radius.large);
  dialog.setBackgroundColor(colors.mintLight);
  const toggleElement = document.createElement('div');
  const toggle = new RoomLockToggle(icon, dialog, toggleElement);
  toggle.applyElementStyles(toggleElement, 30, 890, null, 30);
  toggleElement.append(icon.domElement);
  application.footer.domElement.append(toggleElement);
  return toggle;
}

function createGamePage(room: RoomController, game: GameState, resumeStartedAt: number | null): GamePageController {
  const mobile = usePortraitBattle();
  const nativeLayout = useMobileLayout();
  const pageWidth = mobile ? screen.contentWidth : screen.width;
  const turnMessage = createAnimatedContainer(null, null, null, null);
  const fog = createAnimatedContainer(null, null, null, null);
  const {boardHeight, gauge, roster, itemPanel} = nativeLayout ? mobileBattleLayout(mobile) : desktopBattle;
  const boardElement = document.createElement('div');
  const board = new BattleBoard(new Map(), [], [], new Map(), boardElement, mobile, nativeLayout);
  board.applyElementStyles(boardElement, boardHeight, 0, 0, mobile ? pageWidth : screen.battleWidth);
  const effectsElement = document.createElement('div');
  effectsElement.className = 'battle-effects';
  const effects = new BattleEffects(effectsElement, nativeLayout);
  // Effects use the 680-unit desktop coordinates. Center them on the
  // 660-unit portrait board so transfers land on the underlying cards.
  const effectsLeft = mobile ? (pageWidth - screen.battleWidth) / 2 : 0;
  effects.applyElementStyles(effectsElement, boardHeight, effectsLeft, 0, screen.battleWidth);
  effectsElement.style.pointerEvents = 'none';
  const overlayElement = document.createElement('div');
  const overlay = new ItemCommandOverlay(new Set(), overlayElement, resumeStartedAt);
  overlay.applyElementStyles(overlayElement, gauge.height, gauge.left, gauge.top, gauge.width);
  overlay.initializeItemCommandOverlay();
  const playersElement = document.createElement('div');
  const players = new PlayerRoster([], playersElement, mobile, nativeLayout);
  players.applyElementStyles(playersElement, roster.height, roster.left, roster.top, roster.width);
  const miraclesCounter = createUsedMiraclesCounter(mobile, nativeLayout);
  players.miraclesCounter = miraclesCounter;
  if (mobile) {
    miraclesCounter.setPosition(portraitBattle.miraclesLeft, null);
  } else if (nativeLayout) {
    miraclesCounter.setPosition(100, 360);
  }
  playersElement.append(miraclesCounter.domElement);
  const itemsElement = document.createElement('div');
  const items = new ItemActionPanel([], itemsElement, mobile, nativeLayout);
  items.applyElementStyles(itemsElement, itemPanel.height, itemPanel.left, itemPanel.top, itemPanel.width);
  const tiebreak = createTiebreakBadge(game.tiebreakGF, nativeLayout);
  const pageElement = document.createElement('div');
  const scrollContent = mobile ? document.createElement('div') : null;
  const page = new GamePageController(turnMessage, fog, tiebreak, board, effects, overlay, players, items, scrollContent, pageElement);
  page.applyElementStyles(pageElement, screen.height, mobile ? screen.contentLeft : null, mobile ? 0 : null, pageWidth);
  if (page.turnController !== UNSET) {
    notNull('eventHandler');
  }
  page.turnController = new TurnController(page, []);
  tiebreak.domElement.style.left = `${mobile ? 428 : game.tiebreakGF == null ? 480 : 460}px`;
  tiebreak.domElement.style.top = mobile ? '15px' : '1px';
  if (page.commandRules !== UNSET) {
    notNull('command');
  }
  page.commandRules = new CommandRules(page, []);
  for (const [layer, name] of [[turnMessage, 'tiebreak'], [fog, 'fog']] as const) {
    layer.setElementBounds({height: page.getHeight(), width: pageWidth});
    layer.domElement.append(createScreenBackground(name).domElement);
    if (nativeLayout) layer.domElement.classList.add('battle-backdrop');
    pageElement.append(layer.domElement);
  }
  turnMessage.domElement.style.visibility = 'hidden';
  fog.setOpacity(opacity.hidden);
  if (nativeLayout) pageElement.classList.add('mobile-battle-stage');
  pageElement.append(boardElement);
  pageElement.append(effectsElement);
  pageElement.append(overlayElement);
  if (scrollContent) {
    const scroller = document.createElement('div');
    scroller.className = 'battle-hand-scroll';
    scroller.style.top = `${boardHeight}px`;
    scrollContent.className = 'battle-hand-scroll-content';
    scroller.append(scrollContent);
    pageElement.append(scroller);
  }
  players.renderPlayerStats(game.players);
  page.refreshPlayerRosterLayout();
  room.gamePage = page;
  room.domElement.append(pageElement);
  return page;
}

/** Rebuild only after queued turn animations settle, using the latest room snapshot. */
export function refreshBattleOrientation(room: RoomController, application: HomePage): void {
  const page = room.gamePage;
  if (!page || !room.latestGame) return;
  if (page.board.mobileLayout === usePortraitBattle() && page.mobileViewport === useMobileLayout()) return;
  if (page.turnController !== UNSET && page.turnController.isProcessing) return;
  const rules = page.commandRules;
  const selectedSlots = rules === UNSET ? [] : rules.selectedItems.map(item => item.slotIndex);
  const targetId = rules === UNSET ? null : rules.targetPlayer?.playerId;
  const exchange = rules === UNSET ? null : rules.exchangeControls?.statDisplay;
  const turnStartedAt = page.commandOverlay.turnStartedAt;
  const rosterView = page.playerRoster.view;
  const restoring = application.isRestoringRoom;
  application.isRestoringRoom = true;
  try {
    page.dispose(0);
    room.gamePage = null;
    const next = renderGameView(room, room.latestGame, turnStartedAt);
    next.playerRoster.showView(rosterView);
    next.tiebreakBadge.domElement.style.visibility = application.referenceMenu.domElement.isConnected ? 'hidden' : '';
    const nextRules = next.commandRules;
    if (nextRules !== UNSET && !next.isOver) {
      for (const slot of selectedSlots) {
        const item = slot === 0 ? next.itemPanel.selectedItemCommand
          : next.itemPanel.items.find(item => item.slotIndex === slot);
        if (item?.isSelectable) nextRules.selectExchangeItem(item);
      }
      if (exchange) nextRules.exchangeControls?.restoreExchange(exchange);
      if (targetId != null && nextRules.targetPlayer?.playerId !== targetId) {
        nextRules.resolveActiveTarget(next.playerRoster.requirePlayer(targetId));
      }
    }
  } finally {
    application.isRestoringRoom = restoring;
  }
}
