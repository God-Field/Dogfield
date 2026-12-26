import type {ComponentChildren} from 'preact';
import {Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {ItemBubble} from '../cards/Bubble';
import {curseImage, guardianImage} from '../design/artwork';
import {
  curseTextColor, elementColor, icons, ItemElementDarkness, replaceFirst, responseBackgroundColor, responseTextColor, state,
  type Curse,
} from '../platform';
import type {Battle} from './battle';
import {cardOffset} from './BoardView';
import {OfferChoice} from './CommandViews';
import {damageMs, darkDamageMs, type Effect, type Word} from './effects';
import {StatBar} from './parts';
import {ms, paced} from './timing';
import './effects.css';

type Of<Kind extends Effect['kind']> = Extract<Effect, {kind: Kind}>;
const word = (name: string) => state.translations.getEffectsText(name);

/** The answers to an attack have their own colours; the rest is in the style sheet. */
function wordColors(name: Word) {
  return name === 'bounce' || name === 'reflect' || name === 'block'
    ? {background: responseTextColor(name), color: responseBackgroundColor(name)} : undefined;
}

export function CurseCard({curse}: {curse: Curse}) {
  return <div class="curse-card" style={{background: curseTextColor(curse)!}}>
    <img src={curseImage(curse, 'medium')} width="60" height="32" alt=""/>
    <Fit>{state.translations.getCurseNamesText(curse.key)}</Fit>
  </div>;
}

export function Coins({amount}: {amount: number}) {
  return <div class="coins"><Fit>{replaceFirst(word('cp'), '{{cp}}', String(amount))}</Fit></div>;
}

export function Removal({effect: {models, isOffering, side}}: {effect: Of<'removal'>}) {
  return <div class="fx-removal" data-side={side} data-offering={isOffering}>
    {models.map((model, index) => model && <div key={index} class="fx-removal-window" style={{top: `${cardOffset(models.length, index)}px`}}>
      <ItemBubble item={model}/>
    </div>)}
  </div>;
}

const pictures: {[Kind in Effect['kind']]: (effect: Of<Kind>) => ComponentChildren} = {
  outcome: ({outcome}) => <div class="fx-outcome"><div data-outcome={outcome}><Fit>{word(outcome)}</Fit></div></div>,
  word: ({word: name, side}) => <div class="fx-word" data-side={side} data-word={name} style={wordColors(name)}><Fit>{word(name)}</Fit></div>,
  damage: ({amount, isDark, side}) => <div class="fx-damage" data-side={side}>
    <div style={{background: isDark ? elementColor(ItemElementDarkness)! : undefined, animationDuration: `${paced((isDark ? darkDamageMs : damageMs).fall)}ms`}}>
      <Fit fill class="fx-damage-amount">{amount}</Fit>
      <Fit fill class="fx-damage-caption">{word('damage')}</Fit>
    </div>
  </div>,
  stat: ({stat, amount, side}) => <div class="fx-stat" data-side={side} data-stat={stat}>
    {stat === 'cp' ? <Coins amount={amount}/> : <Fit>{replaceFirst(word(stat), `{{${stat}}}`, String(amount))}</Fit>}
  </div>,
  exchange: ({team, before, after, step}) => <div class="fx-exchange">
    <StatBar team={team} values={before}/>
    {step >= 2 && <Icon svg={icons.SWAP_ARROW_ICON}/>}
    {step >= 3 && <StatBar team={team} values={after}/>}
  </div>,
  purchase: ({isBought, side}) => <div class="fx-purchase" data-side={side}><OfferChoice isBuying={isBought}/></div>,
  coins: ({amount, from, to, hasItem}) => <div class="moving fx-coins" data-from={from} data-to={to} data-item={hasItem}><Coins amount={amount}/></div>,
  item: ({model, from, to, isAlone}) => <div class="moving fx-item" data-from={from} data-to={to} data-alone={isAlone}><ItemBubble item={model}/></div>,
  removal: effect => <Removal effect={effect}/>,
  curse: ({curse, side}) => <div class="fx-curse" data-side={side}><CurseCard curse={curse}/></div>,
  disease: ({curse, side}) => <div class="fx-disease" data-side={side}><CurseCard curse={curse}/></div>,
  'disease-worse': ({before, after, isMoving, side}) => <div class="fx-disease-worse" data-side={side} data-moving={isMoving}>
    <CurseCard curse={before}/><CurseCard curse={after}/>
  </div>,
  heaven: ({curse, isOpen, side}) => <div class="fx-heaven" data-side={side} data-open={isOpen}>
    {isOpen && <div class="fx-heaven-word"><Fit>{word('upgradeHeaven')}</Fit></div>}
    {[0, 1].map(half => <div key={half} class="fx-heaven-half"><CurseCard curse={curse}/></div>)}
  </div>,
  'curses-removed': ({curses, side}) => <div class="fx-curses-removed" data-side={side}>
    {curses.map((curse, index) => <div key={index} style={{animationDelay: `${paced(index * ms.normal)}ms`}}><CurseCard curse={curse}/></div>)}
  </div>,
  guardian: ({guardian, move, side}) => <div class="fx-guardian" data-side={side} data-move={move}><img src={guardianImage(guardian, 'large')} alt=""/></div>,
  confusion: () => <div class="fx-confusion"><i/><i/><i/><Fit>{word('confusion')}</Fit></div>,
  redraw: ({side}) => <div class="fx-redraw" data-side={side}><Fit>{word('redraw')}</Fit></div>,
  picture: ({content}) => content,
  death: ({side}) => <div class="fx-death" data-side={side}><div><Fit>{word('die')}</Fit></div></div>,
};

export function EffectsView({battle}: {battle: Battle}) {
  return <div class="effects">
    {battle.effects.playing.value.map(({key, effect}) =>
      <div key={key} class="effect">{(pictures[effect.kind] as (effect: Effect) => ComponentChildren)(effect)}</div>)}
  </div>;
}
