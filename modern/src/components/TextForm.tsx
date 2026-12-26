import type {RefObject} from 'preact';
import {Button} from './controls';
import {Fit} from './Fit';
import './text-form.css';

interface TextFormProps {
  class: string;
  caption: string;
  action: string;
  value: string;
  onInput(event: InputEvent & {currentTarget: HTMLInputElement}): void;
  submit(): void;
  busy: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onBeforeInput?: (event: InputEvent & {currentTarget: HTMLInputElement}) => void;
  /** Character limit of the native field. */
  maxLength?: number;
  enterKeyHint?: 'go';
  dialog?: boolean;
}

/** One caption, one field and one large button. */
export function TextForm({class: name, caption, action, dialog, submit, busy, inputRef, ...input}: TextFormProps) {
  return <form class={`text-form ${name}`} {...(dialog ? {role: 'dialog', 'aria-label': caption} as object : {})}
    onSubmit={event => { event.preventDefault(); if (!busy) submit(); }}>
    <label class="text-field">
      <input ref={inputRef} type="text" placeholder=" " autocapitalize="off" autocomplete="off" spellcheck={false} {...input}/>
      <span class="text-caption"><Fit>{caption}</Fit></span>
    </label>
    <Button type="submit" class="text-submit framed" disabled={busy}><Fit>{action}</Fit></Button>
  </form>;
}
