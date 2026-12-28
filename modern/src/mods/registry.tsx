import {effect} from '@preact/signals';
import {Component, options, type ComponentChildren, type ComponentType} from 'preact';
import {page} from '../app/store';
import type {Battle} from '../battle/battle';
import {addsMode, isModOn, modSettings, setSoundSource, type BattleEvent, type SoundName} from '../platform';

type Play = () => Promise<void>;

/** What the client.tsx of a mod exports. It only counts where the mod is on. docs/MODDING.md has the guide. */
export interface ClientMod {
  /** Changes to parts of the interface, made with `wrap`, `before` and `after`. */
  views?: readonly ViewChange[];
  /** What battles show for an event: one that the mod emits, or an original one, which `next` plays. */
  events?: Record<string, (event: BattleEvent, battle: Battle, next: Play) => unknown>;
  /** Pages of the Bible. The texts of the mod have their names. */
  bible?: Record<string, ComponentType>;
  /** Pages between the bars. One with the name of a mode opens for that mode, and `open` of `modTools` opens the others. */
  screens?: Record<string, ComponentType<any>>;
  /** Other files for the sounds of the game, by name. */
  sounds?: Partial<Record<SoundName, string>>;
  /** What players can press before a battle, beside the Mods button. Made with `RoomButton`, so that all of them fit. */
  roomButtons?: readonly ComponentType[];
  /** The same in the top bar, beside the Bible. Made with `BarButton`. */
  barButtons?: readonly ComponentType[];
}
/** A mod with an interface, as the server puts it into the bundle. */
export interface LoadedClientMod {id: string; client?: ClientMod; style?: string}

type View<Props> = (props: Props) => ComponentChildren;
/** Any component of the interface, and what to show instead. */
export interface ViewChange {view: View<any>; change: (Original: View<any>) => View<any>}

/** Replaces a component. The new one can show the original, which gets the same props or others. */
export const wrap = <Props,>(view: View<Props>, change: (Original: View<Props>) => View<Props>): ViewChange => ({view, change});
/** Shows something in front of a component, with the same props. */
export const before = <Props,>(view: View<Props>, Added: View<Props>): ViewChange =>
  wrap(view, Original => props => <><Added {...props as any}/><Original {...props as any}/></>);
/** Shows something behind a component, with the same props. */
export const after = <Props,>(view: View<Props>, Added: View<Props>): ViewChange =>
  wrap(view, Original => props => <><Original {...props as any}/><Added {...props as any}/></>);

const report = (id: string, error: unknown): void => console.error(`[${id}]`, error);

let loaded: readonly LoadedClientMod[] = [];
const activeMods = () => loaded.filter(({id}) => isModOn(id));

/** Shows the original when the change of a mod fails, so that the game goes on. */
export class Guard extends Component<{mod: string; fallback?: ComponentChildren; children?: ComponentChildren}, {hasFailed: boolean}> {
  static getDerivedStateFromError = () => ({hasFailed: true});
  componentDidCatch(error: unknown): void { report(this.props.mod, error); }
  render() { return this.state.hasFailed ? this.props.fallback : this.props.children; }
}

/** What is drawn instead of the components that mods change. */
const changed = new Map<unknown, View<any>>();

function addChange(id: string, {view, change}: ViewChange): void {
  // A component of its own, so that it is not replaced again.
  const Original = changed.get(view) ?? (props => view(props));
  const Changed = change(Original);
  changed.set(view, props => {
    const original = <Original {...props}/>;
    return isModOn(id) ? <Guard mod={id} fallback={original}><Changed {...props}/></Guard> : original;
  });
}

const {vnode: previousHook} = options;
options.vnode = vnode => {
  const view = changed.get(vnode.type);
  if (view) vnode.type = view as ComponentType;
  previousHook?.(vnode);
};

export function addClientMods(mods: readonly LoadedClientMod[]): void {
  loaded = mods;
  setSoundSource(original => name => activeMods().map(({client}) => client?.sounds?.[name as SoundName]).filter(Boolean).at(-1) ?? original(name));
  for (const {id, client} of mods) for (const change of client?.views ?? []) {
    try {
      addChange(id, change);
    } catch (error) {
      report(id, error);
    }
  }
  const sheets = new Map(mods.map(({id, style = ''}) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(style);
    return [id, sheet];
  }));
  // The menu shows the modes of mods that only their rooms turn on.
  effect(() => { document.adoptedStyleSheets = mods.filter(({id}) => isModOn(id) || page.value.name !== 'room' && addsMode(id)).map(({id}) => sheets.get(id)!); });
  // Styles read the settings from attributes such as data-storm-damage="10".
  effect(() => {
    const root = document.documentElement;
    const attributes = activeMods().flatMap(({id}) => Object.entries(modSettings(id)).map(([name, value]) => [`data-${id}-${name}`, String(value)]));
    for (const [name, value] of attributes) root.setAttribute(name, value);
    return () => { for (const [name] of attributes) root.removeAttribute(name); };
  });
}

/** Lets mods show an event before the interface does. The last mod comes first. */
export function playEvent(event: BattleEvent, battle: Battle, original: Play): Promise<void> {
  return activeMods().reduce<Play>((play, {id, client}) => {
    const handler = client?.events?.[event.action];
    if (!handler) return play;
    return async () => {
      let rest: Promise<void> | undefined;
      const next = () => rest ??= play();
      try {
        await handler(event, battle, next);
      } catch (error) {
        report(id, error);
        await next();
      }
    };
  }, original)();
}

export const addedBiblePages = () => activeMods().flatMap(({id, client}) => Object.entries(client?.bible ?? {}).map(([name, Page]) =>
  ({mod: id, name, key: `${id}:${name}`, Page: () => <Guard key={name} mod={id}><Page/></Guard>})));

const addedButtons = (place: 'roomButtons' | 'barButtons') => () => activeMods().flatMap(({id, client}) => (client?.[place] ?? []).map((Added, index) =>
  <Guard key={`${id}:${index}`} mod={id}><Added/></Guard>));
export const addedRoomButtons = addedButtons('roomButtons'), addedBarButtons = addedButtons('barButtons');

export const screenOf = (mod: string, name: string): ComponentType<any> | undefined => loaded.find(({id}) => id === mod)?.client?.screens?.[name];
/** The mod whose screen stands for a mode. The last one counts. */
export const modWithScreen = (mode: string): string | undefined =>
  loaded.filter(({id}) => screenOf(id, mode) && isModOn(id, mode)).at(-1)?.id;
