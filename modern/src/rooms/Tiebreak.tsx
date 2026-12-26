import {playSound, sounds, state} from '../platform';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {closeDialog, openDialog} from '../app/navigation';
import './tiebreak.css';

/** The amount of G.F. that ends a battle early, or "none". */
export function TiebreakValue({value, class: name = ''}: {value: number | null; class?: string}) {
  if (value === null) return <span class={`gf none ${name}`}><Fit>{state.translations.getPrivateText('tiebreakNone')}</Fit></span>;
  return <span class={`gf ${name}`}><span>G.F.<b>{value}</b></span></span>;
}

export function TiebreakPicker({select}: {select: (value: number | null) => void}) {
  const title = state.translations.getPrivateText('tiebreak');
  return <section class="tiebreak-picker" role="dialog" aria-label={title}>
    <strong><Fit>{title}</Fit></strong>
    <div class="tiebreak-options">
      {[...state.rules.tiebreakValues, null].map(value => <Button key={String(value)} class="tiebreak-option" sound={null} action={() => {
        playSound(sounds.click);
        closeDialog();
        select(value);
      }}><TiebreakValue value={value}/></Button>)}
    </div>
  </section>;
}

interface TiebreakButtonProps {value: number | null; select: (value: number | null) => void; disabled?: boolean; onOpen?: () => void}

export function TiebreakButton({value, select, disabled, onOpen}: TiebreakButtonProps) {
  if (!state.rules.tiebreakValues.length) return null;
  const label = state.translations.getPrivateText('tiebreak');
  return <Button class="tiebreak-button framed" disabled={disabled} action={() => {
    onOpen?.();
    openDialog({label, keepUnderBible: true, content: () => <TiebreakPicker select={next => { if (next !== value) select(next); }}/>});
  }}>
    <Fit class="tiebreak-title">{label}</Fit>
    <TiebreakValue value={value}/>
  </Button>;
}
