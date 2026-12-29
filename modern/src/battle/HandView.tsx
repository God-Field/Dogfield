import {useLayoutEffect, useRef, useState} from 'preact/hooks';
import {Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {hiddenItemImage, itemImage} from '../design/artwork';
import {layout, profile} from '../design/layout';
import {
  CategoryArmor, CategoryMiracles, CategorySundries, CategoryWeapons, icons, itemColor, replaceFirst, responseBackgroundColor,
  responseTextColor, state, type ItemDefinition,
} from '../platform';
import type {Battle} from './battle';
import type {HandCard, Place} from './hand';
import {canHurt, responseTo} from './panels';
import {explainItem} from './parts';
import {explains} from './preview';
import './hand.css';

interface Label {text: string; color?: string; background?: string; border?: string}

/** The words under a card. During the player's turn they tell what the card would do now. */
function labelOf(battle: Battle, card: HandCard, item: ItemDefinition): Label | null {
  const {command, board} = battle, texts = state.translations;
  const withValue = (key: string, name: string, value: number) => replaceFirst(texts.getGameText(key), `{{${name}}}`, String(value));
  const isPlain = item.category === CategoryWeapons || item.category === CategoryMiracles;
  if (command.isSelling.value) {
    return item.price > 0 ? {text: withValue('priceCP', 'price', item.price), color: 'var(--text)', background: 'var(--yellow-pale)', border: 'var(--khaki)'} : null;
  }
  if (command.canCutCost.value && item.ability === 'cutCost' && command.chosen.value[0] !== card) {
    return {text: texts.getGameText('cutCost'), color: 'var(--lavender)', background: 'var(--periwinkle)'};
  }
  if (command.canChoose(card)) {
    if (command.isDefending.value) {
      const response = responseTo(command.incoming!, item);
      if (response !== null) return {text: texts.getGameText(response), color: responseBackgroundColor(response), background: responseTextColor(response)};
      if (isPlain && item.defense > 0) return {text: withValue('def', 'def', item.defense)};
    // Armour that adds to the attack the player is putting together.
    } else if ((item.category === CategoryArmor || item.category === CategorySundries) && item.attack > 0 && canHurt(board.attack)) {
      return {text: texts.formatAttackSummaryWithoutHitRate(item.attack, item.isPlusAttack)};
    }
  }
  if (isPlain) return item.attack > 0 ? {text: texts.formatAttackSummary(item.attack, item.hitRate, item.isPlusAttack)} : null;
  return item.category === CategoryArmor && item.defense > 0 ? {text: withValue('def', 'def', item.defense)} : null;
}

/** A place in the grid of the hand. Mods that lay out their own cards leave out `columns`, when its number never changes. */
interface Cell {index: number; column: number; row: number; columns?: number}

/** How high a card lies on its way: the further it goes, the higher. A new number of columns leaves no order of places to go by. */
const liftOf = (from: Cell, to: Cell): number => from.columns === to.columns
  ? Math.abs(to.index - from.index) : Math.abs(to.column - from.column) + Math.abs(to.row - from.row);

/** A card slides while one of the numbers of its cell changes. */
const isSlide = (property: string) => property.startsWith('--cell-');
const isSliding = (card: Element) => card.getAnimations().some(animation => isSlide((animation as CSSTransition).transitionProperty ?? '') && animation.playState === 'running');

/**
 * Lets a card slide to its cell, a new one from where it came in. While it moves
 * it lies over the others. The further it goes, the higher it lies.
 */
function useSlide(card: HandCard, cell: Cell | undefined, entry: Cell | null) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(cell);
  const [lift, setLift] = useState(cell && entry ? liftOf(entry, cell) : 0);
  useLayoutEffect(() => {
    card.entry = null;
    const element = ref.current!;
    if (!cell || !entry || entry.index === cell.index) return;
    const {style} = element, column = style.getPropertyValue('--cell-column'), row = style.getPropertyValue('--cell-row');
    style.transition = 'none';
    style.setProperty('--cell-column', String(entry.column));
    style.setProperty('--cell-row', String(entry.row));
    // Asking for the position makes the browser start from it.
    void getComputedStyle(element).translate;
    style.transition = '';
    style.setProperty('--cell-column', column);
    style.setProperty('--cell-row', row);
  }, []);
  // A card that does not get under way, as behind the Bible, would never tell that it has arrived.
  useLayoutEffect(() => { if (lift && !isSliding(ref.current!)) setLift(0); });
  const from = previous.current;
  previous.current = cell;
  const far = from && cell ? liftOf(from, cell) : 0;
  if (far) setLift(far);
  const settle = (event: TransitionEvent) => {
    const card = event.currentTarget as HTMLElement;
    if (event.target !== card || !isSlide(event.propertyName)) return;
    // A card sent elsewhere on its way ends one movement and starts the next.
    if (!isSliding(card)) setLift(0);
  };
  return {lift, sliding: {ref, onTransitionEnd: settle, onTransitionCancel: settle}};
}

export function Tile({battle, card, cell, entry = null}: {battle: Battle; card: HandCard; cell?: Cell; entry?: Cell | null}) {
  const {lift, sliding} = useSlide(card, cell, entry);
  const style = cell && {'--cell-column': cell.column, '--cell-row': cell.row};
  const {command, self, isOver} = battle;
  const model = card.model.value, fake = card.fake.value, cover = card.cover.value;
  if (!model) return <div class="hand-card" data-cover={cover} style={style} {...sliding}><Gift/></div>;
  const shown = card.shown!;
  // Until its gift is open, a card has no words yet.
  const label = cover ? null : labelOf(battle, card, shown);
  const canChoose = command.canChoose(card), isChosen = card.isChosen.value;
  return <div class="hand-card" data-filled style={{...style, '--lift': lift}} {...sliding}>
    <button type="button" class={canChoose ? 'hand-card-face pressable' : 'hand-card-face'} aria-label={shown.name} aria-pressed={isChosen}
      disabled={command.isChoosing.value && !canChoose} onClick={() => command.toggle(card)}
      {...explains(() => explainItem(self?.dead.value || isOver.value ? model : card.shown!)(), () => canChoose)}>
      <img src={itemImage(model)} alt=""/>
      {fake && <span class="hand-card-dream" data-waking={card.isWaking.value}>
        <img src={itemImage(fake)} alt=""/><img class="hand-card-mask" src={hiddenItemImage} alt=""/>
      </span>}
      {card.used.value && <span class="hand-card-used"><Icon svg={icons.SELECTION_ICON}/></span>}
      {isChosen && <i class="hand-card-chosen"/>}
    </button>
    {label && <div class="hand-card-label" style={{color: label.color ?? itemColor(shown)!, background: label.background, boxShadow: label.border && `inset 0 0 0 1px ${label.border}`}}>
      <Fit>{label.text}</Fit>
    </div>}
    {cover && <div class="hand-card-gift" data-cover={cover}><Gift/></div>}
  </div>;
}
/** The two flaps over an empty place. */
const Gift = () => <><i class="flap"/><i class="flap"/></>;

/** An upright phone scrolls to further rows. Elsewhere a hand of more than 18 cards gets smaller cards, and so more in a row. */
function gridFor(count: number): {columns: number; rows: number; scale: number} {
  const {handColumns, handRows} = profile.value;
  if (layout.value === 'portrait') return {columns: handColumns, rows: Math.max(handRows, Math.ceil(count / handColumns)), scale: 1};
  for (let rows = handRows; ; rows++) {
    const columns = Math.floor(handColumns * rows / handRows);
    if (columns * rows >= count) return {columns, rows, scale: handRows / rows};
  }
}

export function HandView({battle}: {battle: Battle}) {
  const {hand} = battle;
  const cards = hand.cards.value;
  const {columns, rows, scale} = gridFor(cards.length);
  // Used miracles fill the last places, whatever the size of the hand.
  const cellOf = ({from, index: distance}: Place): Cell => {
    const index = from === 'start' ? distance : rows * columns - distance;
    return {index, column: index % columns, row: Math.floor(index / columns), columns};
  };
  return <section class="hand" style={{'--rows': rows, '--hand-columns': columns, ...scale !== 1 && {transform: `scale(${scale})`}}}>
    {[...cards].sort((a, b) => a.key - b.key).map(card =>
      <Tile key={card.key} battle={battle} card={card} cell={cellOf(card.place.value)} entry={card.entry && cellOf(card.entry)}/>)}
  </section>;
}

export function TradeCard({battle}: {battle: Battle}) {
  const card = battle.hand.trade.value;
  if (!card) return null;
  return <div class="trade-card"><Tile key={card.key} battle={battle} card={card}/></div>;
}
