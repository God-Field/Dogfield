/** DOM counterparts for the layout rules used by the mobile menu. */
export function createSizedBox(dimensions: {width?: number; height?: number}, child?: HTMLElement): HTMLDivElement {
  const box = document.createElement('div');
  box.style.position = 'relative';
  box.style.flex = 'none';
  if (dimensions.width !== undefined) box.style.width = `${dimensions.width}px`;
  if (dimensions.height !== undefined) box.style.height = `${dimensions.height}px`;
  if (child) box.append(child);
  return box;
}

export function createColumn(
  children: readonly HTMLElement[],
  mainAxisAlignment: 'start' | 'center' | 'end',
): HTMLDivElement {
  const column = document.createElement('div');
  column.style.display = 'flex';
  column.style.flexDirection = 'column';
  column.style.alignItems = 'center';
  column.style.justifyContent = {start: 'flex-start', center: 'center', end: 'flex-end'}[mainAxisAlignment];
  column.append(...children);
  return column;
}

export function createFittedBoxContain(child: HTMLElement): HTMLDivElement {
  const fit = document.createElement('div');
  Object.assign(fit.style, {
    position: 'absolute', inset: '0', display: 'grid', placeItems: 'center',
    gridTemplate: 'minmax(0, 1fr) / minmax(0, 1fr)',
  });
  fit.append(child);
  new ResizeObserver(() => {
    if (!child.offsetWidth || !child.offsetHeight) return;
    const scale = Math.min(fit.clientWidth / child.offsetWidth, fit.clientHeight / child.offsetHeight);
    child.style.transform = scale === 1 ? '' : `scale(${scale})`;
  }).observe(fit);
  return fit;
}
