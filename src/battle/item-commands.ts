import {MAX_ITEM_SLOTS, ITEM_SLOTS_PER_ROW} from '../domain/constants';
import {roomAction} from '../services/protocol';
import {surfaceSize, radius, layer, duration, itemLayout} from '../ui/theme';
import {SELECTION_ICON} from '../ui/icons';
import {
  AnimatedElement,
  InteractiveElement,
  createAnimatedContainer,
  createImageContainer,
  createInteractiveElement,
  runScheduledCallback
} from '../ui/elements';
import {ItemButtonBackground, ItemSelectionHighlight, ItemSelectionOverlay} from '../ui/decorative';
import {applySurface, appendLabel} from '../ui/components';
import {
  CategoryArmor,
  CategoryMiracles,
  CategorySundries,
  CategoryWeapons,
  EasingEaseIn,
  EasingEaseOut,
  GameModeDuel,
  GameModePrivate
} from '../domain/enums';
import {ItemSlot, type ItemDefinition} from '../domain/models';
import {DUEL_TURN_TIMEOUT_MS, PRIVATE_TURN_TIMEOUT_MS} from '../domain/turn-timing';
import {appendAll, filterValues, findLastRequired, findRequired, first, removeAt, removeValue, sizeOf} from '../shared/collections';
import {
  assertPresent,
  compare,
  indexError,
  invalidState,
  modulo,
  replaceFirst,
  uninitialized,
  UNSET,
  waitAll
} from '../shared/values';
import {createHiddenItemArtwork, createItemArtwork} from '../ui/assets';
import {getAttackElement} from '../engine/calculations';
import {createCombatCounterDetails} from './item-details';
import {colors, itemCommandElementColor, responseBackgroundColor, responseTextColor} from '../ui/palette';
import {getApplication, state} from '../app/runtime';
import {mobileBattleLayout, portraitBattle as mobileUi} from '../ui/mobile-layout';
import {RoomController} from '../rooms/room-controller';
import type {HomePage} from '../app/home-page';
import {sounds, playSound} from '../services/audio';
import type {CommandRules} from './command-rules';
import type {GamePageController} from './game-page';
import type {PlayerStatusPanel} from './player-panels';

const removalActions: ReadonlySet<string> = new Set(['discard', 'sacrifice', 'sell']);

function itemSlotPosition(position: number, portrait: boolean, native: boolean): {left: number; top: number} {
  if (native) {
    const layout = mobileBattleLayout(portrait);
    const columns = portrait ? mobileUi.itemColumns : ITEM_SLOTS_PER_ROW;
    return {
      left: (layout.itemWidth + layout.itemColumnGap) * modulo(position, columns),
      top: Math.floor(position / columns) * (layout.itemTileHeight + layout.itemRowGap),
    };
  }
  return {
    left: itemLayout.rowStep * modulo(position, ITEM_SLOTS_PER_ROW),
    top: position < ITEM_SLOTS_PER_ROW ? itemLayout.firstRowTop : itemLayout.wrappedRowTop,
  };
}

function getBattleContext(): {page: GamePageController; rules: CommandRules} {
  const room = getApplication().dialog;
  const page = (room instanceof RoomController ? room : null)!.gamePage!;
  const rules = page.commandRules;
  if (rules === UNSET) uninitialized('command');
  return {page, rules};
}

export function createEmptyItemSlot(): ItemSlot {
  return new ItemSlot(0, 0, 0, false);
}

export class GiftEffect extends AnimatedElement<HTMLDivElement> {
  constructor(
    public firstGiftIcon: AnimatedElement,
    public secondGiftIcon: AnimatedElement,
    private readonly tileSize: number,
    element: HTMLDivElement
  ) {
    super(element);
  }
  async playGiftEffect(): Promise<null> {
    playSound(sounds.gift);
    await waitAll(new Set([
      this.firstGiftIcon.animateToPosition({top: -this.tileSize / 2}, duration.fast, EasingEaseOut),
      this.secondGiftIcon.animateToPosition({top: this.tileSize}, duration.fast, EasingEaseOut)
    ]));
    return null;
  }
}

function createItemButtonBackground(tileSize: number): ItemButtonBackground {
  const element = document.createElement('div');
  const background = new ItemButtonBackground(element);
  const scale = tileSize / itemLayout.commandWidth;
  background.applySurface({
    width: tileSize, height: tileSize / 2, background: colors.mint,
    insetBorder: {width: scale, color: colors.mintPale, inset: 2 * scale},
  });
  return background;
}

export class ItemCommand extends AnimatedElement<HTMLDivElement> {
  slotIndex = 0;
  giftEffect: GiftEffect | null = null;
  itemModel: ItemDefinition | null = null;
  fakeItemModel: ItemDefinition | null = null;
  selectionOverlay: ItemSelectionOverlay | null = null;
  transitionContainer: AnimatedElement | null = null;
  isSelectable = false;
  highlight: AnimatedElement | null = null;
  detailBadge: ItemSelectionHighlight | null = null;
  sortKey = 0;

  constructor(
    public clickControl: InteractiveElement,
    public detailLayer: AnimatedElement,
    element: HTMLDivElement,
    public mobileLayout = false,
    private readonly nativeLayout = mobileLayout,
  ) {
    super(element);
  }
  async showItemCommandDetails(slot: ItemSlot): Promise<null> {
    this.selectItemCommand(slot);
    await this.giftEffect!.playGiftEffect();
    this.giftEffect!.dispose(0);
    this.giftEffect = null;
    this.renderItemCommandDetails();
    return null;
  }
  getItemModel(): ItemDefinition {
    let model = this.fakeItemModel;
    if (model === null) {
      model = this.itemModel;
      assertPresent(model);
    }
    return model;
  }
  private itemArtwork(item: ItemDefinition): HTMLElement {
    const artwork = createItemArtwork(item);
    if (this.mobileLayout) artwork.setSize(mobileUi.itemWidth, mobileUi.itemWidth);
    return artwork.domElement;
  }
  selectItemCommand(slot: ItemSlot): void {
    this.slotIndex = slot.id;
    const modelIndex = slot.modelId - 1;
    const modelCount = state.itemModels.length;
    if (!(modelIndex >= 0 && modelIndex < modelCount)) return indexError(state.itemModels, modelIndex);
    this.itemModel = state.itemModels[modelIndex];
    let fakeModelIndex = slot.fakeModelId;
    if (fakeModelIndex === 0) this.domElement.append(this.itemArtwork(this.getItemModel()));
    else {
      fakeModelIndex--;
      if (!(fakeModelIndex >= 0 && fakeModelIndex < modelCount)) return indexError(state.itemModels, fakeModelIndex);
      this.fakeItemModel = state.itemModels[fakeModelIndex];
      const size = this.mobileLayout ? mobileUi.itemWidth : itemLayout.commandWidth;
      const container = createAnimatedContainer(size, null, null, size);
      const element = container.domElement;
      element.append(this.itemArtwork(this.fakeItemModel));
      const hidden = createHiddenItemArtwork();
      if (this.mobileLayout) hidden.setSize(size, size);
      element.append(hidden.domElement);
      this.transitionContainer = container;
      this.domElement.append(element);
    }
    if (slot.used) this.createSelectionIndicator();
    this.domElement.classList.add('battle-hand-item');
    this.setDetailPreviewHandler(() => this.showItemDetails(), () => this.isSelectable ? 100 : 0);
    this.clickControl.setActionHandler(handleItemSelectionClick(this));
    this.domElement.append(this.clickControl.domElement);
  }
  async renderSelectedItemCommand(): Promise<null> {
    assertPresent(this.itemModel);
    const element = this.domElement;
    element.append(this.itemArtwork(this.itemModel));
    element.append(this.transitionContainer!.domElement);
    element.append(this.clickControl.domElement);
    await this.transitionContainer!.fadeOut(duration.normal, EasingEaseIn);
    this.transitionContainer!.dispose(0);
    this.fakeItemModel = this.transitionContainer = null;
    this.renderItemCommandDetails();
    return null;
  }
  createSelectionIndicator(): void {
    if (this.selectionOverlay !== null) return;
    const element = document.createElement('div');
    const overlay = new ItemSelectionOverlay(element);
    const scale = this.mobileLayout ? mobileUi.itemWidth / itemLayout.commandWidth : 1;
    const size = this.nativeLayout ? 25 * scale : surfaceSize.selectionBadge.width;
    overlay.applySurface({height: size, width: size, radius: radius.small * scale, background: colors.mint});
    const icon = createImageContainer(SELECTION_ICON, size, null, null, size).domElement;
    icon.style.color = colors.mintPale;
    element.append(icon);
    overlay.setPosition(itemLayout.commandWidth * scale - size - 2 * scale, 2 * scale);
    this.selectionOverlay = overlay;
    this.domElement.append(element);
    this.domElement.append(this.clickControl.domElement);
  }
  setItemCommandHighlight(isEnabled: boolean): void {
    this.highlight?.dispose(0);
    this.highlight = null;
    if (isEnabled) {
      const highlight = createAnimatedContainer(this.clickControl.getHeight(), null, null, this.clickControl.getWidth());
      applySurface(highlight, {height: this.clickControl.getHeight(), width: this.clickControl.getWidth(), border: {width: 5, color: colors.mintPale}});
      highlight.domElement.style.pointerEvents = 'none';
      this.highlight = highlight;
      this.domElement.append(highlight.domElement);
    }
  }
  renderItemCommandDetails(): void {
    this.detailBadge?.dispose(0);
    this.detailBadge = null;
    if (this.itemModel === null) return;
    const translations = state.translations;
    const {page, rules} = getBattleContext();
    const isSellMode = rules.submitButton !== null && rules.selectedItems.length !== 0 && first(rules.selectedItems).getItemModel().ability === 'sell';
    let text: string | null = null;
    let textColor: string | null = null;
    let backgroundColor: string | null = null;
    let borderColor: string | null = null;
    if (isSellMode) {
      if (this.getItemModel().price > 0) {
        text = replaceFirst(translations.getGameText('priceCP'), '{{price}}', String(this.getItemModel().price));
        textColor = colors.text;
        backgroundColor = colors.yellowPale;
        borderColor = colors.khaki;
      }
    } else {
      let isCutCost = false;
      if (rules.getCommandDiscardMode() && this.getItemModel().ability === 'cutCost') {
        isCutCost = this.slotIndex !== (rules.selectedItems.length !== 0 ? first(rules.selectedItems).slotIndex : null);
      }
      if (isCutCost) {
        text = translations.getGameText('cutCost');
        textColor = colors.lavender;
        backgroundColor = colors.periwinkle;
      } else if (this.isSelectable) {
        const isFilterMode = rules.isDefending;
        const guardian = page.board.getGuardianForCurrentPlayer();
        if (isFilterMode) {
          const guardianItems = guardian.items;
          const attackCategory = first(guardianItems).ability === 'categoryWeapons' ? CategoryWeapons : first(guardianItems).category;
          const attackElement = guardian.hasElementFilter ? null : getAttackElement(guardianItems);
          const response = this.getItemModel().getWeaponResponseAction(attackCategory, attackElement);
          if (response !== null) {
            text = translations.getGameText(response);
            textColor = responseBackgroundColor(response);
            backgroundColor = responseTextColor(response);
          }
        }
        if (text === null) {
          const category = this.getItemModel().category;
          if (category === CategoryWeapons || category === CategoryMiracles) {
            if (isFilterMode && this.getItemModel().defense > 0) {
              text = replaceFirst(translations.getGameText('def'), '{{def}}', String(this.getItemModel().defense));
            }
          } else if (category === CategoryArmor || category === CategorySundries) {
            if (!isFilterMode && this.getItemModel().attack > 0 && guardian.hasAttackValue()) {
              text = translations.formatAttackSummaryWithoutHitRate(this.getItemModel().attack, this.getItemModel().isPlusAttack);
            }
          }
        }
      }
      if (text === null) {
        const category = this.getItemModel().category;
        if (category === CategoryWeapons || category === CategoryMiracles) {
          if (this.getItemModel().attack > 0) text = translations.formatAttackSummary(this.getItemModel().attack, this.getItemModel().hitRate, this.getItemModel().isPlusAttack);
        } else if (category === CategoryArmor) {
          if (this.getItemModel().defense > 0) text = replaceFirst(translations.getGameText('def'), '{{def}}', String(this.getItemModel().defense));
        }
      }
    }
    if (text !== null) {
      const labelColor = textColor ?? itemCommandElementColor(this.getItemModel());
      const layout = mobileBattleLayout(this.mobileLayout);
      const labelHeight = this.nativeLayout ? layout.itemLabelHeight : itemLayout.detailHeight;
      const scale = layout.itemWidth / itemLayout.commandWidth;
      const padding = 2 * scale;
      const bottomRadius = this.nativeLayout ? 10 * scale : 8;
      const element = document.createElement('div');
      element.className = 'battle-hand-value';
      const badge = new ItemSelectionHighlight(element);
      badge.applySurface({
        ...surfaceSize.detailBadge,
        ...(this.nativeLayout
          ? {height: labelHeight, width: layout.itemWidth, top: 0}
          : {top: itemLayout.detailBadgeTop}),
        corners: {bottomLeft: bottomRadius, bottomRight: bottomRadius},
        background: backgroundColor ?? colors.mintPale,
        border: borderColor !== null ? {width: 1, color: borderColor} : undefined
      });
      const label = badge.appendLabel({
        text,
        height: labelHeight,
        left: this.nativeLayout ? padding : itemLayout.detailLeft,
        top: this.nativeLayout ? null : itemLayout.detailTop,
        width: this.nativeLayout ? layout.itemWidth - 2 * padding : itemLayout.detailWidth,
        size: this.nativeLayout ? 25 * scale : 18,
        lineHeight: this.nativeLayout ? labelHeight + 2 * scale : undefined,
        color: labelColor!, bold: true, fit: !this.nativeLayout,
      });
      if (this.nativeLayout) {
        label.domElement.style.whiteSpace = 'nowrap';
        label.fitFontSize(true);
      }
      this.detailBadge = badge;
      this.detailLayer.domElement.append(element);
    }
  }
  showItemDetails(): () => void {
    const application = getApplication();
    const room = application.dialog;
    const page = (room instanceof RoomController ? room : null)!.gamePage!;
    const useModel = page.playerRoster.findPlayerStatById(application.userId)!.dead || page.board.isOver;
    const detail = useModel ? this.itemModel! : this.getItemModel();
    return page.showTurnOverlay(createCombatCounterDetails(detail));
  }
}

export function createItemCommand(slot: ItemSlot, portrait = false, native = portrait): ItemCommand {
  const layout = mobileBattleLayout(portrait);
  const width = native ? layout.itemWidth : itemLayout.commandWidth;
  const height = native ? layout.itemTileHeight : itemLayout.commandHeight;
  const clickControl = createInteractiveElement(width, null, null, width);
  const detailLayer = native
    ? createAnimatedContainer(layout.itemLabelHeight, 0, layout.itemLabelTop, width)
    : createAnimatedContainer(height, null, null, width);
  const element = document.createElement('div');
  element.className = 'battle-hand-slot';
  const item = new ItemCommand(clickControl, detailLayer, element, portrait, native);
  item.applyElementStyles(element, height, null, null, width);
  element.append(detailLayer.domElement);
  if (slot.modelId === 0) {
    const firstBackground = createItemButtonBackground(width);
    const secondBackground = createItemButtonBackground(width);
    const giftElement = document.createElement('div');
    const giftEffect = new GiftEffect(firstBackground, secondBackground, width, giftElement);
    giftEffect.applyElementStyles(giftElement, width, null, null, width);
    giftElement.style.zIndex = layer.raised;
    firstBackground.domElement.style.top = '0px';
    giftElement.append(firstBackground.domElement);
    secondBackground.setTop(width / 2);
    giftElement.append(secondBackground.domElement);
    item.giftEffect = giftEffect;
    element.append(giftElement);
  } else item.selectItemCommand(slot);
  return item;
}

export function handleItemSelectionClick(item: ItemCommand): () => void {
  return () => {
    if (!item.isSelectable) return;
    const room = getApplication().dialog;
    const page = (room instanceof RoomController ? room : null)!.gamePage;
    assertPresent(page);
    const rules = page.commandRules;
    if (rules === UNSET) uninitialized('command');
    if (item.highlight !== null) {
      playSound(sounds.cancelItem);
      rules.updateSelectedItemCommand(item);
    } else {
      playSound(sounds.selectItem);
      rules.selectExchangeItem(item);
    }
  };
}

export function isWeaponItem(item: ItemCommand): boolean {
  const model = item.fakeItemModel ?? item.itemModel;
  return model !== null && model.category === CategoryWeapons;
}

export function isUninitializedItem(item: ItemCommand): boolean {
  return item.itemModel === null;
}

export function hasNoSelectionOverlay(item: ItemCommand): boolean {
  return item.selectionOverlay === null;
}

export function matchesSlotIndex(slotIndex: number): (item: ItemCommand) => boolean {
  return item => item.slotIndex === slotIndex;
}

export function compareSortKeys(first: ItemCommand, second: ItemCommand): number {
  return compare(first.sortKey, second.sortKey);
}

export function hasTransition(item: ItemCommand): boolean {
  return item.transitionContainer !== null;
}

export class ItemActionPanel extends AnimatedElement<HTMLDivElement> {
  selectedItemCommand: ItemCommand | null = null;
  constructor(
    public items: ItemCommand[],
    element: HTMLDivElement,
    public mobileLayout = false,
    private readonly nativeLayout = mobileLayout,
  ) {
    super(element);
  }
  hasSpecialItemCommand(): boolean {
    return this.items.some(isWeaponItem);
  }
  private get expandedPortraitGrid(): boolean {
    return this.mobileLayout && this.items.length > 2 * mobileUi.itemColumns;
  }
  private syncPortraitGrid(): void {
    if (!this.mobileLayout) return;
    const extraRow = this.expandedPortraitGrid ? mobileUi.itemTileHeight + mobileUi.itemRowGap : 0;
    const height = mobileUi.itemPanel.height + extraRow;
    if (this.getHeight() === height) return;
    this.setHeight(height);
    getBattleContext().page.refreshPlayerRosterLayout();
  }
  private positionOfItem(item: ItemCommand, index: number): {left: number; top: number} {
    let position = index;
    if (item.selectionOverlay !== null) {
      position += MAX_ITEM_SLOTS - this.items.length;
      if (this.mobileLayout && !this.expandedPortraitGrid) position -= mobileUi.itemColumns;
    }
    return itemSlotPosition(position, this.mobileLayout, this.nativeLayout);
  }
  replaceItemSlots(items: ItemSlot[]): void {
    for (const item of this.items) item.dispose(0);
    this.items.length = 0;
    for (const slot of items) this.appendItemSlot(slot);
  }
  reorderItems(input: ItemSlot[]): void {
    const reordered: ItemCommand[] = [];
    const container = this.domElement;
    for (const item of this.items) {
      if (item.itemModel === null) {
        reordered.push(item);
        continue;
      }
      const replacement = createItemCommand(removeAt(input, 0), this.mobileLayout, this.nativeLayout);
      replacement.setPosition(item.getLeft(), item.getTop());
      replacement.renderItemCommandDetails();
      item.dispose(0);
      container.append(replacement.domElement);
      reordered.push(replacement);
    }
    this.items.length = 0;
    appendAll(this.items, reordered);
  }
  hasUninitializedItemSlot(): boolean {
    return this.items.some(isUninitializedItem);
  }
  findEmptyItemSlot(): ItemCommand {
    return findRequired(this.items, isUninitializedItem);
  }
  getItemAtSlot(slotIndex: number): ItemCommand {
    if (slotIndex === 0) {
      assertPresent(this.selectedItemCommand);
      return this.selectedItemCommand;
    }
    return findRequired(this.items, matchesSlotIndex(slotIndex));
  }
  clearItemActionControl(): void {
    this.selectedItemCommand?.dispose(0);
    this.selectedItemCommand = null;
  }
  async clearDreamedItems(): Promise<void> {
    for (const item of this.items) {
      if (item.fakeItemModel !== null) {
        await item.renderSelectedItemCommand();
      }
    }
  }
  populateEmptyItemSlots(): void {
    for (let index = 0; index < ITEM_SLOTS_PER_ROW; index++) {
      this.appendItemSlot(new ItemSlot(0, 0, 0, false));
    }
  }
  appendItemSlot(slot: ItemSlot): void {
    if (this.items.length >= MAX_ITEM_SLOTS) {
      const last = findLastRequired(this.items, isUninitializedItem);
      last.dispose(0);
      removeValue(this.items, last);
    }
    const unselectedCount = sizeOf(filterValues(this.items, hasNoSelectionOverlay));
    const position = itemSlotPosition(unselectedCount, this.mobileLayout, this.nativeLayout);
    const item = createItemCommand(slot, this.mobileLayout, this.nativeLayout);
    item.setPosition(position.left, position.top);
    item.renderItemCommandDetails();
    this.domElement.append(item.domElement);
    this.items.push(item);
    this.syncPortraitGrid();
  }
  renderItemCommandSelection(slotIndex: number | null): void {
    const selectedModel = slotIndex === null ? null : this.getItemAtSlot(slotIndex).itemModel;
    const isEnabled = selectedModel === null;
    const shouldKeepMiracles = !removalActions.has(isEnabled ? '' : selectedModel!.ability);
    const commandItems = this.items;
    const snapshot = Array.from(commandItems);
    const container = this.domElement;
    for (const [originalIndex, item] of snapshot.entries()) {
      if (item.highlight === null) {
        item.isSelectable = false;
        item.clickControl.domElement.style.cursor = '';
        item.clickControl.interactionOverlay?.dispose(0);
        item.clickControl.interactionOverlay = null;
        item.clickControl.setDisabled(false);
        item.renderItemCommandDetails();
        continue;
      }
      const model = item.fakeItemModel ?? item.itemModel;
      assertPresent(model);
      if (model.category === CategoryMiracles && shouldKeepMiracles) {
        if (item.selectionOverlay === null) {
          item.createSelectionIndicator();
          removeValue(commandItems, item);
          commandItems.push(item);
        }
        item.setItemCommandHighlight(false);
        item.isSelectable = false;
        item.clickControl.domElement.style.cursor = '';
        item.clickControl.interactionOverlay?.dispose(0);
        item.clickControl.interactionOverlay = null;
        item.renderItemCommandDetails();
        if (commandItems.length >= MAX_ITEM_SLOTS) continue;
      } else {
        item.dispose(0);
        removeValue(commandItems, item);
        switch (isEnabled ? null : selectedModel!.ability) {
          case 'discard':
            continue;
          case 'sell':
            if (item.slotIndex !== slotIndex) continue;
            break;
        }
      }
      const replacement = createItemCommand(new ItemSlot(0, 0, 0, false), this.mobileLayout, this.nativeLayout);
      replacement.setPosition(item.getLeft(), item.getTop());
      container.append(replacement.domElement);
      commandItems.splice(originalIndex, 0, replacement);
    }
  }
  refreshItemCommandSelection(): void {
    this.renderItemCommandSelection(null);
  }
  arrangeItemSlots(_unused: number, isCommandOrder: boolean): void {
    this.syncPortraitGrid();
    this.appendVisibleItemWidgets();
    this.sortItemsByCommandPriority(isCommandOrder);
    const items = this.items;
    for (const [index, item] of items.entries()) {
      const slotPosition = this.positionOfItem(item, index);
      runScheduledCallback(item.translateElement(duration.normal, EasingEaseOut, slotPosition.left, slotPosition.top));
    }
  }
  resetItemArrangement(_input: number): void {
    this.arrangeItemSlots(0, false);
  }
  repositionItemSlots(): void {
    this.syncPortraitGrid();
    this.sortItemsByDefaultOrder();
    const items = this.items;
    for (const [index, item] of items.entries()) {
      const slotPosition = this.positionOfItem(item, index);
      item.setPosition(slotPosition.left, slotPosition.top);
    }
  }
  appendVisibleItemWidgets(): void {
    for (const item of this.items) if (item.itemModel !== null) this.domElement.append(item.domElement);
  }
  sortItemsByCommandPriority(isEnabled: boolean): void {
    const items = this.items;
    for (const [index, item] of items.entries()) {
      const model = item.itemModel;
      if (model === null) item.sortKey = 100000 + index;
      else {
        let key = isEnabled ? index : 100 * (item.fakeItemModel ?? model).id + index;
        if (item.selectionOverlay !== null) key += 200000;
        item.sortKey = key;
      }
    }
    items.sort(compareSortKeys);
    for (const item of items) item.sortKey = 0;
  }
  sortItemsByDefaultOrder(): void {
    this.sortItemsByCommandPriority(false);
  }
  hasAnimatingItemSlot(): boolean {
    return this.items.some(hasTransition);
  }
  async waitForItemAnimations(): Promise<null> {
    const items = this.items;
    const length = items.length;
    for (const item of items) {
      if (item.transitionContainer !== null) await item.renderSelectedItemCommand();
      if (items.length !== length) invalidState(items);
    }
    return null;
  }
  renderSelectedCommand(): void {
    const items = this.items.slice(0);
    if (this.selectedItemCommand !== null) items.push(this.selectedItemCommand);
    const {rules} = getBattleContext();
    for (const item of items) {
      if (item.itemModel === null) continue;
      const isSelectable = item.highlight !== null ? true : rules.isDiscardOrSaleCommand(item);
      if (isSelectable) {
        item.isSelectable = true;
        item.clickControl.initializeClickable();
        item.clickControl.setDisabled(false);
      } else {
        item.isSelectable = false;
        item.clickControl.domElement.style.cursor = '';
        item.clickControl.interactionOverlay?.dispose(0);
        item.clickControl.interactionOverlay = null;
        item.clickControl.setDisabled(true);
      }
      item.renderItemCommandDetails();
    }
  }
}

export class ItemCommandOverlay extends AnimatedElement<HTMLDivElement> {
  turnDurationSeconds = 0;
  elapsedSeconds = 0;
  currentCommand: AnimatedElement | null = null;
  turnStartedAt: number | null = null;

  constructor(
    public targetedPlayers: Set<PlayerStatusPanel>,
    element: HTMLDivElement,
    private resumeStartedAt: number | null = null,
  ) {
    super(element);
  }
  initializeItemCommandOverlay(): void {
    switch (getApplication().mode) {
      case GameModePrivate:
        this.turnDurationSeconds = PRIVATE_TURN_TIMEOUT_MS / 1000;
        this.elapsedSeconds = 40;
        break;
      case GameModeDuel:
        this.turnDurationSeconds = DUEL_TURN_TIMEOUT_MS / 1000;
        this.elapsedSeconds = 10;
        break;
    }
  }
  showItemCommandOverlay(): void {
    runScheduledCallback(createTurnControls(this)());
  }
  showItemCommandOverlayForSlot(slot: PlayerStatusPanel): void {
    if (this.turnDurationSeconds === 0) return;
    const application = getApplication();
    const room = application.dialog;
    const page = room instanceof RoomController ? room.gamePage : null;
    const player = page?.playerRoster.findPlayerStatById(application.userId) ?? null;
    if (player === null) return;
    const base = this.targetedPlayers.has(slot) ? 9 : 3;
    runScheduledCallback(createKickUserControl(this, base + (application.mode === GameModeDuel ? 0 : (player.playerId - 1) * 2), application)());
  }
  hideItemCommandOverlay(): void {
    this.targetedPlayers.clear();
    this.currentCommand?.dispose(0);
    this.currentCommand = null;
    this.turnStartedAt = null;
    this.resumeStartedAt = null;
  }
  startTimer(): number | null {
    const resumed = this.resumeStartedAt;
    this.resumeStartedAt = null;
    this.turnStartedAt = resumed ?? performance.now();
    return resumed;
  }
  get deviceMode(): Set<PlayerStatusPanel> {
    return this.targetedPlayers;
  }
  set deviceMode(value: Set<PlayerStatusPanel>) {
    this.targetedPlayers = value;
  }
  get overlayWidth(): number {
    return this.turnDurationSeconds;
  }
  set overlayWidth(value: number) {
    this.turnDurationSeconds = value;
  }
  get overlayHeight(): number {
    return this.elapsedSeconds;
  }
  set overlayHeight(value: number) {
    this.elapsedSeconds = value;
  }
}

export function createTurnControls(overlay: ItemCommandOverlay): () => Promise<null> {
  return async () => {
    const resumed = overlay.startTimer();
    if (resumed === null) playSound(sounds.startTurn);
    const gauge = createAnimatedContainer(overlay.getHeight(), null, null, overlay.getWidth());
    gauge.domElement.className = 'battle-turn-gauge';
    gauge.domElement.style.borderTopRightRadius = '5px';
    gauge.domElement.style.borderBottomRightRadius = '5px';
    gauge.setBackgroundColor(colors.brand);
    overlay.currentCommand = gauge;
    overlay.domElement.append(gauge.domElement);
    if (overlay.turnDurationSeconds !== 0) {
      const duration = overlay.turnDurationSeconds * 1000;
      const alarm = overlay.elapsedSeconds * 1000;
      const elapsed = resumed === null ? 0 : Math.min(duration, performance.now() - resumed);
      const width = gauge.getWidth();
      gauge.setElementBounds({left: -width * elapsed / duration});
      if (elapsed < alarm) {
        await gauge.animateToPosition({left: -width * alarm / duration}, alarm - elapsed, null);
        if (overlay.currentCommand !== gauge) return null;
        playSound(sounds.timeGaugeAlarm);
      }
      gauge.setBackgroundColor(colors.red);
      await gauge.animateToPosition({left: -width}, duration - Math.max(alarm, elapsed), null);
      if (overlay.currentCommand !== gauge) return null;
      const application = getApplication();
      const room = application.dialog;
      if (room instanceof RoomController) {
        room.isLeaving = true;
        await room.sendRoomAction(roomAction.leaveRoom);
        if (application.dialog === room) {
          application.openHomePage(null);
        }
      }
    }
    return null;
  };
}

export function createKickUserControl(overlay: ItemCommandOverlay, extraSeconds: number, application: HomePage): () => Promise<null> {
  return async () => {
    const resumed = overlay.startTimer();
    const gauge = createAnimatedContainer(null, null, null, null);
    overlay.currentCommand = gauge;
    overlay.domElement.append(gauge.domElement);
    const remaining = (overlay.turnDurationSeconds + extraSeconds) * 1000 -
      (resumed === null ? 0 : performance.now() - resumed);
    await gauge.animateAsync(Math.max(0, remaining));
    if (overlay.currentCommand !== gauge) return null;
    const room = application.dialog;
    if (room instanceof RoomController) await room.sendRoomAction(roomAction.kickUser);
    return null;
  };
}
