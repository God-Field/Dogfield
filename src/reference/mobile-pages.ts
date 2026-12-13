import {groupBreak, itemRate} from './catalog';
import {state} from '../app/state';
import {createCombatCounterDetails, createCurseMediumIcon, createGuardianMediumIcon} from '../battle/item-details';
import {
  allCurses, allGuardians, allItemElements, CategoryArmor, CategoryDevils, CategoryGuardians,
  CategoryMiracles, CategoryTrade,
  GuardianEarth, GuardianMoon, ItemElementDarkness,
  type Category, type Guardian,
} from '../domain/enums';
import type {ItemDefinition} from '../domain/models';
import {createElementArtwork, createGuardianArtwork, createItemArtwork} from '../ui/assets';
import {createFittedLabel, fitLabels, mobileButton, mobileElement} from '../ui/mobile-controls';
import {elementColor} from '../ui/palette';
import type {ReferencePageKey} from './menu';

const section = (className: string) => mobileElement('div', className);

function highlightElements(markup: string): string {
  for (const element of allItemElements) {
    markup = markup.replaceAll(`{{${element.key}}}`, `<span style="color:${elementColor(element)}">${state.translations.getElementNamesText(element.key)}</span>`);
  }
  return markup;
}

function note(key: string): HTMLDivElement {
  const element = section('mobile-reference-note');
  const text = document.createElement('span');
  text.dataset.fitText = '';
  text.dataset.fitBlock = '';
  text.dataset.fitStep = '';
  text.innerHTML = highlightElements(state.translations.getReferenceText(key));
  element.append(text);
  return element;
}

function notes(...keys: string[]): HTMLDivElement {
  const element = section('mobile-reference-notes');
  element.append(...keys.map(note));
  return element;
}

function elements(): HTMLElement {
  const scroll = section('mobile-reference-scroll mobile-reference-explanations');
  const table = section('mobile-reference-elements');
  for (const element of [null, ...allItemElements]) {
    const row = section('mobile-reference-element');
    if (element === ItemElementDarkness) row.classList.add('mobile-reference-darkness');
    const icon = section('mobile-reference-element-icon');
    if (element) icon.append(createElementArtwork(element).domElement);
    const description = document.createElement('span');
    description.dataset.fitBlock = '';
    description.innerHTML = highlightElements(state.translations.elementDescriptions.get(element?.key ?? '') ?? '');
    row.append(icon, description);
    table.append(row);
  }
  scroll.append(table, notes('elementsNote', 'lightNote'));
  return scroll;
}

function speechBubble(bubble: HTMLElement): HTMLDivElement {
  const container = section('mobile-reference-bubble');
  container.append(bubble);
  return container;
}

function curses(): HTMLElement {
  const scroll = section('mobile-reference-scroll mobile-reference-explanations mobile-reference-curses');
  const symptoms = [allCurses.slice(0, 4), allCurses.slice(4)];
  const cards = symptoms.map(group => {
    const column = section('mobile-reference-curse-cards');
    column.append(...group.map(curse => speechBubble(createCurseMediumIcon(curse, true).domElement)));
    return column;
  });
  const fog = notes('fogNote');
  fog.classList.add('mobile-reference-fog-note');
  scroll.append(cards[0]!, notes('diseasesNote', 'diseaseUpgradeNote'), cards[1]!, fog);
  return scroll;
}

function artworkButton(label: string, artwork: HTMLImageElement, select: () => void): HTMLButtonElement {
  const button = mobileButton('mobile-reference-tile', select, artwork);
  button.setAttribute('aria-label', label);
  artwork.alt = '';
  artwork.draggable = false;
  return button;
}

function itemPreview(item: ItemDefinition): DocumentFragment {
  const preview = document.createDocumentFragment();
  preview.append(speechBubble(createCombatCounterDetails(item, {native: true}).domElement));

  const rate = itemRate(item, 'mobile');
  if (rate) {
    const box = section('mobile-reference-rate');
    box.append(...rate.map(createFittedLabel));
    preview.append(box);
  }
  return preview;
}

function itemGrid(category: Category, body: HTMLElement, select: (item: ItemDefinition) => void): void {
  let group = section('mobile-reference-tile-group');
  for (const item of state.itemModels.filter(item => item.category === category)) {
    if (!group.hasChildNodes()) body.append(group);
    group.append(artworkButton(item.name, createItemArtwork(item).domElement, () => select(item)));
    const gap = groupBreak(item, 'mobile');
    if (gap) {
      group.dataset.gap = gap;
      group = section('mobile-reference-tile-group');
    }
  }
  switch (category) {
    case CategoryTrade: body.append(notes('discardNote', 'sacrificeNote')); break;
    case CategoryArmor: body.append(notes('bounceNote')); break;
    case CategoryMiracles: body.append(notes('miraclesNote', 'usedMiraclesNote')); break;
    case CategoryDevils: body.append(notes('devilsNote')); break;
  }
}

function guardianGrid(body: HTMLElement, select: (item: ItemDefinition | null, guardian: Guardian) => void): void {
  const items = state.itemModels.filter(item => item.category === CategoryGuardians);
  for (const guardian of allGuardians) {
    const row = section('mobile-reference-tile-group mobile-reference-guardian-row');
    const name = state.translations.guardianNames.get(guardian.key) ?? '';
    row.append(artworkButton(name, createGuardianArtwork(guardian, 'medium').domElement, () => select(null, guardian)));
    for (const item of items.filter(item => item.guardian === guardian)) {
      row.append(artworkButton(item.name, createItemArtwork(item).domElement, () => select(item, guardian)));
    }
    if (guardian === GuardianEarth || guardian === GuardianMoon) row.append(note(`${guardian.key}Note`));
    body.append(row);
  }
  body.append(notes('guardianAttackNote', 'guardiansNote'));
}

function catalog(category?: Category): HTMLElement {
  const page = section('mobile-reference-catalog');
  const preview = section('mobile-reference-preview');
  const scroll = section('mobile-reference-scroll mobile-reference-grid');
  function selectItem(item: ItemDefinition): void {
    preview.replaceChildren(itemPreview(item));
    fitLabels(preview);
  }

  if (category) {
    itemGrid(category, scroll, selectItem);
    page.append(preview, scroll);
  } else {
    page.classList.add('mobile-reference-guardians');
    const guardianPreview = section('mobile-reference-guardian-preview');
    guardianGrid(scroll, (item, guardian) => {
      if (item) selectItem(item);
      else preview.replaceChildren();
      const artwork = createGuardianArtwork(guardian, 'large').domElement;
      guardianPreview.replaceChildren(artwork, speechBubble(createGuardianMediumIcon(guardian, true).domElement));
    });
    page.append(guardianPreview, preview, scroll);
  }
  return page;
}

export function createMobileReferencePage(page: ReferencePageKey): HTMLElement {
  if (page.key === 'elements') return elements();
  if (page.key === 'curses') return curses();
  return catalog(page.itemCategory);
}
