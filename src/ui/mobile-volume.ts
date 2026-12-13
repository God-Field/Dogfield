import { state } from '../app/state';
import { applyMuteSetting, maxVolume, volumeStep, volumeSteps } from '../services/audio';
import { volumeIcon } from './audio-controls';
import { pressDeadline, touchSlop } from './mobile-press';
import { mobileElement } from './mobile-controls';

const trackWidth = 144;
const trackInset = 24;
const sliderWidth = trackWidth + 2 * trackInset;
const minLabelDurationMs = 500;

export function createVolumeRow(): HTMLElement {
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
  const setVolume = (volume: number) => {
    if (volume === (state.isMuted ? 0 : state.volume)) return;
    state.isMuted = volume === 0;
    if (volume > 0) state.volume = volume;
    applyMuteSetting();
    refreshVolume();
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
  refreshVolume();
  field.append(slider, thumb);
  row.append(icon, field);
  return row;
}
