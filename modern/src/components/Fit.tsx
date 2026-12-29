import type {ComponentChildren, HTMLAttributes} from 'preact';
import {useLayoutEffect, useRef} from 'preact/hooks';
import {bodySize, fontEpoch, isTouch, layout} from '../design/layout';

/** Smallest size the original's whole-pixel shrinking stops at. */
const minimumStep = 11;

let ruler: HTMLElement | undefined;
function measure(text: string | Element, style: CSSStyleDeclaration, size: number): DOMRect {
  if (!ruler) {
    ruler = document.createElement('span');
    ruler.setAttribute('aria-hidden', 'true');
    ruler.style.cssText = 'position:absolute;white-space:pre;line-height:normal';
    // Clipped, or a long text would widen the page on phones.
    const clip = document.createElement('div');
    clip.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;visibility:hidden';
    clip.append(ruler);
    document.body.append(clip);
  }
  // Line breaks have to survive, so that the longest line sets the size.
  if (typeof text === 'string') ruler.textContent = text;
  else ruler.innerHTML = text.innerHTML;
  ruler.style.fontFamily = style.fontFamily;
  ruler.style.fontWeight = style.fontWeight;
  ruler.style.letterSpacing = style.letterSpacing;
  ruler.style.textRendering = style.textRendering;
  ruler.style.fontSize = `${size}px`;
  return ruler.getBoundingClientRect();
}

/** The size at which a text is narrower than its box, in whole pixels like in the original. */
export function fittedSize(text: string | Element, style: CSSStyleDeclaration, size: number, width: number): number {
  if (!width || !text) return size;
  while (size > minimumStep && Math.round(measure(text, style, size).width) >= width) size--;
  return size;
}

interface FitProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'size'> {
  children?: ComponentChildren;
  /** Text with its own markup, from the translations. */
  markup?: string;
  /** Keeps the size and cuts off what is too long. */
  rigid?: boolean;
  /** Phones and tablets also make it larger, until it touches the width or the height of its box. */
  fill?: boolean;
  class?: string;
}

/** One line of text that shrinks to the width its container gives it. The CSS font size is the maximum. */
export function Fit({children, markup, rigid, fill, class: name = '', ...rest}: FitProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const {width, height} = bodySize.value;
  const epoch = fontEpoch.value;
  useLayoutEffect(() => {
    const label = ref.current!;
    if (rigid) { label.style.fontSize = ''; return; }
    const refresh = () => {
      label.style.fontSize = '';
      const style = getComputedStyle(label);
      const size = parseFloat(style.fontSize);
      const text = label.querySelector('br') ? label : label.textContent ?? '';
      const width = label.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const box = fill && isTouch.value && measure(text, style, size);
      const fitted = box && box.width ? size * Math.min(label.clientHeight / box.height, width / box.width) : fittedSize(text, style, size, width);
      if (fitted !== size) label.style.fontSize = `${fitted}px`;
    };
    refresh();
    // A box that changes size for any other reason fits its text again.
    let known = label.clientWidth;
    const observer = new ResizeObserver(() => {
      if (label.clientWidth === known) return;
      known = label.clientWidth;
      refresh();
    });
    observer.observe(label);
    return () => observer.disconnect();
  }, [children, markup, rigid, fill, width, height, epoch, layout.value]);
  if (markup !== undefined) return <span ref={ref} class={`fit ${name}`} {...rest} dangerouslySetInnerHTML={{__html: markup}}/>;
  return <span ref={ref} class={`fit ${name}`} {...rest}>{children}</span>;
}

/** Text with several lines that shrinks until it is no taller than the box around it. */
export function FitBlock({markup, class: name = ''}: {markup: string; class?: string}) {
  const ref = useRef<HTMLSpanElement>(null);
  const {width, height} = bodySize.value;
  const epoch = fontEpoch.value;
  useLayoutEffect(() => {
    // One more pixel, because the borders of a zoomed box are rounded.
    const text = ref.current!, room = text.parentElement!.clientHeight + 1;
    text.style.fontSize = '';
    const oneLine = getComputedStyle(text).whiteSpace === 'nowrap';
    let size = parseFloat(getComputedStyle(text).fontSize);
    if (oneLine && text.scrollWidth > text.clientWidth) size = Math.floor(size * text.clientWidth / text.scrollWidth);
    text.style.fontSize = `${size}px`;
    while (room > 1 && size > 1 && text.offsetHeight > room) text.style.fontSize = `${--size}px`;
  }, [markup, width, height, epoch, layout.value]);
  return <span ref={ref} class={`fit-block ${name}`} dangerouslySetInnerHTML={{__html: markup}}/>;
}
