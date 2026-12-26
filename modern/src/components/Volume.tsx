import {useRef} from 'preact/hooks';
import {pressDeadline, touchSlop} from '../design/press';
import {icons, maxVolume, volumeStep, volumeSteps} from '../platform';
import {lastVolume, setVolume, volume} from '../app/volume';
import {Button, Icon} from './controls';
import './volume.css';

export function VolumeIcon() {
  const level = volume.value;
  return <Icon svg={level === 0 ? icons.MUTED_ICON : level <= maxVolume / 2 ? icons.LOW_VOLUME_ICON : icons.HIGH_VOLUME_ICON}/>;
}

/** Mouse: a mute button and one bar per step. */
export function VolumeBars() {
  const level = volume.value;
  return <div class="volume-bars">
    <Button class="volume-mute" sound={null} data-muted={level === 0} action={() => setVolume(level === 0 ? lastVolume() : 0)}><VolumeIcon/></Button>
    {Array.from({length: volumeSteps}, (_, index) => (index + 1) * volumeStep).map(step =>
      <Button key={step} class="volume-bar" sound={null} data-on={level >= step} action={() => setVolume(step)}/>)}
  </div>;
}

const minimumLabelMs = 500;

/** Touch: a slider that shares its gestures with the scrolling page around it. */
export function VolumeSlider() {
  const field = useRef<HTMLDivElement>(null);
  const hideTimer = useRef(0);
  const visibleUntil = useRef(0);
  const level = volume.value;

  function showLabel() {
    window.clearTimeout(hideTimer.current);
    visibleUntil.current = performance.now() + minimumLabelMs;
    field.current!.classList.add('show-value');
  }
  function releaseLabel() {
    hideTimer.current = window.setTimeout(() => field.current?.classList.remove('show-value'), visibleUntil.current - performance.now());
  }

  function press(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const control = field.current!;
    control.setPointerCapture(event.pointerId);
    const bounds = control.getBoundingClientRect();
    const style = getComputedStyle(control);
    const track = parseFloat(style.getPropertyValue('--track-width'));
    const inset = parseFloat(style.getPropertyValue('--track-inset'));
    const update = (x: number) => {
      const fraction = ((track + 2 * inset) * (x - bounds.left) / bounds.width - inset) / track;
      setVolume(volumeStep * Math.round(Math.max(0, Math.min(1, fraction)) * volumeSteps));
    };
    let active = false;
    const start = (x: number) => {
      active = true;
      control.classList.add('adjusting');
      showLabel();
      update(x);
    };
    const timer = window.setTimeout(() => start(event.clientX), pressDeadline);
    let dragging = false;
    const gesture = new AbortController();
    const options = {signal: gesture.signal};
    const end = (release: PointerEvent) => {
      if (release.pointerId !== event.pointerId) return;
      gesture.abort();
      window.clearTimeout(timer);
      if (release.type === 'pointerup' && !active) start(event.clientX);
      if (!active) return;
      control.classList.remove('adjusting');
      releaseLabel();
    };
    control.addEventListener('pointermove', move => {
      if (move.pointerId !== event.pointerId) return;
      if (!dragging) {
        const dx = Math.abs(move.clientX - event.clientX);
        const dy = Math.abs(move.clientY - event.clientY);
        // The page wins a mostly vertical drag.
        if (dy > touchSlop && dy > dx) return end(move);
        if (dx <= touchSlop) return;
        dragging = true;
        window.clearTimeout(timer);
        if (!active) return start(move.clientX);
      }
      update(move.clientX);
    }, options);
    control.addEventListener('pointerup', end, options);
    control.addEventListener('lostpointercapture', end, options);
    control.addEventListener('pointercancel', end, options);
  }

  return <div class="volume-control">
    <VolumeIcon/>
    <div ref={field} class="volume-slider" onPointerDown={press}
      style={{'--volume-steps': String(volumeSteps), '--volume-fraction': String(level / maxVolume)}}>
      <input type="range" min="0" max={String(maxVolume)} step={String(volumeStep)} value={String(level)} aria-label="Volume"
        onInput={event => { setVolume(event.currentTarget.valueAsNumber); showLabel(); releaseLabel(); }}/>
      <span class="volume-thumb" aria-hidden="true"><span>{level}</span></span>
    </div>
  </div>;
}
