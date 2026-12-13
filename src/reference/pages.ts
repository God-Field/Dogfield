import {categoryNotes, groupBreak, guardianRows, highlightElements, itemRate} from './catalog';
import {radius, screen, referenceLayout} from '../ui/theme';
import { AnimatedElement, createAnimatedContainer, createTextElement } from '../ui/elements';
import { NoteBox, ItemRatesContent } from '../ui/decorative';
import { state } from '../app/state';
import { Category, Guardian, CategoryWeapons, CategoryArmor, ItemElementDarkness, allItemElements, allCurses } from '../domain/enums';
import { ItemDefinition } from '../domain/models';
import {colors} from '../ui/palette';
import {createItemArtwork, createElementArtwork, createGuardianArtwork} from '../ui/assets';
import { createCombatCounterDetails, createCurseMediumIcon, createGuardianMediumIcon } from '../battle/item-details';
export class ReferenceContent extends AnimatedElement<HTMLDivElement> {
  private details: ItemRatesPanel | null = null;
  setReferenceContent(panel: ItemRatesPanel): void {
    this.details?.dispose(0);
    this.details = panel;
    this.domElement.append(panel.domElement);
  }
}
export function createNoteText(markup: string, height: number, width: number): NoteBox {
  const element = document.createElement('div'),
    note = new NoteBox(element);
  note.applySurface({height, width, radius: radius.small, background: colors.noteGreen, border: {width: 1, color: colors.brand}});
  note.appendLabel({
    text: '', markup, height, left: 10, top: null, width: width - 10,
    size: 16, color: colors.text, align: 'left', lineHeight: 30
  });
  return note;
}
function appendNote(parent: HTMLElement, key: string, top: number, width = 760, height = 30, left?: number): void {
  const note = createNoteText(state.translations.getReferenceText(key), height, width);
  if (left !== undefined) note.domElement.style.left = `${left}px`;
  note.domElement.style.top = `${top}px`;
  parent.append(note.domElement);
}
function itemCell(parent: HTMLElement, item: ItemDefinition, left: number, top: number, onHover: () => void): void {
  const image = createItemArtwork(item);
  image.domElement.style.left = `${left}px`;
  image.domElement.style.top = `${top}px`;
  parent.append(image.domElement);
  const hitbox = createAnimatedContainer(referenceLayout.cellSize, null, null, referenceLayout.cellSize);
  hitbox.domElement.style.left = `${left}px`;
  hitbox.domElement.style.top = `${top}px`;
  hitbox.setMouseOverHandler(onHover);
  parent.append(hitbox.domElement);
}
export class ItemReference extends ReferenceContent {
  renderItemReference(category: Category): void {
    const grid = createAnimatedContainer(referenceLayout.gridHeight, referenceLayout.gridLeft, referenceLayout.gridTop, referenceLayout.gridWidth);
    if (category === CategoryWeapons || category === CategoryArmor) grid.domElement.style.overflowY = 'scroll';
    this.domElement.append(grid.domElement);
    let row = 0,
      column = 0,
      gap = 0;
    for (const item of state.itemModels.filter(item => item.category === category)) {
      itemCell(grid.domElement, item, column * referenceLayout.cellStep, gap + row * referenceLayout.cellStep, () => this.setReferenceContent(createItemRatesPanel(item)));
      const wrap = groupBreak(item, 'desktop');
      if (wrap === 'section') gap += 10;
      if (wrap || column === 8) {
        row++;
        column = 0;
      } else column++;
    }
    const notes = categoryNotes.get(category);
    notes?.keys.forEach((key, index) => appendNote(grid.domElement, key, notes.desktopTop + index * 40));
  }
}
export function createItemReference(category: Category): ItemReference {
  const element = document.createElement('div'),
    page = new ItemReference(element);
  page.applyElementStyles(element, screen.height, referenceLayout.pageLeft, null, referenceLayout.pageWidth);
  page.renderItemReference(category);
  return page;
}
export class GuardianReference extends ReferenceContent {
  private preview: ItemRatesContent | null = null;
  renderGuardianReference(): void {
    const grid = createAnimatedContainer(referenceLayout.gridHeight, referenceLayout.gridLeft, referenceLayout.gridTop, referenceLayout.gridWidth);
    grid.domElement.style.overflowY = 'scroll';
    this.domElement.append(grid.domElement);
    for (const [row, {guardian, items}] of guardianRows().entries()) {
      for (const [column, item] of items.entries()) {
        itemCell(grid.domElement, item, column * referenceLayout.cellStep, row * referenceLayout.cellStep, () => this.showGuardian(item, guardian));
      }
    }
    appendNote(grid.domElement, 'earthNote', 690, 335, 60, 85);
    appendNote(grid.domElement, 'moonNote', 775, 335, 60, 85);
    appendNote(grid.domElement, 'guardianAttackNote', 860);
    appendNote(grid.domElement, 'guardiansNote', 900);
  }
  private showGuardian(item: ItemDefinition, guardian: Guardian): void {
    this.setReferenceContent(createItemRatesPanel(item));
    const element = document.createElement('div'),
      preview = new ItemRatesContent(element);
    preview.applyElementStyles(element, referenceLayout.previewHeight, referenceLayout.previewLeft, referenceLayout.previewTop, referenceLayout.previewWidth);
    element.append(createGuardianArtwork(guardian, 'large').domElement);
    const description = createGuardianMediumIcon(guardian);
    description.domElement.style.top = '310px';
    element.append(description.domElement);
    this.preview?.dispose(0);
    this.preview = preview;
    this.domElement.append(element);
  }
}
export function createGuardianReference(): GuardianReference {
  const element = document.createElement('div'),
    page = new GuardianReference(element);
  page.applyElementStyles(element, screen.height, referenceLayout.pageLeft, null, referenceLayout.pageWidth);
  page.renderGuardianReference();
  return page;
}
export class ItemRatesPanel extends AnimatedElement<HTMLDivElement> {
  renderItemRates(item: ItemDefinition): void {
    this.domElement.append(createCombatCounterDetails(item).domElement);
    const rate = itemRate(item, 'desktop');
    if (rate) {
      const note = createNoteText(rate.join(': '), 30, 380);
      note.setPosition(330, 54);
      this.domElement.append(note.domElement);
    }
  }
}
export function createItemRatesPanel(item: ItemDefinition): ItemRatesPanel {
  const element = document.createElement('div'),
    panel = new ItemRatesPanel(element);
  panel.applyElementStyles(element, referenceLayout.ratesHeight, referenceLayout.gridLeft, referenceLayout.ratesTop, referenceLayout.gridWidth);
  panel.renderItemRates(item);
  return panel;
}
export class ElementReference extends ReferenceContent {
  renderElementReference(): void {
    const texts = state.translations,
      items = [null, ...allItemElements];
    for (const [index, item] of items.entries()) {
      const darkness = item === ItemElementDarkness,
        row = createAnimatedContainer(darkness ? 65 : 36, 10, 115 + index * 35, 750);
      if (index === 0) {
        row.domElement.style.borderTopLeftRadius = '5px';
        row.domElement.style.borderTopRightRadius = '5px';
      } else if (index === items.length - 1) {
        row.domElement.style.borderBottomLeftRadius = '5px';
        row.domElement.style.borderBottomRightRadius = '5px';
      }
      row.setBackgroundColor(colors.noteGreen);
      row.addBorderOverlay(1, colors.brand);
      if (item !== null) {
        const image = createElementArtwork(item);
        image.setPosition(8, 8);
        row.domElement.append(image.domElement);
      }
      const label = createTextElement('', darkness ? 60 : 30, 34, 3, 650);
      label.domElement.style.lineHeight = '30px';
      label.domElement.style.textAlign = 'left';
      label.applyNormalTextStyle(18, colors.text);
      label.domElement.innerHTML = highlightElements(texts.elementDescriptions.get(item?.key ?? '') ?? '');
      if (item === null) label.fitFontSize();
      row.domElement.append(label.domElement);
      this.domElement.append(row.domElement);
    }
    appendNote(this.domElement, 'elementsNote', 440, 750, 30, 10);
    const note = createNoteText(highlightElements(texts.getReferenceText('lightNote')), 30, 750);
    note.setPosition(10, 480);
    this.domElement.append(note.domElement);
  }
}
export class StatusEffectsReference extends ReferenceContent {
  renderStatusEffectsReference(): void {
    for (const [index, curse] of allCurses.entries()) {
      const icon = createCurseMediumIcon(curse);
      icon.domElement.style.left = `${10 + (index < 4 ? 0 : 350)}px`;
      icon.domElement.style.top = `${115 + index % 4 * 100}px`;
      this.domElement.append(icon.domElement);
    }
    appendNote(this.domElement, 'diseasesNote', 520, 750, 30, 10);
    appendNote(this.domElement, 'diseaseUpgradeNote', 560, 750, 30, 10);
    appendNote(this.domElement, 'fogNote', 600, 750, 30, 10);
  }
}
