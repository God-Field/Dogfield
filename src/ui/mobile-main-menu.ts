import { createMobileIconButton, fitLabels, mobileElement } from './mobile-controls';
import { state } from '../app/state';
import { BACK_ICON, REFERENCE_ICON, SETTINGS_ICON } from './icons';
import { whilePressed } from './mobile-press';
import { screen } from './theme';
import { mobileStageScale, mobileViewportQuery } from './mobile-layout';

const routes = {
  home: {room: null, artwork: 'home'},
  menu: {room: null, artwork: 'menu'},
  settings: {room: null, artwork: null},
  training: {room: 'training', artwork: 'room'},
  private: {room: 'private', artwork: 'room'},
  duel: {room: 'duel', artwork: 'menu'},
  matching: {room: 'duel', artwork: 'room'},
} as const;
export type MobileMenuPage = keyof typeof routes;

export class MobileMainMenu {
  readonly domElement = mobileElement('div', 'mobile-main-menu');
  private readonly backdrop = mobileElement('div', 'mobile-main-menu-backdrop');
  private readonly body = mobileElement('main', 'mobile-main-menu-body');
  private readonly stage = mobileElement('div', 'mobile-main-menu-stage');
  private readonly back: HTMLButtonElement;
  private readonly settings: HTMLButtonElement;
  private readonly title = mobileElement('span', 'mobile-route-title');
  private readonly dialogHost = mobileElement('div', 'mobile-route-dialog');
  private readonly footerAction = mobileElement('div', 'mobile-route-footer-action');
  private readonly footerName = mobileElement('span', 'mobile-footer-name');
  private readonly mobile = matchMedia(mobileViewportQuery);
  private readonly landscape = matchMedia('(orientation: landscape)');
  private content: HTMLElement | null = null;
  private referenceContent: HTMLElement | null = null;
  private page: MobileMenuPage | null = null;
  private dismissSubView: (() => boolean) | undefined;
  private overlayVisible = false;
  private keepDialogUnderBible = false;

  constructor(actions: {back: () => void; reference: () => void; settings: () => void}) {
    const texts = state.translations;
    this.domElement.hidden = true;
    this.dialogHost.hidden = true;
    // A drag or a press that began inside the panel can produce a browser
    // click on the backdrop. Only a tap that began there may dismiss it.
    let backdropTap = false;
    this.dialogHost.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      backdropTap = false;
      if (event.target !== this.dialogHost) return;
      const panel = this.dialogHost.firstElementChild;
      whilePressed(event, cancelled => {
        backdropTap = !cancelled && this.dialogHost.firstElementChild === panel;
      });
    });
    this.dialogHost.addEventListener('click', event => {
      if (event.target !== this.dialogHost || !backdropTap) return;
      backdropTap = false;
      actions.back();
    });
    this.dialogHost.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        actions.back();
      }
    });
    this.body.append(this.stage);
    this.stage.addEventListener('mobilelayoutchange', () => this.resize());

    const header = document.createElement('header');
    this.back = createMobileIconButton('mobile-menu-back', 'Back', BACK_ICON, actions.back);
    this.title.dataset.fitText = '';
    header.append(this.back, this.title, createMobileIconButton('mobile-menu-reference', texts.getReferenceText('reference'), REFERENCE_ICON, actions.reference));
    const footer = document.createElement('footer');
    this.settings = createMobileIconButton('mobile-menu-settings', texts.getSettingsText('settings'), SETTINGS_ICON, actions.settings);
    footer.append(this.footerName, this.footerAction, this.settings);
    this.domElement.append(this.backdrop, header, this.body, footer, this.dialogHost);

    this.mobile.addEventListener('change', () => this.refreshVisibility());
    this.landscape.addEventListener('change', () => this.resize());
    document.fonts.addEventListener('loadingdone', () => this.resize());
    new ResizeObserver(() => this.resize()).observe(this.body);
  }

  setPage(page: MobileMenuPage | null, content?: HTMLElement, footer?: HTMLElement, dismissSubView?: () => boolean): void {
    this.closeDialog();
    this.content = content ?? null;
    this.page = page;
    this.footerAction.replaceChildren(...(footer ? [footer] : []));
    this.dismissSubView = dismissSubView;
    this.refreshVisibility();
    this.body.scrollTop = 0;
  }

  setUserName(name: string | null): void {
    this.footerName.textContent = name ?? '';
  }

  navigateBack(): boolean {
    return this.closeDialog() || (this.referenceContent === null && (this.dismissSubView?.() ?? false));
  }

  setReferenceContent(content: HTMLElement | null): void {
    if (!this.keepDialogUnderBible) this.closeDialog();
    this.referenceContent = content;
    this.updateDialogVisibility();
    this.refreshVisibility();
    this.body.scrollTop = 0;
  }

  private updateDialogVisibility(): void {
    this.dialogHost.hidden = this.referenceContent !== null || !this.dialogHost.firstElementChild;
    this.body.inert = !this.dialogHost.hidden;
  }

  showDialog(content: HTMLElement, {keepUnderBible = false} = {}): void {
    this.keepDialogUnderBible = keepUnderBible;
    this.dialogHost.replaceChildren(content);
    this.updateDialogVisibility();
    this.resize();
    fitLabels(this.dialogHost);
    this.dialogHost.querySelector('button')?.focus();
  }

  closeDialog(): boolean {
    if (!this.dialogHost.firstElementChild) return false;
    this.keepDialogUnderBible = false;
    this.dialogHost.replaceChildren();
    this.updateDialogVisibility();
    return true;
  }

  setOverlayVisible(visible: boolean): void {
    this.overlayVisible = visible;
    this.refreshVisibility();
  }

  private refreshVisibility(): void {
    const reference = this.referenceContent !== null;
    const child = this.mobile.matches ? this.referenceContent ?? (this.overlayVisible ? null : this.content) : null;
    this.domElement.hidden = !this.mobile.matches || (!reference && (this.overlayVisible || this.page === null));
    this.domElement.dataset.view = reference ? 'reference' : this.page ?? '';
    const settings = this.page === 'settings';
    const {room, artwork} = this.page ? routes[this.page] : {room: null, artwork: null};
    this.back.hidden = !reference && !settings && room === null && this.page !== 'menu';
    this.settings.hidden = !settings && this.page !== 'home';
    this.domElement.dataset.route = this.page ?? '';
    this.title.textContent = reference ? state.translations.getReferenceText('reference') :
      settings ? state.translations.getSettingsText('settings') : room ? state.translations.getModeNamesText(room) : '';
    this.backdrop.style.backgroundImage = !reference && artwork ? `url("/images/screens/${artwork}.webp")` : '';
    if (this.stage.firstChild !== child) this.stage.replaceChildren(...(child ? [child] : []));
    if (child) this.resize();
  }

  private resize(): void {
    const {clientWidth: width, clientHeight: height} = this.body;
    if (!width || !height) return;
    const landscape = this.landscape.matches;
    // Fit the 1080 × 660 stage in landscape and scale the 660-unit portrait stage to the available width.
    // The landscape name-entry screen shrinks to fit but never grows past its natural size.
    const {view} = this.domElement.dataset;
    const maximum = view === 'home' ? 1 : Infinity;
    const settings = view === 'settings';
    const ranking = this.stage.querySelector('.mobile-duel-ranking:not([hidden])') !== null;
    // Give the ranking grid a definite height so long lists scroll inside
    // the panel without pushing the landscape Duel layout off screen.
    this.stage.style.height = ranking ? `${height}px` : '';
    const devicePixels = settings || view === 'matching' || ranking;
    this.stage.style.width = devicePixels ? `${width}px` : landscape ? `${screen.width}px` : `${screen.contentWidth}px`;
    let scale = mobileStageScale(width, height, landscape, maximum);
    if (!landscape && (view === 'home' || view === 'menu') && this.content) {
      // Fit the controls between the bars without narrowing the backdrop.
      scale = Math.min(scale, height / this.content.offsetHeight);
    }
    // The ranking is drawn in device pixels, so the page left visible around it keeps its own scale.
    const duel = this.stage.querySelector<HTMLElement>('.mobile-duel-layout');
    if (duel) Object.assign(duel.style, ranking && landscape
      ? {zoom: String(scale), width: `${screen.width}px`, height: `${screen.height}px`, placeSelf: 'center'}
      : {zoom: '', width: '', height: '', placeSelf: ''});
    const dialog = this.dialogHost.firstElementChild as HTMLElement | null;
    const dialogScale = dialog && (landscape || settings)
      ? Math.min(landscape ? 1 : scale, width / Math.max(screen.contentWidth, dialog.offsetWidth), this.dialogHost.clientHeight / dialog.offsetHeight)
      : scale;
    this.dialogHost.style.setProperty('--mobile-game-scale', String(dialogScale));
    this.stage.style.zoom = devicePixels ? '1' : String(scale);
    this.stage.style.minHeight = devicePixels ? `${height}px` : landscape ? `${screen.height}px` : `${height / scale}px`;
    if (this.referenceContent !== null) this.stage.style.setProperty('--reference-stage-height', `${height / scale}px`);
    fitLabels(this.domElement);
    const form = this.stage.querySelector<HTMLFormElement>('.mobile-home-form');
    if (landscape && form) form.style.setProperty('--form-fit-height', String(form.parentElement!.clientHeight / form.offsetHeight));
  }
}
