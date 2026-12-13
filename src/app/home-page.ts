import {cloudFunction} from '../services/protocol';
import {layer, opacity, screen} from '../ui/theme';
import {colors} from '../ui/palette';
import {LANGUAGE_ICON} from '../ui/icons';
import { createUserNameEditor } from '../ui/name-editor';
import { AnimatedElement, TextElement, createImageElement, createLinkElement, createImageContainer, createInteractiveElement } from '../ui/elements';
import { FullScreenPanel, StoreBadges, DisposablePanel } from '../ui/decorative';
import { GameMode, GameModeDuel, GameModeTraining, Language } from '../domain/enums';
import { state } from './state';
import { getSettings } from './runtime';
import { getFirebaseUserId, signInAnonymously, deleteFirebaseUser, callCloudFunction } from '../services/firebase';
import { preloadGameArtwork, createScreenBackground, createStoreBadge } from '../ui/assets';
import {sounds, playSound, preloadAllSounds, preloadSound} from '../services/audio';
import { RoomController } from '../rooms/room-controller';
import { createRoomController } from './room-page';
import { createDuelMenu } from '../rooms/duel-menu';
import { createBackButton, createSettingsButton, createLanguageDropdown, HomePageLayer, LanguageSelectionMenu, ScrollablePage, CreditsPage, HomeDialogLayer } from '../ui/home-controls';
import type { ItemReferenceMenu } from '../reference/menu';
import type { BackButton } from '../ui/home-controls';
import { createMobileHome } from '../ui/mobile-home';
import { BattleViewport } from '../battle/mobile-viewport';
import { MobileMainMenu, type MobileMenuPage } from '../ui/mobile-main-menu';
import { createMobileReferenceMenu } from '../reference/mobile-menu';
import { createMobileSettings } from '../ui/mobile-settings';
import { createMobileDuelMenu } from '../rooms/mobile-duel';
import { prepareTrainingLobby, refreshBattleOrientation } from '../rooms/room-views';
import { useMobileLayout } from '../ui/mobile-layout';

export class HomePage extends AnimatedElement<HTMLDivElement> {
  readonly battleViewport = new BattleViewport();
  readonly mobileMenu = new MobileMainMenu({
    back: () => this.navigateMobileBack(),
    reference: () => this.toggleReferenceMenu(),
    settings: () => {
      playSound(sounds.click);
      const bibleOpen = this.referenceMenu.domElement.isConnected;
      if (bibleOpen) this.setReferenceMenuVisible(false);
      this.showCreditsPage(bibleOpen || !(this.dialog instanceof ScrollablePage));
    },
  });
  backButton: BackButton | null = null;
  dialog: DisposablePanel | null = null;
  banner: AnimatedElement | null = null;
  userId: string | null = null;
  userName: string | null = null;
  mode: GameMode | null | undefined = null;
  roomId: string | null = null;
  isRestoringRoom = false;
  hasSubmittedAccountUpdate = false;
  hasPreloadedAssets = false;
  constructor(
    public header: FullScreenPanel,
    public footer: FullScreenPanel,
    public titleLabel: TextElement,
    public userNameLabel: TextElement,
    public referenceMenu: ItemReferenceMenu,
    element: HTMLDivElement,
  ) {
    super(element);
  }
  async ensureFirebaseUser(): Promise<void | null> {
    let result: void | null = null;
    if (this.userId == null) {
      const userId = getFirebaseUserId();
      if (userId !== null) {
        this.userId = userId;
      } else {
        result = await signInAnonymously();
        this.userId = getFirebaseUserId();
      }
    }
    return result;
  }
  async deleteFirebaseUser(): Promise<null> {
    await deleteFirebaseUser();
    this.userId = null;
    this.hasSubmittedAccountUpdate = false;
    this.isRestoringRoom = false;
    this.setHomeTitle(null);
    const settings = getSettings();
    settings.clearRoomHistorySettings();
    settings.saveSettings();
    return null;
  }
  submitAccountAction(): void {
    if (this.hasSubmittedAccountUpdate) return;
    this.hasSubmittedAccountUpdate = true;
    void callCloudFunction(cloudFunction.updateAccount, new Map());
  }
  preloadGameAssets(): void {
    if (this.hasPreloadedAssets) return;
    this.hasPreloadedAssets = true;
    preloadGameArtwork();
    preloadAllSounds();
  }
  navigateMobileBack(): void {
    // Bible takes priority over an underlying Battle or Oracle view.
    if (!this.referenceMenu.domElement.isConnected) {
      if (this.mobileMenu.navigateBack()) return;
      if (this.dialog instanceof RoomController && this.dialog.gamePage &&
          this.dialog.mobilePrivateLobby?.dismissFooterView()) return;
    }
    void this.backButton?.navigateBack();
  }

  private backWatcher: (EventTarget & {destroy(): void}) | null = null;

  // Handle system Back only while there is somewhere to go back to.
  // Leave the browser's history and root-screen exit behavior alone.
  refreshMobileBackWatcher(): void {
    const {CloseWatcher} = window as Window & {CloseWatcher?: new () => EventTarget & {destroy(): void}};
    if (!CloseWatcher) return;
    if (!this.backButton || !useMobileLayout()) {
      this.backWatcher?.destroy();
      this.backWatcher = null;
    } else if (!this.backWatcher) {
      this.backWatcher = new CloseWatcher();
      this.backWatcher.addEventListener('close', () => {
        this.backWatcher = null;
        this.navigateMobileBack();
        // CloseWatchers are single-use, even when just a picker was closed.
        this.refreshMobileBackWatcher();
      }, {once: true});
    }
  }

  clearHomeOverlay(): void {
    this.backButton?.dispose(0);
    this.backButton = null;
  }
  refreshHomeBackButton(): void {
    const show = this.userName != null || this.banner != null || this.referenceMenu.domElement.isConnected || this.dialog instanceof ScrollablePage;
    this.clearHomeOverlay();
    if (show) {
      const back = createBackButton();
      this.backButton = back;
      this.header.domElement.append(back.domElement);
    }
    this.refreshMobileBackWatcher();
  }
  setHomeTitle(name: string | null): void {
    this.userName = name;
    this.userNameLabel.domElement.textContent = name ?? '';
    this.battleViewport.name.textContent = name ?? '';
    this.mobileMenu.setUserName(name);
    if (name != null) this.userNameLabel.fitFontSize();
  }
  setHomeDialog(panel: DisposablePanel, mobilePage: MobileMenuPage | null = null, mobileContent?: HTMLElement): void {
    if (panel === this.dialog) return;
    this.dialog?.dispose(0);
    this.dialog = panel;
    this.domElement.append(panel.domElement);
    this.mobileMenu.setPage(mobilePage, mobileContent);
    this.refreshBattleViewport();
    this.refreshHomeBackButton();
    this.refreshHomeTitle();
  }

  refreshBattleViewport(): void {
    const room = this.dialog instanceof RoomController ? this.dialog : null;
    if (room) refreshBattleOrientation(room, this);
    this.battleViewport.refresh(this, room);
  }

  renderHomePage(mode: GameMode | null | undefined, roomId: string | null): void {
    this.mode = mode;
    this.roomId = roomId;
    this.setHomeBanner(null);
    if (mode != null) {
      if (roomId == null) {
        if (mode === GameModeDuel) {
          const duelMenu = createDuelMenu();
          this.setHomeDialog(duelMenu);
          const mobile = createMobileDuelMenu(duelMenu.summary, () => this.createRoomWithLanguage(GameModeDuel, state.language));
          this.mobileMenu.setPage('duel', mobile.element, mobile.footer, mobile.dismissRanking);
          return;
        }
      } else {
        const room = createRoomController(mode, roomId);
        if (mode === GameModeTraining && !this.isRestoringRoom) {
          this.setHomeDialog(room, 'training', prepareTrainingLobby(room, this).mobile);
        } else {
          this.setHomeDialog(room);
        }
        return;
      }
    }
    this.mode = null;
    this.roomId = null;
    if (this.userName == null) {
      const settings = createSettingsButton(),
        element = document.createElement('div'),
        panel = new HomePageLayer(settings, element);
      panel.applyElementStyles(element, screen.height, null, screen.desktopBarHeight, screen.width);
      element.append(createScreenBackground('home').domElement);
      const logo = createImageElement('logo', 190, 590).domElement;
      logo.style.left = '240px';
      logo.style.top = '90px';
      element.append(logo);
      const nameEditor = createUserNameEditor();
      element.append(nameEditor.domElement);
      const badges = document.createElement('div');
      new StoreBadges(badges).applyElementStyles(badges, 100, 320, 530, 440);
      const apple = createLinkElement(`https://apps.apple.com/${state.language.getLanguageCode()}/app/id1536427424?l=${state.language.key}`, 70, null, 10, 180).domElement;
      apple.append(createStoreBadge('app-store', state.language.key, 180).domElement);
      badges.append(apple);
      const google = createLinkElement(`https://play.google.com/store/apps/details?id=net.godfield&hl=${state.language.key}`, 70, 240, 10, 200).domElement;
      google.append(createStoreBadge('google-play', state.language.key, 200).domElement);
      badges.append(google);
      element.append(badges);
      this.footer.domElement.append(settings.domElement);
      this.setHomeDialog(panel, 'home', createMobileHome(nameEditor));
    } else {
      const element = document.createElement('div'),
        panel = new LanguageSelectionMenu([], element);
      panel.applyElementStyles(element, screen.height, null, screen.desktopBarHeight, screen.width);
      panel.renderLanguageMenu();
      this.setHomeDialog(panel, 'menu', panel.mobileMenu.element);
    }
  }
  openHomePage(mode: GameMode | null | undefined): void {
    this.renderHomePage(mode, null);
  }
  showCreditsPage(show: boolean): void {
    if (!show) {
      this.openHomePage(null);
      return;
    }
    const settings = createSettingsButton(),
      element = document.createElement('div'),
      panel = new ScrollablePage(settings, element);
    panel.applyElementStyles(element, screen.height, null, screen.desktopBarHeight, screen.width);
    element.style.overflowY = 'scroll';
    panel.setBackgroundColor(colors.cream);
    const icon = createImageContainer(LANGUAGE_ICON, 40, 390, 50, 40).domElement;
    icon.style.color = colors.olive;
    element.append(icon);
    const languages = createLanguageDropdown().domElement;
    languages.style.top = '50px';
    element.append(languages);
    const creditsElement = document.createElement('div'),
      credits = new CreditsPage(creditsElement);
    credits.applyElementStyles(creditsElement, null, null, null, screen.width);
    credits.renderCreditsPage();
    creditsElement.style.top = '200px';
    element.append(creditsElement);
    this.footer.domElement.append(settings.domElement);
    this.setHomeDialog(panel, 'settings', createMobileSettings(this.mobileMenu, () => this.deleteFirebaseUser()));
  }
  refreshHomeTitle(): void {
    const text = state.translations;
    this.titleLabel.domElement.textContent = this.referenceMenu.domElement.isConnected ? text.getReferenceText('reference') : this.dialog instanceof ScrollablePage ? text.getSettingsText('settings') : this.mode != null ? text.getModeNamesText(this.mode.key) : '';
  }
  setHomeBanner(overlay: AnimatedElement | null): void {
    this.banner?.dispose(0);
    this.banner = null;
    if (overlay != null) {
      overlay.setTop(this.header.getHeight());
      overlay.domElement.style.zIndex = layer.raised;
      this.banner = overlay;
      this.domElement.append(overlay.domElement);
    }
    this.refreshHomeBackButton();
    this.refreshMobileMenuOverlay();
  }
  createHomeDimmer(content: AnimatedElement): void {
    const dimmer = createInteractiveElement(null, null, null, null),
      element = document.createElement('div'),
      dialog = document.createElement('div'),
      overlay = new HomeDialogLayer(dimmer, content, dialog, element);
    element.className = 'home-dialog-layer';
    overlay.applyElementStyles(element, screen.height, null, null, screen.width);
    dimmer.setBackgroundColor(colors.black);
    dimmer.setOpacity(opacity.dim);
    element.append(dimmer.domElement);
    Object.assign(dialog.style, {
      position: 'absolute',
      transformOrigin: 'top left',
    });
    this.battleViewport.fitDialog(overlay);
    content.setPosition(0, 0);
    dialog.append(content.domElement);
    element.append(dialog);
    dimmer.setActionHandler(() => {
      playSound(sounds.click);
      this.setHomeBanner(null);
    });
    this.setHomeBanner(overlay);
  }
  setReferenceMenuVisible(show: boolean): void {
    if (show) {
      this.referenceMenu.refreshItemsIfNeeded();
      this.referenceMenu.domElement.style.top = '30px';
      this.referenceMenu.domElement.style.zIndex = layer.overlay;
      this.domElement.append(this.referenceMenu.domElement);
    } else this.referenceMenu.dispose(0);
    this.mobileMenu.setReferenceContent(show ? createMobileReferenceMenu() : null);
    this.refreshHomeBackButton();
    this.refreshHomeTitle();
    this.refreshMobileMenuOverlay();
    const room = this.dialog instanceof RoomController ? this.dialog : null;
    if (room?.gamePage) room.gamePage.tiebreakBadge.domElement.style.visibility = show ? 'hidden' : '';
  }
  toggleReferenceMenu(): void {
    preloadSound(sounds.reference);
    playSound(sounds.click);
    this.setReferenceMenuVisible(!this.referenceMenu.domElement.isConnected);
  }
  private refreshMobileMenuOverlay(): void {
    this.mobileMenu.setOverlayVisible(this.banner !== null || this.referenceMenu.domElement.isConnected);
  }
  createRoomWithDefaults(mode: GameMode): Promise<null> {
    return this.createRoom(mode, null, null);
  }
  createRoomWithPassword(mode: GameMode, password: string): Promise<null> {
    return this.createRoom(mode, null, password);
  }
  createRoomWithLanguage(mode: GameMode, language: Language): Promise<null> {
    return this.createRoom(mode, language, null);
  }
  async createRoom(mode: GameMode, language: Language | null, password: string | null): Promise<null> {
    if (this.dialog !== null) this.dialog.domElement.style.pointerEvents = 'none';
    const payload = new Map<string, unknown>([['mode', mode.key], ['userName', this.userName]]);
    if (password !== null) payload.set('password', password);
    if (language !== null) payload.set('lang', language.key);
    const response = await callCloudFunction(cloudFunction.createRoom, payload),
      roomId = response.get('roomId');
    if (typeof roomId === 'string') this.renderHomePage(mode, roomId);
    return null;
  }
}
