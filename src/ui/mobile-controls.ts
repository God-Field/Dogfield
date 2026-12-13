import { playSound, sounds } from '../services/audio';

export function mobileElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function mobileButton(className: string, action: () => void, content?: string | Node): HTMLButtonElement {
  const button = mobileElement('button', className);
  button.type = 'button';
  if (content) button.append(content);
  button.addEventListener('click', action);
  return button;
}

// Some actions already play a sound (or use a different one).
export function mobileSoundButton(className: string, action: () => void, content?: string | Node): HTMLButtonElement {
  return mobileButton(className, () => {
    playSound(sounds.click);
    action();
  }, content);
}

export async function whileDisabled(button: HTMLButtonElement, action: () => Promise<unknown>): Promise<void> {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await action();
  } finally {
    button.disabled = false;
  }
}

export function mobileDialog(className: string, label: string): HTMLElement {
  const panel = mobileElement('section', className);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  return panel;
}

// Update only the other field so editing never resets the active selection.
export function shareInputValue(desktop: HTMLInputElement, mobile: HTMLInputElement) {
  function mirror(source: HTMLInputElement, target: HTMLInputElement) {
    source.addEventListener('input', () => {
      if (target.value !== source.value) target.value = source.value;
    });
  }
  mobile.value = desktop.value;
  mirror(desktop, mobile);
  mirror(mobile, desktop);
}

export function mobileTextField(caption: string, value: string) {
  const label = mobileElement('label', 'mobile-home-name');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = ' ';
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = value;
  const text = document.createElement('span');
  text.textContent = caption;
  label.append(input, text);
  return {label, input};
}

export function mobileSubmit(form: HTMLFormElement, label: string, action: () => Promise<unknown>) {
  const submit = mobileElement('button', 'mobile-home-submit');
  submit.type = 'submit';
  submit.append(createFittedLabel(label));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void whileDisabled(submit, action);
  });
  return submit;
}

export function createMobileIconButton(className: string, label: string, icon: string, action: () => void): HTMLButtonElement {
  const button = mobileButton(className, action);
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  button.append(mobileElement('span', 'mobile-navigation-label', label));
  return button;
}

export function createFittedLabel(text: string): HTMLSpanElement {
  const label = document.createElement('span');
  label.dataset.fitText = '';
  label.textContent = text;
  return label;
}

export function fitLabels(parent: HTMLElement): void {
  for (const label of parent.querySelectorAll<HTMLElement>('[data-fit-text], [data-fit-block], .mobile-navigation-label, .mobile-footer-name')) {
    label.style.fontSize = '';
    const fitWidth = 'fitText' in label.dataset || !('fitBlock' in label.dataset);
    if (fitWidth && label.clientWidth && label.scrollWidth > label.clientWidth) {
      const fontSize = parseFloat(getComputedStyle(label).fontSize) * label.clientWidth / label.scrollWidth;
      // Shrink these labels in whole font-size steps.
      label.style.fontSize = `${'fitStep' in label.dataset ? Math.floor(fontSize) : fontSize}px`;
    }
    if (!('fitBlock' in label.dataset)) continue;
    // Wrapped text shrinks until it fits the height of its fixed box.
    const height = label.parentElement!.clientHeight;
    let fontSize = parseFloat(getComputedStyle(label).fontSize);
    while (height && label.offsetHeight > height && fontSize > 1) label.style.fontSize = `${--fontSize}px`;
  }
}

export function createPicker(title: string, style: string): HTMLElement {
  const panel = mobileDialog(style, title);
  const heading = document.createElement('strong');
  heading.textContent = title;
  panel.append(heading);
  return panel;
}
