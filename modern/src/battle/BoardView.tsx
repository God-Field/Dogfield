import {Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {ItemBubble} from '../cards/Bubble';
import {elementImage, guardianImage} from '../design/artwork';
import {isTouch, isUpright} from '../design/layout';
import {elementColor, icons, itemColor, state} from '../platform';
import type {Battle} from './battle';
import type {Badge, BoardCard} from './board';
import {lookOf, type Panel} from './panels';
import {explainItem, NameBadge} from './parts';
import {explains} from './preview';
import {LEFT, RIGHT, type Side} from './sides';
import {paced} from './timing';
import './board.css';

/** Room below the first card that all others share. */
const cardStep = 100, cardRoom = 200;
export function cardOffset(count: number, index: number): number {
  const offset = count * cardStep <= cardRoom + cardStep ? index * cardStep : index * cardRoom / (count - 1);
  return isTouch.value ? offset : Math.trunc(offset);
}

export function BadgeView({badge, side}: {badge: Badge; side: Side}) {
  return <div class="board-badge" data-side={side} data-cover={badge.cover}>
    {badge.cover && <i class="fog-cover"/>}
    <NameBadge fighter={badge.fighter}/>
  </div>;
}

export function CardView({card, side, offset, slideMs}: {card: BoardCard; side: Side; offset: number; slideMs: number}) {
  const face = card.face.value, cover = card.cover.value, fading = card.fading.value, glow = card.glow.value;
  const {model, ...details} = face ?? {};
  return <div class="board-card" data-side={side} data-cover={cover}
    style={{'--offset': `${offset}px`, transitionDuration: `${paced(slideMs)}ms`}}
    {...(model && cover === null ? explains(explainItem(model)) : {})}>
    {cover && <i class="fog-cover"/>}
    {model && <ItemBubble key={model.id} item={model} {...details}/>}
    {fading && <div class="board-card-former" style={{animationDuration: `${paced(fading.duration)}ms`}}><ItemBubble item={fading.face.model} {...fading.face}/></div>}
    {glow && <i class="board-card-glow" data-glow={glow} style={{background: glow === 'pulse' ? itemColor(model!)! : undefined}}/>}
  </div>;
}

export function PanelView({panel, side}: {panel: Panel; side: Side}) {
  const look = lookOf(panel);
  if (!look) return null;
  const {text, color, background, element} = look;
  return <div class="board-panel" data-side={side} data-framed={element !== undefined}
    style={{color, background, '--frame': element === undefined ? undefined : elementColor(element)}}>
    {element && <img src={elementImage(element)} alt=""/>}
    <Fit rigid={!isUpright.value}>{text}</Fit>
  </div>;
}

export function OpeningBanner() {
  return <div class="opening-banner"><Fit rigid={!isUpright.value} markup={state.translations.getGameText('opening')}/></div>;
}
export function ApocalypseBanner() {
  const texts = state.translations;
  return <div class="apocalypse-banner">
    <Fit>{texts.getGameText('tiebreak')}</Fit>
    <Fit>{texts.getGameText('tiebreakBody')}</Fit>
  </div>;
}

export function BoardView({battle}: {battle: Battle}) {
  const {board} = battle;
  const target = board.target.value, flash = board.flash.value, guardian = board.guardian.value;
  const banner = board.banner.value, ending = board.ending.value;
  const slideMs = board.slideMs.value;
  // Cards keep their element while they move, also when they change sides.
  const cards = [LEFT, RIGHT].flatMap(side => {
    const own = board.cards.value[side];
    return own.map((card, index) => ({card, side, offset: cardOffset(own.length, index)}));
  }).sort((a, b) => a.card.key - b.card.key);
  return <section class="board">
    {[LEFT, RIGHT].map(side => {
      const badge = board.badges.value[side];
      return badge && <BadgeView key={badge.key} badge={badge} side={side}/>;
    })}
    {guardian && <img class="board-guardian" src={guardianImage(guardian, 'large')} alt=""/>}
    {flash !== null && <div class="board-flash" data-side={flash}>
      <Fit fill>{state.translations.getGameText('flash')}</Fit>
    </div>}
    {cards.map(entry => <CardView key={entry.card.key} {...entry} slideMs={slideMs}/>)}
    {[LEFT, RIGHT].map(side => {
      const panel = board.panels.value[side];
      return panel && <PanelView key={`panel-${side}`} panel={panel} side={side}/>;
    })}
    {target !== null && <div class="board-target" data-side={target} data-dark={battle.isDark.value}><Icon svg={icons.TARGET_ARROW}/></div>}
    {banner === 'opening' && <OpeningBanner/>}
    {banner === 'apocalypse' && <ApocalypseBanner/>}
    {ending && <div class="ending" data-draw={!ending.winners.length}>
      <div class="ending-banner" data-dark={battle.isDoomed.value}>
        <Fit>{state.translations.getGameText(ending.winners.length ? 'endingWin' : 'endingDraw')}</Fit>
      </div>
      {ending.winners.map(fighter => <NameBadge key={fighter.id} fighter={fighter}/>)}
    </div>}
  </section>;
}
