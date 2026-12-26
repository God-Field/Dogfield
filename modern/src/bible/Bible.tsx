import {signal} from '@preact/signals';
import type {ComponentChildren} from 'preact';
import {useEffect, useLayoutEffect, useRef} from 'preact/hooks';
import {bibleOpen} from '../app/store';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {isTouch, layout} from '../design/layout';
import {allCategories, itemGroups, modText, playSound, sounds, state} from '../platform';
import {addedBiblePages} from '../mods/registry';
import {Catalog} from './Catalog';
import {Curses, Elements} from './Explanations';
import './bible.css';

interface BiblePage {key: string; label?: string; content: ComponentChildren}

/** Two pages of explanations, then a page for each kind of item. Kinds that a mod adds have none while it is off. */
const pages = (): BiblePage[] => [
  {key: 'elements', content: <Elements/>},
  {key: 'curses', content: <Curses/>},
  ...allCategories.filter(category => !category.base || itemGroups(category, 'desktop').length > 0)
    .map(category => ({key: category.key, content: <Catalog key={category.key} category={category}/>})),
  ...addedBiblePages().map(({mod, name, key, Page}) => ({key, content: <Page key={key}/>, label: modText(mod, name) ?? name})),
];
/** The index leaves more room before these; phones only before the first two. */
const sectionStarts = ['trade', 'devils', 'guardians', 'phenomena'];

/** Kept while the window changes, and on desktop also until the next visit. */
const selected = signal<number | null>(null);
bibleOpen.subscribe(open => { if (open && isTouch.peek()) selected.value = null; });

export function CategoryButton({page: {key, label = state.translations.getReferenceText(key)}, index, select}: {page: BiblePage; index: number; select(): void}) {
  const current = index === (selected.value ?? 0);
  const section = sectionStarts.indexOf(key);
  return <Button class={`bible-category framed ${index < 2 ? 'large' : ''}`} aria-label={label} aria-current={current || undefined}
    data-section={(isTouch.value ? section === 0 || section === 1 : section >= 0) || undefined} sound={null} action={select}>
    <Fit>{label}</Fit>
  </Button>;
}

export function Bible() {
  const menu = useRef<HTMLDivElement>(null);
  const list = pages();
  const current = Math.min(selected.value ?? 0, list.length - 1);
  const portrait = layout.value === 'portrait';

  const indexPlace = useRef(0);
  const indexOf = () => menu.current!.querySelector<HTMLElement>('.bible-index');
  function select(index: number | null): void {
    playSound(sounds.reference);
    indexPlace.current = indexOf()?.scrollTop ?? indexPlace.current;
    selected.value = index;
  }
  // Upright phones swap the index and the page, so the index returns to its place and the focus moves along.
  useLayoutEffect(() => {
    const index = indexOf();
    if (portrait && index) index.scrollTop = indexPlace.current;
  }, [selected.value, portrait]);
  const previous = useRef(selected.value);
  useEffect(() => {
    if (previous.current === selected.value) return;
    const target = selected.value === null ? `.bible-index > :nth-child(${(previous.current ?? 0) + 1})` : '.bible-heading button';
    previous.current = selected.value;
    if (portrait) menu.current?.querySelector<HTMLElement>(target)?.focus({preventScroll: true});
  }, [selected.value, portrait]);

  return <Stage class="bible" page="bible">
    <div ref={menu} class="bible-frame">
      {(!portrait || selected.value === null) && <nav class="bible-index" aria-label={state.translations.getReferenceText('reference')}>
        {list.map((page, index) => <CategoryButton key={page.key} page={page} index={index} select={() => select(index)}/>)}
      </nav>}
      {(!portrait || selected.value !== null) && <section class="bible-content">
        {portrait && <div class="bible-heading"><CategoryButton page={list[current]} index={current} select={() => select(null)}/></div>}
        {list[current].content}
      </section>}
    </div>
  </Stage>;
}
