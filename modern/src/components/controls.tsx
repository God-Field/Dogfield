import type {HTMLAttributes} from 'preact';
import {useRef} from 'preact/hooks';
import {playSound, sounds} from '../platform';

export function Icon({svg, class: name = ''}: {svg: string; class?: string}) {
  return <span class={`icon ${name}`} aria-hidden="true" dangerouslySetInnerHTML={{__html: svg}}/>;
}

interface ButtonProps extends Omit<HTMLAttributes<HTMLButtonElement>, 'action' | 'role'> {
  /** While a promise is pending the button ignores further presses. */
  action?: () => unknown;
  /** Pass null for actions that play their own sound. */
  sound?: string | null;
  type?: 'button' | 'submit';
  disabled?: boolean;
  class?: string;
  role?: 'button' | 'switch';
}

/**
 * It shows by itself that the pointer is over it or holds it. For a look of your own, style `:hover` and `[data-held]`.
 * Not `:active`, which follows the browser and not the game.
 */
export function Button({action, sound = sounds.click, type = 'button', disabled, class: name = '', ...rest}: ButtonProps) {
  // It does not look disabled meanwhile, which would flash on every press.
  const isBusy = useRef(false);
  async function press() {
    if (isBusy.current) return;
    if (sound) playSound(sound);
    isBusy.current = true;
    try {
      await action?.();
    } finally {
      isBusy.current = false;
    }
  }
  return <button type={type} class={`pressable ${name}`} disabled={disabled}
    onClick={type === 'button' ? press : undefined} {...rest}/>;
}
