import {surfaceSize, radius, screen, referenceLayout} from '../ui/theme';
import {colors} from '../ui/palette';
import {REFERENCE_ICON} from '../ui/icons';
import { AnimatedElement, createAnimatedContainer, createImageContainer } from '../ui/elements';
import { ActionCard, Card, applySurface, appendLabel } from '../ui/components';
import { getApplication, state } from '../app/runtime';
import {sounds, playSound} from '../services/audio';
import {allCategories, CategoryGuardians, type Category} from '../domain/enums';
import {createFittedLabel, fitLabels, mobileButton, mobileElement} from '../ui/mobile-controls';
import {createMobileReferencePage} from './mobile-pages';
import { ReferenceContent, ElementReference, StatusEffectsReference, createItemReference, createGuardianReference } from './pages';

export class ReferenceButton extends ActionCard {
  renderReferenceButton(): void {
    const background = createAnimatedContainer(24, 10, 3, 180);
    applySurface(background, {...surfaceSize.headerButton, left: 10, top: 3, radius: radius.small, background: colors.mintLight});
    const icon = createImageContainer(REFERENCE_ICON, 24, 10, null, 24);
    icon.domElement.style.color = colors.brand;
    background.domElement.append(icon.domElement);
    appendLabel(background, {
      text: state.translations.getReferenceText('reference'),
      height: 24, left: 40, top: null, width: 100,
      size: 20, color: colors.brand, fit: true
    });
    this.domElement.append(background.domElement);
    this.applyAction(() => getApplication().toggleReferenceMenu());
  }
}
export function createReferenceButton(): ReferenceButton {
  const element = document.createElement('div'),
    button = new ReferenceButton(element);
  button.applyElementStyles(element, 30, 880, null, 200);
  button.renderReferenceButton();
  return button;
}
export class ReferencePageKey {
  constructor(readonly key: string, readonly index: number, readonly itemCategory?: Category) {}
  get label(): string {
    return state.translations.getReferenceText(this.key);
  }
  createReferencePage(): ReferenceContent {
    if (!this.itemCategory) {
      const element = document.createElement('div'),
        page = this.key === 'elements' ? new ElementReference(element) : new StatusEffectsReference(element);
      applySurface(page, {height: screen.height, left: referenceLayout.pageLeft, width: referenceLayout.pageWidth});
      if (page instanceof ElementReference) {
        page.renderElementReference();
      } else {
        page.renderStatusEffectsReference();
      }
      return page;
    }
    return this.itemCategory === CategoryGuardians ? createGuardianReference() : createItemReference(this.itemCategory);
  }
}
export const referencePages = [
  new ReferencePageKey('elements', 0),
  new ReferencePageKey('curses', 1),
  ...allCategories.map((category, index) => new ReferencePageKey(category.key, index + 2, category)),
];
export class ItemCategoryButton extends ActionCard {
  constructor(public page: ReferencePageKey, element: HTMLDivElement) {
    super(element);
  }
}
export class ItemReferenceMenu extends Card {
  selectedCategory: ItemCategoryButton | null = null;
  contentWidget: ReferenceContent | null = null;
  renderedItemsVersion = -1;
  renderItemReferenceMenu(): void {
    const background = createAnimatedContainer(this.getHeight(), null, null, this.getWidth());
    applySurface(background, {height: this.getHeight(), width: this.getWidth(), background: colors.chatGreen});
    this.domElement.append(background.domElement);
    const border = createAnimatedContainer(this.getHeight(), null, null, this.getWidth());
    border.setBorderLeft(10, colors.brand);
    border.setBorderRight(10, colors.brand);
    this.domElement.append(border.domElement);
    for (const page of referencePages) {
      const large = page.index < 2,
        height = large ? 70 : 50,
        element = document.createElement('div'),
        button = new ItemCategoryButton(page, element);
      button.renderCard({
        height, left: 20, width: 220, radius: radius.small,
        background: colors.blue,
        insetBorder: {width: 1, color: colors.lavender, inset: 2},
        label: {
          text: page.label,
          height, left: 10, top: null, width: 200,
          size: large ? 40 : 30, color: colors.lavender, fit: true
        }
      });
      const top = large ? 15 + page.index * 75 : page.index < 7 ? 180 + (page.index - 2) * 55 : page.index === 7 ? 465 : page.index === 8 ? 530 : 595;
      element.style.top = `${top}px`;
      button.applyAction(() => {
        playSound(sounds.reference);
        this.selectItemReferenceCategory(button);
      });
      element.classList.add('reference-category-action');
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', page.label);
      element.tabIndex = 0;
      element.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          element.click();
        }
      });
      if (page.index === 0) this.selectItemReferenceCategory(button);
      this.domElement.append(element);
    }
  }
  selectItemReferenceCategory(button: ItemCategoryButton): void {
    if (this.selectedCategory !== null) {
      this.selectedCategory.setBackgroundColor(colors.blue);
      this.selectedCategory.domElement.style.pointerEvents = '';
    }
    button.setBackgroundColor(colors.blueLight);
    button.domElement.style.pointerEvents = 'none';
    this.selectedCategory = button;
    this.contentWidget?.dispose(0);
    this.contentWidget = button.page.createReferencePage();
    this.domElement.append(this.contentWidget.domElement);
    this.renderedItemsVersion = state.referenceItemsVersion;
  }
  refreshItemsIfNeeded(): void {
    if (
      this.selectedCategory === null ||
      this.renderedItemsVersion === state.referenceItemsVersion
    ) {
      return;
    }
    this.contentWidget?.dispose(0);
    this.contentWidget = this.selectedCategory.page.createReferencePage();
    this.domElement.append(this.contentWidget.domElement);
    this.renderedItemsVersion = state.referenceItemsVersion;
  }
}
export function createItemReferenceMenu(): ItemReferenceMenu {
  const element = document.createElement('div'),
    menu = new ItemReferenceMenu(element);
  menu.applySurface({height: screen.height, width: screen.width});
  menu.renderItemReferenceMenu();
  return menu;
}

export function createMobileReferenceMenu(): HTMLElement {
  const menu = mobileElement('section', 'mobile-reference-menu');
  const categories = mobileElement('nav', 'mobile-reference-index');
  categories.setAttribute('aria-label', state.translations.getReferenceText('reference'));
  const content = mobileElement('section', 'mobile-reference-content');
  let selected: ReferencePageKey | null = null;

  function categoryButton(page: ReferencePageKey, action: () => void): HTMLButtonElement {
    const label = createFittedLabel(page.label);
    label.dataset.fitStep = '';
    return mobileButton('mobile-reference-category', () => {
      playSound(sounds.reference);
      action();
    }, label);
  }

  function showCategory(page: ReferencePageKey | null): void {
    selected = page;
    menu.classList.toggle('has-category', page !== null);
    for (const [index, button] of buttons.entries()) {
      if ((page?.index ?? 0) === index) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    const currentPage = page ?? referencePages[0]!;
    const heading = categoryButton(currentPage, () => {
      showCategory(null);
      buttons[currentPage.index]?.focus({preventScroll: true});
    });
    heading.classList.add('mobile-reference-heading');
    content.replaceChildren(heading, createMobileReferencePage(currentPage));
    fitLabels(menu);
  }

  const buttons = referencePages.map(page => categoryButton(page, () => {
    if (selected === page) return;
    showCategory(page);
    if (matchMedia('(orientation: portrait)').matches) {
      content.querySelector<HTMLButtonElement>('.mobile-reference-heading')?.focus({preventScroll: true});
    }
  }));
  categories.append(...buttons);
  menu.append(categories, content);
  showCategory(null);
  return menu;
}
