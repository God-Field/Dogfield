import {radius, screen, referenceLayout} from '../ui/theme';
import {colors} from '../ui/palette';
import {REFERENCE_ICON} from '../ui/icons';
import {BarButton} from '../ui/panels';
import { createAnimatedContainer } from '../ui/elements';
import { ActionCard, Card } from '../ui/components';
import { getApplication, state } from '../app/runtime';
import {sounds, playSound} from '../services/audio';
import {allCategories, CategoryGuardians} from '../domain/enums';
import {createFittedLabel, fitLabels, mobileButton, mobileElement} from '../ui/mobile-controls';
import * as mobilePages from './mobile-pages';
import {mobileViewportQuery} from '../ui/mobile-layout';
import { ReferenceContent, ElementReference, StatusEffectsReference, ItemReference, GuardianReference } from './pages';

export function createReferenceButton(): BarButton {
  const button = new BarButton(document.createElement('div'));
  button.renderButton(880, REFERENCE_ICON, state.translations.getReferenceText('reference'), () => getApplication().toggleReferenceMenu());
  return button;
}

function desktopPage<T extends ReferenceContent>(Page: new (element: HTMLDivElement) => T, render: (page: T) => void) {
  const page = new Page(document.createElement('div'));
  page.applyElementStyles(page.domElement, screen.height, referenceLayout.pageLeft, null, referenceLayout.pageWidth);
  render(page);
  return page;
}

const pages = [
  {key: 'elements', desktop: () => desktopPage(ElementReference, page => page.renderElementReference()), mobile: mobilePages.elements},
  {key: 'curses', desktop: () => desktopPage(StatusEffectsReference, page => page.renderStatusEffectsReference()), mobile: mobilePages.curses},
  ...allCategories.map(category => ({
    key: category.key,
    desktop: () => category === CategoryGuardians
      ? desktopPage(GuardianReference, page => page.renderGuardianReference())
      : desktopPage(ItemReference, page => page.renderItemReference(category)),
    mobile: () => mobilePages.catalog(category),
  })),
];

function categoryButton(label: string, action: () => void) {
  const text = createFittedLabel(label);
  text.dataset.fitStep = '';
  return mobileButton('mobile-reference-category', action, text);
}

export class ItemReferenceMenu extends Card {
  readonly mobile = mobileElement('section', 'mobile-reference-menu');
  private readonly index = mobileElement('nav', 'mobile-reference-index');
  private readonly content = mobileElement('section', 'mobile-reference-content');
  private readonly layout = matchMedia(mobileViewportQuery);
  private readonly buttons: {desktop: ActionCard; mobile: HTMLButtonElement; label: string}[] = [];
  private desktopPage?: {index: number; view: ReferenceContent};
  private selected: number | null = null;

  constructor() {
    super(document.createElement('div'));
    this.applySurface({height: screen.height, width: screen.width});
    const background = createAnimatedContainer(screen.height, null, null, screen.width);
    background.setBackgroundColor(colors.chatGreen);
    const border = createAnimatedContainer(screen.height, null, null, screen.width);
    border.setBorderLeft(10, colors.brand);
    border.setBorderRight(10, colors.brand);
    this.domElement.append(background.domElement, border.domElement);
    this.index.setAttribute('aria-label', state.translations.getReferenceText('reference'));
    this.mobile.append(this.index, this.content);
    for (const [index, page] of pages.entries()) {
      const label = state.translations.getReferenceText(page.key);
      const large = index < 2;
      const height = large ? 70 : 50;
      const element = document.createElement('div');
      const button = new ActionCard(element);
      button.renderCard({
        height, left: 20, width: 220, radius: radius.small,
        background: colors.blue,
        insetBorder: {width: 1, color: colors.lavender, inset: 2},
        label: {
          text: label,
          height, left: 10, top: null, width: 200,
          size: large ? 40 : 30, color: colors.lavender, fit: true
        }
      });
      const top = large ? 15 + index * 75 : index < 7 ? 180 + (index - 2) * 55 : index === 7 ? 465 : index === 8 ? 530 : 595;
      element.style.top = `${top}px`;
      const select = () => {
        playSound(sounds.reference);
        if (this.selected === index) return;
        this.selected = index;
        this.renderSelection();
        if (this.layout.matches && matchMedia('(orientation: portrait)').matches) {
          this.content.querySelector('button')?.focus({preventScroll: true});
        }
      };
      button.applyAction(select);
      element.classList.add('reference-category-action');
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', label);
      element.tabIndex = 0;
      element.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          element.click();
        }
      });
      const mobile = categoryButton(label, select);
      this.buttons.push({desktop: button, mobile, label});
      this.index.append(mobile);
      this.domElement.append(element);
    }
    this.layout.addEventListener('change', () => {
      if (this.domElement.isConnected) this.renderSelection();
    });
  }

  open(): void {
    // A fresh mobile visit starts on the index. Resizing keeps the current category.
    if (this.layout.matches) {
      this.selected = null;
      this.index.scrollTop = 0;
    }
    this.renderSelection();
  }

  private renderSelection(): void {
    const current = this.selected ?? 0;
    const page = pages[current];
    for (const [index, {desktop, mobile}] of this.buttons.entries()) {
      const active = index === current;
      desktop.setBackgroundColor(active ? colors.blueLight : colors.blue);
      desktop.domElement.style.pointerEvents = active ? 'none' : '';
      for (const button of [desktop.domElement, mobile]) {
        if (active) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      }
    }
    if (!this.layout.matches) {
      if (this.desktopPage?.index === current) return;
      this.desktopPage?.view.dispose(0);
      this.desktopPage = {index: current, view: page.desktop()};
      this.domElement.append(this.desktopPage.view.domElement);
      return;
    }
    this.mobile.classList.toggle('has-category', this.selected !== null);
    const heading = categoryButton(this.buttons[current].label, () => {
      playSound(sounds.reference);
      this.selected = null;
      this.renderSelection();
      this.buttons[current].mobile.focus({preventScroll: true});
    });
    heading.classList.add('mobile-reference-heading');
    this.content.replaceChildren(heading, page.mobile());
    fitLabels(this.mobile);
  }
}
