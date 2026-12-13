import {ActionCard, Card} from './components';
import {createTextInput} from './elements';
import {createFittedLabel, mobileElement, whileDisabled} from './mobile-controls';
import {colors} from './palette';
import {radius, surfaceSize} from './theme';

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

export interface TextForm {
  caption: string;
  action: string;
  value: string;
  desktopLimit: number;
  submit: (input: HTMLInputElement) => Promise<unknown>;
}

export function desktopTextForm(fields: TextForm, layout: 'home' | 'dialog') {
  const home = layout === 'home';
  const panel = new Card(document.createElement('div'));
  panel.applySurface(home ? {...surfaceSize.nameEditor, left: 300, top: 300}
    : {...surfaceSize.dialog, radius: radius.large, background: colors.mintLight});
  const left = home ? 50 : 30;
  const width = home ? 360 : 420;
  panel.appendLabel({
    text: fields.caption, height: 30, left, top: home ? null : 40, width,
    size: 25, color: colors.brand, bold: true, align: 'left', fit: home, shadow: home ? colors.yellowWhisper : undefined
  });
  const field = createTextInput(home ? 34 : 35, left, home ? 40 : 80, width);
  field.setBorderRadius(radius.small);
  field.applyNormalTextStyle(25, colors.brand);
  field.setBorder(2, home ? colors.olive : colors.brand);
  const input = field.domElement;
  input.setAttribute('aria-label', fields.caption);
  input.maxLength = fields.desktopLimit;
  input.value = fields.value;
  const submit = () => fields.submit(input);
  field.setKeydownHandler(key => {
    if (key === 'Enter') return submit();
  });
  const size = home ? surfaceSize.nameAction : surfaceSize.action;
  const inset = home ? 10 : 0;
  const button = new ActionCard(document.createElement('div')).renderCard({
    ...size, left: home ? null : 20, top: home ? 100 : 150, radius: radius.large,
    background: colors.brand, insetBorder: {width: 2, color: colors.mintLight, inset: 4},
    label: {
      text: fields.action, height: size.height, left: inset, top: null, width: size.width - 2 * inset,
      size: 60, color: colors.mintLight, bold: true, fit: true
    }
  });
  button.applyAction(submit);
  panel.domElement.append(input, button.domElement);
  return {panel, input};
}

export function mobileTextForm(fields: TextForm, className: string) {
  const form = mobileElement('form', className);
  const label = mobileElement('label', 'mobile-home-name');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = ' ';
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = fields.value;
  label.append(input, mobileElement('span', '', fields.caption));
  const submit = mobileElement('button', 'mobile-home-submit');
  submit.type = 'submit';
  submit.append(createFittedLabel(fields.action));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void whileDisabled(submit, () => fields.submit(input));
  });
  return {form, label, input, submit};
}
