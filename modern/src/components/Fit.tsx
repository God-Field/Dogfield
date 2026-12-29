import type {ComponentChildren, HTMLAttributes} from 'preact';
import {useLayoutEffect, useRef} from 'preact/hooks';
import {fontEpoch, isCompact, isTouch, layout} from '../design/layout';

/** Smallest size the original's whole-pixel shrinking stops at. */
const minimumStep = 11;

/** What decides how much room a text needs, besides its size. */
type Font = Pick<CSSStyleDeclaration, 'fontFamily' | 'fontWeight' | 'letterSpacing' | 'textRendering'>;
interface Size { width: number; height: number }

let ruler: HTMLElement | undefined;
/** Sizes of texts measured before, as long as nothing changed that they depend on. */
const measured = new Map<string, Size>();
let measuredIn = '';

function measure(text: string | Element, font: Font, size: number): Size {
  const surroundings = [fontEpoch.peek(), layout.peek(), isCompact.peek(), devicePixelRatio, document.documentElement.lang].join();
  if (surroundings !== measuredIn || measured.size > 5000) measured.clear();
  measuredIn = surroundings;
  const key = [size, font.fontFamily, font.fontWeight, font.letterSpacing, font.textRendering, typeof text, typeof text === 'string' ? text : text.innerHTML].join('\n');
  let result = measured.get(key);
  if (!result) measured.set(key, result = measureNow(text, font, size));
  return result;
}
function measureNow(text: string | Element, font: Font, size: number): Size {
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
  ruler.style.fontFamily = font.fontFamily;
  ruler.style.fontWeight = font.fontWeight;
  ruler.style.letterSpacing = font.letterSpacing;
  ruler.style.textRendering = font.textRendering;
  ruler.style.fontSize = `${size}px`;
  const {width, height} = ruler.getBoundingClientRect();
  return {width, height};
}

/** The size at which a text is narrower than its box, in whole pixels like in the original. */
export function fittedSize(text: string | Element, font: Font, size: number, width: number): number {
  if (!width || !text) return size;
  while (size > minimumStep && Math.round(measure(text, font, size).width) >= width) size--;
  return size;
}

/** The steps of fitting a text. Many texts take each step together, so that the browser lays out the page once and not for each. */
interface Fitter {
  /** Back to the size of the CSS. */
  clear(): void;
  read(): void;
  write(): void;
}
const fitters = new Map<Element, {fitter: Fitter; room: string}>();

/** The space a text has: its own box, and the one around it, which some font sizes follow. */
function roomOf({clientWidth, clientHeight, parentElement: parent}: Element): string {
  return [clientWidth, clientHeight, parent?.clientWidth, parent?.clientHeight].join();
}

function fit(texts: Element[]): void {
  const all = texts.map(text => fitters.get(text)!);
  for (const {fitter} of all) fitter.clear();
  for (const {fitter} of all) fitter.read();
  for (const {fitter} of all) fitter.write();
  all.forEach((entry, index) => { entry.room = roomOf(texts[index]!); });
}

let observer: ResizeObserver | undefined;
function refit(entries: ResizeObserverEntry[]): void {
  const resized = new Set(entries.flatMap(({target}) => [target, ...target.children]).filter(text => {
    const known = fitters.get(text);
    return known && known.room !== roomOf(text);
  }));
  if (resized.size) fit([...resized]);
}

/** Fits a text now, and again whenever its room changes. */
function keepFitted(text: Element, fitter: Fitter): () => void {
  const parent = text.parentElement, watcher = observer ??= new ResizeObserver(refit);
  fitters.set(text, {fitter, room: ''});
  fit([text]);
  watcher.observe(text);
  if (parent) watcher.observe(parent);
  return () => {
    fitters.delete(text);
    watcher.unobserve(text);
    // Others in the same box still need it.
    if (parent && ![...parent.children].some(child => fitters.has(child))) watcher.unobserve(parent);
  };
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
  const epoch = fontEpoch.value;
  useLayoutEffect(() => {
    const label = ref.current!;
    const clear = () => { if (label.style.fontSize) label.style.fontSize = ''; };
    if (rigid) return clear();
    let size = 0, sizeThatFits = () => 0;
    return keepFitted(label, {
      clear,
      read() {
        const style = getComputedStyle(label), {fontFamily, fontWeight, letterSpacing, textRendering} = style, font = {fontFamily, fontWeight, letterSpacing, textRendering};
        size = parseFloat(style.fontSize);
        const text = label.querySelector('br') ? label : label.textContent ?? '';
        const width = label.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), height = label.clientHeight;
        sizeThatFits = () => {
          const box = fill && isTouch.peek() && measure(text, font, size);
          return box && box.width ? size * Math.min(height / box.height, width / box.width) : fittedSize(text, font, size, width);
        };
      },
      write() {
        const fitted = sizeThatFits();
        if (fitted !== size) label.style.fontSize = `${fitted}px`;
      },
    });
  }, [children, markup, rigid, fill, epoch, layout.value, isCompact.value]);
  if (markup !== undefined) return <span ref={ref} class={`fit ${name}`} {...rest} dangerouslySetInnerHTML={{__html: markup}}/>;
  return <span ref={ref} class={`fit ${name}`} {...rest}>{children}</span>;
}

/** Text with several lines that shrinks until it is no taller than the box around it. */
export function FitBlock({markup, class: name = ''}: {markup: string; class?: string}) {
  const ref = useRef<HTMLSpanElement>(null);
  const epoch = fontEpoch.value;
  useLayoutEffect(() => {
    const text = ref.current!;
    return keepFitted(text, {
      clear() { text.style.fontSize = ''; },
      read() {},
      write() {
        // One more pixel, because the borders of a scaled box are rounded.
        const room = text.parentElement!.clientHeight + 1;
        const oneLine = getComputedStyle(text).whiteSpace === 'nowrap';
        let size = parseFloat(getComputedStyle(text).fontSize);
        if (oneLine && text.scrollWidth > text.clientWidth) size = Math.floor(size * text.clientWidth / text.scrollWidth);
        text.style.fontSize = `${size}px`;
        while (room > 1 && size > 1 && text.offsetHeight > room) text.style.fontSize = `${--size}px`;
      },
    });
  }, [markup, epoch, layout.value, isCompact.value]);
  return <span ref={ref} class={`fit-block ${name}`} dangerouslySetInnerHTML={{__html: markup}}/>;
}
