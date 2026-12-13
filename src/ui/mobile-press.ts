import {useMobileLayout} from './mobile-layout';

// Android supplies a scaled touch-slop threshold. Browsers expose no equivalent,
// so use Android's default in viewport pixels, independent of stage zoom.
export const touchSlop = 8;
export const pressDeadline = 100;
const highlightDurationMs = 200;
const inkRadiusScale = 1.15;

/** Release once, even when scrolling, losing focus, or moving back after a drag. */
export function whilePressed(press: PointerEvent, release: (cancelled: boolean) => void, abandonOnDrag = true): void {
  const pressed = new AbortController();
  const options = {capture: true, signal: pressed.signal};
  const finish = (cancelled: boolean) => {
    pressed.abort();
    release(cancelled);
  };
  const movedTooFar = (sample: PointerEvent) =>
    Math.hypot(sample.clientX - press.clientX, sample.clientY - press.clientY) > touchSlop;
  const track = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    if (event.type === 'pointerup') return finish(false);
    // A single frame can contain both the outward drag and the return.
    if (event.type === 'pointercancel' || movedTooFar(event) ||
        event.getCoalescedEvents?.().some(movedTooFar)) finish(true);
  };
  window.addEventListener('pointerup', track, options);
  window.addEventListener('pointercancel', track, options);
  if (abandonOnDrag) window.addEventListener('pointermove', track, options);
  window.addEventListener('blur', () => finish(true), {signal: pressed.signal});
}

// A browser can still synthesize a click after a drag inside a large button.
// Scope cancellation to that control and leave keyboard and form activation alone.
function rejectDraggedClick(control: HTMLElement, pointerId: number): void {
  const guard = new AbortController();
  const options = {capture: true, signal: guard.signal};
  window.addEventListener('pointerdown', () => guard.abort(), options);
  control.addEventListener('click', event => {
    if (!event.detail || (event.pointerId > 0 && event.pointerId !== pointerId)) return;
    guard.abort();
    event.preventDefault();
    event.stopImmediatePropagation();
  }, options);
}

function hasScrollableParent(control: HTMLElement): boolean {
  for (let parent = control.parentElement; parent; parent = parent.parentElement) {
    if (parent.scrollHeight <= parent.clientHeight) continue;
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return true;
  }
  return false;
}

export function startMobilePress(control: HTMLElement, event: PointerEvent): void {
  if (!event.isPrimary || event.button !== 0 || !useMobileLayout()) return;
  const bounds = control.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  // Touch has implicit capture. Keep a mouse press on its original target
  // too, even if a small movement crosses the button edge.
  if (event.pointerType === 'mouse' && event.isTrusted && event.target instanceof Element) {
    event.target.setPointerCapture(event.pointerId);
  }
  const ink = document.createElement('i');
  ink.className = 'mobile-ink';
  ink.setAttribute('aria-hidden', 'true');
  // Use the local box for the radius and viewport coordinates for the origin.
  // This keeps the wave under the finger on zoomed and transformed stages.
  ink.style.setProperty('--ink-x', (event.clientX - bounds.left) / bounds.width * 100 + '%');
  ink.style.setProperty('--ink-y', (event.clientY - bounds.top) / bounds.height * 100 + '%');
  ink.style.setProperty('--ink-radius', Math.hypot(control.offsetWidth, control.offsetHeight) * inkRadiusScale + 'px');
  ink.style.inset = '-' + getComputedStyle(control).borderTopWidth;
  const tint = document.createElement('i');
  const wave = document.createElement('i');
  wave.className = 'mobile-ink-wave';
  ink.append(tint, wave);
  let highlight: Animation | undefined;
  const show = () => {
    control.prepend(ink);
    highlight = tint.animate([{opacity: 0}, {opacity: 1}], {duration: highlightDurationMs, fill: 'both'});
  };
  // A scrollable parent competes for the gesture. A quick tap wins on
  // release, while a swipe before the press deadline never paints ink.
  const delayed = hasScrollableParent(control);
  const timer = delayed ? window.setTimeout(show, pressDeadline) : undefined;
  if (!delayed) show();
  whilePressed(event, cancelled => {
    window.clearTimeout(timer);
    if (cancelled) {
      rejectDraggedClick(control, event.pointerId);
      // A swipe before the deadline never started ink. Otherwise the app
      // reverses the highlight but lets the ripple finish on cancellation.
      if (!highlight) return;
    }
    if (!highlight) show();
    if (highlight?.currentTime) highlight.reverse();
    else highlight?.cancel();
    // A held press can outlive the ripple. A quick tap finishes its wave locally.
    void Promise.allSettled(ink.getAnimations({subtree: true}).map(animation => animation.finished))
      .then(() => ink.remove());
  });
}

export function handleMobileButtonPress(event: PointerEvent): void {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest<HTMLElement>('button:not(:disabled, [role="switch"]), a.mobile-settings-action');
  if (control?.closest('.mobile-main-menu, .mobile-battle-dock, .mobile-battle-canvas')) {
    startMobilePress(control, event);
  }
}
