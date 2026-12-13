import {state} from '../app/state';
import {playSound, sounds} from '../services/audio';
import {createFittedLabel, fitLabels, mobileButton, mobileElement} from '../ui/mobile-controls';
import {referencePages, type ReferencePageKey} from './menu';
import {createMobileReferencePage} from './mobile-pages';

export function createMobileReferenceMenu(): HTMLElement {
  const menu = mobileElement('section', 'mobile-reference-menu');
  const categories = mobileElement('nav', 'mobile-reference-index');
  categories.setAttribute('aria-label', state.translations.getReferenceText('reference'));
  const content = mobileElement('section', 'mobile-reference-content');
  let selected: ReferencePageKey | null = null;

  function categoryButton(page: ReferencePageKey, action: () => void): HTMLButtonElement {
    const label = createFittedLabel(state.translations.getReferenceText(page.key));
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
