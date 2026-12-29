import type {ComponentChildren} from 'preact';
import {useLayoutEffect, useRef, useState} from 'preact/hooks';
import {bodySize, compactStage, isCompact, layout, profile} from '../design/layout';

interface StageProps {
  children: ComponentChildren;
  class?: string;
  /** Drawn in screen pixels on tablets and upright phones instead of being scaled. */
  unscaled?: boolean;
  /** Never enlarge a sideways page beyond this. */
  maxScale?: number;
  /** Upright pages normally fill the width and scroll. This one shrinks until all of it is visible. */
  fitHeight?: boolean;
  /** More values for the styles of the page. */
  vars?: Record<string, string | number>;
}

/**
 * Scales a page written in design pixels to the space between the bars. The CSS property `zoom` would lay the page
 * out again in every size, with other roundings, so that its parts would tremble while a window is resized.
 */
export function Stage({children, class: name = '', unscaled = false, maxScale = Infinity, fitHeight = false, vars}: StageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const {width, height} = bodySize.value;
  const {stageWidth, stageHeight} = profile.value;
  const mode = layout.value;
  const raw = unscaled && mode !== 'desktop';

  useLayoutEffect(() => {
    if (!fitHeight || mode !== 'portrait') return setContentHeight(0);
    const content = ref.current!.firstElementChild as HTMLElement;
    const observer = new ResizeObserver(() => setContentHeight(content.offsetHeight));
    observer.observe(content);
    setContentHeight(content.offsetHeight);
    return () => observer.disconnect();
  }, [fitHeight, mode]);

  if (isCompact.value) {
    const {scale, width, height} = compactStage();
    return <div ref={ref} class={`stage ${name}`} data-scaled style={{transform: `scale(${scale})`, '--stage-scale': scale, width: `${width}px`, height: `${height}px`, '--stage-width': `${width}px`, '--stage-height': `${height}px`, ...vars}}>{children}</div>;
  }
  let scale = 1;
  if (!raw && width && height) {
    if (mode === 'landscape') scale = Math.min(maxScale, width / stageWidth, height / stageHeight);
    if (mode === 'portrait') scale = Math.min(width / stageWidth, contentHeight ? height / contentHeight : Infinity);
  }
  const style = mode === 'desktop' ? {width: `${stageWidth}px`, height: `${stageHeight}px`} : raw ? {width: `${width}px`, minHeight: `${height}px`} : {
    // In the middle. What is higher than the page starts at its top and scrolls.
    transform: `translate(${Math.max(0, (width - stageWidth * scale) / 2)}px, max(0px, ${height / 2}px - ${50 * scale}%)) scale(${scale})`,
    '--stage-scale': scale,
    width: `${stageWidth}px`,
    minHeight: `${mode === 'landscape' ? stageHeight : height / scale}px`,
  };
  return <div ref={ref} class={`stage ${name}`} data-scaled={mode !== 'desktop' && !raw} style={style}>{children}</div>;
}
