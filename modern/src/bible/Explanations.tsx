import {CurseBubble} from '../cards/Bubble';
import {Fit, FitBlock} from '../components/Fit';
import {elementImage} from '../design/artwork';
import {layout} from '../design/layout';
import {curseGroups, highlightElements, ItemElementDarkness, referenceNote, shownElements, state, type ItemElement} from '../platform';

export function Note({name}: {name: string}) {
  return <div class="bible-note"><FitBlock markup={referenceNote(name)}/></div>;
}
export function Notes({names, class: name = ''}: {names: string[]; class?: string}) {
  return <div class={`bible-notes ${name}`}>{names.map(key => <Note key={key} name={key}/>)}</div>;
}

const describe = (element: ItemElement | null) => highlightElements(state.translations.elementDescriptions.get(element?.key ?? '') ?? '');

export function Elements() {
  return <div class="bible-scroll bible-explanations">
    <div class="bible-elements">
      {[null, ...shownElements()].map(element => <div key={element?.key ?? ''} class={`bible-element ${element === ItemElementDarkness ? 'tall' : ''}`}>
        <span class="bible-element-icon">{element && <img src={elementImage(element)} alt=""/>}</span>
        {element || layout.value === 'portrait' ? <FitBlock markup={describe(element)}/> : <Fit markup={describe(element)}/>}
      </div>)}
    </div>
    <Notes names={['elementsNote', 'lightNote']}/>
  </div>;
}

export function Curses() {
  // The stages of the disease, then the others.
  const cards = curseGroups().map((group, index) => <div key={index} class="bible-curse-cards">
    {group.map(curse => <div key={curse.key} class="bible-card"><CurseBubble curse={curse}/></div>)}
  </div>);
  return <div class="bible-scroll bible-explanations bible-curses">
    {cards[0]}
    <Notes class="disease-notes" names={['diseasesNote', 'diseaseUpgradeNote']}/>
    {cards[1]}
    <Notes class="fog-note" names={['fogNote']}/>
  </div>;
}
