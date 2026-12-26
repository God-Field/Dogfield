import type {ComponentChildren} from 'preact';
import {Fit} from '../components/Fit';
import {curseImage, elementImage, guardianImage, hiddenItemImage, itemImage} from '../design/artwork';
import {curseColor, curseDescription, guardianColor, itemColor, replaceFirst, state, type Curse, type Guardian, type ItemDefinition} from '../platform';
import {summarizeItem, type ItemDisplay} from './summary';
import './bubble.css';

interface BubbleProps {
  title: string;
  color: string | null;
  art: ComponentChildren;
  children?: ComponentChildren;
  /** One text over both lines of the card. */
  text?: string | null;
}

/** The card with a picture on the left that explains an item, a curse or a guardian. */
export function Bubble({title, color, art, text, children}: BubbleProps) {
  return <div class="bubble" style={{color}}>
    <div class="bubble-art">{art}</div>
    <Fit class="bubble-title">{title}</Fit>
    <div class="bubble-body">
      {text != null && <Fit class="bubble-text" markup={text}/>}
      {children}
    </div>
  </div>;
}

interface ItemBubbleProps extends ItemDisplay {
  item: ItemDefinition;
  /** Someone else's item under a fake picture. */
  disguised?: boolean;
}

export function ItemBubble({item, disguised, ...display}: ItemBubbleProps) {
  const texts = state.translations;
  const {primary, secondary, markup} = summarizeItem(item, display);
  const badge = item.price > 0 ? 'price' : item.cost > 0 ? 'cost' : undefined;
  return <Bubble title={item.name} color={itemColor(item)} text={markup} art={<>
    <img src={itemImage(item)} alt=""/>
    {disguised && <img class="bubble-disguise" src={hiddenItemImage} alt=""/>}
  </>}>
    {item.element && <img class="bubble-element" src={elementImage(item.element)} alt=""/>}
    {primary !== null && <Fit class="bubble-primary" data-badge={badge}>{primary}</Fit>}
    {secondary !== null && <Fit class="bubble-secondary" data-badge={badge}>{secondary}</Fit>}
    {badge === 'price' && <div class="bubble-price"><Fit>{replaceFirst(texts.getGameText('priceCP'), '{{price}}', String(item.price))}</Fit></div>}
    {badge === 'cost' && <div class="bubble-cost">
      <Fit>{texts.getGameText('cost')}</Fit>
      <Fit>{replaceFirst(texts.getGameText('costMP'), '{{mp}}', String(item.cost))}</Fit>
    </div>}
  </Bubble>;
}

export function CurseBubble({curse}: {curse: Curse}) {
  const texts = state.translations;
  return <Bubble title={texts.getCurseNamesText(curse.key)} color={curseColor(curse)} text={curseDescription(curse)}
    art={<img src={curseImage(curse, 'medium')} width="60" height="32" alt=""/>}/>;
}

export function GuardianBubble({guardian}: {guardian: Guardian}) {
  const texts = state.translations;
  return <Bubble title={texts.guardianNames.get(guardian.key) ?? ''} color={guardianColor(guardian)} text={texts.guardianDescriptions.get(guardian.key) ?? ''}
    art={<img src={guardianImage(guardian, 'medium')} width="80" height="64" alt=""/>}/>;
}
