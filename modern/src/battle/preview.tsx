import {signal} from '@preact/signals';
import type {ComponentChildren} from 'preact';
import {isTouch} from '../design/layout';
import {pressDeadline, whilePressed} from '../design/press';

/** The card that explains what the player points at. */
export const preview = signal<ComponentChildren>(null);

/**
 * Handlers for anything with an explanation. A mouse shows it on hover, and it stays until
 * the next one. On touch it shows while pressed; things that also do something on a tap
 * wait a moment, so that a quick tap does not flash the card.
 */
export function explains(content: () => ComponentChildren, hasAction: () => boolean = () => false) {
  return {
    onMouseOver: () => { if (!isTouch.value) preview.value = content(); },
    onPointerDown: (event: PointerEvent) => {
      if (!isTouch.value || !event.isPrimary || event.button !== 0) return;
      const waits = hasAction();
      let shown: ComponentChildren = null;
      const show = () => { preview.value = shown = content(); };
      const timer = waits ? window.setTimeout(show, pressDeadline) : undefined;
      if (!waits) show();
      whilePressed(event, () => {
        window.clearTimeout(timer);
        if (shown !== null && preview.value === shown) preview.value = null;
      }, waits);
    },
  };
}
