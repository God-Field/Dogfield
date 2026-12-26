import type {ComponentChildren} from 'preact';
import {useEffect, useLayoutEffect, useRef} from 'preact/hooks';
import {bodySize, isCompact, isTouch, layout, profile} from '../design/layout';
import {whilePressed} from '../design/press';
import {icons, modText, state} from '../platform';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {VolumeBars} from '../components/Volume';
import {addedBarButtons} from '../mods/registry';
import {canGoBack, goBack, toggleBible, toggleSettings} from './navigation';
import {ownText} from './texts';
import {bibleOpen, dialog, mode, page, userName} from './store';

function title(): string {
  const texts = state.translations;
  if (bibleOpen.value) return texts.getReferenceText('reference');
  if (page.value.name === 'settings') return texts.getSettingsText('settings');
  if (page.value.name === 'credits') return ownText('credits');
  if (page.value.name === 'mod') {
    const text = modText(page.value.mod, page.value.screen);
    if (text) return text;
  }
  return mode.value ? texts.getModeNamesText(mode.value.key) : '';
}

export function BarButton({class: name = '', label, icon, action}: {class?: string; label: string; icon: string; action: () => void}) {
  return <Button class={`bar-button ${name}`} aria-label={label} sound={null} action={action}>
    <span class="bar-button-face">
      <Icon svg={icon}/>
      <Fit class="bar-button-label">{label}</Fit>
    </span>
  </Button>;
}

export function TopBar({children}: {children?: ComponentChildren}) {
  const texts = state.translations;
  return <header class="bar top-bar">
    {canGoBack() && <BarButton class="back" label="Back" icon={icons.BACK_ICON} action={goBack}/>}
    <Fit class="bar-title">{title()}</Fit>
    {children}
    {addedBarButtons()}
    <BarButton class="to-bible" label={texts.getReferenceText('reference')} icon={icons.REFERENCE_ICON} action={toggleBible}/>
  </header>;
}

export function BottomBar({children}: {children: ComponentChildren}) {
  const texts = state.translations;
  const {name} = page.value;
  return <footer class="bar bottom-bar" data-page={name}>
    <Fit class="bar-name">{userName.value ?? ''}</Fit>
    {children && <div class="bar-action">{children}</div>}
    {(name === 'home' || name === 'settings') &&
      <BarButton class="to-settings" label={texts.getSettingsText('settings')} icon={icons.SETTINGS_ICON} action={toggleSettings}/>}
    {!isTouch.value && <VolumeBars/>}
  </footer>;
}

/** Centres a dialog over a dimmed page. A tap on the dimmed part closes it. */
export function DialogHost() {
  const host = useRef<HTMLDivElement>(null);
  const tappedOutside = useRef(false);
  const current = dialog.value;
  const {width, height} = bodySize.value;
  const {stageWidth, stageHeight} = profile.value;
  const mode = layout.value;

  useLayoutEffect(() => {
    const panel = host.current?.firstElementChild as HTMLElement | null | undefined;
    if (!panel) return;
    let scale = 1;
    if (mode !== 'desktop') {
      // As large as on its stage, on an upright phone a little larger, and never larger than the page.
      const stage = isCompact.value ? 1 : mode === 'landscape' ? Math.min(width / stageWidth, height / stageHeight) : 1.2 * width / stageWidth;
      scale = Math.min(stage, .96 * width / panel.offsetWidth, .96 * height / panel.offsetHeight);
    }
    panel.style.zoom = String(scale);
  }, [current, width, height, mode]);
  useEffect(() => {
    host.current?.querySelector<HTMLElement>(isTouch.value ? 'button' : 'input')?.focus({preventScroll: true});
  }, [current]);

  if (!current) return null;
  return <div ref={host} class="dialog-host" hidden={bibleOpen.value}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      tappedOutside.current = false;
      if (event.target !== host.current) return;
      whilePressed(event, cancelled => { tappedOutside.current = !cancelled && dialog.value === current; });
    }}
    onClick={event => {
      if (event.target !== host.current || !tappedOutside.current) return;
      tappedOutside.current = false;
      goBack();
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.isComposing || !isTouch.value) return;
      event.preventDefault();
      goBack();
    }}>
    {current.content()}
  </div>;
}

/** The frame every page sits in: two bars with the page between them. */
interface ShellProps {
  children: ComponentChildren;
  /** Drawn in the top bar beside the title. */
  badge?: ComponentChildren;
  /** The page's own controls in the bottom bar. */
  footer: ComponentChildren;
  /** Drawn over the page and under dialogs. */
  overlay: ComponentChildren;
  bible: () => ComponentChildren;
  /** Names what is on screen, for the few things that depend on it. */
  view: string;
}

export function Shell({children, badge, footer, overlay, bible, view}: ShellProps) {
  const body = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = body.current!;
    const refresh = () => {
      const {clientWidth: width, clientHeight: height} = element;
      if (width !== bodySize.peek().width || height !== bodySize.peek().height) bodySize.value = {width, height};
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(element);
    refresh();
    return () => observer.disconnect();
  }, []);
  // A new page starts at the top.
  useLayoutEffect(() => { body.current!.scrollTop = 0; }, [page.value, bibleOpen.value]);
  return <div class="shell" data-page={bibleOpen.value ? 'bible' : page.value.name} data-view={bibleOpen.value ? 'bible' : view}>
    <TopBar>{badge}</TopBar>
    <main ref={body} class="shell-body" inert={dialog.value !== null && !bibleOpen.value}>
      <div class="shell-page" hidden={bibleOpen.value}>{children}</div>
      {bibleOpen.value && bible()}
    </main>
    {overlay}
    <BottomBar>{footer}</BottomBar>
    <DialogHost/>
  </div>;
}
