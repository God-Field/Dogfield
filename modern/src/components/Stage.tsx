import type {ComponentChildren} from 'preact';
import {useLayoutEffect, useRef, useState} from 'preact/hooks';
import {bodySize, compactStage, isCompact, layout, profile, type CompactStage} from '../design/layout';

interface StageProps {
  children: ComponentChildren;
  class?: string;
  /** Touch pages that are drawn in screen pixels instead of being zoomed. */
  unscaled?: boolean;
  /** Never zoom a sideways page beyond this. */
  maxScale?: number;
  /** Upright pages normally fill the width and scroll. This one shrinks until all of it is visible. */
  fitHeight?: boolean;
  /** Its entry in the table of least sizes for sideways phones. */
  page?: CompactStage;
  /** More values for the styles of the page. */
  vars?: Record<string, string | number>;
}

/** Zooms a page written in design pixels to the space between the bars. */
export function Stage({children, class: name = '', unscaled = false, maxScale = Infinity, fitHeight = false, page, vars}: StageProps) {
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

  if (isCompact.value && page) {
    const {scale, width, height} = compactStage(page);
    return <div ref={ref} class={`stage ${name}`} style={{zoom: String(scale), width: `${width}px`, height: `${height}px`, '--stage-width': `${width}px`, '--stage-height': `${height}px`, ...vars}}>{children}</div>;
  }
  let scale = 1;
  if (!raw && width && height) {
    if (mode === 'landscape') scale = Math.min(maxScale, width / stageWidth, height / stageHeight);
    if (mode === 'portrait') scale = Math.min(width / stageWidth, contentHeight ? height / contentHeight : Infinity);
  }
  const style = mode === 'desktop' ? {width: `${stageWidth}px`, height: `${stageHeight}px`} : {
    zoom: String(scale),
    width: `${raw ? width : stageWidth}px`,
    minHeight: `${raw ? height : mode === 'landscape' ? stageHeight : height / scale}px`,
  };
  return <div ref={ref} class={`stage ${name}`} style={style}>{children}</div>;
}
