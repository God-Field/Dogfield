import { loadTranslations } from '../i18n/load';
import { state } from './state';
import { getRootElement } from './runtime';
import { getMeasuringElement } from '../ui/measurement';
import { createHomePage } from './home-shell';
import { preloadScreenBackgrounds } from '../ui/assets';
import { createFittedBoxContain } from '../ui/widget-layout';
import { handleMobileButtonPress } from '../ui/mobile-press';
import { screen } from '../ui/theme';
import { colors } from '../ui/palette';
import { mobileBarHeight, mobileViewportQuery, preventPullToRefreshOnIOS } from '../ui/mobile-layout';
import { closeNetworkRequests, initializeFirebase } from '../services/firebase';

export async function initializeGodfield(): Promise<null> {
  await loadTranslations();
  document.title = state.translations.getAppText('title');
  document.documentElement?.addEventListener('contextmenu', event => event.preventDefault(), false);
  window.addEventListener('unload', closeNetworkRequests, false);
  preloadScreenBackgrounds();
  await initializeFirebase();
  const root = getRootElement(), measure = getMeasuringElement().domElement;
  root.domElement.style.setProperty('--mobile-bar-height', `${mobileBarHeight}px`);
  root.domElement.style.setProperty('--stage-width', `${screen.width}px`);
  root.domElement.style.setProperty('--stage-height', `${screen.height}px`);
  root.domElement.style.setProperty('--content-width', `${screen.contentWidth}px`);
  root.domElement.style.setProperty('--content-left', `${screen.contentLeft}px`);
  root.domElement.style.setProperty('--mobile-brand', colors.brand);
  root.domElement.style.setProperty('--mobile-mint', colors.mintLight);
  measure.style.whiteSpace = 'nowrap';
  measure.style.visibility = 'hidden';
  root.domElement.append(measure);
  const application = createHomePage();
  const canvas = createFittedBoxContain(application.domElement);
  canvas.className = 'web-client-canvas';
  root.domElement.append(canvas, application.battleViewport.dock, application.mobileMenu.domElement);
  preventPullToRefreshOnIOS();
  const viewport = window.visualViewport;
  const resize = () => {
    // The soft keyboard can shrink the visible area without changing the layout orientation.
    const height = viewport?.scale === 1 ? `${viewport.height}px` : '';
    const top = viewport?.scale === 1 ? `${viewport.offsetTop}px` : '';
    document.documentElement.style.setProperty('--mobile-viewport-height', height);
    document.documentElement.style.setProperty('--mobile-viewport-top', top);
    application.refreshBattleViewport();
    application.refreshMobileBackWatcher();
  };
  window.addEventListener('resize', resize);
  root.domElement.addEventListener('pointerdown', handleMobileButtonPress, {capture: true});
  viewport?.addEventListener('resize', resize);
  viewport?.addEventListener('scroll', resize);
  matchMedia(mobileViewportQuery).addEventListener('change', resize);
  matchMedia('(orientation: portrait)').addEventListener('change', resize);
  new ResizeObserver(() => application.refreshBattleViewport()).observe(canvas);
  resize();
  if (window.history.state?.mobileSettings === true) {
    window.history.replaceState(null, '');
    application.showCreditsPage(true);
  } else {
    application.openHomePage(null);
  }
  return null;
}
export function ensureCanonicalHost(): void {
  if (window.location.hostname.includes('app') || window.location.pathname !== '/') {
    window.location.href = 'https://godfield.net';
    return;
  }
  void initializeGodfield();
}
export function startGodfield(): void { ensureCanonicalHost(); }
