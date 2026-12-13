import { state } from '../app/state';
import { TIEBREAK_VALUES } from '../domain/constants';
import { mobileSoundButton, mobileDialog, mobileElement } from '../ui/mobile-controls';
import type { MobileMainMenu } from '../ui/mobile-main-menu';

export function createMobileGfBadge(value: number | null): HTMLElement {
  const badge = mobileElement('span', 'mobile-gf-choice');
  if (value === null) {
    badge.classList.add('none');
    badge.textContent = state.translations.getPrivateText('tiebreakNone');
  } else {
    const amount = document.createElement('span');
    amount.textContent = String(value);
    badge.append('G.F.', amount);
  }
  return badge;
}

export function openMobileTiebreakPicker(shell: MobileMainMenu, onSelect: (gf: number | null) => void): void {
  const title = state.translations.getPrivateText('tiebreak');
  const panel = createPicker(title, 'mobile-gf-picker');
  const options = mobileElement('div', 'mobile-gf-grid');
  for (const value of [...TIEBREAK_VALUES, null]) {
    const option = mobileSoundButton('mobile-gf-option', () => {
      shell.closeDialog();
      onSelect(value);
    });
    option.append(createMobileGfBadge(value));
    options.append(option);
  }
  panel.append(options);
  shell.showDialog(panel);
}

export function createPicker(title: string, style: string): HTMLElement {
  const panel = mobileDialog(style, title);
  const heading = document.createElement('strong');
  heading.textContent = title;
  panel.append(heading);
  return panel;
}
