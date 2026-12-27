import type {ComponentChildren} from 'preact';
import {useState} from 'preact/hooks';
import {closeDialog, openDialog} from '../app/navigation';
import {ownText} from '../app/texts';
import {Button} from '../components/controls';
import {RoomButton} from './RoomButtons';
import {Fit} from '../components/Fit';
import {
  addedModes, callCloudFunction, chooseMenuMode, choosePlayerMods, currentSetup, enabledMods, loadedMods, menuModes, modCategories, modOfMode, modText, playerChoice, playSound,
  roomAction, sounds, state, type ModInfo, type ModSetting, type RoomChoice,
} from '../platform';
import type {Room} from './room';
import {rememberMods} from './training-mods';
import './mods.css';

/** The mods that the owner of a room chooses, and the one that the mode belongs to if it has settings. */
const listedMods = ({mode}: Room): ModInfo[] => loadedMods().filter(({id, chosenBy, isListed, settings}) => isListed && (chosenBy === 'room'
  || chosenBy === 'mode' && id === modOfMode(mode.key) && Object.keys(settings).length > 0));

export function ModsButton({room}: {room: Room}) {
  const mods = listedMods(room), on = currentSetup().mods;
  if (!mods.length) return null;
  return <RoomButton class="mods-button" action={() => openDialog({label: 'Mods', keepUnderBible: true, content: () => <ModSettings room={room}/>})}>
    Mods ({mods.filter(({id}) => on.includes(id)).length})
  </RoomButton>;
}

/** The mod of the mode comes first, and then the headings with the mods under each. A single heading says nothing. */
function byCategory(mods: readonly ModInfo[]) {
  const own = mods.filter(({chosenBy}) => chosenBy === 'mode'), others = mods.filter(mod => !own.includes(mod));
  const groups = [...modCategories, undefined].map(category => ({title: ownText(category ?? 'other'), mods: others.filter(mod => mod.category === category)}))
    .filter(({mods}) => mods.length > 0);
  return [{title: null, mods: own}, ...groups.length > 1 ? groups : [{title: null, mods: others}]];
}

type Value = number | boolean | string;

/** A number between two buttons that change it by one. Whoever cannot change it only sees the number. */
function Stepper({name, value, min, max, isFixed, change}: {
  name: string; value: number; min: number; max: number; isFixed?: boolean; change: (value: number) => void;
}) {
  const step = (by: number) => !isFixed && <Button class="setting-step" aria-label={`${name} ${by > 0 ? '+' : '−'}`} disabled={by > 0 ? value >= max : value <= min}
    action={() => change(Math.max(min, Math.min(max, (value || 0) + by)))}>{by > 0 ? '+' : '−'}</Button>;
  return <span class="setting-number">
    {step(-1)}
    <input type="number" aria-label={name} min={min} max={max} required value={Number.isNaN(value) ? '' : value} onInput={event => change(event.currentTarget.valueAsNumber)}/>
    {step(1)}
  </span>;
}

/** The default of a setting decides its kind: one of its options, a switch or a number. */
export function Setting({name, setting: {options, min = 0, max = 99}, value, optionName, isFixed, change}: {
  name: string; setting: ModSetting; value: Value; optionName?: (option: string) => string; isFixed?: boolean; change: (value: Value) => void;
}) {
  const choose = (value: Value) => { playSound(sounds.click); change(value); };
  if (typeof value === 'boolean') return <label class="setting">
    <span>{name}</span><input type="checkbox" role="switch" checked={value} onChange={event => choose(event.currentTarget.checked)}/>
  </label>;
  return <div class="setting" role="group" aria-label={name}>
    <span>{name}</span>
    {options ? <select aria-label={name} value={String(value)} onChange={event => choose(event.currentTarget.value)}>
      {options.map(option => <option key={option} value={option}>{optionName?.(option) ?? option}</option>)}
    </select> : <Stepper name={name} value={Number(value)} min={min} max={max} isFixed={isFixed} change={change}/>}
  </div>;
}

/** A mod or a mode that can be turned on, with what it is about. */
function Choice({id, name, about, isOn, isFixed, change, children}: {
  id: string; name: string; about?: string; isOn: boolean; isFixed?: boolean; change: (isOn: boolean) => void; children?: ComponentChildren;
}) {
  return <section class="mod" data-mod={id} data-on={isOn}>
    <fieldset disabled={isFixed}><Setting name={name} setting={{default: true}} value={isOn} change={value => change(value === true)}/></fieldset>
    {about && <p>{about}</p>}
    {children}
  </section>;
}

/** Mods that can be turned on, and the settings of those that are. */
export function ModList({mods, choice, required = [], isFixed, change}: {
  mods: readonly ModInfo[]; choice: RoomChoice; required?: readonly string[]; isFixed?: boolean; change: (choice: RoomChoice) => void;
}) {
  const {mods: on, settings} = choice;
  return <fieldset class="mod-list" disabled={isFixed}>
    {byCategory(mods).map(({title, mods}) => [title && <h3 key={title}>{title}</h3>, mods.map(({id, name, description, settings: known}) => {
      const text = (key: string, fallback: string) => modText(id, key) ?? fallback;
      const isOn = on.includes(id);
      return <Choice key={id} id={id} name={text('name', name)} about={text('description', description)} isOn={isOn} isFixed={required.includes(id)}
        change={isOn => change({settings, mods: isOn ? [...on, id] : on.filter(other => other !== id)})}>
        {isOn && <div class="mod-options">{Object.entries(known).map(([key, setting]) => <Setting key={key} name={text(`settings.${key}`, key)} setting={setting}
          value={settings[id]?.[key] ?? setting.default} optionName={option => text(`settings.${key}.${option}`, option)} isFixed={isFixed}
          change={value => change({mods: on, settings: {...settings, [id]: {...settings[id], [key]: value}}})}/>)}</div>}
      </Choice>;
    })])}
  </fieldset>;
}

/** The mods that only change the interface. Each player has an own choice, which counts at once. */
export function PlayerMods() {
  const mods = loadedMods().filter(({chosenBy, isListed}) => isListed && chosenBy === 'player');
  return mods.length > 0 && <section class="mod-settings player-mods" aria-label="Mods"><div>
    <h2>Mods</h2>
    <ModList mods={mods} choice={playerChoice()} change={choosePlayerMods}/>
  </div></section>;
}

/** The modes of mods that the player has in the menu. */
export function MenuModes() {
  const [shown, show] = useState(menuModes);
  const modes = addedModes(), texts = state.translations;
  return modes.length > 0 && <section class="mod-settings player-mods" aria-label={ownText('modes')}><div>
    <h2>{ownText('modes')}</h2>
    <fieldset class="mod-list">
      {modes.map(mode => <Choice key={mode.key} id={mode.key} name={texts.getModeNamesText(mode.key)} about={texts.modeDescriptions.get(mode.key)}
        isOn={shown.includes(mode)} change={isShown => { chooseMenuMode(mode, isShown); show(menuModes()); }}/>)}
    </fieldset>
  </div></section>;
}

/** What the owner of a room chooses, and everybody else can look at. */
export function ModSettings({room}: {room: Room}) {
  const [choice, choose] = useState<RoomChoice | null>(null);
  const {mods, settings} = choice ?? currentSetup();

  async function submit(event: Event) {
    event.preventDefault();
    try {
      await callCloudFunction(roomAction.setMods, {mode: room.mode.key, roomId: room.id, mods, settings});
      rememberMods(room.mode, {mods, settings});
      closeDialog();
    } catch (error) {
      // The dialog stays open with a choice that the server refused.
      console.error(error);
    }
  }
  return <section class="mod-settings" role="dialog" aria-label="Mods"><form onSubmit={submit}>
    <h2>Mods</h2>
    <ModList mods={listedMods(room)} choice={{mods, settings}} required={enabledMods(loadedMods(), modOfMode(room.mode.key), [])}
      isFixed={!room.isOwner} change={choose}/>
    {room.isOwner && <Button type="submit" class="mod-settings-update"><Fit>{state.translations.getHomeText('update')}</Fit></Button>}
  </form></section>;
}
