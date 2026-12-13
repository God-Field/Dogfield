import {opacity} from './theme';
import {colors} from './palette';
import {MUTED_ICON, LOW_VOLUME_ICON, HIGH_VOLUME_ICON} from './icons';
import { AnimatedElement, InteractiveElement, ImageContainer, createImageContainer } from './elements';
import { state } from '../app/runtime';
import {maxVolume, volumeStep, volumeSteps, initializeVolumeControls, applyMuteSetting} from '../services/audio';
import { pressDeadline, touchSlop } from './mobile-press';
import { mobileElement } from './mobile-controls';

function volumeIcon() {
  if (state.isMuted) return MUTED_ICON;
  return state.volume <= maxVolume / 2 ? LOW_VOLUME_ICON : HIGH_VOLUME_ICON;
}

export class VolumeSlider extends InteractiveElement {
  constructor(public image: ImageContainer, element: HTMLDivElement) {
    super(element);
  }
}
export class VolumeBar extends InteractiveElement {
  constructor(public barWidget: AnimatedElement<HTMLDivElement>, element: HTMLDivElement) {
    super(element);
  }
}
export class VolumeControl extends AnimatedElement<HTMLDivElement> {
  readonly mobile = createVolumeRow(volume => this.setVolume(volume));

  private setVolume(volume: number): void {
    if (volume === (state.isMuted ? 0 : state.volume)) return;
    state.isMuted = volume === 0;
    // Keep the last audible level so the desktop mute button can restore it.
    if (volume > 0) state.volume = volume;
    applyMuteSetting();
    this.refresh();
  }

  constructor(public volumeIcon: VolumeSlider, public volumeBars: VolumeBar[], element: HTMLDivElement) {
    super(element);
  }
  initializeVolumeControl(): void {
    this.volumeIcon.setActionHandler(() => this.setVolume(state.isMuted ? state.volume : 0));
    this.domElement.append(this.volumeIcon.domElement);
    for (let index = 0; index < volumeSteps; index++) {
      const fillElement = document.createElement('div'),
        fill = new AnimatedElement(fillElement);
      fill.applyElementStyles(fillElement, null, null, null, null);
      const element = document.createElement('div'),
        bar = new VolumeBar(fill, element);
      bar.applyElementStyles(element, 30, null, null, 12);
      fill.setBounds(20, 1, 5, 10);
      fill.setBackgroundColor(colors.mintLight);
      element.append(fillElement);
      bar.initializeClickable();
      element.style.left = `${30 + index * 12}px`;
      bar.setActionHandler(() => this.setVolume((index + 1) * volumeStep));
      this.domElement.append(element);
      this.volumeBars.push(bar);
    }
    initializeVolumeControls();
    this.refresh();
  }
  private refresh(): void {
    this.mobile.refreshVolume();
    const icon = this.volumeIcon.image;
    icon.domElement.innerHTML = volumeIcon();
    icon.setOpacity(state.isMuted ? opacity.faint : opacity.visible);
    this.volumeBars.forEach((bar, index) => bar.barWidget.setOpacity(state.isMuted || state.volume <= index * volumeStep ? opacity.faint : opacity.visible));
  }
}
export function createVolumeControl(): VolumeControl {
  const icon = createImageContainer(null, 30, null, null, 30);
  icon.domElement.style.color = colors.mintLight;
  const iconElement = document.createElement('div'),
    slider = new VolumeSlider(icon, iconElement);
  slider.applyElementStyles(iconElement, 30, null, null, 30);
  iconElement.append(icon.domElement);
  slider.initializeClickable();
  const element = document.createElement('div'),
    control = new VolumeControl(slider, [], element);
  control.applyElementStyles(element, 30, 920, null, 190);
  control.initializeVolumeControl();
  return control;
}

const trackWidth = 144;
const trackInset = 24;
const sliderWidth = trackWidth + 2 * trackInset;
const minLabelDurationMs = 500;

function createVolumeRow(setVolume: (volume: number) => void) {
  const row = mobileElement('div', 'mobile-settings-control mobile-settings-volume');
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  const field = mobileElement('div', 'mobile-volume-slider');
  field.style.setProperty('--track-width', `${trackWidth}px`);
  field.style.setProperty('--track-inset', `${trackInset}px`);
  field.style.setProperty('--volume-steps', String(volumeSteps));
  const thumb = mobileElement('span', 'mobile-volume-thumb');
  thumb.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  thumb.append(label);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(maxVolume);
  slider.step = String(volumeStep);
  slider.setAttribute('aria-label', 'Volume');
  const refreshVolume = () => {
    slider.value = String(state.isMuted ? 0 : state.volume);
    field.style.setProperty('--volume-fraction', String(slider.valueAsNumber / maxVolume));
    label.textContent = slider.value;
    icon.innerHTML = volumeIcon();
  };
  // The native slider holds the discrete value indicator for at least 500 ms from
  // interaction start, even for a tap that ends as soon as it begins.
  let hideLabel: number;
  let visibleUntil = 0;
  function showLabel() {
    window.clearTimeout(hideLabel);
    visibleUntil = performance.now() + minLabelDurationMs;
    field.classList.add('show-value');
  }
  function releaseLabel() {
    hideLabel = window.setTimeout(() => field.classList.remove('show-value'), visibleUntil - performance.now());
  }

  // Compete with the Settings vertical scroller before changing the value.
  // Keep the native input for keyboard, focus and assistive technologies.
  field.addEventListener('pointerdown', press => {
    if (!press.isPrimary || press.button !== 0) return;
    press.preventDefault();
    field.setPointerCapture(press.pointerId);
    const bounds = field.getBoundingClientRect();
    const update = (x: number) => {
      const localX = sliderWidth * (x - bounds.left) / bounds.width;
      const fraction = (localX - trackInset) / trackWidth;
      setVolume(volumeStep * Math.round(Math.max(0, Math.min(1, fraction)) * volumeSteps));
    };
    let active = false;
    const start = (x: number) => {
      active = true;
      field.classList.add('adjusting');
      showLabel();
      update(x);
    };
    const timer = window.setTimeout(() => start(press.clientX), pressDeadline);
    let dragging = false;
    const gesture = new AbortController();
    const options = {signal: gesture.signal};
    const end = (event: PointerEvent) => {
      if (event.pointerId !== press.pointerId) return;
      gesture.abort();
      window.clearTimeout(timer);
      if (event.type === 'pointerup' && !active) start(press.clientX);
      if (!active) return;
      field.classList.remove('adjusting');
      releaseLabel();
    };
    field.addEventListener('pointermove', event => {
      if (event.pointerId !== press.pointerId) return;
      if (!dragging) {
        const dx = Math.abs(event.clientX - press.clientX);
        const dy = Math.abs(event.clientY - press.clientY);
        if (dy > touchSlop && dy > dx) return end(event);
        if (dx <= touchSlop) return;
        dragging = true;
        window.clearTimeout(timer);
        if (!active) return start(event.clientX);
      }
      update(event.clientX);
    }, options);
    field.addEventListener('pointerup', end, options);
    field.addEventListener('lostpointercapture', end, options);
    field.addEventListener('pointercancel', end, options);
  });
  slider.addEventListener('input', () => {
    setVolume(Number(slider.value));
    showLabel();
    releaseLabel();
  });
  field.append(slider, thumb);
  row.append(icon, field);
  return {row, refreshVolume};
}
