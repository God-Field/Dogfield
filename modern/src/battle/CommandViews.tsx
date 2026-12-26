import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {isStatTransferEnabled, state} from '../platform';
import type {Battle} from './battle';
import {exchangeLimits} from './command';
import {StatBar} from './parts';
import './command.css';

/** Buy or decline. Without an action it only shows what was chosen. */
export function OfferChoice({isBuying, action}: {isBuying: boolean; action?: () => Promise<void>}) {
  const label = <Fit>{state.translations.getGameText(isBuying ? 'doBuy' : 'doNotBuy')}</Fit>;
  const name = 'offer-choice framed';
  return action ? <Button class={name} data-buying={isBuying} sound={null} action={action}>{label}</Button>
    : <div class={name} data-buying={isBuying}>{label}</div>;
}

const steps = [10, 1, -1, -10];

export function ExchangeControls({battle: {command, self}}: {battle: Battle}) {
  const values = command.exchange.value;
  if (!values) return null;
  return <div class="exchange-controls">
    <StatBar team={self!.team} values={values}/>
    {(['mp', 'cp'] as const).map(stat => <div key={stat} class="exchange-steps" data-stat={stat}>
      {steps.map(amount => <Button key={amount} class="exchange-step framed shaded" data-amount={amount} sound={null}
        disabled={!isStatTransferEnabled(values.hp, values[stat], amount, ...exchangeLimits(stat))} action={() => command.change(stat, amount)}>
        <Fit>{amount > 0 ? `+${amount}` : amount}</Fit>
      </Button>)}
    </div>)}
  </div>;
}

export function CommandAlert({battle}: {battle: Battle}) {
  const alert = battle.command.alert.value;
  if (!alert) return null;
  return <div key={alert.key} class="command-alert" role="alert" data-dark={battle.isDark.value}>
    <Fit fill>{state.translations.alerts.get(alert.name) ?? ''}</Fit>
  </div>;
}

/** Everything the player presses during their own turn, apart from the cards and names. */
export function CommandView({battle}: {battle: Battle}) {
  const {command, board} = battle;
  const phase = command.phase.value;
  return <>
    {command.isChoosing.value && <Button class="command-button" data-side={command.side} sound={null}
      aria-label={state.translations.getGameText(phase === 'defense' ? 'forgive' : 'pray')} action={() => command.submit()}/>}
    <ExchangeControls battle={battle}/>
    {phase === 'purchase' && <div class="offer" data-side={board.attackSide}>
      {[true, false].map(isBuying => <OfferChoice key={String(isBuying)} isBuying={isBuying} action={() => command.answerOffer(isBuying)}/>)}
    </div>}
    <CommandAlert battle={battle}/>
  </>;
}
