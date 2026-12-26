import {useState} from 'preact/hooks';
import {GuardianBubble, ItemBubble} from '../cards/Bubble';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {guardianImage, itemImage} from '../design/artwork';
import {isTouch, layout} from '../design/layout';
import {
  CategoryGuardians, categoryNotes, guardianRows, itemGroups, itemRate, state,
  type Category, type Guardian, type ItemDefinition,
} from '../platform';
import {Note, Notes} from './Explanations';

/** A picture that shows its card: under the pointer on desktop, on a tap on touch screens. */
export function Tile({label, image, show}: {label: string; image: string; show(): void}) {
  if (!isTouch.value) return <div class="bible-tile" onMouseOver={show}><img src={image} alt={label}/></div>;
  return <Button class="bible-tile" aria-label={label} sound={null} action={show}><img src={image} alt="" draggable={false}/></Button>;
}
export function ItemTile({item, show}: {item: ItemDefinition; show(item: ItemDefinition): void}) {
  return <Tile label={item.name} image={itemImage(item)} show={() => show(item)}/>;
}

export function ItemPreview({item}: {item: ItemDefinition}) {
  const rate = itemRate(item, isTouch.value ? 'mobile' : 'desktop');
  return <>
    <div class="bible-card"><ItemBubble item={item}/></div>
    {rate && (layout.value === 'portrait'
      ? <div class="bible-rate">{rate.map((text, index) => <Fit key={index}>{text}</Fit>)}</div>
      : <div class="bible-note bible-rate"><span class="fit-block">{rate.join(': ')}</span></div>)}
  </>;
}

export function ItemCatalog({category}: {category: Category}) {
  const [item, show] = useState<ItemDefinition | null>(null);
  const notes = categoryNotes.get(category);
  return <div class="bible-catalog">
    <div class="bible-preview">{item && <ItemPreview item={item}/>}</div>
    <div class="bible-scroll bible-grid" data-category={category.key}>
      {/* The notes start at the original's place, or further down when there are more items. */}
      <div class="bible-tiles" style={{'--notes-top': `${notes?.desktopTop ?? 0}px`}}>
        {itemGroups(category, isTouch.value ? 'mobile' : 'desktop').map(({items, gap}) => <div key={items[0].id} class="bible-tile-group" data-gap={gap}>
          {items.map(item => <ItemTile key={item.id} item={item} show={show}/>)}
        </div>)}
      </div>
      {notes && <Notes names={notes.keys}/>}
    </div>
  </div>;
}

export function GuardianCatalog() {
  const [{item, guardian}, show] = useState<{item?: ItemDefinition; guardian?: Guardian}>({});
  return <div class="bible-catalog bible-guardians">
    <div class="bible-guardian-preview">{guardian && <>
      <img src={guardianImage(guardian, 'large')} width="300" height="300" alt=""/>
      <div class="bible-card"><GuardianBubble guardian={guardian}/></div>
    </>}</div>
    <div class="bible-preview">{item && <ItemPreview item={item}/>}</div>
    <div class="bible-scroll bible-grid">
      <div class="bible-tiles">
        {guardianRows().map(({guardian, items}) => <div key={guardian.key} class="bible-tile-group bible-guardian-row">
          {isTouch.value && <Tile label={state.translations.guardianNames.get(guardian.key) ?? ''} image={guardianImage(guardian, 'medium')} show={() => show({guardian})}/>}
          {items.map(item => <ItemTile key={item.id} item={item} show={item => show({item, guardian})}/>)}
          {state.translations.getReferenceText(`${guardian.key}Note`) && <Note name={`${guardian.key}Note`}/>}
        </div>)}
      </div>
      <Notes names={['guardianAttackNote', 'guardiansNote']}/>
    </div>
  </div>;
}

export function Catalog({category}: {category: Category}) {
  return category === CategoryGuardians ? <GuardianCatalog/> : <ItemCatalog category={category}/>;
}
